import "server-only";
import { listRecs } from "@/lib/records";
import { addActivity, createDraft, getLead, listLeads, updateLead } from "@/lib/repo";
import { assertNamed } from "@/lib/http";
import { siteUrlStatic } from "@/lib/site";
import { agentEmail, cancelEmail, markThread, type AgentEmailInput, type AgentEmailResult } from "@/lib/mail/actions";
import { broadcastAudience, pace, saveBroadcast, startBroadcast, testBroadcast } from "@/lib/mail/broadcasts";
import { addContacts, listContacts } from "@/lib/mail/contacts";
import { MailError } from "@/lib/mail/google";
import { mailOverview } from "@/lib/mail/overview";
import { messageOutcome } from "@/lib/mail/plan";
import { enroll, saveSequence, type EnrollPerson } from "@/lib/mail/sequences";
import { getMessage, getThread, K, mailState, stopEnrollments, suppress } from "@/lib/mail/store";
import { saveTemplate } from "@/lib/mail/templates";
import { isEmail, MOOD_LABEL, normEmail, subjectRe, TEMPLATE_VARS } from "@/lib/mail/text";
import { mailTick } from "@/lib/mail/tick";
import type { MailMessage, MailStatus, MailThread } from "@/lib/mail/types";
import { findContactEmail } from "@/lib/prospecting/find-email";
import type { ToolContext, ToolDef } from "./tools";

// Email for the agents and the copilot: send, reply, follow-up sequences,
// newsletters, contacts and numbers, all through the owner's Gmail.
// Agents' emails go out on their own only when the owner allows it
// (Email → Settings); otherwise they wait in the Inbox. The copilot sends
// only after the owner says yes.

export type MailToolName =
  | "send_email"
  | "reply_email"
  | "check_replies"
  | "read_email_thread"
  | "mark_reply_handled"
  | "email_report"
  | "list_emails"
  | "cancel_email"
  | "list_email_templates"
  | "save_email_template"
  | "create_email_sequence"
  | "enroll_in_sequence"
  | "stop_emailing"
  | "create_newsletter"
  | "send_newsletter"
  | "add_email_contacts"
  | "find_contact_email";

const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
const int = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : dflt;
};
const strList = (v: unknown, max: number) => (Array.isArray(v) ? v.map((x) => str(x, 320)).filter((x): x is string => Boolean(x)).slice(0, max) : []);
const by = (ctx: ToolContext) => (ctx.agentId === "copilot" ? "copilot" : `agent:${ctx.agentId}`);
const isCopilot = (ctx: ToolContext) => ctx.agentId === "copilot";
const base = () => siteUrlStatic();
const when = (iso: string | undefined) => (iso ? new Date(iso).toISOString() : null);

const ASK_FIRST =
  "Not done yet. Tell the user what will happen in one sentence and ask \"Should I go ahead?\". Call again with confirmed true only after they say yes.";

/** What an email tool hands back, for each way it can end. */
function emailOutcome(r: AgentEmailResult, ctx: ToolContext): { result: unknown; summary: string } {
  if (r.status === "held")
    return {
      result: { status: "waiting_for_approval", draft_id: r.draft.id, reason: r.reason, note: "It's in the Inbox for the owner to read and send." },
      summary: `Waiting in the Inbox: ${r.reason}`,
    };
  if (r.status === "needs_yes")
    return {
      result: {
        status: "not_sent_yet",
        preview: r.preview,
        note: isCopilot(ctx)
          ? "Read the user who it's to, the subject and a one-line gist, ask \"Should I send it?\", then call again with confirmed true after a yes."
          : "Needs the owner's yes.",
      },
      summary: "Waiting for a yes",
    };
  if (r.status === "scheduled")
    return { result: { status: "scheduled", message_id: r.message.id, to: r.message.toEmail, send_at: r.message.sendAt }, summary: `Scheduled for ${r.message.toEmail}` };
  return { result: { status: "sent", message_id: r.message.id, to: r.message.toEmail, subject: r.message.subject }, summary: `Emailed ${r.message.toEmail}` };
}

