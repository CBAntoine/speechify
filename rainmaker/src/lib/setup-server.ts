import "server-only";
import { cache } from "react";
import { backgroundAddress, backgroundState, hostPass } from "@/lib/background/check";
import { agoText, checkStatus } from "@/lib/background/plan";
import { integrations } from "@/lib/config";
import { callbackUrl, googleConfigured } from "@/lib/mail/google";
import { webhookMatchesKey, stripeKeyMark } from "@/lib/payments/stripe";
import { stripeAccountFacts } from "@/lib/payments/stripe-account";
import { siteUrlStatic } from "@/lib/site";
import { readDb, storageInfo } from "@/lib/store";
import { tiingoCheck, type TiingoCheck } from "@/lib/trading/tiingo";
import type { Db } from "@/lib/types";
import { brainFactsOf, statusOf } from "./brain-words";
import { setupItems, type BackgroundFacts, type SetupItem, type TiingoFacts } from "./setup";

/** Whether the outside scheduler's checks are arriving. One small read, shared by everything on a page that asks. */
const arrivals = cache(() => backgroundState().catch(() => undefined));

/** The background checks, as Setup and the screens that say when things run need them. */
export async function backgroundFacts(base?: string): Promise<BackgroundFacts> {
  const now = Date.now();
  const status = checkStatus(await arrivals(), now);
  return { address: backgroundAddress(base), state: status.state, last: status.lastAt ? agoText(status.lastAt, now) : undefined, everyMin: status.everyMin, pass: Boolean(hostPass()) };
}

/** True when the app is being woken while it's closed, so emails and the morning jobs don't wait for the owner. */
export async function worksWhileClosed(): Promise<boolean> {
  const { state } = checkStatus(await arrivals(), Date.now());
  return state === "on" || state === "often";
}

/** The Trading lab's paper bot is on, so the open app nudges it along too. */
export async function paperBotOn(): Promise<boolean> {
  return Boolean((await arrivals())?.trading);
}

/**
 * The setup list for this deployment, from its settings and the database. `base`: this app's address. `ask`: the
 * Setup screen is open, so Stripe is asked whether the live account is activated (other pages use its last answer).
 */
export async function currentSetup(db?: Db, base?: string, opts: { ask?: boolean } = {}): Promise<SetupItem[]> {
  const [d, storage, background, stripeAccount] = await Promise.all([db ?? readDb(), storageInfo(), backgroundFacts(base), stripeAccountFacts({ ask: opts.ask }).catch(() => undefined)]);
  const i = integrations();
  const ai = statusOf(brainFactsOf(d.brain, i));
  // Stripe's updates: connected for the key in use now, or managed by hand with a secret of the owner's own.
  const saved = d.payments.stripe;
  const stripeUpdates = i.stripe && (Boolean(process.env.STRIPE_WEBHOOK_SECRET) || webhookMatchesKey(saved));
  const tried = saved.autoTried && saved.autoTried.keyMark === stripeKeyMark() ? saved.autoTried.error : undefined;
  // A test purchase that went through, not just a checkout that was opened.
  const sale = d.orders.find((o) => o.test && (o.payments.length > 0 || Boolean(o.activatedAt) || o.status === "active"));
  return setupItems({
    profile: d.profile,
    claude: i.claude,
    elevenlabs: i.elevenlabs,
    brain: ai.use,
    claudeDown: ai.down?.why,
    claudeCovered: ai.covering,
    stripe: i.stripe,
    stripeMode: i.stripeMode,
    stripeAccount,
    stripeUpdates,
    stripeUpdatesError: stripeUpdates ? undefined : tried,
    testSale: sale?.offerName,
    paypal: i.paypal,
    paypalMode: i.paypalMode,
    gmail: { keys: googleConfigured(), connected: Boolean(d.mail?.account), error: d.mail?.account?.error, address: d.mail?.account?.email },
    gmailCallback: (base ?? siteUrlStatic()) ? callbackUrl((base ?? siteUrlStatic())!) : undefined,
    cron: i.cron,
    autopilotOn: d.autopilot.config.enabled,
    background,
    passwordSet: Boolean(process.env.APP_PASSWORD),
    storageSaved: storage.persistent,
    skipped: d.setup?.skipped ?? [],
  });
}

/** What Tiingo last said about the token, in words for its setup steps. */
export function tiingoWords(check: TiingoCheck | undefined, now = Date.now()): TiingoFacts["check"] {
  return check ? { ok: check.ok, when: agoText(new Date(check.at).toISOString(), now), ...(check.text ? { text: check.text } : {}) } : undefined;
}

/** Tiingo's setup facts for a screen that shows its steps. `ask`: if this version of the app hasn't asked Tiingo yet, ask once. */
export async function tiingoFacts(ready: boolean, opts: { ask?: boolean } = {}): Promise<TiingoFacts> {
  return { ready, check: ready ? tiingoWords(await tiingoCheck(opts).catch(() => undefined)) : undefined };
}
