import { NextResponse } from "next/server";
import { isPlanId } from "@/lib/plans.ts";
import { createCheckoutSession, stripeEnabled } from "@/lib/server/stripe.ts";
import { clientIp, rateLimit } from "@/lib/server/rate-limit.ts";
import { siteOrigin } from "@/lib/server/origin.ts";

export const dynamic = "force-dynamic";

/** Starts a Stripe Checkout for a Santa call pass. The parent must confirm they're the parent or guardian. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { plan?: unknown; guardian?: unknown };
  if (body.guardian !== true) {
    return NextResponse.json({ ok: false, message: "Please confirm you're the child's parent or guardian." }, { status: 400 });
  }
  const plan = isPlanId(body.plan) ? body.plan : "single";

  if (!rateLimit(`checkout:${clientIp(req)}`, 15, 60 * 60_000)) {
    return NextResponse.json({ ok: false, message: "Too many tries from this network. Please wait a little and try again." }, { status: 429 });
  }
  if (!stripeEnabled()) {
    return NextResponse.json(
      { ok: false, error: "payments_off", message: "Bookings open very soon! Payments aren't switched on yet." },
      { status: 503 },
    );
  }

  try {
    const session = await createCheckoutSession(plan, siteOrigin(req));
    return NextResponse.json({ ok: true, url: session.url });
  } catch (err) {
    console.error("[checkout]", err);
    return NextResponse.json({ ok: false, message: "The elves couldn't open the checkout. Please try again in a moment." }, { status: 502 });
  }
}
