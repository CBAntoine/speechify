import { NextResponse } from "next/server";
import { PASS_COOKIE, encodePass, newPass, passCookieOptions } from "@/lib/server/pass.ts";
import { safeEqual } from "@/lib/server/signing.ts";
import { clientIp, rateLimit } from "@/lib/server/rate-limit.ts";

export const dynamic = "force-dynamic";

/**
 * The owner's test code: a 3-call pass for one day, so you can try the whole
 * flow without paying. Off unless NORTHPOLE_TEST_CODE is set.
 */
export async function POST(req: Request) {
  if (!rateLimit(`redeem:${clientIp(req)}`, 8, 60 * 60_000)) {
    return NextResponse.json({ ok: false, message: "Too many tries. Please wait a while." }, { status: 429 });
  }
  const { code } = (await req.json().catch(() => ({}))) as { code?: unknown };
  const expected = process.env.NORTHPOLE_TEST_CODE;
  if (!expected || expected.length < 6 || typeof code !== "string" || !safeEqual(code.trim(), expected)) {
    return NextResponse.json({ ok: false, message: "That code didn't work." }, { status: 400 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(PASS_COOKIE, encodePass(newPass({ sid: "test", plan: "family", calls: 3, days: 1 })), {
    ...passCookieOptions,
    maxAge: 86_400,
  });
  return res;
}
