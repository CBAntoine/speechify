// Mail decisions, kept pure so they're unit tested: daily limits, whether an
// agent may send on its own, sequence timing, who a newsletter goes to,
// contact imports, settings edits and the numbers on the Email screen.

import { OPT_OUT_PATTERN } from "../autopilot/plan.ts";
import type { MailAccount, MailContact, MailMessage, MailSequence, MailSettings, SequenceEnrollment } from "./types.ts";
import { hasPlaceholder, isEmail, normEmail } from "./text.ts";

export const DAY_MS = 86_400_000;

// ── Daily limits ─────────────────────────────────────────────

/**
 * Gmail's own ceiling for a rolling 24 hours: about 500 recipients for a
 * @gmail.com address, 2,000 for Google Workspace. Rainmaker stays a little
 * under, so the owner's own email from Gmail still gets through.
 */
export function gmailCeiling(account: Pick<MailAccount, "workspace"> | undefined): number {
  return account?.workspace ? 1800 : 450;
}

export function dailyLimit(settings: Pick<MailSettings, "dailyCap">, account: Pick<MailAccount, "workspace"> | undefined): number {
  return Math.max(1, Math.min(settings.dailyCap, gmailCeiling(account)));
}

/** Recipients an email counts for against the daily limit. */
export function recipientCount(m: Pick<MailMessage, "to" | "cc" | "bcc">): number {
  return m.to.length + (m.cc?.length ?? 0) + (m.bcc?.length ?? 0);
}

/** Recipients emailed in the 24 hours before `now`. */
export function sentInDay(messages: Pick<MailMessage, "status" | "sentAt" | "to" | "cc" | "bcc">[], now: number): number {
  return messages.filter((m) => m.status === "sent" && m.sentAt && now - Date.parse(m.sentAt) < DAY_MS).reduce((a, m) => a + recipientCount(m), 0);
}

// ── Who may send what ────────────────────────────────────────

export interface Gate {
  ok: boolean;
  reason?: string;
}

/**
 * Checks before an email an agent wrote goes out without a human reading it.
 * Cold email (to someone who hasn't written to us) needs the postal address
 * and an opt-out line in the words (CAN-SPAM, CASL).
 */
export function outreachCheck(
  email: { to: string; subject: string; body: string; cold: boolean },
  profile: { mailingAddress: string }
): Gate {
  if (!isEmail(email.to)) return { ok: false, reason: "No valid email address" };
  if (!email.subject.trim()) return { ok: false, reason: "No subject" };
  if (hasPlaceholder(`${email.subject} ${email.body}`)) return { ok: false, reason: "Has something left to fill in, like [Name] or {{first_name}}" };
  if (email.cold) {
    const address = profile.mailingAddress.trim();
    if (!address) return { ok: false, reason: "Add your postal address in Settings (required in commercial email)" };
    if (!email.body.includes(address.split(/[\n,]/)[0].trim())) return { ok: false, reason: "Postal address missing from the bottom of the email" };
    if (!OPT_OUT_PATTERN.test(email.body)) return { ok: false, reason: "No opt-out line, like: Not interested? Reply \"no\" and I won't follow up." };
  }
  return { ok: true };
}

/** Whether an agent may send this one now, or it should wait in the Inbox. */
export function agentMaySend(settings: Pick<MailSettings, "agentsCanSend" | "agentDailyCap">, agentSentToday: number): Gate {
  if (!settings.agentsCanSend) return { ok: false, reason: "Agents' emails wait for your approval (Email → Settings)" };
  if (agentSentToday >= settings.agentDailyCap) return { ok: false, reason: `Agents already sent ${settings.agentDailyCap} today, their daily limit` };
  return { ok: true };
}

// ── Sequences ────────────────────────────────────────────────

/** When a step is due: `days` after `from`, never earlier than a minute from now. */
export function stepDueAt(seq: Pick<MailSequence, "steps">, step: number, from: number): string {
  const days = seq.steps[step]?.days ?? 0;
  return new Date(from + Math.max(0, days) * DAY_MS).toISOString();
}

