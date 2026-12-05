import "server-only";
import { createDraft, getProfile, listDrafts, updateDraft } from "@/lib/repo";
import { readDb, update } from "@/lib/store";
import type { Draft } from "@/lib/types";
import { MailError } from "./google";
import { agentMaySend, hasOwnFooter, outreachCheck } from "./plan";
import { cancelScheduled, queueOrSend } from "./send";
import { listRecs } from "@/lib/records";
import { getContact, getEnrollment, getThread, K, mailState, patchThread, sentLastDay } from "./store";
import { isEmail, normEmail, subjectRe } from "./text";
import type { MailAttachmentRef, MailMessage, MailThread } from "./types";

// What people and agents do with email: send an approved draft, reply in a
// conversation, have an agent email someone (sent or held for approval).

/**
 * Cold: a first email to someone who hasn't written to us and isn't a
 * client. Those carry the postal address and an unsubscribe link.
 */
export async function isCold(email: string, leadId?: string): Promise<boolean> {
  const e = normEmail(email);
  const contact = await getContact(e);
  if (contact?.replies || contact?.lastReplyAt) return false;
  const db = await readDb();
  const lead = leadId ? db.leads.find((l) => l.id === leadId) : db.leads.find((l) => l.email && normEmail(l.email) === e);
  if (lead && ["replied", "meeting", "proposal", "won"].includes(lead.stage)) return false;
  if (db.orders.some((o) => !o.test && o.email && normEmail(o.email) === e && o.status !== "pending")) return false;
  return true;
}

/** The message in a conversation to answer: their latest, or the latest. */
function answerTo(t: MailThread) {
  return [...t.messages].reverse().find((m) => m.direction === "in") ?? t.messages[t.messages.length - 1];
}

/** Whether to add the footer to an email: cold, the setting on, and the words don't have one. */
export async function wantsFooter(to: string, body: string, leadId: string | undefined, reply: boolean): Promise<boolean> {
  if (reply) return false;
  const [{ settings }, profile] = await Promise.all([mailState(), getProfile()]);
  if (!settings.footerOnCold || hasOwnFooter(body, profile.mailingAddress)) return false;
  return isCold(to, leadId);
}

/**
 * Send an email draft from the Inbox through Gmail (now, or at `sendAt`).
 * A follow-up moves its sequence on; a reply goes into its conversation.
 */
export async function sendDraft(
  id: string,
  edits: { to?: string; subject?: string; body?: string; sendAt?: string },
  actor: string,
  opts: { base?: string; queue?: boolean } = {}
): Promise<{ draft: Draft; message: MailMessage }> {
  const draft = (await listDrafts()).find((d) => d.id === id);
  if (!draft) throw new MailError("Draft not found", "not_found");
  if (draft.status === "sent") throw new MailError("Already sent", "state");
  if (draft.channel !== "email") throw new MailError("Only emails are sent from Rainmaker; send texts and calls yourself", "invalid");
  const to = (edits.to ?? draft.to ?? "").trim();
  const subject = (edits.subject ?? draft.subject ?? "").trim();
  const body = (edits.body ?? draft.body).trim();
  if (!isEmail(normEmail(to))) throw new MailError("Add a valid email address first", "invalid");
  if (!subject) throw new MailError("Add a subject line first", "invalid");

  const enrollment = draft.enrollmentId ? await getEnrollment(draft.enrollmentId) : undefined;
  const thread = draft.threadId ? await getThread(draft.threadId) : undefined;
  // A reply answers their latest message; a follow-up goes under our last email in that conversation.
  let threadId: string | undefined;
  let replyToGmailId: string | undefined;
  if (thread) {
    threadId = thread.id;
    replyToGmailId = answerTo(thread)?.gmailId;
  } else if (draft.threadId) {
    const [ours] = await listRecs<MailMessage>(K.msg, { match: { threadId: draft.threadId, status: "sent" }, limit: 1 });
    threadId = draft.threadId;
    replyToGmailId = ours?.gmailId ?? enrollment?.lastGmailId;
  }
  let message: MailMessage;
  try {
    message = await queueOrSend(
      {
        to,
        subject,
        text: body,
        kind: enrollment ? "sequence" : thread ? "reply" : "outreach",
        createdBy: actor,
        leadId: draft.leadId,
        draftId: draft.id,
        sequenceId: enrollment?.sequenceId,
        enrollmentId: enrollment?.id,
        step: enrollment?.step,
        threadId,
        replyToGmailId,
        footer: enrollment ? true : await wantsFooter(to, body, draft.leadId, Boolean(thread)),
        sendAt: edits.sendAt,
        idempotencyKey: `draft:${draft.id}`,
      },
      opts
    );
  } catch (err) {
    await updateDraft(id, { to, subject, body, error: err instanceof Error ? err.message : String(err) }).catch(() => undefined);
    throw err;
  }
  if (message.status === "failed") {
    await updateDraft(id, { to, subject, body, error: message.error });
    throw new MailError(message.error ?? "Not sent", "failed");
  }
  const next = await updateDraft(id, {
    to,
    subject,
    body,
    status: "sent",
    sentAt: message.sentAt ?? message.sendAt ?? new Date().toISOString(),
    sentVia: "gmail",
    mailId: message.id,
    error: undefined,
  });
  return { draft: next, message };
}

