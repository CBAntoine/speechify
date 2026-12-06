import "server-only";
import { countRecs, deleteRec, getRec, listRecs, patchRec, putRec } from "@/lib/records";
import { newId, readDb, update } from "@/lib/store";
import type { Db } from "@/lib/types";
import { signWebhook } from "./seal";
import { isEmail, normEmail } from "./text";
import { upgradeMailState, type ContactSource, type MailContact, type MailEvent, type MailMessage, type MailState, type MailSuppression, type MailThread, type SequenceEnrollment, type SuppressionReason } from "./types";
import { DAY_MS, recipientCount, stepDueAt } from "./plan";

// Where mail lives: Db.mail for the small things, records for the rest.

export const K = {
  msg: "mail_msg",
  contact: "mail_contact",
  supp: "mail_supp",
  thread: "mail_thread",
  event: "mail_event",
  enroll: "mail_enroll",
  bq: "mail_bq",
  seen: "mail_seen",
  state: "mail_state",
} as const;

/**
 * The mail check's own notes: when it last ran, and how far into Gmail's
 * history it has read. A record of its own (not part of Db.mail), so a check
 * that finds nothing to do doesn't load or rewrite the main document.
 */
export interface MailTick {
  lastAt?: string;
  /** A check holds this until it finishes, so two never overlap. */
  lockUntil?: string;
  lastSyncAt?: string;
  lastError?: string;
  /** Where the last check stopped in Gmail's history, and whose mailbox that was. */
  historyId?: string;
  forEmail?: string;
}

const TICK_ID = "tick";

export function getTick(): Promise<MailTick | undefined> {
  return getRec<MailTick>(K.state, TICK_ID);
}

/** Change the mail check's notes in place; return false to leave them. `fn` may run more than once. */
export function patchTick(fn: (t: MailTick) => void | false): Promise<MailTick | undefined> {
  return patchRec<MailTick>(K.state, TICK_ID, (cur) => {
    const t = cur ?? {};
    return fn(t) === false ? undefined : t;
  });
}

export function clearTick(): Promise<void> {
  return deleteRec(K.state, TICK_ID);
}

export async function mailState(): Promise<MailState> {
  return upgradeMailState((await readDb()).mail);
}

/** Change Db.mail (and anything else in the main document) in one write. */
export function updateMail<T>(fn: (mail: MailState, db: Db) => T): Promise<T> {
  return update((db) => {
    db.mail = upgradeMailState(db.mail);
    return fn(db.mail, db);
  });
}

// ── Emails ───────────────────────────────────────────────────

export function getMessage(id: string): Promise<MailMessage | undefined> {
  return getRec<MailMessage>(K.msg, id);
}

export async function saveMessage(m: MailMessage): Promise<MailMessage> {
  await putRec(K.msg, m.id, m, m.createdAt);
  return m;
}

/** Change an email. `fn` changes it in place; return false to leave it as it was. */
export async function patchMessage(id: string, fn: (m: MailMessage) => void | false): Promise<MailMessage | undefined> {
  return patchRec<MailMessage>(
    K.msg,
    id,
    (cur) => {
      if (!cur) return undefined;
      return fn(cur) === false ? undefined : cur;
    },
    (m) => m.createdAt
  );
}

/** The email a tracking or unsubscribe link belongs to, when its secret matches. */
export async function messageByToken(token: string): Promise<MailMessage | undefined> {
  const id = token.split(".")[0];
  if (!/^msg_[a-z0-9]+$/.test(id)) return undefined;
  const m = await getMessage(id);
  return m && m.token === token ? m : undefined;
}

/** Recipients emailed in the last 24 hours: by everyone, and by agents and Autopilot on their own. */
export async function sentLastDay(now = Date.now()): Promise<{ all: number; agents: number }> {
  const since = new Date(now - DAY_MS).toISOString();
  const list = await listRecs<MailMessage>(K.msg, { match: { status: "sent" }, range: { field: "sentAt", gte: since }, limit: 5000 });
  let all = 0;
  let agents = 0;
  for (const m of list) {
    const n = recipientCount(m);
    all += n;
    if (isAutomated(m.createdBy)) agents += n;
  }
  return { all, agents };
}

