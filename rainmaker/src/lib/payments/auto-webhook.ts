import "server-only";
import { newId, update } from "@/lib/store";
import { shouldAutoConnectWebhook } from "./encode";
import { connectStripeWebhook, stripeKeyMark } from "./stripe";

// Stripe tells the app about renewals, failed payments and cancellations
// through a webhook, registered once per Stripe account. Rather than leave
// that to a button the owner has to know about, the app registers it the
// first time the owner opens it after a Stripe key appears or changes (the
// test account swapped for the live one). "Connect webhook" in Store &
// pricing stays, for doing it by hand and for seeing why it failed.

const now = () => new Date().toISOString();

/** Register the webhook if it's needed. Safe to call on every page: it claims the job first, so two pages can't both do it. */
export async function ensureStripeWebhook(base: string): Promise<"connected" | "skipped" | "failed"> {
  const keyMark = stripeKeyMark();
  const envSecret = Boolean(process.env.STRIPE_WEBHOOK_SECRET);
  const claimed = await update((db) => {
    if (!shouldAutoConnectWebhook({ keyMark, envSecret, saved: db.payments.stripe, base, now: Date.now() })) return false;
    db.payments.stripe.autoTried = { keyMark: keyMark!, at: now() };
    return true;
  });
  if (!claimed) return "skipped";
  const url = `${base}/api/payments/stripe/webhook`;
  try {
    const res = await connectStripeWebhook(url);
    await update((db) => {
      db.payments.stripe = { webhookId: res.id, webhookSecret: res.secret, webhookUrl: url, keyMark };
      db.activity.unshift({ id: newId("act"), at: now(), kind: "system", text: "Stripe is connected: payments, renewals and cancellations now update Sales by themselves." });
    });
    return "connected";
  } catch (err) {
    const error = (err instanceof Error ? err.message : String(err)).slice(0, 240);
    console.error("[rainmaker] couldn't connect the Stripe webhook by itself", err);
    await update((db) => {
      db.payments.stripe.autoTried = { keyMark: keyMark!, at: now(), error };
    }).catch(() => undefined);
    return "failed";
  }
}
