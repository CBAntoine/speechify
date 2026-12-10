import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { PASS_COOKIE, callsLeft, encodePass, passCookieOptions, readPass, recordConnected, refundDroppedCall, type Pass } from "@/lib/server/pass.ts";
import { getCallsUsed, setCallsUsed } from "@/lib/server/stripe.ts";
import { elevenLabsEnabled, mintConversationToken } from "@/lib/server/elevenlabs.ts";
import { clientIp, rateLimit } from "@/lib/server/rate-limit.ts";

export const dynamic = "force-dynamic";

type Body = { event?: "start" | "connected" | "dropped"; conversationId?: unknown };

const json = (status: number, body: Record<string, unknown>, pass?: Pass) => {
  const res = NextResponse.json(body, { status });
  if (pass) res.cookies.set(PASS_COOKIE, encodePass(pass), passCookieOptions);
  return res;
};

/** Usage recorded on the Stripe payment wins over the cookie's, so old cookies can't be replayed. */
async function authoritativeUsed(pass: Pass): Promise<number> {
  if (!pass.pi) return pass.used;
  return Math.max(pass.used, await getCallsUsed(pass.pi));
}

/**
 * The Santa call lifecycle:
 * - start: checks the pass and mints a one-call ElevenLabs token. Nothing is used yet.
 * - connected: the call is live, so it counts.
 * - dropped: a call that cut out in the first 90 seconds is given back, once per pass.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Body;
  const jar = await cookies();
  const pass = readPass(jar.get(PASS_COOKIE)?.value);
  if (!pass) {
    return json(402, { ok: false, error: "no_pass", message: "This browser doesn't have a Santa call pass yet." });
  }
  const conversationId = typeof body.conversationId === "string" ? body.conversationId.slice(0, 100) : "";

  try {
    if (body.event === "connected") {
      if (!conversationId) return json(400, { ok: false, message: "Missing conversation." });
      const next = recordConnected(pass, conversationId, await authoritativeUsed(pass));
      if (next !== pass && next.pi) await setCallsUsed(next.pi, next.used);
      return json(200, { ok: true, callsLeft: callsLeft(next) }, next);
    }

    if (body.event === "dropped") {
      const { pass: next, refunded } = refundDroppedCall(pass, conversationId);
      if (refunded && next.pi) await setCallsUsed(next.pi, next.used);
      return json(200, { ok: true, refunded, callsLeft: callsLeft(next) }, refunded ? next : undefined);
    }

    // start
    if (!rateLimit(`call:${clientIp(req)}`, 12, 60 * 60_000)) {
      return json(429, { ok: false, message: "Too many calls from this network. Please wait a little and try again." });
    }
    if (!elevenLabsEnabled()) {
      return json(503, { ok: false, error: "voice_off", message: "Santa's telephone isn't connected yet. Please try again soon." });
    }
    const used = await authoritativeUsed(pass);
    const synced: Pass = used !== pass.used ? { ...pass, used } : pass;
    if (callsLeft(synced) <= 0) {
      return json(403, { ok: false, error: "used", message: "All the calls on this pass have been used." }, synced);
    }
    const token = await mintConversationToken();
    return json(200, { ok: true, conversationToken: token, callsLeft: callsLeft(synced) }, synced !== pass ? synced : undefined);
  } catch (err) {
    console.error("[call/session]", body.event ?? "start", err);
    return json(502, { ok: false, error: "upstream", message: "The North Pole line is busy. Please try again in a moment." });
  }
}