/** Send through Gmail; with Gmail not connected, an agent's email waits in the Inbox instead. */
async function emailOrDraft(input: AgentEmailInput, ctx: ToolContext, leadName?: string): Promise<{ result: unknown; summary: string }> {
  try {
    return emailOutcome(await agentEmail(input, by(ctx), base()), ctx);
  } catch (err) {
    if (!(err instanceof MailError) || err.code !== "not_connected" || isCopilot(ctx)) throw err;
    const d = await createDraft({
      channel: "email",
      leadId: input.leadId,
      leadName,
      to: input.to,
      subject: input.subject,
      body: input.body,
      rationale: "Gmail isn't connected, so this waits in the Inbox: Open in my email sends it from your email app.",
      createdBy: by(ctx),
      threadId: input.threadId,
    });
    return {
      result: { status: "waiting_for_approval", draft_id: d.id, reason: "Gmail isn't connected yet (Email → Connect Gmail)" },
      summary: "Gmail not connected: saved to the Inbox",
    };
  }
}

function threadLine(t: MailThread) {
  const theirs = [...t.messages].reverse().find((m) => m.direction === "in");
  return {
    thread_id: t.id,
    from: t.name ? `${t.name} <${t.email}>` : t.email,
    lead_id: t.leadId ?? null,
    subject: t.subject,
    what_they_said: (theirs?.text ?? "").replace(/\s+/g, " ").slice(0, 400),
    mood: t.mood ? MOOD_LABEL[t.mood] : null,
    last_at: t.lastAt,
    last_from: t.lastFrom,
    status: t.status === "new" ? "needs an answer" : "handled",
  };
}

function messageLine(m: MailMessage) {
  return {
    message_id: m.id,
    to: m.toEmail,
    subject: m.subject,
    kind: m.kind,
    status: m.status,
    by: m.createdBy,
    lead_id: m.leadId ?? null,
    sent_at: when(m.sentAt),
    send_at: m.status === "scheduled" ? when(m.sendAt) : null,
    opens: m.opens,
    clicks: m.clicks,
    replied: Boolean(m.repliedAt),
    bounced: Boolean(m.bouncedAt),
    outcome: messageOutcome(m),
    error: m.error ?? null,
  };
}

const confirmedProp = { type: "boolean", description: "Copilot only: true once the user said yes to this exact action. Agents leave it out." };
const sendAtProp = { type: "string", description: "Optional: when to send, as a date and time with the time zone, e.g. 2026-03-02T09:00:00-05:00. Leave out to send now." };

