/**
 * The shops, bars, hotels, buildings and streets that have a name in the game: data/gazetteer.json,
 * unpacked and searchable. Shared by the map, the search box, the guide and the pages.
 *
 * Pure on purpose (see find.ts), so Node's test runner can load it.
 */
import { TextIndex, asStems, contentWords, editDistance, gameNames, normalize, plainText } from "./find.ts";
import { haversineM, type LngLat } from "./geo-utils.ts";
import { KIND_IDS, PLACE_KINDS, kindInfo, type PlaceGroup, type PlaceKind } from "./place-kinds.ts";
import type { GamePlace } from "./types";

type RawTwin = [name: string | 0, street: string | 0, city: number, gone: 0 | 1 | 2, lng?: number, lat?: number];
type RawPlace = [id: number, name: string, note: string | 0, kind: number, area: number, street: number, within: string | 0, lng: number, lat: number, flags: number, twin: RawTwin | 0, place?: string];
type RawStreet = [name: string, areas: number[], lng: number, lat: number, count: number, road: string | 0, lines?: LngLat[][]];
export interface RawGazetteer {
  source: { name: string; url: string; licence: string; licenceUrl: string };
  kinds: string[];
  areas: string[];
  streetNames: string[];
  cities: string[];
  streets: RawStreet[];
  places: RawPlace[];
}

/** The real building a place in the game is modelled on. */
export interface RealBuilding {
  name?: string;
  street?: string;
  /** "Miami Beach", "Savannah, GA". */
  city?: string;
  gone?: "closed" | "demolished";
  lng: number;
  lat: number;
}

export interface NamedPlace {
  /** Its number in this list. It changes when the list is rebuilt, so links carry the key instead. */
  i: number;
  /** For links: "fleeca-ocean-beach", and "fleeca-ocean-beach-2" for the next one there. */
  key: string;
  name: string;
  /** What the sign says it sells: "Furniture". */
  note?: string;
  kind: PlaceKind;
  /** The district or town it's in. */
  area?: GamePlace;
  /** The street it's on in the game. */
  street?: string;
  /** The mall or building it's part of. */
  within?: string;
  lng: number;
  lat: number;
  /** You can go in. */
  inside: boolean;
  /** The pin is at the real building. Otherwise it's an estimate. */
  exact: boolean;
  /** The real one is somebody's home: only its town is known here. */
  home: boolean;
  real?: RealBuilding;
  /** Our own place with this name, which has a label on the map already. */
  placeId?: string;
}

export interface GameStreet {
  /** For links: "thompson-avenue", with the district when two streets share the name. */
  key: string;
  name: string;
  areas: GamePlace[];
  /** The middle of the places on it. */
  lng: number;
  lat: number;
  /** How many named places stand on it. None for a street that's only known from addresses. */
  count: number;
  /** The real road it follows on this map, when it's clear which one. */
  road?: string;
  lines?: LngLat[][];
}

/** A kind of place, or a family of them, that somebody asked for. */
export interface KindAsk {
  kinds: readonly PlaceKind[];
  /** "gas stations". */
  many: string;
  /** "gas station". */
  one: string;
  /** The words it was asked with, as stems. */
  said: string;
  /** Only the ones with this in their name count: a pizza place is one sort of fast food. */
  only?: RegExp;
}

/** "Bars in Crosstown", "the nearest gas station", "clothes shops on Thompson Avenue". */
export interface PlaceAsk extends KindAsk {
  /** The district, town or island it has to be in. */
  area?: GamePlace;
  /** The street it has to be on. */
  street?: GameStreet;
  /** Only the closest one is wanted. */
  nearest: boolean;
  /** Around where they're looking. */
  here: boolean;
  /** Words that say something else as well. None: this is all they asked. */
  rest: string[];
}

