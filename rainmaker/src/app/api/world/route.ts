import { BUILD } from "@/lib/build";
import { integrations } from "@/lib/config";
import { route } from "@/lib/http";
import { readDb } from "@/lib/store";
import { recentVisits } from "@/lib/visits";
import { buildWorldFeed, safeZone } from "@/lib/world/feed";

// The live feed for "HQ in 3D" (/hq): today's orders, revenue, visitors,
// onboarding and activity, in the shape the 3D page reads. ?tz= is the
// viewer's time zone, so "today" is their today. `build` names the version
// now live, so a page left open reloads itself after an update. Behind the
// sign-in.

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const tz = safeZone(new URL(req.url).searchParams.get("tz"));
  const [db, visits] = await Promise.all([readDb(), recentVisits().catch(() => [])]);
  const i = integrations();
  // Test mode: every connected provider is a test account (a test Stripe key, PayPal's sandbox).
  const test = (i.stripe || i.paypal) && (!i.stripe || i.stripeMode === "test") && (!i.paypal || i.paypalMode === "sandbox");
  const feed = buildWorldFeed({ db, visits, now: Date.now(), tz, setup: { payments: i.stripe || i.paypal, test } });
  return Response.json({ ...feed, build: BUILD }, { headers: { "cache-control": "private, no-store" } });
});
