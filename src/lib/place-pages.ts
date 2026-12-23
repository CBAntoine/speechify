/**
 * Which kinds of place, districts and real towns get a page of their own, and what goes on it.
 * For server pages only: it carries the whole list of named places.
 */
import { LOCATIONS, PLACES, placeById, placeByName } from "./data";
import type { GameStreet, NamedPlace } from "./gazetteer.ts";
import { GAZETTEER as G } from "./gazetteer-data";
import { KIND_IDS, PLACE_GROUPS, PLACE_KINDS, kindInfo, type PlaceGroup, type PlaceKind } from "./place-kinds.ts";
import { PLACES_PAGE, STREETS_PAGE } from "./place-paths";
import { BESIDES, SETS } from "./place-talk.ts";
import { REAL_NAMES } from "./real-names";
import { REAL_PAGE, REAL_PLACES } from "./real-life";
import type { GamePlace, MapLocation, RealPlace } from "./types";

export { PLACES_PAGE, STREETS_PAGE };

/** Fewer than this and the page has nothing the map's own list doesn't. */
const ENOUGH = 8;
/** Vice City as a whole has 900: its districts have the pages. */
const TOO_MANY = 500;

const slugOf = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ']/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Most first, then by name. */
const byCount = <T extends { places: readonly unknown[]; name: string }>(a: T, b: T) => b.places.length - a.places.length || a.name.localeCompare(b.name);

export interface KindPage {
  type: "kind";
  slug: string;
  kind: PlaceKind;
  /** "Gas stations". */
  name: string;
  color: string;
  places: NamedPlace[];
}
export interface AreaPage {
  type: "area";
  slug: string;
  area: GamePlace;
  name: string;
  places: NamedPlace[];
}
/** One real building, or one real place, and everything in the game that's copied from it. */
export interface RealSpot {
  key: string;
  name?: string;
  street?: string;
  city: string;
  gone?: "closed" | "demolished";
  places: NamedPlace[];
}
export interface CityPage {
  slug: string;
  /** "Miami Beach". */
  name: string;
  spots: RealSpot[];
}

/** Nobody looks for "other places", people live in the houses, and the prisons are two, building by building. */
const NO_PAGE = new Set<PlaceKind>(["place", "house", "prison"]);

export const KIND_PAGES: KindPage[] = KIND_IDS.filter((k) => !NO_PAGE.has(k))
  .map((kind) => ({ type: "kind" as const, slug: slugOf(kindInfo(kind).many), kind, name: kindInfo(kind).many as string, color: PLACE_GROUPS[PLACE_KINDS[kind].group].color as string, places: G.of([kind]) }))
  .filter((p) => p.places.length >= ENOUGH)
  .sort(byCount);

const AREA_TYPES = new Set(["neighborhood", "town", "city", "island", "region"]);
export const AREA_PAGES: AreaPage[] = PLACES.filter((p) => AREA_TYPES.has(p.type))
  .map((area) => ({ type: "area" as const, slug: area.id, area, name: area.name, places: G.in(area) }))
  .filter((p) => p.places.length >= ENOUGH && p.places.length <= TOO_MANY)
  .sort(byCount);

export const placePage = (slug: string): KindPage | AreaPage | undefined => KIND_PAGES.find((p) => p.slug === slug) ?? AREA_PAGES.find((p) => p.slug === slug);
export const areaPageFor = (area: GamePlace | undefined): AreaPage | undefined => area && AREA_PAGES.find((p) => p.area.id === area.id);

/** Homes stay out of the street-by-street lists: a block of flats only counts when it goes by a name. */
const toVisit = (p: NamedPlace) => !p.home && p.kind !== "house" && !!p.real?.city && !(p.kind === "apartments" && !p.real.name);
/** The house number, to walk a street in order. */
const doorOf = (street: string | undefined) => Number(street?.match(/^\d+/)?.[0] ?? Number.POSITIVE_INFINITY);

