import { NextResponse } from "next/server";
import { SITE } from "@/lib/site";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { ROUTERS } from "@/lib/server/routers";
import { FLORIDA_BBOX, fromNominatim, frontDoor, roadOf, type GeocodeHit, type NearbyWay, type NominatimHit } from "@/lib/geo-utils";

export const dynamic = "force-dynamic";

/**
 * Finds real-world streets, neighbourhoods and landmarks: on the stand-in map by default, or
 * anywhere in the world with &anywhere=1, for people making a talking map of their own places.
 * Speaks the Nominatim search API (OpenStreetMap). Set GEOCODER_URL to your
 * own Nominatim or a compatible paid host (e.g. LocationIQ) for heavy traffic;
 * the public default allows about one request per second, so requests are
 * spaced out and every answer is cached.
 */
const GEOCODER = (process.env.GEOCODER_URL || "https://nominatim.openstreetmap.org").replace(/\/$/, "");
const GEOCODER_KEY = process.env.GEOCODER_KEY; // LocationIQ-style ?key=

const cache = new Map<string, GeocodeHit[]>();
let nextSlot = 0;

async function politeFetch(url: string) {
  // One request per second per server instance, as the public policy asks.
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + 1100;
  if (wait > 4000) throw new Error("geocoder busy");
  if (wait) await new Promise((r) => setTimeout(r, wait));
  return fetch(url, {
    headers: { "User-Agent": `${SITE.name}/1.0 (+${SITE.url})`, Referer: SITE.url, "Accept-Language": "en" },
    signal: AbortSignal.timeout(7000),
  });
}

/** Moves a building's pin to its side of the street, for maps that send people there. Best effort. */
async function atTheDoor(hit: GeocodeHit, road: string | undefined): Promise<GeocodeHit> {
  if (!road) return hit;
  try {
    const res = await fetch(`${ROUTERS.walking}/nearest/v1/driving/${hit.lng},${hit.lat}?number=50`, {
      headers: { "User-Agent": `${SITE.name}/1.0 (+${SITE.url})`, Referer: SITE.url },
      signal: AbortSignal.timeout(3000),
    });
    const { waypoints = [] } = (res.ok ? await res.json() : {}) as { waypoints?: NearbyWay[] };
    const [lng, lat] = frontDoor([hit.lng, hit.lat], road, waypoints);
    return { ...hit, lng, lat };
  } catch {
    return hit;
  }
}

export async function GET(req: Request) {
  const search = new URL(req.url).searchParams;
  const anywhere = search.get("anywhere") === "1";
  const q = search.get("q")?.trim().slice(0, anywhere ? 200 : 120) ?? "";
  if (q.length < 2) return NextResponse.json({ ok: false, error: "q is required" }, { status: 400 });
  if (!rateLimit(`geocode:${clientIp(req)}`, anywhere ? 45 : 20, 60_000)) {
    return NextResponse.json({ ok: false, error: "Too many searches. Try again in a minute." }, { status: 429 });
  }
  const key = `${anywhere ? "world:" : ""}${q.toLowerCase()}`;
  const headers = { "Cache-Control": "public, s-maxage=604800, stale-while-revalidate=2592000" };
  const hit = cache.get(key);
  if (hit) return NextResponse.json({ ok: true, results: hit }, { headers });

  const b = FLORIDA_BBOX;
  const params = new URLSearchParams({
    q,
    format: "jsonv2",
    addressdetails: "1",
    limit: anywhere ? "1" : "5",
    ...(anywhere ? {} : { countrycodes: "us", viewbox: `${b.west},${b.north},${b.east},${b.south}`, bounded: "1" }),
  });
  if (GEOCODER_KEY) params.set("key", GEOCODER_KEY);
  try {
    const url = `${GEOCODER}/search?${params}`;
    let res = await politeFetch(url);
    // The public server's edge sometimes turns a request away for no reason (HTTP 629, Retry-After 0). Ask once more, in turn.
    if (res.status >= 500) res = await politeFetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = (await res.json()) as NominatimHit[];
    let results: GeocodeHit[] = fromNominatim(raw, q);
    if (anywhere) results = await Promise.all(results.map((hit, i) => atTheDoor(hit, roadOf(raw[i]))));
    if (cache.size > 1000) cache.delete(cache.keys().next().value!);
    cache.set(key, results);
    return NextResponse.json({ ok: true, results }, { headers });
  } catch (err) {
    console.warn(`[geocode] ${(err as Error).message}`);
    return NextResponse.json({ ok: false, error: "Place search is unavailable right now.", results: [] }, { status: 503 });
  }
}
