// Rainmaker Mail: email that goes out from the owner's own Gmail, with what
// an email service gives you built in: scheduling, templates, contacts and
// lists, newsletters, follow-up sequences, open and click counts, one-click
// unsubscribe, bounce and reply handling, and webhooks.
//
// Small things (the Gmail connection, settings, templates, sequences,
// newsletters) live in the main document as Db.mail. Things that pile up
// (each email, contact, reply thread, event) are records of their own; see
// lib/records.ts.

export type MailKind = "outreach" | "reply" | "sequence" | "broadcast" | "transactional" | "test";
export type MailStatus = "scheduled" | "sending" | "sent" | "failed" | "canceled";

export interface MailAddress {
  email: string;
  name?: string;
}

/** A file attached to an email, kept in the app's file store (lib/assets.ts). */
export interface MailAttachmentRef {
  assetId: string;
  name: string;
  type: string;
  size: number;
}

/** One email: scheduled, sent, failed or canceled. Record kind "mail_msg". */
export interface MailMessage {
  id: string;
  /** "<id>.<secret>": in the open, click and unsubscribe links of this email. */
  token: string;
  kind: MailKind;
  status: MailStatus;
  to: MailAddress[];
  /** The first address in To, in lower case: what lookups by person use. */
  toEmail: string;
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  /** The words as written, before the signature and footer are added. */
  text: string;
  /** Custom HTML (newsletters). Otherwise the HTML is made from the text. */
  html?: string;
  attachments?: MailAttachmentRef[];
  /** Add the postal address and an unsubscribe link at the bottom (newsletters). */
  footer?: boolean;
  /** When it should go out, for scheduled email. */
  sendAt?: string;
  createdAt: string;
  createdBy: string;
  sentAt?: string;
  attempts?: number;
  error?: string;
  gmailId?: string;
  threadId?: string;
  /** Reply in this Gmail message's thread. */
  replyToGmailId?: string;
  leadId?: string;
  draftId?: string;
  broadcastId?: string;
  sequenceId?: string;
  enrollmentId?: string;
  step?: number;
  templateId?: string;
  tags?: string[];
  idempotencyKey?: string;
  track: { opens: boolean; clicks: boolean };
  /** Links rewritten for click counts; a click link only redirects to one of these. */
  links?: string[];
  opens: number;
  firstOpenAt?: string;
  lastOpenAt?: string;
  clicks: number;
  firstClickAt?: string;
  clicked?: string[];
  repliedAt?: string;
  bouncedAt?: string;
  bounceReason?: string;
  unsubscribedAt?: string;
}

export type ContactSource = "lead" | "customer" | "import" | "manual" | "agent" | "reply" | "sent";

/** Someone Rainmaker emails. Record kind "mail_contact", id = the address in lower case. */
export interface MailContact {
  email: string;
  name?: string;
  company?: string;
  phone?: string;
  leadId?: string;
  /** Lists they're on (Resend calls these segments). */
  lists: string[];
  props?: Record<string, string>;
  source: ContactSource;
  createdAt: string;
  updatedAt: string;
  unsubscribedAt?: string;
  bouncedAt?: string;
  lastSentAt?: string;
  lastReplyAt?: string;
  sent: number;
  replies: number;
  opens: number;
  clicks: number;
}

export type SuppressionReason = "unsubscribed" | "bounced" | "asked" | "complaint" | "manual";

/** An address Rainmaker won't email again. Record kind "mail_supp", id = the address. */
export interface MailSuppression {
  email: string;
  reason: SuppressionReason;
  at: string;
  note?: string;
  messageId?: string;
}

export type ReplyMood = "interested" | "question" | "not_interested" | "unsubscribe" | "out_of_office" | "other";

export interface ThreadMessage {
  gmailId: string;
  at: string;
  from: MailAddress;
  to: string[];
  subject: string;
  /** The new words only: quoted earlier messages are cut. */
  text: string;
  direction: "in" | "out";
  messageIdHeader?: string;
}

/** A conversation with someone who wrote back. Record kind "mail_thread", id = the Gmail thread id. */
export interface MailThread {
  id: string;
  subject: string;
  /** The other person. */
  email: string;
  name?: string;
  leadId?: string;
  lastAt: string;
  lastFrom: "them" | "us";
  /** "new" until the owner (or an agent) answers it or marks it done. */
  status: "new" | "handled";
  mood?: ReplyMood;
  messages: ThreadMessage[];
  updatedAt: string;
}

export type MailEventType = "sent" | "failed" | "scheduled" | "canceled" | "opened" | "clicked" | "replied" | "bounced" | "unsubscribed";

/** Record kind "mail_event": what the event log, stats and webhooks use. */
export interface MailEvent {
  id: string;
  at: string;
  type: MailEventType;
  messageId?: string;
  email?: string;
  leadId?: string;
  url?: string;
  detail?: string;
  broadcastId?: string;
  sequenceId?: string;
}

export interface MailTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SequenceStep {
  /** Days to wait: after enrolling for the first step, after the previous email for the rest. */
  days: number;
  /** Empty: reply in the same conversation ("Re: …"). */
  subject: string;
  body: string;
}

