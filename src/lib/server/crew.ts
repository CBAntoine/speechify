import { CREW_PASS, SITE } from "@/lib/site";
import { sign, verify, secureCookie } from "./signing";

/**
 * Crew Pass: a one-time purchase, without a database.
 * Stripe is the source of truth. The buyer's Stripe customer carries a few metadata
 * fields (pass bought, devices unlocked, live chats used); the browser holds a signed
 * claim that is re-checked against Stripe when it expires.
 */
export const CREW_COOKIE = "na_crew";
export const CREW_UI_COOKIE = "na_crew_ui"; // readable flag the UI uses to hide ads
const CLAIM_DAYS = 32;
const MAX_DEVICES = Number(process.env.CREW_PASS_MAX_DEVICES || 5);
/** Marks our purchases, so a receipt from another product on the same Stripe account can't unlock a pass. */
const PRODUCT = "crew-pass";

export interface CrewClaims {
  /** Stripe customer id */
  c: string;
  /** Expiry, epoch ms */
  exp: number;
}

const stripeKey = () => process.env.STRIPE_SECRET_KEY || "";

async function stripe<T = Record<string, unknown>>(path: string, body?: Record<string, string>): Promise<T> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${stripeKey()}`,
      ...(body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: body ? new URLSearchParams(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Stripe ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

type StripeRef = string | { id: string } | null | undefined;
const refId = (r: StripeRef) => (typeof r === "string" ? r : r?.id);
type Customer = { id: string; deleted?: boolean; metadata?: Record<string, string> };

export const crewConfigured = () => !!stripeKey();

const newClaims = (customer: string): CrewClaims => ({ c: customer, exp: Date.now() + CLAIM_DAYS * 86_400_000 });

/** Opens a Stripe Checkout page for one pass. Price and wording live in src/lib/site.ts. */
export async function createCheckout(): Promise<string> {
  const session = await stripe<{ url: string }>("checkout/sessions", {
    mode: "payment",
    customer_creation: "always",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": CREW_PASS.currency,
    "line_items[0][price_data][unit_amount]": String(CREW_PASS.cents),
    "line_items[0][price_data][product_data][name]": `${CREW_PASS.name} · ${SITE.name}`,
    "line_items[0][price_data][product_data][description]": `One-time purchase. ${CREW_PASS.liveChats} live voice chats, no ads, longer hunts and extra map looks. Unofficial fan site.`,
    "metadata[na_product]": PRODUCT,
    "payment_intent_data[metadata][na_product]": PRODUCT,
    allow_promotion_codes: "true",
    success_url: `${SITE.url}/crew-pass/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${SITE.url}/crew-pass`,
  });
  return session.url;
}

/** Checks a finished checkout with Stripe and unlocks this browser. */
export async function claimsFromCheckout(sessionId: string): Promise<{ claims: CrewClaims } | { error: string }> {
  if (!crewConfigured()) return { error: "Payments aren't configured on this site yet." };
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,}$/.test(sessionId)) return { error: "That checkout link looks invalid." };
  const s = await stripe<{ status: string; payment_status: string; customer: StripeRef; metadata?: Record<string, string> }>(
    `checkout/sessions/${encodeURIComponent(sessionId)}`,
  );
  if (s.metadata?.na_product !== PRODUCT) return { error: "That receipt isn't for a Crew Pass." };
  if (s.status !== "complete" || !["paid", "no_payment_required"].includes(s.payment_status)) {
    return { error: "We couldn't confirm that payment yet. Refresh in a few seconds." };
  }
  const customer = refId(s.customer);
  if (!customer) return { error: "We couldn't match that payment to a pass. Get in touch with your receipt." };
  return unlock(customer, true);
}

/** Adds one device to a pass, up to the cap (which stops one purchase being shared around). */
async function unlock(customer: string, justPaid = false): Promise<{ claims: CrewClaims } | { error: string }> {
  const cust = await stripe<Customer>(`customers/${encodeURIComponent(customer)}`);
  if (cust.deleted || (!justPaid && cust.metadata?.na_pass !== "1")) return { error: "That pass isn't active any more." };
  const used = Number(cust.metadata?.na_activations || 0);
  if (used >= MAX_DEVICES) return { error: "This pass is already active on the maximum number of devices." };
  await stripe(`customers/${encodeURIComponent(customer)}`, { "metadata[na_pass]": "1", "metadata[na_activations]": String(used + 1) });
  return { claims: newClaims(customer) };
}

/** The private "use it on my other devices" link: holds a signed customer id and nothing else. */
export const deviceToken = (claims: CrewClaims) => sign({ dev: claims.c });
export async function claimsFromDeviceToken(token: string | null): Promise<{ claims: CrewClaims } | { error: string }> {
  const data = verify<{ dev?: string; link?: number }>(token);
  if (!data?.dev || (data.link && data.link < Date.now())) return { error: "expired" };
  if (!crewConfigured()) return { error: "Payments aren't configured on this site yet." };
  return unlock(data.dev);
}

/** Find a pass by the email used at checkout (for "restore on another device"). */
export async function passForEmail(email: string): Promise<string | null> {
  if (!crewConfigured()) return null;
  const list = await stripe<{ data: Customer[] }>(`customers?email=${encodeURIComponent(email)}&limit=20`);
  return list.data.find((c) => c.metadata?.na_pass === "1")?.id ?? null;
}

/** Live chats already used on this pass. If Stripe can't be reached, don't lock out someone who paid. */
export async function liveChatsUsed(claims: CrewClaims): Promise<number> {
  try {
    return Number((await stripe<Customer>(`customers/${encodeURIComponent(claims.c)}`)).metadata?.na_live || 0);
  } catch (err) {
    console.error("[crew] couldn't read live chat count", err);
    return 0;
  }
}
export async function spendLiveChat(claims: CrewClaims): Promise<void> {
  try {
    const used = await liveChatsUsed(claims);
    await stripe(`customers/${encodeURIComponent(claims.c)}`, { "metadata[na_live]": String(used + 1) });
  } catch (err) {
    console.error("[crew] couldn't record a live chat", err);
  }
}

/**
 * Read the member cookie. Expired claims are re-checked with Stripe (a refund clears
 * na_pass) and refreshed; `refreshed` holds a new cookie value to set when that happens.
 */
export async function readCrew(raw: string | undefined): Promise<{ claims: CrewClaims | null; refreshed?: string }> {
  const claims = verify<CrewClaims>(raw);
  if (!claims?.c) return { claims: null };
  if (claims.exp > Date.now()) return { claims };
  if (!crewConfigured()) return { claims: null };
  try {
    const cust = await stripe<Customer>(`customers/${encodeURIComponent(claims.c)}`);
    if (!cust.deleted && cust.metadata?.na_pass === "1") {
      const next = newClaims(claims.c);
      return { claims: next, refreshed: sign(next) };
    }
    return { claims: null };
  } catch (err) {
    console.error("[crew] refresh failed", err);
    return { claims }; // fail open briefly rather than locking out a paying member
  }
}

export const crewCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: secureCookie,
  path: "/",
  maxAge: 400 * 86_400,
};

export const crewUiCookieOptions = { ...crewCookieOptions, httpOnly: false };
