/** What we sell. Prices are in Canadian cents. */
export const PLANS = {
  single: {
    id: "single",
    name: "5-minute Santa call",
    short: "One call",
    calls: 1,
    priceCents: 1499,
    blurb: "One personalised five-minute story call.",
  },
  family: {
    id: "family",
    name: "Family pack: three Santa calls",
    short: "Family pack",
    calls: 3,
    priceCents: 2999,
    blurb: "Three calls: one per child, or one now and one on Christmas Eve.",
  },
} as const;

export type PlanId = keyof typeof PLANS;

export const CURRENCY = "cad";

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === "string" && Object.hasOwn(PLANS, value);
}

export function formatPrice(cents: number): string {
  return `CA$${(cents / 100).toFixed(2)}`;
}

/** Hard cap on one call, matching the agent's max duration (5:30). */
export const CALL_SECONDS = 330;
/** When the elves start whispering "time to wrap up". */
export const WRAP_UP_AT_SECONDS = 240;
/** When Santa is told to say goodbye now. */
export const GOODBYE_AT_SECONDS = 300;
/** A call that drops before this is refunded once per pass. */
export const DROPPED_CALL_GRACE_SECONDS = 90;
