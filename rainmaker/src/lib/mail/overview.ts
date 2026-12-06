import "server-only";
import { countRecs, listRecs } from "@/lib/records";
import { callbackUrl, googleConfigured } from "./google";
import { dailyLimit, dailySeries, gmailCeiling, messageStats, type MailStats } from "./plan";
import { getTick, K, mailState, sentLastDay, suppressionCount } from "./store";
import type { MailAccount, MailBroadcast, MailMessage, MailSequence, MailSettings, MailTemplate, SequenceEnrollment } from "./types";

// Everything the Email screen shows at the top, in one call.

export interface PublicAccount {
  email: string;
  name?: string;
  connectedAt: string;
  workspace: boolean;
  aliases: { email: string; name?: string; isDefault?: boolean }[];
  hasSignature: boolean;
  error?: string;
}

export interface MailOverview {
  configured: boolean;
  callbackUrl: string;
  account: PublicAccount | null;
  settings: MailSettings;
  limits: { ceiling: number; daily: number; sentToday: number; agentsToday: number };
  stats: MailStats;
  series: { day: string; sent: number }[];
  counts: { scheduled: number; repliesNew: number; contacts: number; doNotEmail: number };
  lists: string[];
  templates: MailTemplate[];
  sequences: (MailSequence & { people: { active: number; waiting: number; done: number; stopped: number } })[];
  broadcasts: MailBroadcast[];
  lastCheckAt?: string;
  lastSyncAt?: string;
  lastError?: string;
}

export function publicAccount(a: MailAccount | undefined): PublicAccount | null {
  if (!a) return null;
  return { email: a.email, name: a.name, connectedAt: a.connectedAt, workspace: a.workspace, aliases: a.aliases ?? [], hasSignature: Boolean(a.signature), error: a.error };
}

export async function mailOverview(base: string): Promise<MailOverview> {
  const state = await mailState();
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const [tick, recent, used, scheduled, repliesNew, contacts, doNotEmail, enrollments] = await Promise.all([
    getTick(),
    listRecs<MailMessage>(K.msg, { range: { field: "createdAt", gte: since }, limit: 5000 }),
    sentLastDay(),
    countRecs(K.msg, { match: { status: "scheduled" } }),
    countRecs(K.thread, { match: { status: "new" } }),
    countRecs(K.contact),
    suppressionCount(),
    listRecs<SequenceEnrollment>(K.enroll, { limit: 5000 }),
  ]);
  const people = (id: string) => {
    const mine = enrollments.filter((e) => e.sequenceId === id);
    return {
      active: mine.filter((e) => e.status === "active").length,
      waiting: mine.filter((e) => e.status === "waiting").length,
      done: mine.filter((e) => e.status === "done").length,
      stopped: mine.filter((e) => e.status === "stopped").length,
    };
  };
  return {
    configured: googleConfigured(),
    callbackUrl: callbackUrl(base),
    account: publicAccount(state.account),
    settings: state.settings,
    limits: { ceiling: gmailCeiling(state.account), daily: dailyLimit(state.settings, state.account), sentToday: used.all, agentsToday: used.agents },
    stats: messageStats(recent.filter((m) => m.kind !== "test")),
    series: dailySeries(recent, 14, Date.now()),
    counts: { scheduled, repliesNew, contacts, doNotEmail },
    lists: state.lists,
    templates: state.templates,
    sequences: state.sequences.map((s) => ({ ...s, people: people(s.id) })),
    broadcasts: state.broadcasts,
    lastCheckAt: tick?.lastAt,
    lastSyncAt: tick?.lastSyncAt,
    lastError: tick?.lastError,
  };
}

/** A few numbers about email for the copilot's snapshot of the app. */
export async function emailSnapshot(): Promise<Record<string, unknown>> {
  const state = await mailState();
  if (!state.account) return { gmail: googleConfigured() ? "not connected yet (Email → Connect Gmail)" : "not set up yet (Setup → Send email from your Gmail)" };
  const [used, scheduled, repliesNew] = await Promise.all([sentLastDay(), countRecs(K.msg, { match: { status: "scheduled" } }), countRecs(K.thread, { match: { status: "new" } })]);
  return {
    gmail: state.account.error ? `needs reconnecting: ${state.account.error}` : state.account.email,
    agents_may_send_on_their_own: state.settings.agentsCanSend,
    sent_last_24h: used.all,
    daily_limit: dailyLimit(state.settings, state.account),
    replies_waiting_for_an_answer: repliesNew,
    scheduled: scheduled,
    follow_up_sequences: state.sequences.map((s) => ({ sequence_id: s.id, name: s.name, emails: s.steps.length, sends: s.mode === "auto" ? "by itself" : "waits for approval", paused: Boolean(s.paused) })),
    newsletters: state.broadcasts.slice(0, 5).map((b) => ({ newsletter_id: b.id, name: b.name, status: b.status, sent: b.sent ?? 0, total: b.total ?? null })),
    templates: state.templates.length,
    lists: state.lists,
  };
}
