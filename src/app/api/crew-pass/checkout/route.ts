import { NextResponse } from "next/server";
import { createCheckout, crewConfigured } from "@/lib/server/crew";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { SITE } from "@/lib/site";

export const dynamic = "force-dynamic";

/** The "Get Crew Pass" button posts here and is sent on to Stripe's checkout page. */
export async function POST(req: Request) {
  const back = (why: string) => NextResponse.redirect(`${SITE.url}/crew-pass?checkout=${why}`, 303);
  if (!crewConfigured()) return back("closed");
  if (!rateLimit(`checkout:${clientIp(req)}`, 10, 10 * 60_000)) return back("busy");
  try {
    return NextResponse.redirect(await createCheckout(), 303);
  } catch (err) {
    console.error("[crew] checkout failed", err);
    return back("failed");
  }
}
