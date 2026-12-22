import regionsJson from "@data/regions.json";
import locationsJson from "@data/locations.json";
import tipsJson from "@data/tips.json";
import newsJson from "@data/news.json";
import gearJson from "@data/gear.json";
import geoMetaJson from "@data/geo-meta.json";
import placesJson from "@data/places.json";
import { TextIndex, normalize as norm } from "./find.ts";
import { formatDistance } from "./geo-utils.ts";
import { shortName, subtitle } from "./names.ts";
import type {
  CategoryId,
  Confidence,
  GamePlace,
  GearItem,
  MapLocation,
  NewsFile,
  NewsItem,
  Region,
  RegionId,
  SetPoint,
  Tip,
  TipTopic,
} from "./types";

export const REGIONS = regionsJson as Region[];
export const LOCATIONS = locationsJson as MapLocation[];
export const TIPS = tipsJson as Tip[];
export const NEWS = newsJson as NewsFile;
export const GEAR = gearJson as GearItem[];
/** In-game places and their stand-in points on the real-world map. */
export const PLACES = placesJson as GamePlace[];

export const GEO = geoMetaJson as unknown as {
  bbox: [number, number, number, number];
  imageBounds: { west: number; east: number; north: number; south: number };
  preview: { width: number; height: number };
  grid: { west: number; east: number; north: number; south: number; cols: number; rows: number };
  regionBounds: Record<string, [number, number, number, number]>;
  home: { west: number; south: number; east: number; north: number };
  attribution: string[];
};

export const CATEGORIES: Record<CategoryId, { label: string; plural: string; color: string }> = {
  secret: { label: "Secret", plural: "Secret missions & mysteries", color: "#ff4f9a" },
  "easter-egg": { label: "Easter egg", plural: "Easter eggs", color: "#b18cff" },
  safe: { label: "Safe", plural: "Safes & codes", color: "#ff9f43" },
  collectible: { label: "Loot", plural: "Collectibles & loot", color: "#ffd166" },
  wildlife: { label: "Wildlife", plural: "Animals & fishing", color: "#6dfc9b" },
  vehicle: { label: "Vehicle", plural: "Cars, boats & planes", color: "#4db2ff" },
  mission: { label: "Side mission", plural: "Side missions", color: "#25e2d0" },
  money: { label: "Money", plural: "Money spots", color: "#c3f55a" },
  story: { label: "Story", plural: "Story & safehouses", color: "#e9ecff" },
  service: { label: "Service", plural: "Shops & services", color: "#8ea6ff" },
  tip: { label: "Tip", plural: "Tips on the map", color: "#25e2d0" },
};

export const CONFIDENCE: Record<Confidence, { label: string; short: string; color: string; help: string }> = {
  confirmed: {
    label: "Confirmed",
    short: "Confirmed",
    color: "#5cffb0",
    help: "Verified in-game by a reputable outlet or official source.",
  },
  reported: {
    label: "Reported",
    short: "Reported",
    color: "#ffc24d",
    help: "Reported by players or guides; not yet independently verified.",
  },
  theory: {
    label: "Theory",
    short: "Theory",
    color: "#9aa8d6",
    help: "Our informed inference from series history and geography. Where to look, not a find.",
  },
};

export const TIP_TOPICS: Record<TipTopic, string> = {
  money: "Money",
  police: "Heat & police",
  combat: "Combat & Focus",
  exploration: "Exploration",
  vehicles: "Vehicles",
  settings: "Setup",
  story: "Story & saves",
};

export const regionById = (id: string | null | undefined): Region | undefined =>
  REGIONS.find((r) => r.id === id);

const LOCATION_IDS = new Map(LOCATIONS.map((l) => [l.id, l]));
export const locationById = (id: string | null | undefined): MapLocation | undefined => (id ? LOCATION_IDS.get(id) : undefined);

const PLACE_NAMES = new Map(PLACES.flatMap((p) => [p.name, ...(p.aliases ?? [])].map((n) => [norm(n), p] as const)));
export const placeById = (id: string | null | undefined): GamePlace | undefined => PLACES.find((p) => p.id === id);
/** An in-game place by exact name or alias ("Crosstown", "the Stockyard"). */
export const placeByName = (name: string | null | undefined): GamePlace | undefined =>
  name ? (PLACE_NAMES.get(norm(name)) ?? PLACE_NAMES.get(norm(name).replace(/^the /, ""))) : undefined;

export const isPlaced = (l: MapLocation): l is MapLocation & { lng: number; lat: number } =>
  l.placement !== "unplaced" && typeof l.lng === "number" && typeof l.lat === "number";

