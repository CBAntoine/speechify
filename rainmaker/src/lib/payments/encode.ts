// Pure helpers for the payment providers: Stripe's form encoding, Stripe's
// webhook signature check, and the money/MRR math. No network, no Next
// imports, so they're unit tested directly.

import { createHmac, timingSafeEqual } from "node:crypto";
import type { StripeAccountFacts } from "../setup.ts";
import type { Order } from "../types.ts";

type Scalar = string | number | boolean;
export type Encodable = Scalar | null | undefined | Encodable[] | { [k: string]: Encodable };

/** Stripe's application/x-www-form-urlencoded with bracket nesting: a[b][0][c]=v. */
export function formEncode(params: Record<string, Encodable>): string {
  const pairs: string[] = [];
  const walk = (key: string, v: Encodable) => {
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) {
      v.forEach((item, i) => walk(`${key}[${i}]`, item));
    } else if (typeof v === "object") {
      for (const [k, child] of Object.entries(v)) walk(`${key}[${k}]`, child);
    } else {
      pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
    }
  };
  for (const [k, v] of Object.entries(params)) walk(k, v);
  return pairs.join("&");
}

/** Dollars to the integer cents Stripe expects. */
export function toCents(dollars: number): number {
  return Math.round(dollars * 100);
}

/**
 * Verify a Stripe-Signature header (t=...,v1=...) against the raw request
 * body. Rejects old timestamps to stop replays.
 */
export function verifyStripeSignature(rawBody: string, header: string | null, secret: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): boolean {
  if (!header || !secret) return false;
  let t = "";
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t") t = v;
    else if (k === "v1") sigs.push(v);
  }
  if (!/^\d+$/.test(t) || !sigs.length) return false;
  if (Math.abs(nowSec - Number(t)) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest("hex");
  const exp = Buffer.from(expected, "hex");
  return sigs.some((s) => {
    if (!/^[0-9a-f]+$/i.test(s) || s.length !== expected.length) return false;
    return timingSafeEqual(Buffer.from(s, "hex"), exp);
  });
}

/** Build a header the way Stripe does (tests and local webhook replays). */
export function signStripePayload(rawBody: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${rawBody}`, "utf8").digest("hex")}`;
}

/** PayPal money strings: "297.00". */
export function paypalAmount(dollars: number): string {
  return (Math.round(dollars * 100) / 100).toFixed(2);
}

/** A stable key for one PayPal billing plan, so price changes create a new plan. */
export function paypalPlanKey(offerId: string, interval: string, amount: number, setup: number, currency: string): string {
  return `${offerId}:${interval}:${paypalAmount(amount)}:${paypalAmount(setup)}:${currency.toUpperCase()}`;
}

// ── Connecting the webhook by itself ─────────────────────────

/** After a failed automatic attempt, wait this long before the next one. */
export const WEBHOOK_RETRY_MS = 60 * 60_000;
/** An attempt with no result yet is still running for this long: don't start a second. */
export const WEBHOOK_BUSY_MS = 2 * 60_000;

/**
 * Whether the app should register its Stripe webhook now, without being asked.
 * Stripe reports renewals, failed payments and cancellations through it, and
 * it belongs to one Stripe account, so it's needed once per key: when a key
 * first appears, and again when the test account is swapped for the live one.
 */