export interface Gazetteer {
  source: RawGazetteer["source"];
  places: readonly NamedPlace[];
  streets: readonly GameStreet[];
  byKey(key: string): NamedPlace | null;
  streetByKey(key: string): GameStreet | null;
  /** Everything with this name, "The" and punctuation aside. A district or street narrows it down: "Fleeca in Ocean Beach". */
  called(text: string): NamedPlace[];
  /** The game's version of a real building, by the real one's name: "Joe's Stone Crab". */
  basedOn(text: string): NamedPlace[];
  /** A street of the game by its name, however it's written: "Thompson Ave". The one in `area`, else the busiest. */
  street(text: string, area?: GamePlace | null): GameStreet | null;
  /** A street of the game by the real road it follows: "Collins Ave". */
  streetLike(text: string): GameStreet | null;
  /**
   * Places with these words in their name, best first, when that's surely what they mean: "Hoodwinks" is the
   * Hoodwinks Bar, but Key West isn't the Catalan Key West Bridge and Ocala isn't Ocala Court Apartments.
   */
  partly(text: string, near?: LngLat): NamedPlace[];
  /** A real town in Florida with something in the game modelled on it. The game's own name for it, if any, goes first. */
  isTown(text: string): boolean;
  /** The places modelled on buildings in a real town. */
  fromTown(town: string): NamedPlace[];
  /** The best matches for what somebody typed, best first. */
  search(text: string, opts?: { limit?: number; minCoverage?: number; minName?: number; near?: LngLat }): NamedPlace[];
  /** What kind of place a question is after, and where. `area` when that's known already, with the words that named it. */
  ask(text: string, known?: { area?: GamePlace; cut?: readonly string[] }): PlaceAsk | null;
  /** The answer to that, closest first when there's somewhere to measure from. */
  answer(ask: PlaceAsk, near?: LngLat): NamedPlace[];
  /** The kind of place a question is about. */
  kindIn(text: string): KindAsk | null;
  /** Places of these kinds, closest to `near` first, else those you can enter first. */
  of(kinds: readonly PlaceKind[], opts?: { area?: GamePlace | null; near?: LngLat }): NamedPlace[];
  /** Places in a district or town, and in the districts that are part of it. */
  in(area: GamePlace): NamedPlace[];
  on(street: GameStreet): NamedPlace[];
}

const bare = (s: string) => normalize(s).replace(/^the /, "");
/** Names as people say them: "Hanks Waffles" is Hank's Waffles. */
const nameKey = (s: string) => asStems(bare(s)).trim();
const slug = (s: string) => normalize(s).replace(/ /g, "-");

const LONG: Record<string, string> = {
  st: "street", ave: "avenue", av: "avenue", dr: "drive", blvd: "boulevard", rd: "road", hwy: "highway", ln: "lane", ct: "court", cir: "circle", ter: "terrace", pl: "place", pkwy: "parkway", cswy: "causeway",
  northwest: "nw", northeast: "ne", southwest: "sw", southeast: "se", north: "n", south: "s", east: "e", west: "w",
  first: "1st", second: "2nd", third: "3rd", fourth: "4th", fifth: "5th", sixth: "6th", seventh: "7th", eighth: "8th", ninth: "9th", tenth: "10th",
};
/** "Northwest 8th St." and "NW 8th Street" are one road. */
export const roadKey = (s: string): string =>
  bare(s)
    .replace(/^(n|s) (e|w)\b/, "$1$2")
    .split(" ")
    .map((w) => LONG[w] ?? w)
    .join(" ");
const ROAD = /\b(?:street|avenue|drive|boulevard|road|highway|lane|court|circle|terrace|parkway|causeway|way|us \d+|sr \d+|i \d+|cr \d+|route \d+)$/;

/** "Bars in Crosstown", "Clothes stores on Thompson Avenue": the title of a list. */
export const askTitle = (a: Pick<PlaceAsk, "many" | "area" | "street">): string => `${a.many[0].toUpperCase()}${a.many.slice(1)}${a.street ? ` on ${a.street.name}` : a.area ? ` in ${a.area.name}` : ""}`;

/** Little words around "bars in Crosstown" that change nothing about what's asked. */
const IDLE =
  /\b(nearest|closest|near|nearby|around|close|by|here|me|my|all|every|list|map|go|get|buy|find|show|see|visit|enter|open|inside|into|have|got|good|best|nice|cheap|big|some|any|other|another|more|how many|many|number|total|there|place|spot|location|located|called|name|named|area|district|street|town|city|shop|store|real|please|quick|fast|main|local)\b/g;