/** Sent by an agent or Autopilot without a person pressing send. */
export function isAutomated(createdBy: string): boolean {
  return createdBy.startsWith("agent:") || createdBy === "autopilot";
}

// ── Contacts ─────────────────────────────────────────────────

export function getContact(email: string): Promise<MailContact | undefined> {
  return getRec<MailContact>(K.contact, normEmail(email));
}

/**
 * Add or update a contact. Fields given replace what's there when they have
 * a value; lists are added to, never removed; `change` can do the rest.
 */
export async function upsertContact(
  input: { email: string; source: ContactSource } & Partial<Pick<MailContact, "name" | "company" | "phone" | "leadId" | "lists" | "props">>,
  change?: (c: MailContact) => void
): Promise<MailContact | undefined> {
  const email = normEmail(input.email);
  if (!isEmail(email)) return undefined;
  const now = new Date().toISOString();
  return patchRec<MailContact>(
    K.contact,
    email,
    (cur) => {
      const c: MailContact = cur ?? { email, lists: [], source: input.source, createdAt: now, updatedAt: now, sent: 0, replies: 0, opens: 0, clicks: 0 };
      if (input.name?.trim()) c.name = input.name.trim().slice(0, 120);
      if (input.company?.trim()) c.company = input.company.trim().slice(0, 160);
      if (input.phone?.trim()) c.phone = input.phone.trim().slice(0, 40);
      if (input.leadId) c.leadId = input.leadId;
      for (const l of input.lists ?? []) {
        const name = l.trim().slice(0, 60);
        if (name && !c.lists.some((x) => x.toLowerCase() === name.toLowerCase())) c.lists.push(name);
      }
      if (input.props) c.props = { ...(c.props ?? {}), ...input.props };
      change?.(c);
      c.updatedAt = now;
      return c;
    },
    (c) => c.createdAt
  );
}

// ── Who not to email ─────────────────────────────────────────

export function getSuppression(email: string): Promise<MailSuppression | undefined> {
  return getRec<MailSuppression>(K.supp, normEmail(email));
}

export async function suppress(email: string, reason: SuppressionReason, note?: string, messageId?: string): Promise<void> {
  const e = normEmail(email);
  if (!isEmail(e)) return;
  const at = new Date().toISOString();
  await putRec<MailSuppression>(K.supp, e, { email: e, reason, at, note, messageId }, at);
  const contact = await getContact(e);
  if (contact) {
    await upsertContact({ email: e, source: contact.source }, (c) => {
      if (reason === "bounced") c.bouncedAt ??= at;
      else c.unsubscribedAt ??= at;
    });
  }
}

export async function unsuppress(email: string): Promise<void> {
  const e = normEmail(email);
  await deleteRec(K.supp, e);
  const contact = await getContact(e);
  if (contact) {
    await upsertContact({ email: e, source: contact.source }, (c) => {
      c.unsubscribedAt = undefined;
      c.bouncedAt = undefined;
    });
  }
}

export function suppressionCount(): Promise<number> {
  return countRecs(K.supp);
}

// ── Events and webhooks ──────────────────────────────────────

const RESEND_NAMES: Record<MailEvent["type"], string> = {
  sent: "email.sent",
  failed: "email.failed",
  scheduled: "email.scheduled",
  canceled: "email.canceled",
  opened: "email.opened",
  clicked: "email.clicked",
  replied: "email.replied",
  bounced: "email.bounced",
  unsubscribed: "contact.unsubscribed",
};

/** Log what happened and tell the owner's webhook, if they set one. */
export async function logEvent(e: Omit<MailEvent, "id" | "at">): Promise<MailEvent> {
  const ev: MailEvent = { ...e, id: newId("mev"), at: new Date().toISOString() };
  await putRec(K.event, ev.id, ev, ev.at);
  const { settings } = await mailState();
  if (settings.webhookUrl && settings.webhookSecret) {
    const body = JSON.stringify({
      type: RESEND_NAMES[ev.type],
      created_at: ev.at,
      data: { event_id: ev.id, email_id: ev.messageId ?? null, to: ev.email ?? null, lead_id: ev.leadId ?? null, url: ev.url ?? null, detail: ev.detail ?? null, broadcast_id: ev.broadcastId ?? null, sequence_id: ev.sequenceId ?? null },
    });
    await fetch(settings.webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json", "rainmaker-signature": signWebhook(settings.webhookSecret, body), "user-agent": "Rainmaker-Webhooks/1" },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
    }).catch(() => undefined);
  }
  return ev;
}

