import { NextResponse } from "next/server";
import { Resend } from "resend";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { SITE, TALKING_MAPS } from "@/lib/site";

export const dynamic = "force-dynamic";

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * Messages from the talking-maps and about pages, emailed to ENQUIRIES_TO. They hold people's contact details, so
 * they go nowhere else: not to the public GitHub repo, not to the logs. If the email
 * doesn't go out, the sender is told, so nobody waits for a reply to a lost message.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (clean(body.website, 10)) return NextResponse.json({ ok: true, message: "Thanks." }); // honeypot
  const name = clean(body.name, 100);
  const email = clean(body.email, 200);
  const place = clean(body.place, 200);
  const message = clean(body.message, 3000);
  // The preview somebody made of their own map, so the reply can start from it.
  const map = clean(body.map, 40_000);
  const preview = map.startsWith(`${SITE.url}/talking-maps/preview#`) ? map : "";
  const about = body.about === "site" ? SITE.name : `${TALKING_MAPS.name} enquiry`;
  if (!name || !message) return NextResponse.json({ ok: false, message: "Add your name and a message." }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ ok: false, message: "That email address doesn't look right, so we couldn't reply." }, { status: 400 });
  }
  const key = process.env.RESEND_API_KEY;
  const to = process.env.ENQUIRIES_TO;
  if (!key || !to) return NextResponse.json({ ok: false, message: "Messages aren't open yet, so this wasn't sent." }, { status: 503 });
  if (!rateLimit(`enquiry:${clientIp(req)}`, 4, 60 * 60_000)) {
    return NextResponse.json({ ok: false, message: "That's a lot of messages in an hour. Please try again later." }, { status: 429 });
  }
  const oneLine = (s: string) => s.replace(/\s+/g, " ");
  try {
    const { error } = await new Resend(key).emails.send({
      from: process.env.RESEND_FROM || `${TALKING_MAPS.name} <onboarding@resend.dev>`,
      to,
      replyTo: email,
      subject: `${about}: ${oneLine(place || name)}`,
      text: [`From: ${oneLine(name)} <${email}>`, ...(place ? [`Place: ${oneLine(place)}`] : []), "", message, ...(preview ? ["", "Their preview:", preview] : [])].join("\n"),
    });
    if (error) throw new Error(error.message);
  } catch (err) {
    console.error("[enquiry] not sent:", err instanceof Error ? err.message : "unknown error");
    return NextResponse.json({ ok: false, message: "That didn't send. Please try again in a few minutes." }, { status: 502 });
  }
  return NextResponse.json({ ok: true, message: "Sent. We'll reply by email." });
}