/** Answer someone in a conversation they started or replied to. */
export async function replyToThread(
  threadId: string,
  input: { text: string; sendAt?: string; attachments?: MailAttachmentRef[]; cc?: string[] },
  actor: string,
  base?: string
): Promise<MailMessage> {
  const t = await getThread(threadId);
  if (!t) throw new MailError("Conversation not found", "not_found");
  const text = input.text.trim();
  if (!text) throw new MailError("Write a reply first", "invalid");
  return queueOrSend(
    {
      to: { email: t.email, name: t.name },
      cc: input.cc,
      subject: subjectRe(t.subject),
      text,
      kind: "reply",
      createdBy: actor,
      leadId: t.leadId,
      threadId: t.id,
      replyToGmailId: answerTo(t)?.gmailId,
      attachments: input.attachments,
      sendAt: input.sendAt,
    },
    { base }
  );
}

/** Mark a conversation answered (or not), without replying. */
export async function markThread(threadId: string, status: "new" | "handled"): Promise<MailThread> {
  const t = await patchThread(threadId, (x) => {
    x.status = status;
    x.updatedAt = new Date().toISOString();
  });
  if (!t) throw new MailError("Conversation not found", "not_found");
  return t;
}

/** Cancel a scheduled email. One sent from an Inbox draft goes back to the Inbox. */
export async function cancelEmail(id: string): Promise<MailMessage> {
  const m = await cancelScheduled(id);
  if (m.draftId) {
    await update((db) => {
      const d = db.drafts.find((x) => x.id === m.draftId);
      if (d && d.mailId === m.id) {
        d.status = "pending";
        d.sentAt = undefined;
        d.sentVia = undefined;
      }
    });
  }
  return m;
}

export interface AgentEmailInput {
  to: string;
  subject: string;
  body: string;
  leadId?: string;
  /** Reply in this conversation. */
  threadId?: string;
  sendAt?: string;
  /** For the copilot: the owner said yes to sending this one. */
  confirmed?: boolean;
}

export type AgentEmailResult =
  | { status: "sent" | "scheduled"; message: MailMessage }
  | { status: "held"; draft: Draft; reason: string }
  | { status: "needs_yes"; preview: { to: string; subject: string; body: string } };

/**
 * An agent, Autopilot or the copilot emails someone. Agents send on their
 * own only when the owner allowed it (Email → Settings), within their daily
 * limit, and when the email passes the safety checks; otherwise it waits in
 * the Inbox with the reason. The copilot sends only after the owner's yes.
 */
export async function agentEmail(input: AgentEmailInput, actor: string, base?: string): Promise<AgentEmailResult> {
  const to = normEmail(input.to);
  const subject = input.subject.replace(/[\r\n]+/g, " ").trim();
  const body = input.body.trim();
  if (!isEmail(to)) throw new MailError(`"${input.to}" isn't an email address`, "invalid");
  if (!subject || !body) throw new MailError("An email needs a subject and words", "invalid");
  const state = await mailState();
  if (!state.account) throw new MailError("Gmail isn't connected yet. Email → Connect Gmail.", "not_connected");
  const thread = input.threadId ? await getThread(input.threadId) : undefined;
  if (input.threadId && !thread) throw new MailError("That conversation wasn't found", "not_found");
  const db = await readDb();
  const lead = input.leadId ? db.leads.find((l) => l.id === input.leadId) : db.leads.find((l) => l.email && normEmail(l.email) === to);

  const send = async () => {
    const footer = await wantsFooter(to, body, lead?.id, Boolean(thread));
    const m = await queueOrSend(
      {
        to: thread ? { email: thread.email, name: thread.name } : { email: to, name: lead?.contactName },
        subject: thread ? subjectRe(thread.subject) : subject,
        text: body,
        kind: thread ? "reply" : "outreach",
        createdBy: actor,
        leadId: lead?.id ?? thread?.leadId,
        threadId: thread?.id,
        replyToGmailId: thread ? answerTo(thread)?.gmailId : undefined,
        footer,
        sendAt: input.sendAt,
      },
      { base, queue: actor.startsWith("agent:") || actor === "autopilot" }
    );
    if (m.status === "failed") throw new MailError(m.error ?? "Not sent", "failed");
    return { status: m.status === "scheduled" ? ("scheduled" as const) : ("sent" as const), message: m };
  };

  if (actor === "copilot" || actor === "user") {
    if (!input.confirmed) return { status: "needs_yes", preview: { to, subject, body } };
    return send();
  }

  // Agents and Autopilot.
  const profile = db.profile;
  const used = await sentLastDay();
  const cold = !thread && (await isCold(to, lead?.id));
  const footer = cold && state.settings.footerOnCold && !hasOwnFooter(body, profile.mailingAddress);
  let gate = agentMaySend(state.settings, used.agents);
  if (gate.ok) gate = outreachCheck({ to, subject, body, cold: cold && !footer }, profile);
  if (gate.ok && footer && !profile.mailingAddress.trim()) gate = { ok: false, reason: "Add your postal address in Settings (first emails carry it at the bottom)" };
  if (gate.ok) return send();

  const draft = await createDraft({
    channel: "email",
    leadId: lead?.id ?? thread?.leadId,
    leadName: lead?.name ?? thread?.name,
    to,
    subject: thread ? subjectRe(thread.subject) : subject,
    body,
    rationale: `Waiting for your OK: ${gate.reason}`,
    createdBy: actor,
    threadId: thread?.id,
  });
  return { status: "held", draft, reason: gate.reason ?? "Waiting for your approval" };
}
