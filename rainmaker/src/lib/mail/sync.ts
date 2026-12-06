import "server-only";
import { getRec, listRecs, putRec } from "@/lib/records";
import { pushActivity } from "@/lib/repo";
import { readBrief } from "@/lib/store";
import { getMessage as gmailGet, getProfile, labelMessage, listHistory, listMessages, MailError, type GmailMessage } from "./google";
import { getContact, getThread, getTick, K, logEvent, patchMessage, patchThread, patchTick, saveThread, stopEnrollments, suppress, updateMail, upsertContact } from "./store";
import { bodyText, classifyReply, headerOf, isAutoReply, MOOD_LABEL, normEmail, parseAddresses, parseBounce, stripQuoted } from "./text";
import type { MailMessage, MailThread, ThreadMessage } from "./types";

// Reading Gmail: replies to emails Rainmaker sent become conversations (and
// stop follow-ups, move the lead to Replied, and honour "please stop"), and
// bounce notices put the address on the do-not-email list. Only messages in
// conversations Rainmaker started, or from people it emailed, are read.

export interface SyncResult {
  checked: number;
  replies: number;
  bounces: number;
  /** Stopped early to stay within time; the next check carries on. */
  more?: boolean;
}

const SKIP_LABELS = ["DRAFT", "SPAM", "TRASH", "CHAT", "CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_FORUMS"];
const META = ["From", "To", "Subject", "Message-ID", "Auto-Submitted", "Precedence", "X-Autoreply", "X-Autorespond", "X-Failed-Recipients"];
const SEEN_ID = "recent";
const SEEN_KEEP = 3000;

interface Seen {
  ids: string[];
}

type Ref = { id: string; threadId: string; labelIds?: string[] };

/** Rainmaker's own emails in a conversation, newest first. */
function ourMessagesIn(threadId: string): Promise<MailMessage[]> {
  return listRecs<MailMessage>(K.msg, { match: { threadId }, limit: 20 });
}

/** Rainmaker's latest email to an address. */
async function lastSentTo(email: string): Promise<MailMessage | undefined> {
  const [m] = await listRecs<MailMessage>(K.msg, { match: { toEmail: normEmail(email), status: "sent" }, limit: 1 });
  return m;
}

/** Check Gmail for what came in since the last check. */
export async function syncInbox(opts: { deadline?: number; maxMessages?: number } = {}): Promise<SyncResult> {
  const out: SyncResult = { checked: 0, replies: 0, bounces: 0 };
  const state = (await readBrief()).mail;
  const acc = state.account;
  if (!acc || acc.error) return out;
  const deadline = opts.deadline ?? Date.now() + 20_000;
  const own = [acc.email, ...(acc.aliases ?? []).map((a) => a.email)].map(normEmail);

  // Carry on from where the last check stopped; the first check starts where Gmail was when the address was connected.
  const tick = await getTick();
  const from = tick?.historyId && tick.forEmail === acc.email ? tick.historyId : acc.historyId;

  let refs: Ref[] = [];
  let newHistoryId: string | undefined;
  if (!from) {
    newHistoryId = (await getProfile()).historyId;
  } else {
    try {
      let pageToken: string | undefined;
      for (let i = 0; i < 5; i++) {
        const page = await listHistory(from, pageToken);
        for (const h of page.history ?? []) for (const a of h.messagesAdded ?? []) refs.push(a.message);
        newHistoryId = page.historyId ?? newHistoryId;
        pageToken = page.nextPageToken;
        if (!pageToken) break;
      }
    } catch (err) {
      if (!(err instanceof MailError && err.code === "not_found")) throw err;
      // Gmail keeps about a week of history: look at the last week instead.
      newHistoryId = (await getProfile()).historyId;
      refs = (await listMessages("newer_than:7d -in:chats -in:spam -in:trash", 300)).messages ?? [];
    }
  }

  // Nothing came in or went out since the last check, which is most of them: note how far it got, and that's all.
  if (!refs.length) {
    await noteSync(acc.email, newHistoryId);
    return out;
  }

  const seenRec = (await getRec<Seen>(K.seen, SEEN_ID)) ?? { ids: [] };
  const seen = new Set(seenRec.ids);
  const todo = [...new Map(refs.map((r) => [r.id, r])).values()].filter((r) => !seen.has(r.id) && !r.labelIds?.some((l) => SKIP_LABELS.includes(l)));
  const done: string[] = refs.filter((r) => !todo.includes(r)).map((r) => r.id);
  const max = opts.maxMessages ?? 150;

  for (const ref of todo) {
    if (Date.now() > deadline || out.checked >= max) {
      out.more = true;
      break;
    }
    out.checked++;
    try {
      await handle(ref, own, acc.labelId, state.settings.label, out);
      done.push(ref.id);
    } catch (err) {
      // A message that can't be read is skipped; Gmail being unreachable stops the check.
      if (err instanceof MailError && (err.code === "not_found" || err.code === "invalid")) done.push(ref.id);
      else {
        out.more = true;
        break;
      }
    }
  }

  const doneSet = new Set(done);
  const ids = [...seenRec.ids.filter((id) => !doneSet.has(id)), ...doneSet].slice(-SEEN_KEEP);
  await putRec<Seen>(K.seen, SEEN_ID, { ids });
  await noteSync(acc.email, out.more ? undefined : newHistoryId);
  return out;
}

