import { route } from "@/lib/http";
import { readDb } from "@/lib/store";
import { recentVisits } from "@/lib/visits";
import { buildWorldFeed, safeZone } from "@/lib/world/feed";

// The live feed for "HQ in 3D" (/hq): today's orders, revenue, visitors,
// onboarding and activity, in the shape the 3D page reads. ?tz= is the
// viewer's time zone, so "today" is their today. Behind the sign-in.

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const tz = safeZone(new URL(req.url).searchParams.get("tz"));
  const [db, visits] = await Promise.all([readDb(), recentVisits().catch(() => [])]);
  return Response.json(buildWorldFeed({ db, visits, now: Date.now(), tz }), { headers: { "cache-control": "private, no-store" } });
});
