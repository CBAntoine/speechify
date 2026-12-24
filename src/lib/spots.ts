"use client";

/**
 * Turns what a player says ("the egg nest", "Crosstown", "the nearest Pay 'n' Spray",
 * "Ocean Drive", "here") into a spot on the map, and plans routes between spots.
 * Order: exact pin id → region name → in-game place → the nearest one of a kind → clear pin-name
 * match → one item of a set → a shop, building or street by its name in the game → real-world
 * street or landmark (geocoder) → loose pin match.
 */
import { LOCATIONS, PLACES, REGIONS, isPlaced, locationById, placeByName, regionById, searchLocations } from "./data";
import { gameNames, normalize, plainText, realAddress } from "./find.ts";
import type { GameStreet, NamedPlace } from "./gazetteer.ts";
import { directRoute, formatDistance, formatDuration, haversineM, type GeocodeHit, type LngLat, type RouteResult, type TravelMode } from "./geo-utils";
import { orderStops } from "./hunt.ts";
import { mapStore, type MapState, type PlaceFocus, type RouteEnd } from "./map-store";
import { namedFocus, namedSoon, showStreet } from "./named-places";
import { pinsNear } from "./near";
import { nearIn } from "./near-ask.ts";
import { isKind, pickNamed, pickNearest, type Closest } from "./place-talk.ts";
import { progress } from "./progress";
import { realByName, realFocus } from "./real-life";
import { itemFinder, itemKey, itemTitle, itemsOf, spreadKm, type SetItem } from "./set-items.ts";
import type { GamePlace, MapLocation, Region, RegionId } from "./types";

export type Spot =
  | { ok: true; kind: "pin"; loc: MapLocation & { lng: number; lat: number }; end: RouteEnd }
  | { ok: true; kind: "item"; item: SetItem; end: RouteEnd }
  | { ok: true; kind: "region"; region: Region; end: RouteEnd }
  | { ok: true; kind: "place"; place: PlaceFocus; end: RouteEnd }
  | { ok: true; kind: "street"; street: GameStreet; end: RouteEnd }
  | { ok: true; kind: "here"; end: RouteEnd }
  | { ok: false; reason: "unplaced"; loc: MapLocation }
  | { ok: false; reason: "not_found" | "unavailable"; query: string };

/** Single items of the sets: one mural, one car, one shop. */
export const setItems = itemFinder(LOCATIONS);

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const STOP = new Set(["the", "a", "an", "at", "on", "in", "of", "and", "to", "near", "by", "spot", "place", "pin", "location", "one", "that"]);
const words = (s: string) => norm(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w));
const AREA = new Set(["neighborhood", "town", "city", "island", "region", "county"]);
const HERE = /^(here|this( spot| place| pin)?|current( spot| location| view)?|where i am|my (spot|location|position)|the map|map cent(er|re))$/;

/** The words that only say where: "ocean" and "beach" of "a hotel in Ocean Beach". */
function whereWords(q: string): Set<string> {
  const t = ` ${norm(q)} `;
  return new Set(PLACES.filter((p) => AREA.has(p.type)).flatMap((p) => [p.name, ...(p.aliases ?? [])]).filter((n) => t.includes(` ${norm(n)} `)).flatMap(words));
}

function strongPinMatch(q: string): MapLocation | undefined {
  const qw = words(q);
  if (!qw.length) return undefined;
  let best: MapLocation | undefined;
  let bestScore = 0;
  const where = whereWords(q);
  const what = qw.filter((w) => !where.has(w));
  for (const l of LOCATIONS) {
    const hay = norm(`${l.name} ${l.id.replace(/-/g, " ")} ${(l.tags ?? []).join(" ")}`);
    // Being in the right district isn't enough.
    if (what.length && !what.some((w) => hay.includes(w))) continue;
    const score = qw.filter((w) => hay.includes(w)).length / qw.length;
    if (score > bestScore) {
      best = l;
      bestScore = score;
    }
  }
  return bestScore >= 0.99 || (bestScore >= 0.66 && qw.length >= 3) ? best : undefined;
}

/** Only an exact region name or id counts: "Vice City", "vice-city", "the Keys". */
function exactRegion(q: string): Region | undefined {
  const n = norm(q).replace(/^the /, "");
  return REGIONS.find((r) => [r.id, r.name, r.name.replace(/^(leonida|mount|port) /i, "")].some((v) => norm(v) === n));
}