/** Note that Gmail was checked and, when everything new was dealt with, where the next check carries on from. */
async function noteSync(email: string, historyId: string | undefined) {
  await patchTick((t) => {
    if (historyId) {
      t.historyId = historyId;
      t.forEmail = email;
    }
    t.lastSyncAt = new Date().toISOString();
  });
}

async function handle(ref: Ref, own: string[], labelId: string | undefined, label: boolean, out: SyncResult) {
  const outgoing = ref.labelIds?.includes("SENT") ?? false;
  const thread = await getThread(ref.threadId);

  if (outgoing) {
    // The owner answered from Gmail itself: show it in the conversation.
    if (!thread || thread.messages.some((m) => m.gmailId === ref.id)) return;
    const gm = await gmailGet(ref.id, "full");
    if (gm.labelIds?.includes("DRAFT")) return;
    await addToThread(thread.id, toThreadMessage(gm, "out"), "us");
    return;
  }

  const ours = thread ? [] : await ourMessagesIn(ref.threadId);
  let gm: GmailMessage | undefined;
  if (!thread && !ours.length) {
    // Not a conversation Rainmaker started: only a bounce notice, or someone it emailed, matters.
    gm = await gmailGet(ref.id, "metadata", META);
    const from = parseAddresses(headerOf(gm.payload, "From"))[0];
    const subject = headerOf(gm.payload, "Subject") ?? "";
    const daemon = /mailer-daemon|postmaster/i.test(from?.email ?? "") || /delivery status notification|undeliverable|undelivered|returned mail|failure notice/i.test(subject);
    if (!daemon) {
      if (!from || own.includes(from.email)) return;
      const contact = await getContact(from.email);
      if (!contact?.sent) return;
    }
    gm = await gmailGet(ref.id, "full");
  } else {
    gm = await gmailGet(ref.id, "full");
  }

  const p = gm.payload;
  const fromHeader = headerOf(p, "From") ?? "";
  const from = parseAddresses(fromHeader)[0];
  const subject = headerOf(p, "Subject") ?? "";
  const text = bodyText(p);
  const at = gm.internalDate ? new Date(Number(gm.internalDate)).toISOString() : new Date().toISOString();

  // A bounce notice?
  const bounce = parseBounce({ from: fromHeader, subject, text, failedRecipients: headerOf(p, "X-Failed-Recipients"), own });
  if (bounce) {
    const candidates = thread ? await ourMessagesIn(ref.threadId) : ours;
    for (const r of bounce.recipients) {
      const sent = candidates.find((m) => m.toEmail === r || m.to.some((a) => a.email === r)) ?? (await lastSentTo(r));
      if (!sent) continue; // Not an address Rainmaker emailed.
      out.bounces++;
      await patchMessage(sent.id, (m) => {
        if (bounce.hard) m.bouncedAt ??= at;
        m.bounceReason = bounce.reason;
      });
      await logEvent({ type: "bounced", messageId: sent.id, email: r, leadId: sent.leadId, detail: `${bounce.hard ? "" : "Temporary: "}${bounce.reason}`, broadcastId: sent.broadcastId, sequenceId: sent.sequenceId });
      if (bounce.hard) {
        await suppress(r, "bounced", bounce.reason, sent.id);
        await stopEnrollments(r, "Their address bounced");
        await updateMail((_mail, db) => {
          const lead = sent.leadId ? db.leads.find((l) => l.id === sent.leadId) : undefined;
          pushActivity(db, { kind: "system", text: `Email to ${lead?.name ?? r} bounced: ${bounce.reason}`, leadId: lead?.id });
        });
      }
    }
    if (labelId && label) await labelMessage(ref.id, [labelId]).catch(() => undefined);
    return;
  }

  if (!from || own.includes(from.email)) return;

  // A reply.
  const auto = isAutoReply({
    subject,
    autoSubmitted: headerOf(p, "Auto-Submitted"),
    precedence: headerOf(p, "Precedence"),
    autoReplyHeader: Boolean(headerOf(p, "X-Autoreply") || headerOf(p, "X-Autorespond")),
  });
  const words = stripQuoted(text).slice(0, 8000);
  const mood = classifyReply({ subject, text: words, auto });
  const answered = thread ? (await ourMessagesIn(ref.threadId))[0] : ours[0] ?? (await lastSentTo(from.email));
  const contact = await getContact(from.email);
  const leadId = thread?.leadId ?? answered?.leadId ?? contact?.leadId;
  const tm = toThreadMessage(gm, "in");

  if (thread) {
    await addToThread(thread.id, tm, "them", auto ? undefined : mood);
  } else {
    const t: MailThread = {
      id: ref.threadId,
      subject: (answered?.subject ?? subject).replace(/^(re|fwd?)\s*:\s*/i, "").slice(0, 250),
      email: from.email,
      name: from.name,
      leadId,
      lastAt: at,
      lastFrom: "them",
      status: auto ? "handled" : "new",
      mood,
      messages: [tm],
      updatedAt: new Date().toISOString(),
    };
    await saveThread(t);
  }
  if (labelId && label) await labelMessage(ref.id, [labelId]).catch(() => undefined);
  if (auto) return;

  out.replies++;
  if (answered) {
    await patchMessage(answered.id, (m) => {
      if (m.repliedAt) return false;
      m.repliedAt = at;
    });
  }
  const firstLine = words.split("\n").find((l) => l.trim())?.trim().slice(0, 140) ?? "";
  await logEvent({ type: "replied", messageId: answered?.id, email: from.email, leadId, detail: firstLine, broadcastId: answered?.broadcastId, sequenceId: answered?.sequenceId });
  await upsertContact({ email: from.email, name: from.name, leadId, source: contact?.source ?? "reply" }, (c) => {
    c.replies += 1;
    c.lastReplyAt = at;
  });
  await stopEnrollments(from.email, "They replied");
  if (mood === "unsubscribe") {
    await suppress(from.email, "asked", firstLine, answered?.id);
    await logEvent({ type: "unsubscribed", messageId: answered?.id, email: from.email, leadId, detail: "Asked in a reply" });
    await patchThread(ref.threadId, (t) => {
      t.status = "handled";
    });
  }
  await updateMail((_mail, db) => {
    const lead = leadId ? db.leads.find((l) => l.id === leadId) : db.leads.find((l) => l.email && normEmail(l.email) === from.email);
    if (!lead) return;
    // "Please stop" closes the lead; anything else is a reply for the owner to read.
    if (lead.stage === "new" || lead.stage === "contacted") lead.stage = mood === "unsubscribe" ? "lost" : "replied";
    lead.updatedAt = new Date().toISOString();
    pushActivity(db, { kind: "lead", text: `${lead.name} replied (${MOOD_LABEL[mood].toLowerCase()}): “${firstLine}”`, leadId: lead.id });
  });
}