/** Words for a whole family of places. */
const FAMILIES: { groups: PlaceGroup[]; one: string; many: string; says: string[] }[] = [
  { groups: ["food"], one: "place to eat", many: "places to eat", says: ["place to eat", "somewhere to eat", "something to eat", "food place", "food", "eat"] },
  { groups: ["out"], one: "bar or club", many: "bars and clubs", says: ["somewhere to drink", "place to drink", "drink"] },
  { groups: ["stay"], one: "hotel or motel", many: "hotels and motels", says: ["somewhere to stay", "accommodation"] },
  { groups: ["store", "style", "shop", "guns"], one: "shop", many: "shops", says: ["shop", "store", "shopping"] },
];
const inGroups = (gs: PlaceGroup[]) => KIND_IDS.filter((k) => gs.includes(kindInfo(k).group));

/** "a gas station", for the middle of a sentence. */
const PHRASE: Partial<Record<PlaceKind, string>> = {
  fastfood: "a fast food place", sweets: "a bakery or ice cream shop", streetfood: "a street food stand", suits: "a formal wear store", golf: "a golf course", tennis: "a tennis court",
  sport: "a sports venue", police: "a police station", industry: "an industrial site", place: "a named place", government: "a public building", mall: "a mall or plaza", building: "a tower or office building",
};
export const aKind = (k: PlaceKind): string => {
  const one = kindInfo(k).one.toLowerCase();
  return PHRASE[k] ?? `${/^[aeiou]/.test(one) ? "an" : "a"} ${one}`;
};
/** "gas station", or "gas stations" for any number but one. */
export const kindWord = (k: PlaceKind, n: number): string => (n === 1 ? (PHRASE[k]?.replace(/^an? /, "") ?? kindInfo(k).one.toLowerCase()) : kindInfo(k).many.toLowerCase());

/** "Atlantic Avenue, Ocean Beach": where it is in the game. */
export const gameAddress = (p: NamedPlace): string => [p.within, p.street, p.area?.name].filter(Boolean).join(", ") || "Leonida";

/** "Club Space, 34 NE 11th St, Miami". Null when it isn't known, or is somebody's home. */
export function realAddressOf(p: NamedPlace): string | null {
  if (!p.real || p.home) return null;
  return [p.real.name, p.real.street, p.real.city].filter(Boolean).join(", ") || null;
}

/** What it's modelled on, as a sentence. */
export function realLine(p: NamedPlace): string | null {
  const r = p.real;
  if (!r) return null;
  if (p.home) return `Based on a private home${r.city ? ` in ${r.city}` : ""}. People live there, so there's no address here.`;
  const gone = r.gone === "demolished" ? " The real one has been torn down." : r.gone === "closed" ? " The real one has closed." : "";
  if (r.name) return `Based on ${[r.name, r.street, r.city].filter(Boolean).join(", ")}.${gone}`;
  if (r.street) return `Based on the building at ${[r.street, r.city].filter(Boolean).join(", ")}.${gone}`;
  return `Based on a real place in ${r.city}.${gone}`;
}

const IN_FLORIDA = /^[^,]+$/;
/** Google Maps, looking at the real building. */
export function realUrl(p: NamedPlace): string | null {
  const text = realAddressOf(p);
  if (!text || !p.real) return null;
  // A name or a door finds it. A town alone doesn't, and then the spot itself does.
  const query = p.real.name || /^\d/.test(p.real.street ?? "") ? `${text}${IN_FLORIDA.test(p.real.city ?? "x") ? ", FL" : ""}` : `${p.real.lat},${p.real.lng}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export const spotLine = (p: NamedPlace): string =>
  p.exact ? (p.real?.gone === "demolished" ? "The pin is where it stood." : "The pin is at the real building.") : "Approximate pin: worked out from the places around it.";

/** "library" → "libraries". For the sorts in PLACE_KINDS, which are all regular. */
const plural = (w: string) => (/(s|x|sh|ch)$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`);
/** What you get there, as the place where you get it: nobody is after "two pizzas in Ocean Beach". */
const PLACE_FOR: Record<string, string> = {
  pizza: "pizza place", seafood: "seafood place", sushi: "sushi place", burger: "burger place", taco: "taco place", bbq: "barbecue place", barbecue: "barbecue place",
  "ice cream": "ice cream shop", donut: "donut shop", storage: "storage unit", "bait and tackle": "bait shop", taxi: "taxi company",
};