export type PlacedItem = SetPoint & { lng: number; lat: number; i: number };
/** The items of a set that are on the map, each with its number in the set. */
export const placedItems = (l: MapLocation): PlacedItem[] =>
  (l.points ?? []).flatMap((p, i) => (typeof p.lng === "number" && typeof p.lat === "number" ? [{ ...p, lng: p.lng, lat: p.lat, i }] : []));

/** A set with items too far apart to say it's in one place (about 60 km). */
export function isStatewide(l: MapLocation): boolean {
  const items = placedItems(l);
  if (items.length < 3) return false;
  const span = (xs: number[], km: number) => (Math.max(...xs) - Math.min(...xs)) * km;
  return Math.hypot(span(items.map((p) => p.lng), 97), span(items.map((p) => p.lat), 111)) > 60;
}

/** Where a find is, in the game's own words: "Crosstown, Vice City", "All over Leonida". */
export function whereIs(l: MapLocation): string {
  if (isStatewide(l)) return "All over Leonida";
  const p = placeByName(l.place);
  if (!p) return l.place ?? regionById(l.region)?.name ?? "Leonida";
  if (!p.parent || p.name.includes(p.parent)) return p.name;
  return p.parent.includes(p.name) ? p.parent : `${p.name}, ${p.parent}`;
}

/** How precise its pin is: "Exact spot", "Search zone 2 km across", "34 spots on the map". */
export function spotLabel(l: MapLocation): string {
  const items = placedItems(l).length;
  if (items > 1) return `${items} spots on the map`;
  if (!isPlaced(l)) return "No single spot";
  if (l.placement === "exact") return "Exact spot";
  return l.radiusKm ? `Search zone ${formatDistance(l.radiusKm * 2000)} across` : "Search zone";
}

/** Chart-style grid reference over the state, e.g. "H8" (columns A–J west→east, rows 1–10 north→south). */
export function gridRef(lng?: number, lat?: number): string | null {
  if (typeof lng !== "number" || typeof lat !== "number") return null;
  const g = GEO.grid;
  const c = Math.floor(((lng - g.west) / (g.east - g.west)) * g.cols);
  const r = Math.floor(((g.north - lat) / (g.north - g.south)) * g.rows);
  const col = String.fromCharCode(65 + Math.min(g.cols - 1, Math.max(0, c)));
  return `${col}${Math.min(g.rows, Math.max(1, r + 1))}`;
}

/** [west, south, east, north] for a region, from the build-time geodata. */
export function regionBounds(r: Region): [number, number, number, number] {
  return GEO.regionBounds[r.id] ?? [GEO.home.west, GEO.home.south, GEO.home.east, GEO.home.north];
}

/** Web Mercator helpers shared by the static previews. */
export const mercX = (lng: number) => (lng + 180) / 360;
export const mercY = (lat: number) => {
  const r = (lat * Math.PI) / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
};

/** Position of a coordinate inside the preview image, as fractions 0–1. */
export function previewFraction(lng: number, lat: number): { fx: number; fy: number } {
  const b = GEO.imageBounds;
  return {
    fx: (mercX(lng) - mercX(b.west)) / (mercX(b.east) - mercX(b.west)),
    fy: (mercY(lat) - mercY(b.north)) / (mercY(b.south) - mercY(b.north)),
  };
}