/** "Ocean Drive, Vice City" → "Ocean Drive": in-game names mean nothing to a real-world geocoder. */
function stripRegionNames(q: string): string {
  let out = q;
  for (const r of REGIONS) {
    out = out.replace(new RegExp(`\\b${r.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), " ");
  }
  return out.replace(/\s*,\s*(,\s*)*/g, ", ").replace(/^[\s,]+|[\s,]+$/g, "").replace(/\s{2,}/g, " ");
}

// ---------- Regions (point in polygon) and nearby pins ----------

type Ring = LngLat[];
let regionShapes: Promise<{ id: RegionId; polys: Ring[][] }[]> | null = null;

function loadRegionShapes() {
  regionShapes ??= fetch("/geo/regions.geojson")
    .then((r) => r.json())
    .then((fc: { features: { properties: { id: RegionId }; geometry: { type: string; coordinates: unknown } }[] }) =>
      fc.features.map((f) => ({
        id: f.properties.id,
        polys: (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates) as Ring[][],
      })),
    )
    .catch(() => []);
  return regionShapes;
}

function inRing([x, y]: LngLat, ring: Ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export async function regionAt(p: LngLat): Promise<RegionId | null> {
  for (const r of await loadRegionShapes()) {
    if (r.polys.some(([outer, ...holes]) => inRing(p, outer) && !holes.some((h) => inRing(p, h)))) return r.id;
  }
  return null;
}

/** An in-game place as something the map can fly to and explain. */
export function gamePlaceFocus(p: GamePlace): PlaceFocus {
  const dLat = p.radiusKm / 110.574;
  const dLng = p.radiusKm / (111.32 * Math.cos((p.lat * Math.PI) / 180));
  const name = normalize(p.name);
  const here = LOCATIONS.filter((l) => l.place && normalize(l.place) === name).map((l) => l.id);
  const near = pinsNear([p.lng, p.lat], Math.max(3, p.radiusKm * 1.5));
  return {
    name: p.name,
    label: p.parent ?? regionById(p.region)?.name ?? "Leonida",
    lng: p.lng,
    lat: p.lat,
    kind: p.type,
    bbox: [p.lng - dLng, p.lat - dLat, p.lng + dLng, p.lat + dLat],
    region: p.region,
    nearby: [...new Set([...here, ...near])],
    about: p.about,
    inGame: true,
  };
}

// ---------- Focus history (for "route from where I was") ----------

let current: RouteEnd | null = null;
let previous: RouteEnd | null = null;

function focusOf(s: MapState): RouteEnd | null {
  if (s.place) return { name: s.place.name, lng: s.place.lng, lat: s.place.lat };
  const loc = s.selectedId ? locationById(s.selectedId) : undefined;
  const item = loc && s.selectedItem != null ? setItems.byKey(`${loc.id}/${s.selectedItem}`) : null;
  if (item) return itemEnd(item);
  if (loc && spreadKm(loc) > 12) return null; // a statewide set isn't somewhere you can stand
  return loc && isPlaced(loc) ? { name: loc.name, lng: loc.lng, lat: loc.lat, locationId: loc.id } : null;
}

/** Called by the map whenever the selection changes. */
export function trackFocus(s: MapState) {
  const next = focusOf(s);
  if (!next) return;
  if (current && haversineM([current.lng, current.lat], [next.lng, next.lat]) > 60) previous = current;
  current = next;
}

export const previousFocus = () => previous;

// ---------- Resolution ----------

async function geocode(q: string): Promise<GeocodeHit | null | "unavailable"> {
  try {
    const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
    const data = (await res.json()) as { ok: boolean; results?: GeocodeHit[] };
    if (!data.ok) return "unavailable";
    return data.results?.[0] ?? null;
  } catch {
    return "unavailable";
  }
}

const itemEnd = (x: SetItem): RouteEnd => ({ name: itemTitle(x), lng: x.point.lng, lat: x.point.lat });
const itemSpot = (item: SetItem): Spot => ({ ok: true, kind: "item", item, end: itemEnd(item) });

/** A find, or one item of a set, from an id, an item key or a spoken name. */
export function resolveFind(raw: string): { loc: MapLocation; item?: SetItem } | null {
  const q = raw.trim();
  const direct = locationById(q);
  if (direct) return { loc: direct };
  const key = setItems.byKey(q);
  if (key) return { loc: key.loc, item: key };
  const words = q.replace(/[-_/]/g, " ");
  const strong = strongPinMatch(words);
  const item = setItems.named(words, { near: whereNow() });
  if (item && (!strong || strong.id === item.loc.id)) return { loc: item.loc, item };
  const loc = strong ?? searchLocations({ query: words })[0];
  return loc ? { loc } : null;
}

/** What the player is looking at: the open spot, else the middle of the map once it shows a town or closer. */
function whereNow(): LngLat | undefined {
  const at = focusOf(mapStore.get());
  if (at) return [at.lng, at.lat];
  const v = mapStore.view();
  return v.zoom >= 8 ? v.center : undefined;
}

const pinSpot = (loc: MapLocation & { lng: number; lat: number }): Spot => ({
  ok: true,
  kind: "pin",
  loc,
  end: { name: loc.name, lng: loc.lng, lat: loc.lat, locationId: loc.id },
});

/** A shop, a building or a street of the game. */
function namedSpot(x: NamedPlace | GameStreet): Spot {
  const end: RouteEnd = { name: x.name, lng: x.lng, lat: x.lat };
  return "count" in x ? { ok: true, kind: "street", street: x, end } : { ok: true, kind: "place", place: namedFocus(x), end };
}

const closestSpot = (x: Closest): Spot => ("item" in x ? itemSpot(x.item) : "find" in x ? pinSpot({ ...x.find, lng: x.lng, lat: x.lat }) : namedSpot(x.named));

/** `from`: where "the nearest" is measured from. `sure`: only what goes by that name, not the find with the most words in common. */
export async function resolveSpot(raw: string, from?: LngLat, opts: { sure?: boolean } = {}): Promise<Spot> {
  const near = () => from ?? whereNow();
  // "Miami" is Vice City on this map. A full address keeps its real names for the geocoder.
  const asked = raw.trim();
  const shops = () => namedSoon(4000);
  if (asked.startsWith("@")) {
    const g = await shops();
    const known = g && pickNamed(g, asked, { only: "key" });
    return known ? namedSpot(known) : { ok: false, reason: "not_found", query: "that place" };
  }
  const twin = gameNames(norm(asked));
  const q = twin !== norm(asked) && (exactRegion(twin) || placeByName(twin)) ? twin : asked;
  const v = mapStore.view();
  if (!q || HERE.test(norm(q))) {
    const here = focusOf(mapStore.get()) ?? { name: "the middle of your map", lng: v.center[0], lat: v.center[1] };
    return { ok: true, kind: "here", end: here };
  }

  const byId = locationById(q);
  if (byId) return isPlaced(byId) ? pinSpot(byId) : { ok: false, reason: "unplaced", loc: byId };
  const byKey = setItems.byKey(q);
  if (byKey) return itemSpot(byKey);

  const region = exactRegion(q);
  if (region) return { ok: true, kind: "region", region, end: { name: region.name, lng: region.label[0], lat: region.label[1] } };

  const game = placeByName(q);
  if (game) return { ok: true, kind: "place", place: gamePlaceFocus(game), end: { name: game.name, lng: game.lng, lat: game.lat } };

  if (/\b(nearest|closest)\b/i.test(q)) {
    const g = await shops();
    // "The nearest gun store to Ocean Drive" is measured from there. Districts come next: a gas station can be in one.
    for (const x of nearIn(plainText(asked))) {
      const what = x.what.replace(/\b(the|nearest|closest)\b/g, " ").trim();
      const area = gameNames(x.near);
      if (!x.nearest || !x.sure || exactRegion(area) || placeByName(area) || placeByName(`the ${area}`)) continue;
      const kind = !!g && isKind(g, what);
      if (!kind && !setItems.nearest(what, v.center)) continue;
      const at = await resolveSpot(x.near, from, { sure: true });
      if (!at.ok) return at;
      const beside = at.end;
      const best = kind ? pickNearest(g, `nearest ${what}`, undefined, locationById, progress.get().found, { beside }) : null;
      const close = best ? null : setItems.nearest(what, [beside.lng, beside.lat]);
      if (best || close) return best ? closestSpot(best) : itemSpot(close!);
    }
    const best = g && pickNearest(g, q, near() ?? v.center, locationById, progress.get().found);
    if (best) return closestSpot(best);
    const close = setItems.nearest(q.replace(/\b(the|nearest|closest)\b/gi, " "), near() ?? v.center);
    if (close) return itemSpot(close);
  }

  const strong = strongPinMatch(q);
  if (strong) return isPlaced(strong) ? pinSpot(strong) : { ok: false, reason: "unplaced", loc: strong };

  const item = setItems.named(q, { near: near() });
  const g = await shops();
  // The Fleeca in Ocean Beach, not the Lombank across the street from it.
  const shop = item && !words(q).every((w) => norm(itemTitle(item)).includes(w)) && g ? pickNamed(g, q, { here: near() }) : null;
  if (shop) return namedSpot(shop);
  if (item) return itemSpot(item);

  const real = realByName(asked);
  if (real) return { ok: true, kind: "place", place: realFocus(real), end: { name: real.real, lng: real.lng, lat: real.lat } };

  const named = g && pickNamed(g, q, { here: near(), part: !/^\d+ /.test(asked) });
  if (named) return namedSpot(named);

  const address = realAddress(asked);
  const hit = await geocode(stripRegionNames(address) || address);
  if (hit && hit !== "unavailable") {
    const p: LngLat = [hit.lng, hit.lat];
    const place: PlaceFocus = {
      name: hit.name,
      label: hit.label,
      lng: hit.lng,
      lat: hit.lat,
      kind: hit.kind,
      bbox: hit.bbox,
      region: await regionAt(p),
      nearby: pinsNear(p),
    };
    return { ok: true, kind: "place", place, end: { name: hit.name, lng: hit.lng, lat: hit.lat } };
  }

  // A street number that isn't on the map is a miss, not the find with the most words in common.
  const loose = opts.sure || /^\d+ /.test(asked) ? undefined : searchLocations({ query: q })[0];
  if (loose) return isPlaced(loose) ? pinSpot(loose) : { ok: false, reason: "unplaced", loc: loose };
  return { ok: false, reason: hit === "unavailable" ? "unavailable" : "not_found", query: q };
}

/** Fly to one item of a set and open its card, with the set's list beside it. */
export function showItem({ loc, i, point }: SetItem, opts: { fly?: boolean } = {}) {
  mapStore.selectItem(loc.id, i, opts.fly === false ? undefined : { at: [point.lng, point.lat], zoom: 15.5 });
}

/** Fly to a spot and open its popup. */
export function showSpot(spot: Spot & { ok: true }, opts: { fly?: boolean } = {}) {
  if (spot.kind === "pin") mapStore.selectLocation(spot.loc.id, opts);
  else if (spot.kind === "item") showItem(spot.item, opts);
  else if (spot.kind === "region") mapStore.selectRegion(spot.region.id, opts);
  else if (spot.kind === "place") mapStore.focusPlace(spot.place, opts);
  else if (spot.kind === "street") showStreet(spot.street);
}

// ---------- Routing ----------

export async function fetchRoute(from: RouteEnd, to: RouteEnd, mode: TravelMode): Promise<RouteResult> {
  try {
    const res = await fetch(`/api/route?from=${from.lng},${from.lat}&to=${to.lng},${to.lat}&mode=${mode}`);
    if (res.ok) return (await res.json()) as RouteResult;
  } catch {
    /* fall through to a straight line */
  }
  return directRoute([from.lng, from.lat], [to.lng, to.lat], mode);
}

export async function drawRoute(from: RouteEnd, to: RouteEnd, mode: TravelMode = "driving") {
  const route = await fetchRoute(from, to, mode);
  mapStore.setRoute({ ...route, from, to });
  return route;
}

/** Pins as route stops, unplaced ones left out. */
const asStops = (ids: string[]): RouteEnd[] =>
  ids
    .map((id) => locationById(id))
    .filter((l): l is MapLocation & { lng: number; lat: number } => !!l && isPlaced(l))
    .map((l) => ({ name: l.name, lng: l.lng, lat: l.lat, locationId: l.id }));

/** Draws one route through every stop, in the order given. */
export async function drawHunt(ids: string[], mode: TravelMode = "driving") {
  const stops = asStops(ids);
  if (!stops.length) return null;
  if (stops.length === 1) {
    mapStore.clearRoute();
    mapStore.selectLocation(stops[0].locationId!);
    return null;
  }
  const from = stops[0];
  const to = stops[stops.length - 1];
  let route: RouteResult | null = null;
  try {
    const res = await fetch(`/api/route?stops=${stops.map((p) => `${p.lng},${p.lat}`).join(";")}&mode=${mode}`);
    if (res.ok) route = (await res.json()) as RouteResult;
  } catch {
    /* fall through to straight lines */
  }
  if (!route) {
    const legs = stops.slice(1).map((p, i) => directRoute([stops[i].lng, stops[i].lat], [p.lng, p.lat], mode));
    route = {
      ...legs[0],
      distanceM: legs.reduce((n, l) => n + l.distanceM, 0),
      durationS: legs.reduce((n, l) => n + (l.durationS ?? 0), 0),
      coords: legs.flatMap((l) => l.coords),
    };
  }
  mapStore.setRoute({ ...route, from, to, stops });
  return route;
}

/** The shortest sensible order for these pins, starting nearest to where the map is. */
export function orderHunt(ids: string[]): string[] {
  return orderStops(asStops(ids), mapStore.view().center).map((s) => s.locationId!);
}

export function describeRoute(route: RouteResult, from: RouteEnd, to: RouteEnd) {
  return {
    from: from.name,
    to: to.name,
    distance: formatDistance(route.distanceM),
    time: route.durationS != null ? `${route.approximate ? "about " : ""}${formatDuration(route.durationS)}` : null,
    mode: route.mode,
    via: route.via,
    first_steps: route.steps.slice(0, 4).map((s) => `${s.text}${s.distanceM > 30 ? ` (${formatDistance(s.distanceM)})` : ""}`),
    straight_line_only: route.approximate,
    note: route.approximate
      ? "Live street routing didn't answer, so the map shows a straight line. Say so."
      : "Route follows real-world roads on the stand-in map; the in-game streets differ, so treat it as a guide.",
  };
}

/** Plan a route from origin (or the best guess at where the player is) to destination. */
export async function planRoute(destination: string, origin: string | undefined, mode: TravelMode) {
  const start = origin?.trim() ? await resolveSpot(origin) : null;
  // "From the Hoodwinks Bar to the nearest gas station": nearest to the bar.
  const dest = await resolveSpot(destination, start?.ok ? [start.end.lng, start.end.lat] : undefined);
  if (!dest.ok) return { ok: false as const, problem: dest };
  // "Route me here" is to the open popup. Without one there's nowhere to go.
  if (dest.kind === "here" && !focusOf(mapStore.get())) return { ok: false as const, problem: { ok: false as const, reason: "not_found" as const, query: destination } };

  // "Route me to the paint shops" means the closest one, not the middle of the state.
  const choices = dest.kind === "pin" && spreadKm(dest.loc) > 12 ? itemsOf(dest.loc) : [];
  const gap = (a: RouteEnd, b: RouteEnd) => haversineM([a.lng, a.lat], [b.lng, b.lat]);
  const endFor = (start: RouteEnd): RouteEnd => {
    if (!choices.length) return dest.end;
    const found = progress.get().found;
    const away = choices.filter((x) => gap(start, itemEnd(x)) > 60);
    const left = away.filter((x) => !found.has(itemKey(x)));
    return (left.length ? left : away).map(itemEnd).sort((a, b) => gap(start, a) - gap(start, b))[0] ?? dest.end;
  };

  let from: RouteEnd | null = null;
  let originNote: string | undefined;
  if (start) {
    if (!start.ok) return { ok: false as const, problem: start };
    from = start.end;
  } else {
    // What's on screen now. If that's the destination ("route me there"), what they looked at before it.
    const candidates = [focusOf(mapStore.get()), current, previous].filter((c): c is RouteEnd => !!c);
    from = candidates.find((c) => gap(c, endFor(c)) > 60) ?? null;
    originNote = from ? `No start point given, so the route starts at ${from.name}, the last spot they looked at.` : undefined;
  }
  const to = from ? endFor(from) : dest.end;
  if (!from || gap(from, to) < 60) return { ok: false as const, needOrigin: true as const, to: to.name };

  const route = await drawRoute(from, to, mode);
  return { ok: true as const, route, summary: { ...describeRoute(route, from, to), origin_note: originNote } };
}