export function dueEnrollments<T extends Pick<SequenceEnrollment, "status" | "nextAt">>(list: T[], now: number, max = 20): T[] {
  return list.filter((e) => e.status === "active" && Date.parse(e.nextAt) <= now).sort((a, b) => Date.parse(a.nextAt) - Date.parse(b.nextAt)).slice(0, max);
}

/** Clean up steps an agent or the owner wrote: 1 to 8 steps, days 0 to 60. */
export function cleanSteps(raw: unknown): { days: number; subject: string; body: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 8)
    .map((s, i) => {
      const o = (s ?? {}) as Record<string, unknown>;
      const days = Math.round(Number(o.days ?? o.day ?? o.dayOffset ?? (i === 0 ? 0 : 3)));
      return {
        days: Number.isFinite(days) ? Math.min(60, Math.max(0, days)) : i === 0 ? 0 : 3,
        subject: String(o.subject ?? "").trim().slice(0, 200),
        body: String(o.body ?? "").trim().slice(0, 8000),
      };
    })
    .filter((s) => s.body);
}

// ── Newsletters ──────────────────────────────────────────────

/** Who a newsletter to `list` goes to: on the list (or anyone, for "all"), not unsubscribed, not bounced, not blocked. */
export function audience(contacts: MailContact[], list: string, blocked: Set<string>): MailContact[] {
  const want = list.trim().toLowerCase();
  const seen = new Set<string>();
  return contacts.filter((c) => {
    const e = normEmail(c.email);
    if (seen.has(e) || !isEmail(e) || c.unsubscribedAt || c.bouncedAt || blocked.has(e)) return false;
    if (want !== "all" && !c.lists.some((l) => l.toLowerCase() === want)) return false;
    seen.add(e);
    return true;
  });
}

// ── Importing contacts ───────────────────────────────────────

/** Rows of a CSV, handling quotes, commas and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === ";" || ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

export interface ImportRow {
  email: string;
  name?: string;
  company?: string;
  phone?: string;
  lists: string[];
  props: Record<string, string>;
}

/**
 * Contacts from pasted text: a CSV with a header row (email, name, first
 * name, last name, company, phone, list or tags, anything else becomes a
 * field), or just addresses, one per line or separated by commas.
 */
