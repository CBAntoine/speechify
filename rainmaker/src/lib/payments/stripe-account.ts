import "server-only";
import { stripeMode } from "@/lib/config";
import { getRec, putRec } from "@/lib/records";
import type { StripeAccountFacts } from "@/lib/setup";
import { accountFacts, type StripeAccount } from "./encode";
import { stripe, StripeError, stripeKeyMark } from "./stripe";

// Whether the live Stripe account can take cards and pay out, as Stripe itself
// says: the tick on Setup's "Create your Stripe account and finish its
// activation". Asked only with live keys (a test or sandbox key's account says
// nothing about the live one), and only when the Setup screen is open. The
// answer is kept with the key it was for, so the other pages read it without
// asking again, and a changed key is asked about afresh.

const REC = { kind: "stripe", id: "account" };

interface Saved {
  /** Which key the answer is for (the same fingerprint the webhook keeps). */
  keyMark: string;
  at: number;
  facts: StripeAccountFacts;
}

/** How long an answer stands before Setup asks again: not long while Stripe is still waiting on something. */
function freshFor(f: StripeAccountFacts): number {
  if (f.error) return 2 * 60_000;
  return f.charges && f.payouts ? 60 * 60_000 : 30_000;
}

/** Stripe's answer for the live key in use, or nothing without one. `ask`: ask Stripe again if the last answer is old. */
export async function stripeAccountFacts(opts: { ask?: boolean } = {}): Promise<StripeAccountFacts | undefined> {
  if (stripeMode() !== "live") return undefined;
  const keyMark = stripeKeyMark();
  if (!keyMark) return undefined;
  const saved = await getRec<Saved>(REC.kind, REC.id).catch(() => undefined);
  const mine = saved?.keyMark === keyMark ? saved : undefined;
  if (!opts.ask || (mine && Date.now() - mine.at < freshFor(mine.facts))) return mine?.facts;
  const facts = await askStripe();
  await putRec<Saved>(REC.kind, REC.id, { keyMark, at: Date.now(), facts }).catch(() => undefined);
  return facts;
}

/** One look at the account. Stripe's own error text isn't passed on: it can quote part of the key. */
async function askStripe(): Promise<StripeAccountFacts> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new StripeError("late", 504)), 6000);
  });
  try {
    return accountFacts(await Promise.race([stripe<StripeAccount>("GET", "/account"), late]));
  } catch (err) {
    const status = err instanceof StripeError ? err.status : 0;
    return {
      error:
        status === 401
          ? "it didn't accept the key."
          : status === 403
            ? "this key isn't allowed to read the account's details, so Stripe's dashboard is the place to check."
            : status === 504
              ? "it didn't answer in time."
              : "it didn't answer.",
    };
  } finally {
    clearTimeout(timer);
  }
}