export function shouldAutoConnectWebhook(i: {
  /** A fingerprint of the Stripe key in use; undefined when there's no key. */
  keyMark: string | undefined;
  /** STRIPE_WEBHOOK_SECRET is set by hand: the owner manages the webhook themselves. */
  envSecret: boolean;
  saved: { webhookSecret?: string; keyMark?: string; autoTried?: { keyMark: string; at: string; error?: string } };
  /** This deployment's public address. */
  base: string;
  now: number;
}): boolean {
  if (!i.keyMark || i.envSecret) return false;
  if (!/^https:\/\//.test(i.base) || /localhost|127\.0\.0\.1/.test(i.base)) return false; // Stripe can't reach it
  if (i.saved.webhookSecret && (!i.saved.keyMark || i.saved.keyMark === i.keyMark)) return false; // connected for this key
  const t = i.saved.autoTried;
  if (t && t.keyMark === i.keyMark && i.now - Date.parse(t.at) < (t.error ? WEBHOOK_RETRY_MS : WEBHOOK_BUSY_MS)) return false;
  return true;
}

// ── The live Stripe account ──────────────────────────────────

/** The parts of Stripe's account object that say whether it's activated. */
export interface StripeAccount {
  charges_enabled?: unknown;
  payouts_enabled?: unknown;
  requirements?: { currently_due?: unknown; past_due?: unknown; disabled_reason?: unknown } | null;
}

/** What Stripe asks for, by the start of its field names, in the owner's words. */
const NEED_WORDS: [RegExp, string][] = [
  [/^external_account/, "your bank account for payouts"],
  [/^business_profile\./, "your business details"],
  [/^business_type/, "your type of business"],
  [/^company\./, "your company's details"],
  [/^(individual|representative|person_|owners|directors|executives|relationship)/, "your personal details"],
  [/^tos_acceptance\./, "your OK on its terms"],
];

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Stripe's account object (GET /v1/account) as Setup needs it: can it take cards, can it pay out, what's missing. */
export function accountFacts(a: StripeAccount): StripeAccountFacts {
  if (typeof a.charges_enabled !== "boolean" || typeof a.payouts_enabled !== "boolean") return { error: "Stripe's answer didn't say whether the account is active." };
  const due = [...strings(a.requirements?.past_due), ...strings(a.requirements?.currently_due)];
  const needs = [...new Set(due.map((d) => NEED_WORDS.find(([re]) => re.test(d))?.[1] ?? "a few more details"))];
  const reason = typeof a.requirements?.disabled_reason === "string" ? a.requirements.disabled_reason : "";
  const hold = /^rejected/.test(reason)
    ? "Stripe turned the account down: its dashboard says why."
    : reason === "under_review"
      ? "Stripe is reviewing the account."
      : reason === "requirements.pending_verification"
        ? "Stripe is checking the details you sent it."
        : /^(listed|platform_paused|other)$/.test(reason)
          ? "Stripe has paused the account: its dashboard says why."
          : undefined;
  return { charges: a.charges_enabled, payouts: a.payouts_enabled, ...(needs.length ? { needs } : {}), ...(hold ? { hold } : {}) };
}

// ── Sales math ───────────────────────────────────────────────

export function monthlyEquivalent(o: Pick<Order, "amount" | "interval">): number {
  return o.interval === "year" ? o.amount / 12 : o.amount;
}

/** Orders that are real business: everything except test purchases (Order.test). */
export function realOrders<T extends Pick<Order, "test">>(orders: T[]): T[] {
  return orders.filter((o) => !o.test);
}

export interface SalesStats {
  mrr: number;
  active: number;
  pending: number;
  newThisMonth: number;
  churnedThisMonth: number;
  revenueThisMonth: number;
  lifetimeRevenue: number;
  /** Test purchases on file. They are in none of the figures above. */
  tests: number;
}

export function salesStats(all: Order[], now = new Date()): SalesStats {
  const orders = realOrders(all);
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const inMonth = (iso?: string) => Boolean(iso && Date.parse(iso) >= monthStart);
  let mrr = 0;
  let active = 0;
  let pending = 0;
  let newThisMonth = 0;
  let churnedThisMonth = 0;
  let revenueThisMonth = 0;
  let lifetimeRevenue = 0;
  for (const o of orders) {
    if (o.status === "active" || o.status === "past_due") {
      mrr += monthlyEquivalent(o);
      active++;
    }
    if (o.status === "pending") pending++;
    if (inMonth(o.activatedAt)) newThisMonth++;
    if (o.status === "canceled" && inMonth(o.canceledAt)) churnedThisMonth++;
    for (const p of o.payments) {
      lifetimeRevenue += p.amount;
      if (inMonth(p.at)) revenueThisMonth += p.amount;
    }
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return { mrr: r(mrr), active, pending, newThisMonth, churnedThisMonth, revenueThisMonth: r(revenueThisMonth), lifetimeRevenue: r(lifetimeRevenue), tests: all.length - orders.length };
}