/** Approximate geodesic circle as a GeoJSON ring (for search zones). */
export function circleRing(lng: number, lat: number, km: number, steps = 72): [number, number][] {
  const dLat = km / 110.574;
  const dLng = km / (111.32 * Math.cos((lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    ring.push([lng + dLng * Math.cos(t), lat + dLat * Math.sin(t)]);
  }
  return ring;
}

let locationIndex: TextIndex<MapLocation> | null = null;
let tipIndex: TextIndex<Tip> | null = null;

function findLocations(query: string) {
  locationIndex ??= new TextIndex(LOCATIONS, (l) => [
    { text: shortName(l.name), weight: 4, name: true },
    { text: subtitle(l.name), weight: 2 },
    { text: l.id.replace(/-/g, " "), weight: 2.4 },
    { text: (l.tags ?? []).join(" "), weight: 2.4 },
    { text: `${l.place ?? ""} ${l.area ?? ""}`, weight: 1.6 },
    { text: (l.points ?? []).map((p) => `${p.name} ${p.place ?? ""}`).join(" "), weight: 1.1 },
    { text: (l.codes ?? []).map((c) => c.label).join(" "), weight: 1.1 },
    { text: l.summary, weight: 1.3 },
    { text: [...(l.rewards ?? []), ...l.details, ...(l.steps ?? [])].join(" "), weight: 0.5 },
    { text: `${CATEGORIES[l.category].label} ${regionById(l.region)?.name ?? ""}`, weight: 0.8 },
  ]);
  return locationIndex.search(query, { minCoverage: 0.5 });
}

export interface LocationQuery {
  query?: string;
  categories?: CategoryId[];
  regions?: RegionId[];
  confidence?: Confidence | "all";
  includeUnplaced?: boolean;
}

export function searchLocations(q: LocationQuery): MapLocation[] {
  const results = LOCATIONS.filter((l) => {
    if (q.categories?.length && !q.categories.includes(l.category)) return false;
    if (q.regions?.length && (!l.region || !q.regions.includes(l.region))) return false;
    if (q.confidence && q.confidence !== "all" && l.confidence !== q.confidence) return false;
    if (q.includeUnplaced === false && !isPlaced(l)) return false;
    return true;
  });
  const raw = q.query?.trim();
  if (!raw) return results;
  const allowed = new Set(results);
  const ranked = findLocations(raw)
    .map((h) => h.ref)
    .filter((l) => allowed.has(l));
  // While someone is still typing ("marb"), also match the start of names and places.
  const n = norm(raw);
  const seen = new Set(ranked);
  const partial = results.filter((l) => !seen.has(l) && ` ${norm(`${l.name} ${l.place ?? ""} ${(l.tags ?? []).join(" ")}`)}`.includes(` ${n}`));
  return [...partial.filter((l) => ` ${norm(l.name)}`.includes(` ${n}`)), ...ranked, ...partial.filter((l) => !` ${norm(l.name)}`.includes(` ${n}`))];
}

const REGION_NAMES = REGIONS.map((r) => ({
  r,
  names: [r.id, r.name, r.short, r.full, r.tag, r.name.replace(/^(leonida|mount|port) /i, "")].filter((n): n is string => !!n).map((n) => norm(n)),
}));

/** Resolve a region from an id or a spoken name ("the Keys", "Kelly County", "Mount Kalaga National Park"). */
export function resolveRegion(idOrName: string): Region | undefined {
  const direct = regionById(idOrName);
  if (direct) return direct;
  const q = norm(idOrName).replace(/^the /, "");
  if (q.length < 2) return undefined;
  const inside = (outer: string, inner: string) => inner.length > 3 && ` ${outer} `.includes(` ${inner} `);
  return (REGION_NAMES.find((x) => x.names.includes(q)) ?? REGION_NAMES.find((x) => x.names.some((n) => inside(q, n))) ?? REGION_NAMES.find((x) => x.names.some((n) => inside(n, q))))?.r;
}

export function searchTips(opts: { topic?: string; query?: string }): Tip[] {
  let list = TIPS;
  if (opts.topic) {
    const t = norm(opts.topic);
    const topicKey = (Object.keys(TIP_TOPICS) as TipTopic[]).find(
      (k) => k === t || norm(TIP_TOPICS[k]).includes(t),
    );
    if (topicKey) list = list.filter((tip) => tip.topic === topicKey);
  }
  if (opts.query?.trim()) {
    tipIndex ??= new TextIndex(TIPS, (t) => [
      { text: t.title, weight: 3, name: true },
      { text: t.body, weight: 1 },
      { text: TIP_TOPICS[t.topic], weight: 1 },
    ]);
    const allowed = new Set(list);
    return tipIndex.search(opts.query, { minCoverage: 0.3 }).map((h) => h.ref).filter((t) => allowed.has(t));
  }
  const rank: Record<Confidence, number> = { confirmed: 0, reported: 1, theory: 2 };
  return [...list].sort((a, b) => rank[a.confidence] - rank[b.confidence]);
}

export function latestNews(limit = 8, topic?: string): NewsItem[] {
  let items = [...NEWS.items].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  if (topic) {
    const t = norm(topic);
    const filtered = items.filter(
      (i) => i.tags.some((tag) => norm(tag).includes(t)) || norm(`${i.title} ${i.summary ?? ""}`).includes(t),
    );
    if (filtered.length) items = filtered;
  }
  return items.slice(0, limit);
}

export const STATS = (() => {
  const placed = LOCATIONS.filter(isPlaced).length;
  return {
    total: LOCATIONS.length,
    placed,
    unplaced: LOCATIONS.length - placed,
    confirmed: LOCATIONS.filter((l) => l.confidence === "confirmed").length,
    reported: LOCATIONS.filter((l) => l.confidence === "reported").length,
    theory: LOCATIONS.filter((l) => l.confidence === "theory").length,
    tips: TIPS.length,
    /** Added in the week before the last update. */
    fresh: LOCATIONS.filter((l) => Date.parse(NEWS.updatedAt) - Date.parse(l.addedAt) < 7 * 86_400_000).length,
  };
})();