export function createGazetteer(raw: RawGazetteer, gamePlaces: readonly GamePlace[]): Gazetteer {
  const byId = new Map(gamePlaces.map((p) => [p.id, p]));
  const byName = new Map(gamePlaces.map((p) => [p.name, p]));
  const area = (n: number) => (n ? byId.get(raw.areas[n - 1]) : undefined);

  const taken = new Map<string, number>();
  const places = raw.places.map(([, name, note, kind, areaNo, street, within, lng, lat, flags, twin, placeId], i): NamedPlace => {
    const key = slug([name, area(areaNo)?.name].filter(Boolean).join(" "));
    const nth = (taken.get(key) ?? 0) + 1;
    taken.set(key, nth);
    const real: RealBuilding | undefined = twin
      ? {
          name: twin[0] || undefined,
          street: twin[1] || undefined,
          city: twin[2] ? raw.cities[twin[2] - 1] : undefined,
          gone: twin[3] === 1 ? "closed" : twin[3] === 2 ? "demolished" : undefined,
          lng: twin[4] ?? lng,
          lat: twin[5] ?? lat,
        }
      : undefined;
    return {
      i,
      key: nth > 1 ? `${key}-${nth}` : key,
      name,
      note: note || undefined,
      kind: raw.kinds[kind] as PlaceKind,
      area: area(areaNo),
      street: street ? raw.streetNames[street - 1] : undefined,
      within: within || undefined,
      lng,
      lat,
      inside: !!(flags & 1),
      exact: !!(flags & 2),
      home: !!(flags & 4),
      real,
      placeId,
    };
  });
  const twice = (name: string) => raw.streets.filter((s) => s[0] === name).length > 1;
  const standsOn = (p: NamedPlace, name: string, areas: readonly GamePlace[]) => !!p.street?.split(" & ").includes(name) && (!p.area || !areas.length || areas.includes(p.area));
  // The file counts every address known on a street. Many have no name, so count again. Busiest first, as in the file.
  const streets = raw.streets.map(([name, inAreas, lng, lat, , road, lines]): GameStreet => {
    const areas = inAreas.flatMap((a) => area(a) ?? []);
    return { key: slug(twice(name) ? `${name} ${areas[0]?.name ?? ""}` : name), name, areas, lng, lat, count: places.filter((p) => standsOn(p, name, areas)).length, road: road || undefined, lines };
  });

  /** A place and everything it's part of: Ocean Beach, Vice Beach, Vice City. */
  const chain = (p: GamePlace | undefined): GamePlace[] => {
    const out: GamePlace[] = [];
    for (let at = p; at && !out.includes(at); at = at.parent ? byName.get(at.parent) : undefined) out.push(at);
    return out;
  };
  const chains = new Map(gamePlaces.map((p) => [p.id, chain(p)]));
  /** A district is in its city, and the city in its county. By id: the caller's list may be another copy. */
  const within = (inner: GamePlace, outer: GamePlace) => !!chains.get(inner.id)?.some((x) => x.id === outer.id);
  const isIn = (p: NamedPlace, a: GamePlace) => !!p.area && within(p.area, a);
  const far = (p: { lng: number; lat: number }, at: LngLat) => haversineM(at, [p.lng, p.lat]);

  const group = (of: (p: NamedPlace) => string | undefined) => {
    const out = new Map<string, NamedPlace[]>();
    for (const p of places) {
      const k = of(p);
      if (!k) continue;
      const same = out.get(k);
      if (same) same.push(p);
      else out.set(k, [p]);
    }
    return out;
  };
  const names = group((p) => nameKey(p.name));
  const reals = group((p) => (p.home || !p.real?.name ? undefined : nameKey(p.real.name)));
  const keys = new Map(places.map((p) => [p.key, p]));

  // Longest first, so "gas station" is found before "station". A shop is a store, whichever word is used.
  const shopOrStore = (w: string) => [w, w.replace(/\bstores?$/i, "shop"), w.replace(/\bshops?$/i, "store")];
  type Ask = KindAsk & { key: string };
  const asks: Ask[] = [
    ...KIND_IDS.flatMap((k): Ask[] => {
      const info = kindInfo(k);
      if (k === "place") return [];
      // "Shops" on its own means all of them, clothes and guns included: see FAMILIES.
      const said = [...(k === "shop" ? [] : [info.one, info.many]), ...(info.says ?? [])].flatMap(shopOrStore);
      return [
        ...[...new Set(said)].map((w) => ({ kinds: [k], many: kindWord(k, 2), one: kindWord(k, 1), said: w, key: asStems(w) })),
        // "Pizza places": only the ones that say so.
        ...Object.entries(info.some ?? {}).flatMap(([w, only]) =>
          [...new Set(shopOrStore(w))].map((x) => ({ kinds: [k, ...((info.also ?? []) as PlaceKind[])], many: plural(PLACE_FOR[w] ?? w), one: PLACE_FOR[w] ?? w, said: x, key: asStems(x), only: new RegExp(`\\b(?:${only})`, "i") })),
        ),
      ];
    }),
    ...FAMILIES.flatMap((f) => f.says.map((w) => ({ kinds: inGroups(f.groups), many: f.many, one: f.one, said: w, key: asStems(w) }))),
  ].sort((a, b) => b.key.length - a.key.length);
  const kindNames = new Set(asks.map((a) => a.key));
  /** Words that only say what kind of place it is. */
  const kindWords = new Set([...kindNames, ...["the & and of grill lounge club room house resort center centre plaza company co inc building office market mart"].map(asStems)].flatMap((k) => k.trim().split(" ")));
  const towns = new Set(raw.cities.filter((c) => !c.includes(",")).map(nameKey));
  /** Names on five doors or more, by their first word: "xero" is a Xero Gas Station. */
  const brands = new Map<string, NamedPlace[]>();
  for (const [k, xs] of names) {
    const w = k.replace(/^the /, "").split(" ")[0];
    if (xs.length >= 5 && xs.length > (brands.get(w)?.length ?? 0)) brands.set(w, xs);
  }

  let index: TextIndex<NamedPlace> | null = null;
  const text = () =>
    (index ??= new TextIndex(places, (p) => [
      { text: p.name, weight: 4, name: true },
      { text: p.note, weight: 2 },
      { text: p.real?.name, weight: 1.6 },
      { text: `${p.area?.name ?? ""} ${p.street ?? ""} ${p.within ?? ""}`, weight: 1.2 },
      { text: `${PLACE_KINDS[p.kind].one} ${kindInfo(p.kind).says?.join(" ") ?? ""}`, weight: 0.8 },
    ]));

  /** Districts, towns and islands with named places in them, by every name they go by. Longest first: "Ocean Beach" before "Beach". */
  const areas = [...new Set(places.flatMap((p) => (p.area ? chains.get(p.area.id)! : [])))]
    .flatMap((a) => [a.name, ...(a.aliases ?? []), a.name.replace(/^(leonida|the) /i, "")].map((n) => ({ a, n: normalize(n) })))
    .filter((x) => x.n.length > 3)
    .sort((x, y) => y.n.length - x.n.length);
  const without = (t: string, words: readonly string[]) => words.reduce((s, w) => s.replace(new RegExp(`\\b${w}\\b`, "g"), " "), t);

  const roads = new Map<string, GameStreet[]>();
  for (const s of streets) {
    const k = roadKey(s.name);
    const same = roads.get(k);
    if (same) same.push(s);
    else roads.set(k, [s]);
  }
  /** The same by the real road a street follows: Ocean Drive is Shore Drive here. A street of the game with that name goes first. */
  const realRoads = new Map(streets.flatMap((s): [string, GameStreet[]][] => (s.road && !roads.has(roadKey(s.road)) ? [[roadKey(s.road), [s]]] : [])).reverse());

  const openFirst = (a: NamedPlace, b: NamedPlace) => Number(b.inside) - Number(a.inside) || Number(b.exact) - Number(a.exact) || a.name.localeCompare(b.name);

  let known: Map<string, number> | null = null;
  /** How many names have this word. */
  const namesWith = (stem: string) => {
    if (!known) {
      known = new Map();
      for (const k of names.keys()) for (const w of new Set(k.split(" "))) known.set(w, (known.get(w) ?? 0) + 1);
    }
    return known.get(stem) ?? 0;
  };
  const search: Gazetteer["search"] = (asked, { limit = 8, minCoverage = 0.99, minName = 0, near } = {}) => {
    const hits = text().search(gameNames(plainText(asked)), { limit: 60, minCoverage }).filter((h) => h.nameCoverage >= minName);
    // The same chain on every corner: the closest one goes first.
    return hits
      .sort((a, b) => b.score - a.score || (near ? far(a.ref, near) - far(b.ref, near) : openFirst(a.ref, b.ref)))
      .slice(0, limit)
      .map((h) => h.ref);
  };

  const kindIn = (asked: string): KindAsk | null => {
    const s = asStems(asked);
    const hit = asks.find((a) => s.includes(a.key));
    return hit ? { kinds: hit.kinds, many: hit.many, one: hit.one, said: hit.key.trim(), only: hit.only } : null;
  };
  const of: Gazetteer["of"] = (kinds, { area: a, near } = {}) => {
    const xs = places.filter((p) => kinds.includes(p.kind) && (!a || isIn(p, a)));
    return near ? xs.map((p) => ({ p, d: far(p, near) })).sort((x, y) => x.d - y.d).map((x) => x.p) : xs.sort(openFirst);
  };
  const on = (s: GameStreet) => places.filter((p) => standsOn(p, s.name, s.areas)).sort(openFirst);

  return {
    source: raw.source,
    places,
    streets,

    byKey: (key) => keys.get(key) ?? null,
    streetByKey: (key) => streets.find((s) => s.key === key) ?? null,

    called(asked) {
      const t = nameKey(gameNames(plainText(asked)));
      const whole = names.get(t) ?? names.get(nameKey(asked));
      // A place that's just called "Motel" isn't what "motel" means.
      if (whole) return kindNames.has(` ${t} `) ? [] : whole;
      // "Fleeca, Ocean Beach", "the Fleeca on Thompson Avenue", "the Ocean Beach Fleeca".
      const parts = asked.includes(",") ? [asked.slice(0, asked.indexOf(",")), asked.slice(asked.indexOf(",") + 1)] : (asked.match(/^(.+?)\s+(?:in|on|at|near|by|from)\s+(.+)$/i)?.slice(1) ?? null);
      const pairs = parts ? [[parts[0], parts[1]]] : [];
      const w = bare(gameNames(plainText(asked))).split(" ");
      for (let n = 1; n < Math.min(4, w.length); n++) pairs.push([w.slice(n).join(" "), w.slice(0, n).join(" ")]);
      for (const [name, where] of pairs) {
        const at = nameKey(gameNames(plainText(where)));
        const road = roadKey(where);
        const found = names
          .get(nameKey(plainText(name)))
          ?.filter((p) => (p.area && chains.get(p.area.id)!.some((a) => [a.name, ...(a.aliases ?? [])].some((x) => nameKey(x) === at))) || p.street?.split(" & ").some((x) => roadKey(x) === road));
        if (found?.length) return found;
      }
      return [];
    },

    basedOn(asked) {
      const exact = reals.get(nameKey(plainText(asked))) ?? reals.get(nameKey(asked));
      if (exact) return exact;
      // "Perez Museum": part of one real name, and of no other.
      const words = contentWords(asStems(plainText(asked)));
      if (words.length < 2) return [];
      const some = places.filter((p) => !p.home && p.real?.name && words.every((w) => asStems(p.real!.name!).includes(` ${w} `)));
      return new Set(some.map((p) => nameKey(p.real!.name!))).size === 1 ? some : [];
    },

    street(asked, inArea) {
      const t = roadKey(asked.split(",")[0]);
      let same = roads.get(t);
      // "Miramar Drive": one or two letters off, never a different number.
      if (!same && ROAD.test(t) && !/\d/.test(t) && t.length >= 11) {
        const close = [...roads.keys()].map((k) => ({ k, slips: editDistance(t, k, 2) })).filter((x) => x.slips <= 2).sort((a, b) => a.slips - b.slips);
        if (close.length && close[0].slips < (close[1]?.slips ?? 3)) same = roads.get(close[0].k);
      }
      if (!same) return null;
      return (inArea && same.find((s) => s.areas.some((a) => within(a, inArea)))) || same[0];
    },

    streetLike: (asked) => realRoads.get(roadKey(asked.split(",")[0]))?.[0] ?? null,

    search,

    isTown: (asked) => towns.has(nameKey(asked)),
    fromTown: (town) => places.filter((p) => !p.home && p.real?.city && nameKey(p.real.city) === nameKey(town)).sort(openFirst),

    partly(asked, near) {
      const words = contentWords(nameKey(asked));
      if (!words.length || towns.has(words.join(" "))) return [];
      if (words.length < 2) {
        const chainOf = brands.get(words[0]);
        if (chainOf && !kindWords.has(words[0])) return near ? [...chainOf].sort((a, b) => far(a, near) - far(b, near)) : chainOf;
        // One word on its own has to be a rare one: "hoodwinks", not "beach".
        if (words[0].length < 3 || namesWith(words[0]) > 3) return [];
      }
      const fits = (name: string | undefined) => {
        if (!name) return false;
        const all = nameKey(name).split(" ");
        if (!words.every((w) => all.includes(w))) return false;
        const rest = all.filter((w) => !words.includes(w));
        if (rest.every((w) => kindWords.has(w))) return true;
        // "Pitcher Lounge" is the Pitcher Lounge Sports Rock Café.
        const start = all.filter((x) => x !== "the");
        return words.every((w, i) => start[i] === w) && words.join("").length > 3;
      };
      const good = search(asked, { limit: 40, minName: 0.3, near }).filter((p) => fits(p.name) || (!p.home && fits(p.real?.name)));
      // One chain, or a few that belong together. Never a mixed bag.
      const same = good.filter((p) => p.name === good[0].name);
      return same.length > 1 || good.length > 6 || words.length < 2 ? same : good;
    },

    ask(asked, known) {
      let t = gameNames(plainText(asked)).replace(/\bin (the )?(game|gta(6| 6| vi)?|leonida)\b/g, " ");
      let area = known?.area;
      if (known?.cut) t = without(t, known.cut);
      if (!area) {
        const named = areas.find(({ n }) => new RegExp(`\\b${n}\\b`).test(t));
        if (named) {
          area = named.a;
          t = without(t, [named.n]);
        }
      }
      const written = roadKey(t);
      const longest = (all: Map<string, GameStreet[]>) => [...all.keys()].filter((k) => new RegExp(`\\b${k}\\b`).test(written)).sort((a, b) => b.length - a.length)[0];
      const road = longest(roads) ?? longest(realRoads);
      const same = road ? (roads.get(road) ?? realRoads.get(road)!) : [];
      const street = same.find((s) => area && s.areas.some((a) => within(a, area))) ?? same[0];
      const left = road ? without(written, [road]) : t;
      const kind = kindIn(left);
      if (!kind) return null;
      const rest = contentWords(asStems(left).replace(` ${kind.said} `, " ").replace(IDLE, " "));
      return { ...kind, area, street, nearest: /\b(nearest|closest)\b/.test(t), here: /\b(near(by)?|around) (me|here|this|there)\b|\bnearby\b|\baround here\b|\bclose by\b/.test(t), rest };
    },

    answer({ kinds, only, area: a, street }, near) {
      const xs = (street ? on(street).filter((p) => kinds.includes(p.kind)) : of(kinds, { area: a, near })).filter((p) => !only || only.test(`${p.name}|${p.note ?? ""}|${p.real?.name ?? ""}`));
      return street && near ? [...xs].sort((x, y) => far(x, near) - far(y, near)) : xs;
    },

    kindIn: (asked) => kindIn(plainText(asked)),
    of,
    in: (a) => places.filter((p) => isIn(p, a)).sort(openFirst),
    on,
  };
}

/** Kinds in a list with how many there are, most first. */
export function countKinds(xs: readonly NamedPlace[]): { kind: PlaceKind; n: number }[] {
  const n = new Map<PlaceKind, number>();
  for (const p of xs) n.set(p.kind, (n.get(p.kind) ?? 0) + 1);
  return [...n].map(([kind, n]) => ({ kind, n })).sort((a, b) => b.n - a.n);
}
