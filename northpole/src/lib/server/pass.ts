import { sign, verify, secureCookie } from "./signing.ts";
import { DROPPED_CALL_GRACE_SECONDS, PLANS, type PlanId } from "../plans.ts";

/**
 * The call pass: a signed, HttpOnly cookie saying how many Santa calls this
 * browser has paid for and used. For paid passes the source of truth for
 * "used" is the Stripe PaymentIntent's metadata, so clearing cookies or
 * replaying an old cookie never gives extra calls.
 */
export const PASS_COOKIE = "npc_pass";
const PASS_DAYS = 45;

export interface Pass {
  v: 1;
  /** Stripe Checkout Session id, or "test" for the owner test code. */
  sid: string;
  /** Stripe PaymentIntent id, for usage tracking. Absent for test passes. */
  pi?: string;
  plan: PlanId;
  calls: number;
  used: number;
  /** Unix ms expiry. */
  exp: number;
  /** Conversation id and time of the last call that connected. */
  lastConv?: string;
  lastAt?: number;
  /** A dropped call has already been refunded on this pass. */
  refunded?: boolean;
}

export const passCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: secureCookie,
  path: "/",
  maxAge: PASS_DAYS * 86_400,
};

export function newPass(input: { sid: string; pi?: string; plan: PlanId; calls?: number; used?: number; days?: number }, now = Date.now()): Pass {
  return {
    v: 1,
    sid: input.sid,
    pi: input.pi,
    plan: input.plan,
    calls: input.calls ?? PLANS[input.plan].calls,
    used: Math.max(0, input.used ?? 0),
    exp: now + (input.days ?? PASS_DAYS) * 86_400_000,
  };
}

export function readPass(value: string | undefined, now = Date.now()): Pass | null {
  const pass = verify<Pass>(value);
  if (!pass || pass.v !== 1 || typeof pass.exp !== "number" || pass.exp < now) return null;
  return pass;
}

export function encodePass(pass: Pass): string {
  return sign(pass);
}

export function callsLeft(pass: Pass): number {
  return Math.max(0, pass.calls - pass.used);
}

/** Count a call once it connects. Repeat pings for the same conversation are ignored. */
export function recordConnected(pass: Pass, conversationId: string, authoritativeUsed: number, now = Date.now()): Pass {
  if (pass.lastConv && pass.lastConv === conversationId) return pass;
  return { ...pass, used: Math.max(pass.used, authoritativeUsed) + 1, lastConv: conversationId, lastAt: now };
}

/** Give back a call that dropped soon after connecting, once per pass. */
export function refundDroppedCall(pass: Pass, conversationId: string, now = Date.now()): { pass: Pass; refunded: boolean } {
  const eligible =
    !pass.refunded &&
    pass.lastConv === conversationId &&
    typeof pass.lastAt === "number" &&
    now - pass.lastAt <= DROPPED_CALL_GRACE_SECONDS * 1000 &&
    pass.used > 0;
  if (!eligible) return { pass, refunded: false };
  return { pass: { ...pass, used: pass.used - 1, refunded: true }, refunded: true };
}
