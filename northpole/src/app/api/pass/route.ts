import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { PLANS } from "@/lib/plans.ts";
import { PASS_COOKIE, callsLeft, readPass } from "@/lib/server/pass.ts";
import { stripeEnabled } from "@/lib/server/stripe.ts";
import { elevenLabsEnabled } from "@/lib/server/elevenlabs.ts";

export const dynamic = "force-dynamic";

/** What this browser's call pass allows, for the notebook and call screens. */
export async function GET() {
  const jar = await cookies();
  const pass = readPass(jar.get(PASS_COOKIE)?.value);
  return NextResponse.json({
    payments: stripeEnabled(),
    voice: elevenLabsEnabled(),
    testCodes: Boolean(process.env.NORTHPOLE_TEST_CODE),
    pass: pass
      ? {
          plan: pass.plan,
          planName: PLANS[pass.plan].short,
          calls: pass.calls,
          callsLeft: callsLeft(pass),
          test: pass.sid === "test",
          // Opening this on another device restores the same pass (usage lives in Stripe).
          restorePath: pass.sid.startsWith("cs_") ? `/call/return?session_id=${encodeURIComponent(pass.sid)}` : null,
        }
      : null,
  });
}