/** The real places behind these. One address is one building, unless its parts have names of their own. */
function spotsOf(places: readonly NamedPlace[]): RealSpot[] {
  const at = (p: NamedPlace) => (/^\d/.test(p.real!.street ?? "") ? p.real!.street : (p.real!.name ?? p.real!.street ?? ""));
  return [...Map.groupBy(places, (p) => `${p.real!.city}|${at(p)}`).values()].flatMap((xs) => {
    // A second pin on the same place, without the building's name, belongs with the first.
    const nameOf = (p: NamedPlace) => p.real!.name ?? xs.find((x) => x.real!.name && x.name === p.name)?.real!.name ?? "";
    const names = Map.groupBy(xs, nameOf);
    const parts = names.size > 2 || (names.size === 2 && !names.has("")) ? [...names.values()] : [xs];
    return parts.map((ps) => {
      const { street, city } = ps[0].real!;
      const gone = new Set(ps.map((p) => p.real!.gone));
      return { key: ps[0].key, name: ps.find((p) => p.real!.name)?.real!.name, street, city: city!, gone: gone.size === 1 ? ps[0].real!.gone : undefined, places: ps };
    });
  });
}
const bySpots = (a: CityPage, b: CityPage) => b.spots.length - a.spots.length || a.name.localeCompare(b.name);
const REAL_ONES = G.places.filter(toVisit);
export const CITY_PAGES: CityPage[] = [...Map.groupBy(REAL_ONES, (p) => p.real!.city!)]
  // A match that only says "somewhere in Miami" has nothing to show in a list of Miami's streets.
  .map(([name, places]) => ({ slug: slugOf(name), name, spots: name.includes(",") ? [] : spotsOf(places.filter((p) => p.real!.name || p.real!.street)) }))
  .filter((c) => c.spots.length >= ENOUGH)
  .sort(bySpots);
/** Georgia, the Carolinas and further: the mountains aren't from Florida, which has none. */
export const ELSEWHERE: CityPage = { slug: "outside-florida", name: "Outside Florida", spots: spotsOf(REAL_ONES.filter((p) => p.real!.city!.includes(","))) };
export const cityPage = (slug: string): CityPage | undefined => [...CITY_PAGES, ELSEWHERE].find((p) => p.slug === slug);
export const cityPath = (c: CityPage) => `${REAL_PAGE}/${c.slug}`;

const STATES: Record<string, string> = { GA: "Georgia", NC: "North Carolina", SC: "South Carolina", VA: "Virginia", WV: "West Virginia", CA: "California" };
/** The places from outside Florida, by state or country. */
export function byState(spots: readonly RealSpot[]): { road: string; spots: RealSpot[] }[] {
  const of = (s: RealSpot) => s.city.split(", ").at(-1)!;
  return [...Map.groupBy(spots, of)]
    .map(([state, xs]) => ({ road: STATES[state] ?? state, spots: xs.toSorted((a, b) => a.city.localeCompare(b.city)) }))
    .sort((a, b) => b.spots.length - a.spots.length || a.road.localeCompare(b.road));
}

/** What a district or town is part of: "Ocean Beach" is in Vice Beach, Hamlet in Vice-Dale County. */
export const cityOf = (a: GamePlace): string => a.parent ?? "Leonida";

/** Everything grouped by what it is, in the order the kinds are listed. */
export function byGroup(places: readonly NamedPlace[]): { id: PlaceGroup; name: string; color: string; places: NamedPlace[] }[] {
  const sorted = Map.groupBy(places, (p) => PLACE_KINDS[p.kind].group as PlaceGroup);
  return (Object.keys(PLACE_GROUPS) as PlaceGroup[]).flatMap((id) => {
    const xs = sorted.get(id);
    return xs ? [{ id, name: PLACE_GROUPS[id].name, color: PLACE_GROUPS[id].color, places: [...xs].sort((a, b) => KIND_IDS.indexOf(a.kind) - KIND_IDS.indexOf(b.kind) || a.name.localeCompare(b.name)) }] : [];
  });
}

/** Everything grouped by district, the fullest first. */
export function byArea(places: readonly NamedPlace[]): { name: string; page?: AreaPage; places: NamedPlace[] }[] {
  return [...Map.groupBy(places, (p) => p.area?.id ?? "")]
    .map(([id, xs]) => {
      const area = placeById(id);
      return { name: area?.name ?? "Elsewhere in Leonida", page: areaPageFor(area), places: [...xs].sort((a, b) => a.name.localeCompare(b.name)) };
    })
    .sort((a, b) => Number(a.name.startsWith("Elsewhere")) - Number(b.name.startsWith("Elsewhere")) || byCount(a, b));
}

/** The names there are most of: "Xero Gas Station" 14. */
export function chainsIn(places: readonly NamedPlace[], most = 6): { name: string; n: number }[] {
  return [...Map.groupBy(places, (p) => p.name)]
    .map(([name, xs]) => ({ name, n: xs.length }))
    .filter((x) => x.n > 1)
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
    .slice(0, most);
}

/** The finds of ours that say more about a kind of place: robbing gas stations, the gun stores' special stock. */
export function findsFor(kind: PlaceKind): MapLocation[] {
  const ids = [SETS[kind], BESIDES[kind]].filter((x): x is string => !!x);
  return LOCATIONS.filter((l) => ids.includes(l.id));
}