// ── Conversations ────────────────────────────────────────────

export function getThread(id: string): Promise<MailThread | undefined> {
  return getRec<MailThread>(K.thread, id);
}

export async function saveThread(t: MailThread): Promise<MailThread> {
  await putRec(K.thread, t.id, t, t.lastAt);
  return t;
}

/** Change a conversation (newest-first order follows its last message). Return false to leave it. */
export function patchThread(id: string, fn: (t: MailThread) => void | false): Promise<MailThread | undefined> {
  return patchRec<MailThread>(
    K.thread,
    id,
    (cur) => {
      if (!cur) return undefined;
      return fn(cur) === false ? undefined : cur;
    },
    (t) => t.lastAt
  );
}

// ── Follow-up sequences ──────────────────────────────────────

export function getEnrollment(id: string): Promise<SequenceEnrollment | undefined> {
  return getRec<SequenceEnrollment>(K.enroll, id);
}

export async function saveEnrollment(e: SequenceEnrollment): Promise<SequenceEnrollment> {
  await putRec(K.enroll, e.id, e, e.startedAt);
  return e;
}

export function patchEnrollment(id: string, fn: (e: SequenceEnrollment) => void | false): Promise<SequenceEnrollment | undefined> {
  return patchRec<SequenceEnrollment>(
    K.enroll,
    id,
    (cur) => {
      if (!cur) return undefined;
      return fn(cur) === false ? undefined : cur;
    },
    (e) => e.startedAt
  );
}

const live = (e: SequenceEnrollment) => e.status === "active" || e.status === "waiting";

/**
 * Stop the follow-ups still going to someone (they replied, bounced or asked
 * to stop), and drop their follow-ups waiting in the Inbox.
 */
export async function stopEnrollments(email: string, reason: string, sequenceId?: string): Promise<number> {
  const list = await listRecs<SequenceEnrollment>(K.enroll, { match: { email: normEmail(email), ...(sequenceId ? { sequenceId } : {}) }, limit: 500 });
  const stopped: string[] = [];
  for (const e of list.filter(live)) {
    const done = await patchEnrollment(e.id, (x) => {
      if (!live(x)) return false;
      x.status = "stopped";
      x.stoppedReason = reason;
      x.updatedAt = new Date().toISOString();
    });
    if (done?.status === "stopped" && done.stoppedReason === reason) stopped.push(e.id);
  }
  if (stopped.length) {
    await update((db) => {
      for (const d of db.drafts) if (d.status === "pending" && d.enrollmentId && stopped.includes(d.enrollmentId)) d.status = "discarded";
    });
  }
  return stopped.length;
}

/** A sequence email went out: on to the next step, or finished. */
export async function advanceEnrollment(m: Pick<MailMessage, "enrollmentId" | "step" | "gmailId" | "threadId" | "subject">): Promise<void> {
  if (!m.enrollmentId) return;
  const { sequences } = await mailState();
  await patchEnrollment(m.enrollmentId, (e) => {
    if (!live(e)) return false;
    if (m.step !== undefined && m.step !== e.step) return false;
    const seq = sequences.find((s) => s.id === e.sequenceId);
    const next = e.step + 1;
    e.step = next;
    e.lastGmailId = m.gmailId ?? e.lastGmailId;
    e.threadId = m.threadId ?? e.threadId;
    e.lastSubject = m.subject;
    e.updatedAt = new Date().toISOString();
    if (!seq || next >= seq.steps.length) e.status = "done";
    else {
      e.status = "active";
      e.nextAt = stepDueAt(seq, next, Date.now());
    }
  });
}