function toThreadMessage(gm: GmailMessage, direction: "in" | "out"): ThreadMessage {
  const p = gm.payload;
  const from = parseAddresses(headerOf(p, "From"))[0] ?? { email: "" };
  return {
    gmailId: gm.id,
    at: gm.internalDate ? new Date(Number(gm.internalDate)).toISOString() : new Date().toISOString(),
    from,
    to: parseAddresses(headerOf(p, "To")).map((a) => a.email),
    subject: headerOf(p, "Subject") ?? "",
    text: stripQuoted(bodyText(p)).slice(0, 8000),
    direction,
    messageIdHeader: headerOf(p, "Message-ID"),
  };
}

async function addToThread(id: string, m: ThreadMessage, who: "us" | "them", mood?: MailThread["mood"]) {
  await patchThread(id, (t) => {
    if (t.messages.some((x) => x.gmailId === m.gmailId)) return false;
    t.messages.push(m);
    t.messages.sort((a, b) => a.at.localeCompare(b.at));
    if (t.messages.length > 60) t.messages = t.messages.slice(-60);
    if (m.at >= t.lastAt) {
      t.lastAt = m.at;
      t.lastFrom = who;
      t.status = who === "us" ? "handled" : mood ? "new" : t.status;
    }
    if (mood) t.mood = mood;
    t.updatedAt = new Date().toISOString();
  });
}
