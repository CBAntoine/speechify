import { CURRENCY, PLANS, isPlanId, type PlanId } from "../plans.ts";

/**
 * Just enough of Stripe's REST API for one-off Checkout payments, with no SDK.
 * Usage (calls used) is kept on the PaymentIntent's metadata, so the app needs
 * no database.
 */
const API = "https://api.stripe.com/v1";
const USED_KEY = "npc_calls_used";

export function stripeEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function isCheckoutSessionId(id: unknown): id is string {
  return typeof id === "string" && /^cs_(test|live)_[A-Za-z0-9]{10,250}$/.test(id);
}

async function stripe<T>(path: string, init?: { method?: "GET" | "POST"; form?: Record<string, string> }): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Stripe is not configured");
  const res = await fetch(`${API}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${key}`,
      ...(init?.form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: init?.form ? new URLSearchParams(init.form).toString() : undefined,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Stripe ${res.status}: ${data.error?.message ?? "request failed"}`);
  return data;
}

export async function createCheckoutSession(plan: PlanId, origin: string): Promise<{ id: string; url: string }> {
  const p = PLANS[plan];
  const form: Record<string, string> = {
    mode: "payment",
    success_url: `${origin}/call/return?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/notebook?plan=${plan}&cancelled=1`,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": CURRENCY,
    "line_items[0][price_data][unit_amount]": String(p.priceCents),
    "line_items[0][price_data][product_data][name]": `North Pole Calling: ${p.name}`,
    "line_items[0][price_data][product_data][description]": p.blurb,
    "metadata[npc_plan]": plan,
    "metadata[npc_calls]": String(p.calls),
    "payment_intent_data[metadata][npc_plan]": plan,
    "payment_intent_data[metadata][npc_calls]": String(p.calls),
    [`payment_intent_data[metadata][${USED_KEY}]`]: "0",
    "payment_intent_data[description]": `North Pole Calling: ${p.name}`,
    allow_promotion_codes: "true",
    "custom_text[submit][message]":
      "For parents and guardians. Santa is an AI voice. Your pass works in this browser for 45 days.",
  };
  if (process.env.STRIPE_AUTOMATIC_TAX === "1") form["automatic_tax[enabled]"] = "true";
  const session = await stripe<{ id: string; url: string }>("/checkout/sessions", { method: "POST", form });
  return { id: session.id, url: session.url };
}

export interface PaidSession {
  id: string;
  paymentIntentId: string;
  plan: PlanId;
  calls: number;
  used: number;
}

/** Returns the session if it is paid, else null. */
export async function getPaidSession(id: string): Promise<PaidSession | null> {
  const s = await stripe<{
    id: string;
    payment_status: string;
    metadata?: Record<string, string>;
    payment_intent?: { id: string; metadata?: Record<string, string> } | string | null;
  }>(`/checkout/sessions/${encodeURIComponent(id)}?expand[]=payment_intent`);
  if (s.payment_status !== "paid" || !s.payment_intent || typeof s.payment_intent === "string") return null;
  const plan = s.metadata?.npc_plan;
  if (!isPlanId(plan)) return null;
  return {
    id: s.id,
    paymentIntentId: s.payment_intent.id,
    plan,
    calls: Number(s.metadata?.npc_calls) || PLANS[plan].calls,
    used: Number(s.payment_intent.metadata?.[USED_KEY]) || 0,
  };
}

export async function getCallsUsed(paymentIntentId: string): Promise<number> {
  const pi = await stripe<{ metadata?: Record<string, string> }>(`/payment_intents/${encodeURIComponent(paymentIntentId)}`);
  return Number(pi.metadata?.[USED_KEY]) || 0;
}

export async function setCallsUsed(paymentIntentId: string, used: number): Promise<void> {
  await stripe(`/payment_intents/${encodeURIComponent(paymentIntentId)}`, {
    method: "POST",
    form: { [`metadata[${USED_KEY}]`]: String(Math.max(0, used)) },
  });
}