export const MAIL_TOOLS: Record<MailToolName, ToolDef> = {
  send_email: {
    name: "send_email",
    description:
      "Email someone from the owner's Gmail: a first email to a lead, or any one-to-one email. Plain text, 60-150 words, signed with the owner's name. A first email to someone who never wrote back gets the owner's postal address and an unsubscribe link added at the bottom by itself. Agents: it goes out by itself only when the owner allows agents to send (and within their daily limit); otherwise it waits in the Inbox for approval, and the result says which. Copilot: returns a preview first; send with confirmed true after the user's yes.",
    input_schema: {
      type: "object",
      properties: {
        to: { type: "string", description: "Their email address. Leave out with lead_id to use the lead's address." },
        lead_id: { type: "string", description: "The lead it's for, when they're in the pipeline" },
        subject: { type: "string", description: "Under 60 characters, no clickbait" },
        body: { type: "string", description: "The email, plain text. No [placeholders]." },
        send_at: sendAtProp,
        confirmed: confirmedProp,
      },
      required: ["subject", "body"],
    },
    describe: (i) => `Emailing ${str(i.to, 80) ?? "a lead"}`,
    run: async (input, ctx) => {
      const lead = str(input.lead_id, 80) ? await getLead(String(input.lead_id)) : undefined;
      if (input.lead_id && !lead) return { result: { error: "Lead not found. Use list_leads to get its lead_id." }, summary: "Lead not found" };
      const to = str(input.to, 320) || lead?.email;
      if (!to) return { result: { error: "No email address for them yet. Call find_contact_email with their lead_id first." }, summary: "No email address" };
      const subject = str(input.subject, 200);
      const body = str(input.body, 8000);
      if (!subject || !body) return { result: { error: "subject and body are required" }, summary: "Missing words" };
      return emailOrDraft({ to, subject, body, leadId: lead?.id, sendAt: str(input.send_at, 60), confirmed: input.confirmed === true }, ctx, lead?.name);
    },
  },

  reply_email: {
    name: "reply_email",
    description:
      "Answer someone who wrote back, in the same email conversation (it goes under their message in Gmail). Use thread_id from check_replies. Answer what they asked, be brief and human, propose a clear next step (a call time, the price, the link). Agents: goes out by itself only when the owner allows agents to send; otherwise it waits in the Inbox. Copilot: preview first, then confirmed true after a yes.",
    input_schema: {
      type: "object",
      properties: {
        thread_id: { type: "string", description: "From check_replies" },
        body: { type: "string", description: "The reply, plain text" },
        send_at: sendAtProp,
        confirmed: confirmedProp,
      },
      required: ["thread_id", "body"],
    },
    describe: () => "Answering a reply",
    run: async (input, ctx) => {
      const t = await getThread(str(input.thread_id, 120) ?? "");
      if (!t) return { result: { error: "Conversation not found. Use check_replies for thread ids." }, summary: "Not found" };
      const body = str(input.body, 8000);
      if (!body) return { result: { error: "body is required" }, summary: "No words" };
      return emailOrDraft({ to: t.email, subject: subjectRe(t.subject), body, threadId: t.id, leadId: t.leadId, sendAt: str(input.send_at, 60), confirmed: input.confirmed === true }, ctx, t.name);
    },
  },

  check_replies: {
    name: "check_replies",
    description:
      "Check Gmail for new replies (and bounces) to the owner's emails, then list the conversations that need an answer, newest first: who, what they said, and how they sound (interested, a question, not interested, asked to stop, away). Follow-ups to anyone who replied stop by themselves.",
    input_schema: {
      type: "object",
      properties: {
        include_handled: { type: "boolean", description: "Also list conversations already answered" },
        limit: { type: "integer", description: "At most this many (default 15)" },
      },
    },
    describe: () => "Checking for replies",
    run: async (input) => {
      const state = await mailState();
      if (!state.account) return { result: { error: "Gmail isn't connected yet, so replies can't be read. The owner connects it in Email." }, summary: "Gmail not connected" };
      const tick = await mailTick({ base: base(), force: true, budgetMs: 20_000 }).catch(() => undefined);
      const threads = await listRecs<MailThread>(K.thread, { match: input.include_handled ? undefined : { status: "new" }, limit: int(input.limit, 1, 50, 15) });
      return {
        result: {
          checked_gmail: Boolean(tick?.ran),
          new_replies_just_now: tick?.inbox?.replies ?? 0,
          bounces_just_now: tick?.inbox?.bounces ?? 0,
          conversations: threads.map(threadLine),
        },
        summary: `${threads.length} conversation${threads.length === 1 ? "" : "s"}${input.include_handled ? "" : " waiting"}`,
      };
    },
  },

  read_email_thread: {
    name: "read_email_thread",
    description: "Read a whole email conversation: every message, theirs and the owner's, oldest first, plus the lead it belongs to.",
    input_schema: { type: "object", properties: { thread_id: { type: "string" } }, required: ["thread_id"] },
    describe: () => "Reading a conversation",
    run: async (input) => {
      const t = await getThread(str(input.thread_id, 120) ?? "");
      if (!t) return { result: { error: "Conversation not found" }, summary: "Not found" };
      const lead = t.leadId ? await getLead(t.leadId) : undefined;
      return {
        result: {
          ...threadLine(t),
          lead: lead ? { lead_id: lead.id, name: lead.name, stage: lead.stage, next_step: lead.nextStep ?? null } : null,
          messages: t.messages.map((m) => ({ from: m.direction === "in" ? "them" : "us", at: m.at, subject: m.subject, text: m.text.slice(0, 3000) })),
        },
        summary: `${t.messages.length} messages`,
      };
    },
  },

  mark_reply_handled: {
    name: "mark_reply_handled",
    description: "Mark a conversation as dealt with without replying (an out-of-office, a thank-you, or one the owner answered by phone). handled false puts it back as needing an answer.",
    input_schema: { type: "object", properties: { thread_id: { type: "string" }, handled: { type: "boolean", description: "Default true" } }, required: ["thread_id"] },
    describe: () => "Marking a conversation",
    run: async (input) => {
      const t = await markThread(str(input.thread_id, 120) ?? "", input.handled === false ? "new" : "handled");
      return { result: { ok: true, thread_id: t.id, status: t.status }, summary: t.status === "handled" ? "Marked handled" : "Marked as needing an answer" };
    },
  },

  email_report: {
    name: "email_report",
    description:
      "How email is going: whether Gmail is connected, whether agents may send on their own, today's sending against the daily limits, the last 30 days (sent, opened, clicked, replied, bounced, unsubscribed, with rates), emails scheduled, replies waiting, contacts and lists, follow-up sequences with how many people are in each, newsletters and templates.",
    input_schema: { type: "object", properties: {} },
    describe: () => "Reading the email numbers",
    run: async () => {
      const o = await mailOverview(base() ?? "http://localhost");
      return {
        result: {
          gmail: o.account ? (o.account.error ? `needs reconnecting: ${o.account.error}` : o.account.email) : o.configured ? "not connected yet" : "not set up yet (Setup → Send email from your Gmail)",
          agents_may_send_on_their_own: o.settings.agentsCanSend,
          today: { sent: o.limits.sentToday, daily_limit: o.limits.daily, by_agents: o.limits.agentsToday, agents_daily_limit: o.settings.agentDailyCap },
          last_30_days: o.stats,
          scheduled: o.counts.scheduled,
          replies_waiting: o.counts.repliesNew,
          contacts: o.counts.contacts,
          do_not_email: o.counts.doNotEmail,
          lists: o.lists,
          sequences: o.sequences.map((s) => ({
            sequence_id: s.id,
            name: s.name,
            emails: s.steps.length,
            sends: s.mode === "auto" ? "by itself" : "each waits for approval",
            paused: Boolean(s.paused),
            people: s.people,
          })),
          newsletters: o.broadcasts.slice(0, 10).map((b) => ({ newsletter_id: b.id, name: b.name, status: b.status, list: b.list, sent: b.sent ?? 0, total: b.total ?? null })),
          templates: o.templates.map((t) => ({ template_id: t.id, name: t.name })),
          last_check: o.lastCheckAt ?? null,
          problem: o.lastError ?? null,
        },
        summary: o.account ? `${o.limits.sentToday} sent today, ${o.counts.repliesNew} replies waiting` : "Gmail not connected",
      };
    },
  },

  list_emails: {
    name: "list_emails",
    description: "List emails sent or scheduled from Rainmaker, newest first, with opens, clicks, replies and bounces. Filter by status, lead or address.",
    input_schema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["scheduled", "sent", "failed", "canceled"] },
        lead_id: { type: "string" },
        to: { type: "string", description: "An email address" },
        limit: { type: "integer", description: "Default 20, at most 50" },
      },
    },
    describe: () => "Reading sent email",
    run: async (input) => {
      const match: Record<string, string> = {};
      const status = str(input.status, 20) as MailStatus | undefined;
      if (status && ["scheduled", "sent", "failed", "canceled"].includes(status)) match.status = status;
      if (str(input.lead_id, 80)) match.leadId = String(input.lead_id);
      if (str(input.to, 320)) match.toEmail = normEmail(String(input.to));
      const list = await listRecs<MailMessage>(K.msg, { match: Object.keys(match).length ? match : undefined, limit: int(input.limit, 1, 50, 20) });
      return { result: { emails: list.map(messageLine) }, summary: `${list.length} emails` };
    },
  },

  cancel_email: {
    name: "cancel_email",
    description:
      "Cancel a scheduled email before it goes out (message_id from list_emails). One sent from an Inbox draft goes back to the Inbox. Agents may cancel only emails an agent or Autopilot scheduled. Copilot: confirmed true after the user's yes.",
    input_schema: { type: "object", properties: { message_id: { type: "string" }, confirmed: confirmedProp }, required: ["message_id"] },
    describe: () => "Cancelling a scheduled email",
    run: async (input, ctx) => {
      const m = await getMessage(str(input.message_id, 80) ?? "");
      if (!m) return { result: { error: "Email not found" }, summary: "Not found" };
      if (isCopilot(ctx) && input.confirmed !== true) return { result: { status: "not_done", note: ASK_FIRST }, summary: "Waiting for a yes" };
      if (!isCopilot(ctx) && !(m.createdBy.startsWith("agent:") || m.createdBy === "autopilot"))
        return { result: { error: "Only the owner cancels emails they scheduled. Mention it in your report instead." }, summary: "Not an agent's email" };
      const c = await cancelEmail(m.id);
      return { result: { ok: true, message_id: c.id, status: c.status, back_in_inbox: Boolean(c.draftId) }, summary: `Cancelled the email to ${c.toEmail}` };
    },
  },

  list_email_templates: {
    name: "list_email_templates",
    description: "The owner's saved email templates (subject and words with {{blanks}}), and the blanks Rainmaker fills in for each person.",
    input_schema: { type: "object", properties: {} },
    describe: () => "Reading email templates",
    run: async () => {
      const { templates } = await mailState();
      return {
        result: { templates: templates.map((t) => ({ template_id: t.id, name: t.name, subject: t.subject, body: t.body.slice(0, 3000) })), blanks: TEMPLATE_VARS },
        summary: `${templates.length} templates`,
      };
    },
  },

  save_email_template: {
    name: "save_email_template",
    description:
      "Save an email template for the owner to reuse, or update one (with template_id). Use {{blanks}} for what changes per person: {{first_name|there}} (a fallback after the bar), {{business}}, {{city}}, {{website}}, {{owner_name}}, {{agency}}, {{calendar_link}}, and others from list_email_templates.",
    input_schema: {
      type: "object",
      properties: { template_id: { type: "string" }, name: { type: "string" }, subject: { type: "string" }, body: { type: "string" } },
      required: ["name", "subject", "body"],
    },
    describe: (i) => `Saving template ${str(i.name, 60) ?? ""}`,
    run: async (input, ctx) => {
      const t = await saveTemplate({ id: str(input.template_id, 80), name: str(input.name, 80), subject: str(input.subject, 200), body: str(input.body, 10_000) }, by(ctx));
      return { result: { ok: true, template_id: t.id, name: t.name }, summary: `Saved template "${t.name}"` };
    },
  },

  create_email_sequence: {
    name: "create_email_sequence",
    description:
      "Create a follow-up sequence: 2-5 short emails on a timer (days after the previous one), each personalised with {{blanks}}, that stop by themselves for anyone who replies, bounces or unsubscribes. Leave a later email's subject empty to send it as a reply in the same conversation. send_on_its_own true sends each email without approval (for an agent's sequence, only when the owner allows agents to send); otherwise each waits in the Inbox. Then add people with enroll_in_sequence.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "e.g. Dentists, after the first email" },
        steps: {
          type: "array",
          description: "The emails in order",
          items: {
            type: "object",
            description: "One email",
            properties: {
              days: { type: "integer", description: "Days to wait: after joining for the first email, after the previous email for the rest" },
              subject: { type: "string", description: "Empty for a reply in the same conversation" },
              body: { type: "string", description: "Plain text with {{blanks}}" },
            },
            required: ["days", "body"],
          },
        },
        send_on_its_own: { type: "boolean", description: "Default false: each email waits for approval" },
      },
      required: ["name", "steps"],
    },
    describe: (i) => `Creating the sequence ${str(i.name, 60) ?? ""}`,
    run: async (input, ctx) => {
      const steps = Array.isArray(input.steps) ? input.steps.map((s) => ({ ...(s as object), subject: str((s as Record<string, unknown>)?.subject, 200) ?? "" })) : [];
      const seq = await saveSequence({ name: str(input.name, 80), steps, mode: input.send_on_its_own === true ? "auto" : "approve" }, by(ctx));
      const { settings } = await mailState();
      const own = seq.mode === "auto" && (isCopilot(ctx) || settings.agentsCanSend);
      return {
        result: {
          ok: true,
          sequence_id: seq.id,
          emails: seq.steps.length,
          sends: own ? "by itself" : "each email waits in the Inbox for approval",
          next: "Add people with enroll_in_sequence.",
        },
        summary: `Created "${seq.name}" (${seq.steps.length} emails)`,
      };
    },
  },

  enroll_in_sequence: {
    name: "enroll_in_sequence",
    description:
      "Add people to a follow-up sequence (sequence_id from email_report): leads by lead_id, email addresses, or everyone on a contact list. People who asked not to be emailed, whose address bounced, or who are already in it are skipped. Copilot: confirmed true after the user's yes when the sequence sends by itself.",
    input_schema: {
      type: "object",
      properties: {
        sequence_id: { type: "string" },
        lead_ids: { type: "array", description: "Leads to add", items: { type: "string", description: "A lead_id" } },
        emails: { type: "array", description: "Email addresses to add", items: { type: "string", description: "An email address" } },
        list: { type: "string", description: "A contact list name: adds everyone on it" },
        start_at: { type: "string", description: "Optional: start later, a date and time" },
        confirmed: confirmedProp,
      },
      required: ["sequence_id"],
    },
    describe: () => "Adding people to a follow-up sequence",
    run: async (input, ctx) => {
      const id = str(input.sequence_id, 80) ?? "";
      const { sequences } = await mailState();
      const seq = sequences.find((s) => s.id === id);
      if (!seq) return { result: { error: "Sequence not found. email_report lists them." }, summary: "Not found" };
      const max = isCopilot(ctx) ? 1000 : 50;
      const people: EnrollPerson[] = [];
      const skipped: { who: string; reason: string }[] = [];
      const leadIds = strList(input.lead_ids, max);
      if (leadIds.length) {
        const leads = await listLeads();
        for (const lid of leadIds) {
          const l = leads.find((x) => x.id === lid);
          if (!l) skipped.push({ who: lid, reason: "Lead not found" });
          else if (!l.email) skipped.push({ who: l.name, reason: "No email address yet: find_contact_email" });
          else people.push({ email: l.email, name: l.contactName, leadId: l.id });
        }
      }
      for (const e of strList(input.emails, max)) people.push({ email: e });
      const list = str(input.list, 80);
      if (list) for (const c of (await listContacts({ list, limit: max })).contacts) people.push({ email: c.email, name: c.name, leadId: c.leadId });
      if (!people.length) return { result: { error: "Nobody to add: give lead_ids with email addresses, emails, or a list.", skipped }, summary: "Nobody to add" };
      if (people.length > max) return { result: { error: `That's ${people.length} people; agents add at most ${max} at a time.` }, summary: "Too many" };
      if (isCopilot(ctx) && seq.mode === "auto" && input.confirmed !== true)
        return { result: { status: "not_done", people: people.length, note: `This sequence sends by itself: ${people.length} people would start getting emails. ${ASK_FIRST}` }, summary: "Waiting for a yes" };
      const r = await enroll(seq.id, people, by(ctx), str(input.start_at, 60));
      return {
        result: {
          ok: true,
          added: r.enrolled.length,
          first_email_at: r.enrolled[0]?.nextAt ?? null,
          skipped: [...skipped, ...r.skipped.map((s) => ({ who: s.email, reason: s.reason }))].slice(0, 30),
        },
        summary: `Added ${r.enrolled.length} to "${seq.name}"`,
      };
    },
  },

  stop_emailing: {
    name: "stop_emailing",
    description:
      "Stop the follow-ups to someone. With never_email_again true, also put them on the do-not-email list (do this when they ask not to be contacted). Never use it to undo a do-not-email: only the owner can.",
    input_schema: {
      type: "object",
      properties: { email: { type: "string" }, never_email_again: { type: "boolean" }, reason: { type: "string", description: "A few words, e.g. Asked not to be contacted" } },
      required: ["email"],
    },
    describe: (i) => `Stopping emails to ${str(i.email, 80) ?? "someone"}`,
    run: async (input, ctx) => {
      const email = normEmail(str(input.email, 320));
      if (!isEmail(email)) return { result: { error: "That isn't an email address" }, summary: "Not an email address" };
      const reason = str(input.reason, 200) || (input.never_email_again ? "Asked not to be emailed" : "Stopped by an agent");
      const stopped = await stopEnrollments(email, reason);
      if (input.never_email_again === true) await suppress(email, "manual", `${reason} (${by(ctx)})`);
      return { result: { ok: true, follow_ups_stopped: stopped, do_not_email: input.never_email_again === true }, summary: input.never_email_again ? `${email} won't be emailed again` : `Stopped ${stopped} follow-up${stopped === 1 ? "" : "s"}` };
    },
  },

  create_newsletter: {
    name: "create_newsletter",
    description:
      "Write a newsletter (one email to everyone on a contact list, personalised with {{blanks}}) and save it as a draft. It carries the postal address and an unsubscribe link. It goes out only when the owner presses Send in Email → Newsletters, or tells the copilot to. Lists: email_report.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "For the owner, e.g. March tips" },
        subject: { type: "string" },
        body: { type: "string", description: "Plain text with {{blanks}}" },
        list: { type: "string", description: "A contact list name, or all" },
      },
      required: ["name", "subject", "body", "list"],
    },
    describe: (i) => `Writing the newsletter ${str(i.name, 60) ?? ""}`,
    run: async (input, ctx) => {
      const b = await saveBroadcast({ name: str(input.name, 80), subject: str(input.subject, 200), body: str(input.body, 20_000), list: str(input.list, 80) || "all" }, by(ctx));
      const reach = (await broadcastAudience(b.list)).length;
      const p = await pace(reach);
      return {
        result: { ok: true, newsletter_id: b.id, status: b.status, list: b.list, people: reach, takes_days: p.days, per_day: p.perDay },
        summary: `Saved the newsletter "${b.name}" for ${reach} people`,
      };
    },
  },

  send_newsletter: {
    name: "send_newsletter",
    description:
      "Copilot only. Send a newsletter that's ready (or schedule it with send_at), spread over days within the daily limit. With test_to, send just a test copy there instead. Needs confirmed true after the user's yes.",
    input_schema: {
      type: "object",
      properties: { newsletter_id: { type: "string" }, send_at: sendAtProp, test_to: { type: "string", description: "Send a test copy to this address only" }, confirmed: confirmedProp },
      required: ["newsletter_id"],
    },
    describe: () => "Sending a newsletter",
    run: async (input, ctx) => {
      if (!isCopilot(ctx)) return { result: { error: "Only the owner sends newsletters. Say in your report that it's ready." }, summary: "Owner only" };
      const id = str(input.newsletter_id, 80) ?? "";
      const test = str(input.test_to, 320);
      if (input.confirmed !== true) {
        const { broadcasts } = await mailState();
        const b = broadcasts.find((x) => x.id === id);
        if (!b) return { result: { error: "Newsletter not found" }, summary: "Not found" };
        const reach = test ? 1 : (await broadcastAudience(b.list)).length;
        return { result: { status: "not_done", newsletter: b.name, people: reach, note: ASK_FIRST }, summary: "Waiting for a yes" };
      }
      if (test) {
        const m = await testBroadcast(id, test, base());
        return { result: { ok: true, test_sent_to: m.toEmail, status: m.status }, summary: `Test sent to ${m.toEmail}` };
      }
      const b = await startBroadcast(id, str(input.send_at, 60));
      return { result: { ok: true, status: b.status, people: b.total ?? null, send_at: b.sendAt ?? null }, summary: b.status === "scheduled" ? "Newsletter scheduled" : `Sending to ${b.total ?? 0} people` };
    },
  },

  add_email_contacts: {
    name: "add_email_contacts",
    description: "Add people to the owner's email contacts, optionally onto a list (made if new). Existing contacts are updated, never duplicated.",
    input_schema: {
      type: "object",
      properties: {
        people: {
          type: "array",
          description: "Up to 200 people",
          items: {
            type: "object",
            description: "One person",
            properties: { email: { type: "string" }, name: { type: "string" }, company: { type: "string" }, phone: { type: "string" } },
            required: ["email"],
          },
        },
        list: { type: "string", description: "A list to put them on" },
      },
      required: ["people"],
    },
    describe: () => "Adding email contacts",
    run: async (input, ctx) => {
      const people = (Array.isArray(input.people) ? input.people : []).slice(0, 200).map((p) => {
        const o = (p ?? {}) as Record<string, unknown>;
        return { email: str(o.email, 320) ?? "", name: str(o.name, 120), company: str(o.company, 160), phone: str(o.phone, 40) };
      });
      const r = await addContacts(people, isCopilot(ctx) ? "manual" : "agent", str(input.list, 80));
      return { result: { ok: true, added: r.added, updated: r.updated, skipped: r.skipped.slice(0, 20) }, summary: `Added ${r.added}, updated ${r.updated}` };
    },
  },

  find_contact_email: {
    name: "find_contact_email",
    description:
      "Find the email address to write to a business: reads its own website (homepage and contact page) and, when Firecrawl is connected, pages built with JavaScript and a web search. With lead_id, the best address is saved on the lead if it has none. Addresses marked check weren't on their own site: say so before using one.",
    input_schema: {
      type: "object",
      properties: {
        lead_id: { type: "string", description: "A lead in the pipeline" },
        website: { type: "string", description: "Without a lead: their website" },
        business_name: { type: "string", description: "Without a lead: the business name" },
        city: { type: "string" },
      },
    },
    describe: () => "Looking for their email address",
    run: async (input, ctx) => {
      const lead = str(input.lead_id, 80) ? await getLead(String(input.lead_id)) : undefined;
      if (input.lead_id && !lead) return { result: { error: "Lead not found" }, summary: "Lead not found" };
      if (lead) assertNamed(lead);
      const website = lead?.website ?? str(input.website, 300);
      const name = lead?.name ?? str(input.business_name, 160);
      if (!website && !name) return { result: { error: "Give a lead_id, a website or a business name" }, summary: "Nothing to look up" };
      const r = await findContactEmail({ website, name, city: lead?.city ?? str(input.city, 80), deadline: Date.now() + 80_000 });
      let saved = false;
      if (lead && !lead.email && r.best) {
        await updateLead(lead.id, { email: r.best }, by(ctx));
        await addActivity({ kind: "lead", text: `Found ${lead.name}'s email (${r.emails[0]?.where ?? "their website"})`, leadId: lead.id, agentId: ctx.agentId === "copilot" ? undefined : ctx.agentId });
        saved = true;
      }
      return {
        result: {
          emails: r.emails.map((e) => ({ email: e.email, found_on: e.where, their_domain: e.theirDomain, check_first: Boolean(e.check) })),
          best: r.best ?? null,
          saved_on_lead: saved,
          lead_already_had: lead?.email ?? null,
          looked_at: r.looked,
          note: r.note ?? null,
        },
        summary: r.best ? `Found ${r.best}${saved ? " (saved on the lead)" : ""}` : r.emails.length ? "Found one to check" : "No email found",
      };
    },
  },
};
