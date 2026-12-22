import { NextResponse } from "next/server";
import { SITE } from "@/lib/site";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { directRoute, fromOsrm, haversineM, inFlorida, parseLngLat, type LngLat, type OsrmResponse, type RouteResult, type TravelMode } from "@/lib/geo-utils";

export const dynamic = "force-dynamic";

/**
 * Street routing for the game map's stand-in Florida and for the talking maps (© OpenStreetMap).
 * Proxies any OSRM-compatible server so the browser never depends on one host:
 * set ROUTING_URL_DRIVING / _WALKING / _CYCLING to your own OSRM or a paid
 * provider. The defaults are the FOSSGIS public servers, which are meant for
 * light use; cache hits (CDN + memory) keep repeated pin-to-pin routes free.
 * If routing fails, the answer is a clearly flagged straight line.
 */
const ROUTERS: Record<TravelMode, string> = {
  driving: process.env.ROUTING_URL_DRIVING || "https://routing.openstreetmap.de/routed-car",
  walking: process.env.ROUTING_URL_WALKING || "https://routing.openstreetmap.de/routed-foot",
  cycling: process.env.ROUTING_URL_CYCLING || "https://routing.openstreetmap.de/routed-bike",
};

const cache = new Map<string, RouteResult>();
const CACHE_MAX = 500;

function remember(key: string, value: RouteResult) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
}

/** A hunt's worth of stops. Keeps one request from asking the public router for a huge job. */
const MAX_STOPS = 25;

/** ?from=lng,lat&to=lng,lat for a simple route, or ?stops=lng,lat;lng,lat;… for a hunt. */
function readPoints(q: URLSearchParams): LngLat[] | null {
  const stops = q.get("stops");
  const raw = stops ? stops.split(";") : [q.get("from"), q.get("to")];
  if (raw.length < 2 || raw.length > MAX_STOPS) return null;
  const points = raw.map(parseLngLat);
  return points.every((p) => p !== null) ? (points as LngLat[]) : null;
}

/** Straight lines between the stops, for when no router answers. */
function directThrough(points: LngLat[], mode: TravelMode): RouteResult {
  const legs = points.slice(1).map((p, i) => directRoute(points[i], p, mode));
  return {
    ...legs[0],
    distanceM: legs.reduce((n, l) => n + l.distanceM, 0),
    durationS: legs.reduce((n, l) => n + (l.durationS ?? 0), 0),
    coords: legs.flatMap((l) => l.coords),
  };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const points = readPoints(url.searchParams);
  const modeParam = url.searchParams.get("mode");
  const mode: TravelMode = modeParam === "walking" || modeParam === "cycling" ? modeParam : "driving";
  if (!points) return NextResponse.json({ ok: false, error: `Send from and to, or 2 to ${MAX_STOPS} stops, as lng,lat` }, { status: 400 });
  // Talking maps can be anywhere, but nobody needs a route across a continent from a public router.
  if (!points.every(inFlorida) && points.slice(1).reduce((m, p, i) => m + haversineM(points[i], p), 0) > 400_000) {
    return NextResponse.json({ ok: false, error: "That route is too long for this map." }, { status: 400 });
  }
  if (!rateLimit(`route:${clientIp(req)}`, 30, 60_000)) {
    return NextResponse.json({ ok: false, error: "Too many route requests. Try again in a minute." }, { status: 429 });
  }

  const path = points.map((p) => p.join(",")).join(";");
  const key = `${mode}:${path}`;
  const hit = cache.get(key);
  const headers = { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" };
  if (hit) return NextResponse.json(hit, { headers });

  let result: RouteResult | null = null;
  try {
    const ctrl = AbortSignal.timeout(8000);
    const res = await fetch(
      `${ROUTERS[mode]}/route/v1/driving/${path}?overview=full&geometries=geojson&steps=true&alternatives=false`,
      { headers: { "User-Agent": `${SITE.name}/1.0 (+${SITE.url})`, Referer: SITE.url }, signal: ctrl },
    );
    if (res.ok) result = fromOsrm((await res.json()) as OsrmResponse, mode);
    else console.warn(`[route] router answered ${res.status}`);
  } catch (err) {
    console.warn(`[route] router unreachable: ${(err as Error).message}`);
  }

  if (result) {
    remember(key, result);
    return NextResponse.json(result, { headers });
  }
  // Don't let the CDN pin a fallback: the router may be back in a minute.
  return NextResponse.json(directThrough(points, mode), { headers: { "Cache-Control": "no-store" } });
}