export function contactsFromText(text: string, max = 5000): { rows: ImportRow[]; skipped: number } {
  const rows = parseCsv(text);
  if (!rows.length) return { rows: [], skipped: 0 };
  const head = rows[0].map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
  const emailCol = head.findIndex((h) => h === "email" || h === "emailaddress" || h === "mail" || h === "courriel");
  const out = new Map<string, ImportRow>();
  let skipped = 0;
  if (emailCol < 0) {
    // No header: every address anywhere in the text, with the name beside it when a line
    // has just one address ("Jo Smith <jo@shop.ca>", or "jo@shop.ca, Jo Smith").
    for (const line of text.replace(/mailto:/gi, " ").split(/\r?\n/)) {
      const found = line.match(/[^\s<>()[\],;:"']+@[^\s<>()[\],;:"']+\.[a-z]{2,}/gi) ?? [];
      for (const m of found) {
        const e = normEmail(m);
        if (!isEmail(e) || out.has(e) || out.size >= max) continue;
        const rest = found.length === 1 ? line.replace(m, " ").replace(/[<>"()[\]]/g, " ").replace(/\s+/g, " ").replace(/^[\s,;:|'-]+|[\s,;:|'-]+$/g, "") : "";
        const name = rest && rest.length <= 80 && /^\p{L}[\p{L}' .-]*$/u.test(rest) ? rest : undefined;
        out.set(e, { email: e, name, lists: [], props: {} });
      }
    }
    return { rows: [...out.values()], skipped: 0 };
  }
  const col = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const name = col("name", "fullname", "contact", "contactname");
  const first = col("firstname", "first", "givenname", "prenom");
  const last = col("lastname", "last", "surname", "familyname", "nom");
  const company = col("company", "business", "organization", "organisation", "companyname", "businessname", "entreprise");
  const phone = col("phone", "phonenumber", "mobile", "tel", "telephone");
  const lists = col("list", "lists", "tags", "tag", "segment", "segments", "group");
  const known = new Set([emailCol, name, first, last, company, phone, lists].filter((i) => i >= 0));
  for (const r of rows.slice(1)) {
    const e = normEmail(r[emailCol]);
    if (!isEmail(e)) {
      skipped++;
      continue;
    }
    if (out.size >= max) {
      skipped++;
      continue;
    }
    const full = (name >= 0 ? r[name] : "") || [first >= 0 ? r[first] : "", last >= 0 ? r[last] : ""].filter(Boolean).join(" ");
    const props: Record<string, string> = {};
    rows[0].forEach((h, i) => {
      if (!known.has(i) && r[i] && h.trim()) props[h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40)] = r[i].slice(0, 500);
    });
    out.set(e, {
      email: e,
      name: full.trim().slice(0, 120) || undefined,
      company: company >= 0 ? r[company]?.slice(0, 160) || undefined : undefined,
      phone: phone >= 0 ? r[phone]?.slice(0, 40) || undefined : undefined,
      lists: lists >= 0 ? (r[lists] ?? "").split(/[|,/]/).map((l) => l.trim()).filter(Boolean).slice(0, 10) : [],
      props,
    });
  }
  return { rows: [...out.values()], skipped };
}

// ── Settings ─────────────────────────────────────────────────

/** Clamp an edit to safe values. Unknown keys are dropped. */
export function sanitizeMailSettings(patch: Partial<MailSettings>, base: MailSettings, ceiling: number): MailSettings {
  const int = (v: unknown, lo: number, hi: number, d: number) => {
    const n = Math.round(Number(v));
    return v === undefined || !Number.isFinite(n) ? d : Math.min(hi, Math.max(lo, n));
  };
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  const text = (v: unknown, d: string, max: number) => (typeof v === "string" ? v.replace(/[\r\n]+/g, " ").trim().slice(0, max) : d);
  const email = (v: unknown, d: string) => {
    if (typeof v !== "string") return d;
    const e = normEmail(v);
    return e === "" || isEmail(e) ? e : d;
  };
  const url = (v: unknown, d: string) => {
    if (typeof v !== "string") return d;
    const u = v.trim();
    return u === "" || /^https:\/\/[^\s/]+\.[^\s]+$/i.test(u) ? u.slice(0, 500) : d;
  };
  const dailyCap = int(patch.dailyCap, 1, ceiling, Math.min(base.dailyCap, ceiling));
  return {
    fromName: text(patch.fromName, base.fromName, 80),
    sendAs: email(patch.sendAs, base.sendAs),
    replyTo: email(patch.replyTo, base.replyTo),
    signature: bool(patch.signature, base.signature),
    trackOpens: bool(patch.trackOpens, base.trackOpens),
    trackClicks: bool(patch.trackClicks, base.trackClicks),
    dailyCap,
    agentsCanSend: bool(patch.agentsCanSend, base.agentsCanSend),
    agentDailyCap: Math.min(dailyCap, int(patch.agentDailyCap, 1, ceiling, base.agentDailyCap)),
    webhookUrl: url(patch.webhookUrl, base.webhookUrl),
    webhookSecret: base.webhookSecret,
    label: bool(patch.label, base.label),
    footerOnCold: bool(patch.footerOnCold, base.footerOnCold),
  };
}

/**
 * Whether an email's own words already carry what commercial email needs
 * (the postal address and a way to opt out), so no footer is added.
 */
export function hasOwnFooter(body: string, mailingAddress: string): boolean {
  const first = mailingAddress.trim().split(/[\n,]/)[0].trim();
  return Boolean(first) && body.includes(first) && OPT_OUT_PATTERN.test(body);
}

// ── Scheduling ───────────────────────────────────────────────

/**
 * A send time from a person or an agent: an ISO date, or nothing for now.
 * Times in the past (or under a minute away) mean now; at most a year ahead.
 */
export function parseSendAt(v: unknown, now: number): { at?: string; error?: string } {
  if (v === undefined || v === null || v === "") return {};
  const t = typeof v === "number" ? v : Date.parse(String(v));
  if (!Number.isFinite(t)) return { error: "That send time isn't a date and time Rainmaker understands" };
  if (t <= now + 60_000) return {};
  if (t > now + 366 * DAY_MS) return { error: "Emails can be scheduled up to a year ahead" };
  return { at: new Date(t).toISOString() };
}

// ── Numbers ──────────────────────────────────────────────────

export interface MailStats {
  sent: number;
  opened: number;
  clicked: number;
  replied: number;
  bounced: number;
  unsubscribed: number;
  failed: number;
  openRate: number;
  clickRate: number;
  replyRate: number;
  bounceRate: number;
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);

export function messageStats(list: Pick<MailMessage, "status" | "opens" | "clicks" | "repliedAt" | "bouncedAt" | "unsubscribedAt" | "track">[]): MailStats {
  const sent = list.filter((m) => m.status === "sent");
  const tracked = sent.filter((m) => m.track.opens);
  const clickTracked = sent.filter((m) => m.track.clicks);
  const opened = tracked.filter((m) => m.opens > 0).length;
  const clicked = clickTracked.filter((m) => m.clicks > 0).length;
  const replied = sent.filter((m) => m.repliedAt).length;
  const bounced = sent.filter((m) => m.bouncedAt).length;
  return {
    sent: sent.length,
    opened,
    clicked,
    replied,
    bounced,
    unsubscribed: sent.filter((m) => m.unsubscribedAt).length,
    failed: list.filter((m) => m.status === "failed").length,
    openRate: pct(opened, tracked.length),
    clickRate: pct(clicked, clickTracked.length),
    replyRate: pct(replied, sent.length),
    bounceRate: pct(bounced, sent.length),
  };
}

/** Emails sent per day for the last `days` days, oldest first (UTC days). */
export function dailySeries(list: Pick<MailMessage, "status" | "sentAt">[], days: number, now: number): { day: string; sent: number }[] {
  const out: { day: string; sent: number }[] = [];
  const counts = new Map<string, number>();
  for (const m of list) if (m.status === "sent" && m.sentAt) counts.set(m.sentAt.slice(0, 10), (counts.get(m.sentAt.slice(0, 10)) ?? 0) + 1);
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(now - i * DAY_MS).toISOString().slice(0, 10);
    out.push({ day, sent: counts.get(day) ?? 0 });
  }
  return out;
}

/** "Sent 3 hours ago, opened twice, replied" for lists and agent results. */
export function messageOutcome(m: Pick<MailMessage, "status" | "opens" | "clicks" | "repliedAt" | "bouncedAt" | "unsubscribedAt" | "error" | "sendAt">): string {
  if (m.status === "scheduled") return `Scheduled for ${m.sendAt ?? "later"}`;
  if (m.status === "failed") return `Not sent: ${m.error ?? "error"}`;
  if (m.status === "canceled") return "Canceled";
  if (m.status === "sending") return "Sending";
  if (m.bouncedAt) return "Bounced";
  if (m.unsubscribedAt) return "Unsubscribed";
  if (m.repliedAt) return "Replied";
  if (m.clicks) return `Clicked${m.clicks > 1 ? ` ${m.clicks} times` : ""}`;
  if (m.opens) return `Opened${m.opens > 1 ? ` ${m.opens} times` : ""}`;
  return "Sent";
}