/** Follow-up emails that go out on a timer and stop when someone replies. */
export interface MailSequence {
  id: string;
  name: string;
  steps: SequenceStep[];
  /** auto: each email goes out by itself (safety checks permitting); approve: each waits in the Inbox. */
  mode: "auto" | "approve";
  paused?: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** One person going through a sequence. Record kind "mail_enroll". */
export interface SequenceEnrollment {
  id: string;
  sequenceId: string;
  email: string;
  name?: string;
  leadId?: string;
  /** waiting: an email of theirs is in the Inbox for approval. */
  status: "active" | "waiting" | "done" | "stopped";
  /** The next step to send (0-based). */
  step: number;
  nextAt: string;
  startedAt: string;
  updatedAt: string;
  stoppedReason?: string;
  threadId?: string;
  lastGmailId?: string;
  lastSubject?: string;
  vars?: Record<string, string>;
  createdBy: string;
}

/** A newsletter: one email to everyone on a list, each personalised. */
export interface MailBroadcast {
  id: string;
  name: string;
  subject: string;
  body: string;
  /** A list name, or "all" for every subscribed contact. */
  list: string;
  status: "draft" | "scheduled" | "sending" | "sent" | "canceled";
  sendAt?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  finishedAt?: string;
  total?: number;
  sent?: number;
  failed?: number;
  skipped?: number;
  error?: string;
}

/** Who's left to email for a newsletter that's going out. Record kind "mail_bq", id = the newsletter id. */
export interface BroadcastQueue {
  id: string;
  emails: string[];
  next: number;
}

export interface MailAccount {
  /** The Gmail address. */
  email: string;
  name?: string;
  /** The refresh token, sealed with a key made from the Google client secret. */
  token: string;
  scope: string;
  connectedAt: string;
  /** A Google Workspace address (higher daily limit) rather than @gmail.com. */
  workspace: boolean;
  /** Gmail's history position when the address was connected. The mail check keeps its own from then on (MailTick). */
  historyId?: string;
  /** Gmail's signature for the address emails go out from (HTML). */
  signature?: string;
  aliases?: { email: string; name?: string; isDefault?: boolean }[];
  /** The "Rainmaker" label in Gmail. */
  labelId?: string;
  /** Set when Gmail stops accepting the connection; the owner reconnects. */
  error?: string;
}

export interface MailSettings {
  /** The name emails come from. Empty: the owner's name. */
  fromName: string;
  /** Send as one of Gmail's "Send mail as" addresses. Empty: the Gmail address. */
  sendAs: string;
  /** Where replies go. Empty: the address emails come from. */
  replyTo: string;
  /** Add the Gmail signature. */
  signature: boolean;
  trackOpens: boolean;
  trackClicks: boolean;
  /** Emails a day, everyone together (a rolling 24 hours). */
  dailyCap: number;
  /** Agents may send one-to-one emails and follow-ups without waiting for approval. */
  agentsCanSend: boolean;
  /** Of the daily emails, how many agents may send on their own. */
  agentDailyCap: number;
  /** Tell another app about every send, open, click, reply, bounce and unsubscribe. */
  webhookUrl: string;
  webhookSecret: string;
  /** Put the "Rainmaker" label on sent emails and replies in Gmail. */
  label: boolean;
  /**
   * First emails to people who never wrote back get the postal address and
   * an unsubscribe link at the bottom (Canada's and the US's rules for
   * commercial email ask for both), unless the words already have them.
   */
  footerOnCold: boolean;
}

export interface MailState {
  account?: MailAccount;
  settings: MailSettings;
  templates: MailTemplate[];
  sequences: MailSequence[];
  broadcasts: MailBroadcast[];
  /** List names, in the order they were made. */
  lists: string[];
  /** No longer used: the mail check keeps its notes in a record of its own (MailTick in mail/store.ts). */
  tick?: { lastAt?: string; lockUntil?: string; lastSyncAt?: string; lastError?: string };
  /** This app's address when Gmail was connected, for links in emails sent with no visitor around (agents, Autopilot). */
  siteUrl?: string;
}

export function defaultMailSettings(): MailSettings {
  return {
    fromName: "",
    sendAs: "",
    replyTo: "",
    signature: true,
    trackOpens: true,
    trackClicks: false,
    dailyCap: 100,
    agentsCanSend: false,
    agentDailyCap: 30,
    webhookUrl: "",
    webhookSecret: "",
    label: true,
    footerOnCold: true,
  };
}

export function defaultMailState(): MailState {
  return { settings: defaultMailSettings(), templates: [], sequences: [], broadcasts: [], lists: [] };
}

/** Fill in what an older or partial saved state lacks. */
export function upgradeMailState(raw: Partial<MailState> | undefined): MailState {
  const base = defaultMailState();
  if (!raw) return base;
  return {
    ...base,
    ...raw,
    settings: { ...base.settings, ...(raw.settings ?? {}) },
    templates: raw.templates ?? [],
    sequences: raw.sequences ?? [],
    broadcasts: raw.broadcasts ?? [],
    lists: raw.lists ?? [],
  };
}