/** The finds in a district. */
export function findsIn(area: GamePlace): MapLocation[] {
  const names = new Set([area.name]);
  for (let grown = true; grown; ) {
    grown = false;
    for (const p of PLACES) if (p.parent && names.has(p.parent) && !names.has(p.name)) grown = !!names.add(p.name);
  }
  return LOCATIONS.filter((l) => l.place && names.has(l.place) && !l.spoiler);
}

/** What a game town is in real life: "Homestead" for Hamlet. */
export const twinOf = (name: string): string | undefined => REAL_NAMES.find(([game]) => game === name && !/^Nowhere/.test(game))?.[1];

/** The exact matches with a write-up of their own in a real town. */
export const matchedIn = (city: string): RealPlace[] => REAL_PLACES.filter((p) => p.city === city);

/** One road under two names: what the locals call it wins. */
const SAME_ROAD: Record<string, string> = {
  "Key Largo|US-1": "Overseas Hwy",
  "Islamorada|US-1": "Overseas Hwy",
  "Miami Beach|W 41st St": "Arthur Godfrey Rd",
  "Miami Beach|FL-112": "Arthur Godfrey Rd",
};
/** "1100 5th St" is on 5th St. Null for a name that isn't a road. */
export function realRoad(street: string | undefined, city = ""): string | null {
  if (!street) return null;
  const said = street
    .replace(/^(?:one|[ns] )?\s*\d+(?:-\d+)?[a-z]?\s+(?=\S)/i, "")
    .replace(/^one\s+/i, "")
    .replace(/\s+(?:space|suite|ste|unit|apt|fl|building|bldg)\.?\s+\w{1,3}$/i, "")
    .trim();
  const road = SAME_ROAD[`${city}|${said}`] ?? said;
  return /\b(St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Blvd|Hwy|Highway|Cswy|Causeway|Way|Wy|Pl|Ln|Lane|Ct|Cir|Circle|Ter|Terrace|Expy|Pkwy|Plz|Trl|Trail|FL-\d+|US-\d+|I-\d+)\b/.test(road) && !/Lifeguard|Drawbridge|Bistro/.test(road) ? road : null;
}
/** A real town, street by street, each in the order of its house numbers. Streets with one door go together at the end. */
export function byRealRoad(spots: readonly RealSpot[]): { road: string | null; spots: RealSpot[] }[] {
  const on = (s: RealSpot) => realRoad(s.street, s.city);
  const roads = [...Map.groupBy(spots, (s) => on(s) ?? "")].map(([road, xs]) => ({ road: road || null, spots: xs.toSorted((a, b) => doorOf(a.street) - doorOf(b.street) || (a.name ?? "").localeCompare(b.name ?? "")) }));
  const own = roads.filter((r) => r.road && r.spots.length > 1).sort((a, b) => b.spots.length - a.spots.length || a.road!.localeCompare(b.road!, "en", { numeric: true }));
  const rest = roads.filter((r) => !r.road || r.spots.length < 2).flatMap((r) => r.spots);
  rest.sort((a, b) => (on(a) ?? "~").localeCompare(on(b) ?? "~", "en", { numeric: true }));
  return rest.length ? [...own, { road: null, spots: rest }] : own;
}

/** The town around a district: "Vice Beach" for Ocean Beach. A town is its own. */
function townOf(a: GamePlace | undefined): string {
  let at = a;
  while (at?.parent && (at.type === "neighborhood" || at.type === "island")) {
    const up = placeByName(at.parent);
    if (!up) return at.parent;
    at = up;
  }
  return at?.name ?? "Leonida";
}

/** Every street, by the town it's in. Towns with one or two share a list at the end. */
export function streetsByTown(): { town: string; streets: GameStreet[] }[] {
  const towns = [...Map.groupBy(G.streets, (s) => townOf(s.areas[0]))].map(([town, streets]) => ({ town, streets }));
  const [big, small] = [towns.filter((t) => t.streets.length > 2), towns.filter((t) => t.streets.length <= 2)];
  big.sort((a, b) => b.streets.length - a.streets.length || a.town.localeCompare(b.town));
  if (small.length) big.push({ town: "Smaller towns and open road", streets: small.flatMap((t) => t.streets) });
  for (const t of big) t.streets = t.streets.toSorted((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  return big;
}

/** "washington avenue" → "Washington Avenue". */
export const titled = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

export const GAME_STREETS = G.streets;
export const NAMED_COUNT = G.places.length;
export const EXACT_COUNT = G.places.filter((p) => p.exact).length;
export const PLACE_SOURCE = G.source;
