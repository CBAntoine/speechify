import { NextResponse } from "next/server";
import { Resend } from "resend";
import { sign } from "@/lib/server/signing";
import { CREW_COOKIE, CREW_UI_COOKIE, claimsFromDeviceToken, crewCookieOptions, crewUiCookieOptions, passForEmail } from "@/lib/server/crew";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { CREW_PASS, SITE } from "@/lib/site";

export const dynamic = "force-dynamic";

const GENERIC = `If there's a ${CREW_PASS.name} for that email, a sign-in link is on its way.`;

/** Lost the private link? Enter the email used at checkout and get a one-time one. */
export async function POST(req: Request) {
  if (!rateLimit(`restore:${clientIp(req)}`, 5, 15 * 60_000)) {
    return NextResponse.json({ ok: false, message: "Too many attempts. Try again later." }, { status: 429 });
  }
  const { email } = (await req.json().catch(() => ({}))) as { email?: string };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ ok: false, message: "Enter a valid email." }, { status: 400 });
  }
  const resendKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM || `${SITE.name} <onboarding@resend.dev>`;
  if (!resendKey) return NextResponse.json({ ok: false, message: "Restoring by email isn't set up yet. Use the private link from when you bought it." }, { status: 503 });

  try {
    const customer = await passForEmail(email);
    if (customer) {
      const token = sign({ dev: customer, link: Date.now() + 30 * 60_000 });
      const link = `${SITE.url}/api/crew-pass/restore?token=${encodeURIComponent(token)}`;
      await new Resend(resendKey).emails.send({
        from,
        to: email,
        subject: `Your ${SITE.name} ${CREW_PASS.name} link`,
        html: `<p>Tap to unlock your ${CREW_PASS.name} on this device (works for 30 minutes):</p><p><a href="${link}">Unlock ${CREW_PASS.name}</a></p><p>If you didn't ask for this, ignore this email.</p>`,
      });
    }
  } catch (err) {
    console.error("[crew] restore failed", err);
  }
  return NextResponse.json({ ok: true, message: GENERIC });
}

/** A private or emailed link lands here, unlocks this browser, then goes to the pass page. */
export async function GET(req: Request) {
  if (!rateLimit(`unlock:${clientIp(req)}`, 10, 10 * 60_000)) return NextResponse.redirect(`${SITE.url}/crew-pass?restore=busy`);
  const result = await claimsFromDeviceToken(new URL(req.url).searchParams.get("token")).catch((err) => {
    console.error("[crew] unlock failed", err);
    return { error: "failed" };
  });
  if ("error" in result) {
    const why = result.error === "expired" ? "expired" : /maximum/.test(result.error) ? "devices" : "failed";
    return NextResponse.redirect(`${SITE.url}/crew-pass?restore=${why}`);
  }
  const res = NextResponse.redirect(`${SITE.url}/crew-pass?restore=ok`);
  res.cookies.set(CREW_COOKIE, sign(result.claims), crewCookieOptions);
  res.cookies.set(CREW_UI_COOKIE, "1", crewUiCookieOptions);
  return res;
}
