import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getPaidSession, isCheckoutSessionId } from "@/lib/server/stripe.ts";
import { PASS_COOKIE, encodePass, newPass, passCookieOptions, readPass } from "@/lib/server/pass.ts";
import { siteOrigin } from "@/lib/server/origin.ts";
import { clientIp, rateLimit } from "@/lib/server/rate-limit.ts";

export const dynamic = "force-dynamic";

/**
 * Stripe sends the parent here after paying. We confirm the payment with
 * Stripe (never trusting the URL alone) and hand this browser a call pass.
 * Opening the link again, or on another device, restores the same pass with
 * the same usage, because usage lives on the payment in Stripe.
 */
export async function GET(req: Request) {
  const origin = siteOrigin(req);
  const id = new URL(req.url).searchParams.get("session_id");
  if (!isCheckoutSessionId(id) || !rateLimit(`return:${clientIp(req)}`, 30, 60 * 60_000)) {
    return NextResponse.redirect(`${origin}/notebook?payment=invalid`, 303);
  }

  try {
    const paid = await getPaidSession(id);
    if (!paid) return NextResponse.redirect(`${origin}/notebook?payment=pending`, 303);

    const jar = await cookies();
    const existing = readPass(jar.get(PASS_COOKIE)?.value);
    // Keep the local record if it's the same purchase and further along.
    const used = existing?.sid === paid.id ? Math.max(existing.used, paid.used) : paid.used;
    const pass = { ...(existing?.sid === paid.id ? existing : {}), ...newPass({ sid: paid.id, pi: paid.paymentIntentId, plan: paid.plan, calls: paid.calls, used }) };

    const res = NextResponse.redirect(`${origin}/call?welcome=1`, 303);
    res.cookies.set(PASS_COOKIE, encodePass(pass), passCookieOptions);
    return res;
  } catch (err) {
    console.error("[call/return]", err);
    return NextResponse.redirect(`${origin}/notebook?payment=error`, 303);
  }
}
