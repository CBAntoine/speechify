/**
 * One talking map: the places somebody gives us, checked and ready to show. The site, the
 * "make your own" page, scripts/build-map.mjs and the tests all share this file.
 *
 * Pure on purpose (no aliases, no DOM) so Node's test runner can load it.
 */
import { normalize, stem } from "./find.ts";
import { parseHours } from "./hours.ts";
import { askWords, type OwnAnswer } from "./own-answers.ts";
import { readLines, spotIn } from "./typed-lines.ts";

export { hasHouseNumber, spotIn } from "./typed-lines.ts";

export interface TourKind {
  id: string;
  /** "places to eat", as the guide says it. */
  label: string;
  /** "place to eat". */
  one: string;
  color: string;
  /** Words that mean this kind, in a question or in a place's name. */
  words: string[];
}
export interface TourPlace {
  id: string;
  name: string;
  /** Other things people call it. */
  says?: string[];
  kind: string;
  address: string;
  /** What the guide says about it. */
  line: string;
  tags: string[];
  /** A part of the map: a neighbourhood, a zone, a town. */
  area?: string;
  /** OpenStreetMap style: "Mo-Fr 10:00-18:00; Sa 10:00-16:00". */
  hours?: string;
  link?: { label: string; url: string };
  lng: number;
  lat: number;
}
export interface TalkingMap {
  slug: string;
  /** "South Beach guide" */
  name: string;
  /** "South Beach", as in "places around South Beach". */
  town: string;
  about?: string;
  travel: "walking" | "driving";
  /** Needed before the guide will talk about opening times. */
  timezone?: string;
  owner?: { name: string; url?: string };
  /** A file under public/, e.g. "/maps/old-town/logo.svg". */
  logo?: string;
  colors?: { main?: string; accent?: string };
  /** Kinds of place beyond the usual ones, or replacements for them. */
  kinds?: TourKind[];
  /** Questions to offer first. */
  start?: string[];
  /** The owner's own tour: ids of places, in the order people visit them. */
  stops?: string[];
  /** The owner's answers to what people ask them all day. */
  answers?: OwnAnswer[];
  credit?: string;
  /** Put it in the sitemap. Off for customers: their map is theirs to promote. */
  listed?: boolean;
  places: TourPlace[];
}

export const KINDS: readonly TourKind[] = [
  { id: "food", label: "places to eat", one: "place to eat", color: "#c75b00", words: ["eat", "eats", "eating", "food", "meal", "meals", "snack", "snacks", "dining", "restaurant", "restaurants", "lunch", "dinner", "breakfast", "brunch", "hungry", "burger", "burgers", "pizza", "tacos", "seafood", "diner", "cafe", "cafes", "coffee", "bakery", "ice cream", "bbq"] },
  { id: "drink", label: "places for a drink", one: "place for a drink", color: "#8a5a00", words: ["bar", "bars", "pub", "pubs", "beer", "wine", "cocktail", "cocktails", "drink", "drinks", "brewery", "tavern"] },
  { id: "museum", label: "museums", one: "museum", color: "#7a4cc9", words: ["museum", "museums", "gallery", "galleries", "exhibition", "exhibitions", "exhibit"] },
  { id: "music", label: "places for live music", one: "place for live music", color: "#0b72b9", words: ["music", "concert", "concerts", "band", "bands", "gig", "gigs", "show", "shows", "orchestra", "symphony", "theater", "theatre", "stage", "stages"] },
  { id: "shopping", label: "places to shop", one: "place to shop", color: "#b5438f", words: ["shop", "shops", "shopping", "store", "stores", "boutique", "boutiques", "souvenir", "souvenirs", "gift", "gifts", "market"] },
  { id: "outdoors", label: "places outdoors", one: "place outdoors", color: "#1d8a4c", words: ["outdoor", "outdoors", "outside", "park", "parks", "garden", "gardens", "nature", "fresh air", "beach", "beaches", "green", "trail", "trails", "hike", "lake"] },
  { id: "stay", label: "places to stay", one: "place to stay", color: "#3b5bdb", words: ["hotel", "hotels", "stay", "sleep", "hostel", "motel", "inn", "camp", "camping", "campsite", "resort"] },
  { id: "fun", label: "things to do", one: "thing to do", color: "#c2255c", words: ["things to do", "activity", "activities", "fun", "ride", "rides", "games", "arcade", "zoo", "aquarium"] },
  { id: "help", label: "help points", one: "help point", color: "#b3261e", words: ["first aid", "medical", "information desk", "info desk", "visitor center", "help desk", "lost property", "lost and found", "parking", "car park", "atm", "charging"] },
  { id: "sight", label: "sights", one: "sight", color: "#d9365a", words: ["sight", "sights", "sightseeing", "landmark", "landmarks", "monument", "monuments", "statue", "attraction", "attractions", "historic"] },
];

/** What a market or an art fair adds: whoever has the stalls, and the rows they stand in. */
const MARKET: readonly TourKind[] = [
  ...["artist", "vendor", "exhibitor", "maker", "stall"].map((w) => ({ id: w, label: `${w}s`, one: w, color: "#7a4cc9", words: [w, `${w}s`] })),
  { id: "row", label: "rows of booths", one: "row of booths", color: "#d8433d", words: ["row", "rows", "booths", "stalls"] },
];
/** The market kinds a list needs, for the map's own `kinds`. */
export function marketKinds(rows: readonly Row[]): TourKind[] | undefined {
  const used = MARKET.filter((k) => rows.some((r) => r.kind === k.id));
  return used.length ? used : undefined;
}

/** The usual kinds, with a map's own added or swapped in. */
export function kindsOf(map: Pick<TalkingMap, "kinds">): TourKind[] {
  const own = map.kinds ?? [];
  return [...own, ...KINDS.filter((k) => !own.some((o) => o.id === k.id))];
}

/** Words that give a place away but aren't how anybody asks for one: "Joe's Stone Crab" is somewhere to eat. */
const SIGNS: Record<string, string> = {
  food: "crab, crabs, lobster, oyster, oysters, shrimp, fish and chips, chippy, grill, kitchen, bistro, brasserie, eatery, canteen, cafeteria, steak, steaks, steakhouse, sushi, ramen, noodles, taqueria, taco, burritos, sandwich, sandwiches, deli, bagel, bagels, donuts, doughnuts, cake, cakes, pastries, patisserie, gelato, creamery, trattoria, pizzeria, tapas, curry, barbecue, smokehouse, hot dog, hot dogs, buffet, food truck, tea room, tearoom, waffles, pancakes, churros, empanadas",
  drink: "taproom, tap room, distillery, winery, vineyard, saloon, alehouse, speakeasy, beer garden, beer tent, wine bar, rooftop bar",
  museum: "planetarium, science center, science centre, heritage center, heritage centre",
  music: "bandstand, amphitheater, amphitheatre, auditorium, opera, opera house, playhouse, ballroom, jazz, karaoke",
  shopping: "mall, marketplace, bookstore, bookshop, supermarket, flea market, farmers market, outlet, outlets",
  outdoors: "picnic, picnic area, woods, forest, dunes, nature reserve, preserve, arboretum, botanical garden, boardwalk, promenade",
  stay: "bed and breakfast, guest house, guesthouse, lodge, suites, cabins, glamping",
  fun: "playground, mini golf, minigolf, bowling, cinema, movie theater, water park, theme park, amusement park, skate park, escape room, kids zone, kids area, face painting, carousel, ferris wheel, boat tours, boat trips, kayaks, swimming pool, workshop, workshops",
  help: "toilet, toilets, restroom, restrooms, washrooms, entrance, main entrance, exit, box office, ticket office, tickets, bus stop, shuttle, taxis, lockers, cloakroom, water refill, meeting point, info point, information, tourist information, bike parking",
  sight: "church, cathedral, chapel, castle, abbey, tower, lighthouse, bridge, fountain, mansion, ruins, mural, murals, memorial, temple, palace, fort, viewpoint, lookout, mill, town hall, city hall, library, cemetery",
};
const signs = new Map(Object.entries(SIGNS).map(([id, words]) => [id, words.split(", ")]));

/** A first guess at what sort of place something is, from its name and then its description. The Long Beach Hotel isn't a beach, so say which `town` it's in. */
export function guessKind(name: string, line = "", kinds: readonly TourKind[] = KINDS, town = ""): string {
  const home = normalize(town.split(",")[0]);
  for (const text of [name, line]) {
    const t = ` ${normalize(text)} `.replaceAll(home ? ` ${home} ` : " ", " ");
    const says = (k: TourKind, phrase: boolean) => [...k.words, ...(signs.get(k.id) ?? [])].some((w) => w.includes(" ") === phrase && t.includes(` ${w} `));
    // Whole phrases first: a bed and breakfast isn't breakfast, and a water park isn't a park.
    const hit = kinds.find((k) => says(k, true)) ?? kinds.find((k) => says(k, false));
    if (hit) return hit.id;
  }
  return "sight";
}

export const slugify = (s: string) => normalize(s).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "place";

// ---------- Reading what people send: a spreadsheet, a Google My Maps file or GeoJSON ----------

export interface Row {
  name: string;
  address: string;
  line: string;
  kind?: string;
  says?: string[];
  tags?: string[];
  area?: string;
  hours?: string;
  url?: string;
  button?: string;
  /** Its number on the tour. Places without one are extras. */
  stop?: number;
  /** Its booth or stall: "214", "214E" or "214, 215". */
  booth?: string;
  lng?: number;
  lat?: number;
  /** For a row of booths, the other end of it. */
  lng2?: number;
  lat2?: number;
}

/** "maker" is whoever has the stall: the artist, the business, or a column of each. */
type Column = keyof Row | "maker";
/** Column headings people actually use, matched after lower-casing and trimming. */
const COLUMNS: [Column, RegExp][] = [
  ["name", /^(name|place|title|stop|location name|venue)$/],
  ["maker", /^(artist|vendor|exhibitor|maker|business|company|studio)( name)?$/],
  ["address", /^(address|where|location|street|street address)$/],
  ["line", /^(what to say|description|details|text|about|notes?|say|blurb|story)$/],
  ["kind", /^(kind|type|category)$/],
  ["says", /^(also called|other names?|aliases|nicknames?|aka)$/],
  ["tags", /^(tags?|keywords?|medium|sells|products?)$/],
  ["area", /^(area|zone|neighbou?rhood|town|city|region|layer)$/],
  ["hours", /^(hours|opening hours|open|opening times)$/],
  ["url", /^(website|link|url|web|booking link)$/],
  ["button", /^(button|link text|link label)$/],
  ["stop", /^(order|stop (number|no\.?|#)|number|no\.?|#)$/],
  ["booth", /^(booth|stall|stand|pitch|table|berth)s?( ?(number|no\.?|#))?$/],
  ["lng", /^(lng|lon|long|longitude|x)$/],
  ["lat", /^(lat|latitude|y)$/],
  ["lng2", /^end (lng|lon|long|longitude|x)$/],
  ["lat2", /^end (lat|latitude|y)$/],
];

/** Rows and cells of comma- or tab-separated text, with quotes, line breaks inside quotes and "" handled. */
export function readCells(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const t = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (c === separator) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += c;
  }
  rows.push([...row, cell]);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

const list = (s: string) => s.split(/[;,]/).map((x) => x.trim()).filter(Boolean);
const number = (s: string) => (/^-?\d+(\.\d+)?$/.test(s.trim()) ? Number(s) : undefined);

/** What each column holds, going by its heading. "Stop" is the place's name, unless another column has that: then it's the number. */
function headings(cells: readonly string[]): (Column | undefined)[] {
  const head = cells.map((h) => COLUMNS.find(([, re]) => re.test(h.toLowerCase().trim()))?.[0]);
  const twoNames = head.filter((h) => h === "name").length > 1;
  return head.map((h, i) => (twoNames && /^stop$/i.test(cells[i].trim()) ? "stop" : h));
}

function fromTable(cells: string[][]): Row[] {
  const head = headings(cells[0]);
  const hasHead = head.includes("name") || head.includes("maker");
  const columns: (Column | undefined)[] = hasHead ? head : ["name", "address", "line"];
  const heading = (k: Column) => cells[0][columns.indexOf(k)]?.trim().toLowerCase() ?? "";
  const word = heading("booth").match(/^[a-z]+?(?=s?\b)/)?.[0] ?? "";
  const maker = heading("maker").match(/artist|vendor|exhibitor|maker/)?.[0] ?? "stall";
  return cells
    .slice(hasHead ? 1 : 0)
    .map((r) => {
      const get = (k: Column) => {
        const i = columns.indexOf(k);
        return i < 0 ? "" : (r[i] ?? "");
      };
      // A list of stalls often has two names: the maker and the business. The first is the name, the other is what else it's called.
      const [name = "", ...alsoKnown] = [...new Set([get("name"), ...columns.flatMap((c, i) => (c === "maker" ? [r[i] ?? ""] : []))])].filter(Boolean);
      const [first, ...more] = word && name ? get("booth").split(/[,;&/]|\band\b/).flatMap((b) => b.match(/\b[a-z]?\d+[a-z]?\b/i)?.[0] ?? []).map((n) => `${word[0].toUpperCase()}${word.slice(1)} ${n}`) : [];
      const says = [...more, ...alsoKnown, ...list(get("says"))];
      return {
        name: first ? `${first}: ${name}` : name,
        address: get("address"),
        line: get("line") || (first ? [...alsoKnown, ...(get("tags") ? [get("tags")] : [])].map((x) => `${x.replace(/[.\s]+$/, "")}.`).join(" ") : ""),
        ...(get("kind") ? { kind: get("kind") } : first ? { kind: maker } : {}),
        ...(says.length ? { says } : {}),
        ...(get("tags") ? { tags: list(first ? get("tags").toLowerCase() : get("tags")) } : {}),
        ...(get("area") ? { area: get("area") } : {}),
        ...(get("hours") ? { hours: get("hours") } : {}),
        ...(get("url") ? { url: get("url") } : {}),
        ...(get("button") ? { button: get("button") } : {}),
        ...(/\d/.test(get("stop")) ? { stop: Number(get("stop").match(/\d+(\.\d+)?/)![0]) } : {}), // "3", "3." or "Stop 3"
        ...(number(get("lng")) !== undefined && number(get("lat")) !== undefined ? { lng: number(get("lng")), lat: number(get("lat")) } : {}),
        ...(number(get("lng2")) !== undefined && number(get("lat2")) !== undefined ? { lng2: number(get("lng2")), lat2: number(get("lat2")) } : {}),
      };
    })
    .filter((r) => r.name);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const unescape = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? whole;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : " ";
  });
/** Text out of an XML element that may hold CDATA, entities or a scrap of HTML. */
function plain(xml: string | undefined): string {
  if (!xml) return "";
  const cdata = xml.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return unescape(unescape(cdata ? cdata[1] : xml).replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}
const element = (xml: string, tag: string) => xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"))?.[1];

/** A Google My Maps export. Its layers become areas. */
function fromKml(xml: string): Row[] {
  const rows: Row[] = [];
  const folders = xml.split(/<Folder(?:\s[^>]*)?>/i);
  folders.forEach((part, i) => {
    const area = i > 0 ? plain(element(part.split(/<Placemark/i)[0], "name")) : "";
    for (const m of part.matchAll(/<Placemark(?:\s[^>]*)?>([\s\S]*?)<\/Placemark>/gi)) {
      const point = element(m[1], "Point");
      const at = point && element(point, "coordinates")?.trim().split(",").map(Number);
      const name = plain(element(m[1], "name"));
      if (!name || !at || !Number.isFinite(at[0]) || !Number.isFinite(at[1])) continue; // lines and shapes
      rows.push({ name, address: plain(element(m[1], "address")), line: plain(element(m[1], "description")), ...(area ? { area } : {}), lng: at[0], lat: at[1] });
    }
  });
  // One layer is just "the map", not an area worth naming.
  if (new Set(rows.map((r) => r.area)).size < 2) for (const r of rows) delete r.area;
  return rows;
}

function fromGeoJson(text: string): Row[] {
  const g = JSON.parse(text) as { features?: { properties?: Record<string, unknown>; geometry?: { type?: string; coordinates?: unknown } }[] };
  return (g.features ?? []).flatMap((f) => {
    const [lng, lat] = f.geometry?.type === "Point" ? (f.geometry.coordinates as number[]) : [];
    const p = Object.fromEntries(Object.entries(f.properties ?? {}).map(([k, v]) => [k.toLowerCase(), typeof v === "string" ? plain(v) : ""]));
    const name = p.name || p.title;
    return name && Number.isFinite(lng) && Number.isFinite(lat) ? [{ name, address: p.address || "", line: p.description || "", lng, lat }] : [];
  });
}

/** "Booths 301–340" goes for every number in between. */
export const RANGE = /(\d{1,4})\s*(?:[-–—]|to)\s*(\d{1,4})(?!\d)/i;

/**
 * Finds a spot for every booth that has a number but no coordinates, by spreading them along their row. A row
 * is a place like "Booths 301–340" with both ends on the map, 301 at the first one. Its own pin goes in the middle.
 */
export function spreadBooths(rows: readonly Row[]): Row[] {
  const lines = rows.flatMap((r) => {
    const m = r.name.match(RANGE);
    if (!m || r.lng === undefined || r.lat === undefined || r.lng2 === undefined || r.lat2 === undefined) return [];
    return [{ r, word: stem(normalize(r.name.slice(0, m.index)).split(" ").at(-1) ?? ""), from: Number(m[1]), to: Number(m[2]), a: [r.lng, r.lat], b: [r.lng2, r.lat2] }];
  });
  if (!lines.length) return [...rows];
  const along = ({ a, b }: (typeof lines)[number], k: number) => ({ lng: a[0] + (b[0] - a[0]) * k, lat: a[1] + (b[1] - a[1]) * k });
  return rows.map((r) => {
    const own = lines.find((l) => l.r === r);
    if (own) {
      const { lng2, lat2, ...rest } = r;
      return lng2 === undefined || lat2 === undefined ? r : { ...rest, kind: "row", ...along(own, 0.5) };
    }
    const m = r.lng === undefined ? r.name.match(/^([a-z]+) (\d{1,4})([a-z]?)\b/i) : null;
    const n = m ? Number(m[2]) : 0;
    const row = m && lines.find((l) => l.word === stem(m[1].toLowerCase()) && n >= Math.min(l.from, l.to) && n <= Math.max(l.from, l.to));
    if (!row) return r;
    // "117E" squeezes in next to 117.
    const k = row.from === row.to ? 0.5 : (n - row.from + (m[3] ? 0.5 * Math.sign(row.to - row.from) : 0)) / (row.to - row.from);
    return { ...r, ...along(row, Math.min(1, k)), address: r.address || row.r.address, line: r.line || `One of ${row.r.name.replace(/^[A-Z]/, (c) => c.toLowerCase())}.` };
  });
}

/** Whatever was pasted or uploaded, as rows. `town` helps with typed lists: "The Mill, Whitby" is a name and where it is. Throws a sentence a person can act on. */
export function readRows(text: string, town = ""): Row[] {
  const t = text.trim();
  let rows: Row[] = [];
  if (/^PK/.test(t)) throw new Error("That's a KMZ file. In Google My Maps, tick “Export as KML instead of KMZ” and try again.");
  if (/^(<\?xml|<kml)/i.test(t)) rows = fromKml(t);
  else if (/^\{/.test(t)) {
    try {
      rows = fromGeoJson(t);
    } catch {
      throw new Error("That looks like GeoJSON, but it can't be read.");
    }
  } else if (t) {
    const first = t.split("\n")[0];
    const clear = ["\t", "|"].find((s) => first.includes(s)) ?? (t.split("\n").every((l) => !l.trim() || l.includes(";")) ? ";" : undefined);
    // Commas and semicolons belong in addresses too, so those only split a real table, one with headings.
    const table = clear ? readCells(t, clear) : [",", ";"].map((s) => readCells(t, s)).find((cells) => headings(cells[0]).some((h) => h === "name" || h === "maker"));
    rows = table ? fromTable(table) : readLines(t, town);
  }
  if (!rows.length) throw new Error("I couldn't find any places in that. Each one needs at least a name.");
  return rows.map((r) => {
    const spot = r.lng === undefined ? spotIn(r.address) : null;
    return spot ? { ...r, ...spot, address: "" } : r;
  });
}

const hasSpot = (r: Row) => r.lng !== undefined && r.lat !== undefined;

/** A row can hold a question and its answer instead of a place: its kind says so, or it ends in "?" and has no address. */
export const isAnswer = (r: Row) => /^(question|answer|faq|q ?& ?a)s?$/i.test(r.kind ?? "") || (/\?$/.test(r.name) && !!r.line && !r.address && !hasSpot(r));
export const toAnswers = (rows: readonly Row[]): OwnAnswer[] => rows.filter(isAnswer).map((r) => ({ ask: [r.name, ...(r.says ?? [])], say: r.line }));

/** Rows that have a spot on the map, as places. `before` keeps the ids of places that were already on it. */
export function toPlaces(rows: readonly Row[], kinds: readonly TourKind[] = KINDS, before: readonly TourPlace[] = [], town = ""): TourPlace[] {
  const used = new Set<string>();
  const kept = new Map(before.map((p) => [p.name, p.id]));
  return rows
    .filter(hasSpot)
    .map((r) => {
      let id = kept.get(r.name) ?? slugify(r.name);
      for (let n = 2; used.has(id); n++) id = `${slugify(r.name)}-${n}`;
      used.add(id);
      const kind = kinds.find((k) => k.id === r.kind?.toLowerCase() || k.label === r.kind?.toLowerCase() || k.words.includes(r.kind?.toLowerCase() ?? "") || signs.get(k.id)?.includes(r.kind?.toLowerCase() ?? ""));
      return {
        id,
        name: r.name,
        ...(r.says?.length ? { says: r.says } : {}),
        kind: kind?.id ?? guessKind(r.name, r.line, kinds, town),
        address: r.address,
        line: r.line,
        tags: r.tags ?? [],
        ...(r.area ? { area: r.area } : {}),
        ...(r.hours ? { hours: r.hours } : {}),
        ...(r.url ? { link: { label: r.button || "Website", url: r.url } } : {}),
        lng: Math.round(r.lng! * 1e5) / 1e5,
        lat: Math.round(r.lat! * 1e5) / 1e5,
      };
    });
}

/** The tour, when the rows number their stops. `places` are those same rows, from toPlaces. */
export function toStops(rows: readonly Row[], places: readonly TourPlace[]): string[] | undefined {
  const stops = rows
    .filter(hasSpot)
    .flatMap((r, i) => (r.stop === undefined || !places[i] ? [] : [{ n: r.stop, id: places[i].id }]))
    .sort((a, b) => a.n - b.n)
    .map((x) => x.id);
  return stops.length > 1 ? stops : undefined;
}

// ---------- Colours ----------

const HEX = /^#[0-9a-f]{6}$/i;
const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex: string) => rgb(hex).reduce((n, v, i) => n + channel(v / 255) * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** A brand colour, darkened just enough for white text to be readable on it. */
export function readable(hex: string): string {
  let c = hex;
  for (let i = 0; i < 20 && contrast(c, "#ffffff") < 4.5; i++) c = `#${rgb(c).map((v) => Math.round(v * 0.92).toString(16).padStart(2, "0")).join("")}`;
  return c;
}

// ---------- Checks ----------

/** Places on a finished map: enough for every stall at a big festival. */
export const MOST_PLACES = 400;
/** Longer than this and nobody listens to the end. */
const MOST_SAID = 400;
export const MOST_ANSWERS = 40;

/** Everything wrong with a map, in plain words. Empty means it's ready. */
export function checkMap(map: TalkingMap, limit = MOST_PLACES): string[] {
  const bad: string[] = [];
  const kinds = new Set(kindsOf(map).map((k) => k.id));
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(map.slug)) bad.push(`"${map.slug}" can't be used as a web address`);
  if (!map.name.trim()) bad.push("the map has no name");
  if (!map.town.trim()) bad.push("the map has no town or place name");
  if (map.travel !== "walking" && map.travel !== "driving") bad.push(`travel is "${map.travel}", not walking or driving`);
  if (!map.places.length) bad.push("the map has no places");
  if (map.places.length > limit) bad.push(`${map.places.length} places, but the limit is ${limit}`);
  for (const [what, c] of Object.entries(map.colors ?? {})) if (c && !HEX.test(c)) bad.push(`the ${what} colour "${c}" isn't a #rrggbb colour`);
  for (const k of map.kinds ?? []) if (!HEX.test(k.color) || !k.label || !k.one) bad.push(`the kind "${k.id}" needs a label, a single form and a colour`);
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const p of map.places) {
    const say = (what: string) => bad.push(`${p.name || p.id}: ${what}`);
    if (!p.name.trim()) say("has no name");
    if (ids.has(p.id)) say(`shares the id "${p.id}" with another place`);
    if (names.has(normalize(p.name))) say("is on the list twice");
    ids.add(p.id);
    names.add(normalize(p.name));
    if (!p.line.trim()) say("has nothing for the guide to say");
    if (!kinds.has(p.kind)) say(`has an unknown kind, "${p.kind}"`);
    if (!(Math.abs(p.lng) <= 180 && Math.abs(p.lat) <= 85) || (p.lng === 0 && p.lat === 0)) say("isn't on the map");
    if (p.hours && !parseHours(p.hours)) say(`has opening hours the guide can't read: "${p.hours}"`);
    if (p.hours && !map.timezone) say("has opening hours, but the map has no time zone");
    if (p.link && !/^https:\/\/[^\s]+\.[^\s]+$/.test(p.link.url)) say(`has a link that isn't a secure web address: "${p.link.url}"`);
  }
  if ((map.answers?.length ?? 0) > MOST_ANSWERS) bad.push(`${map.answers!.length} answers, but the limit is ${MOST_ANSWERS}`);
  for (const a of map.answers ?? []) {
    const say = (what: string) => bad.push(`the answer to "${a.ask[0] ?? ""}" ${what}`);
    if (!a.say.trim()) say("is empty");
    if (a.say.length > MOST_SAID) say(`is ${a.say.length} characters, too long to listen to (${MOST_SAID} at most)`);
    if (!a.ask.length || a.ask.some((q) => !askWords(q).length)) say("needs a question with a word in it that says what it's about");
  }
  if (map.stops) {
    if (map.stops.length < 2) bad.push("a tour needs at least two stops");
    for (const id of new Set(map.stops)) {
      if (!ids.has(id)) bad.push(`the tour stops at "${id}", which isn't on the map`);
      else if (map.stops.filter((x) => x === id).length > 1) bad.push(`the tour stops at "${id}" twice`);
    }
  }
  return bad;
}

// ---------- Previews that live in a link, so nothing has to be stored ----------

/** Places in a map people make themselves. */
export const PREVIEW_PLACES = 20;
/** How big a map in a link may be. One we prepared ourselves holds a whole festival. */
const roomFor = (limit: number) => (limit > PREVIEW_PLACES ? { packed: 120_000, unpacked: 600_000 } : { packed: 24_000, unpacked: 120_000 });

type PackedKind = [id: string, label: string, one: string, color: string, words: string[]];
type PackedPlace = [name: string, address: string, line: string, kind: string, lng: number, lat: number, says?: string[], area?: string, hours?: string, tags?: string[]];
interface Packed {
  n: string;
  t: string;
  v: "w" | "d";
  z?: string;
  c?: [string?, string?];
  /** The tour, as positions in `p`. */
  s?: number[];
  /** Questions to offer first. */
  q?: string[];
  /** Kinds of place this map adds. */
  k?: PackedKind[];
  /** The owner's own answers. */
  a?: [ask: string[], say: string][];
  p: PackedPlace[];
}

async function squeeze(bytes: Uint8Array<ArrayBuffer>, stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<BufferSource> }, max: number) {
  const writer = stream.writable.getWriter();
  const sent = writer.write(bytes).then(() => writer.close());
  sent.catch(() => {}); // reported by the reader below
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = stream.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error("too big");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The whole map as a short piece of text that can sit after the # in a link. */
export async function packMap(map: TalkingMap, limit = PREVIEW_PLACES): Promise<string> {
  const places = map.places.slice(0, limit);
  const stops = (map.stops ?? []).map((id) => places.findIndex((p) => p.id === id)).filter((i) => i >= 0);
  const small: Packed = {
    n: map.name,
    t: map.town,
    v: map.travel === "driving" ? "d" : "w",
    ...(map.timezone ? { z: map.timezone } : {}),
    ...(map.colors ? { c: [map.colors.main, map.colors.accent] } : {}),
    ...(stops.length > 1 ? { s: stops } : {}),
    ...(map.start?.length ? { q: map.start.slice(0, 3) } : {}),
    ...(map.kinds?.length ? { k: map.kinds.map((k): PackedKind => [k.id, k.label, k.one, k.color, k.words]) } : {}),
    ...(map.answers?.length ? { a: map.answers.map(({ ask, say }): [string[], string] => [ask, say]) } : {}),
    p: places.map((p) => [p.name, p.address, p.line, p.kind, p.lng, p.lat, p.says ?? [], p.area ?? "", p.hours ?? "", p.tags]),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(small));
  const packed = await squeeze(bytes, new CompressionStream("deflate-raw") as never, roomFor(limit).packed);
  return btoa(packed.reduce((s, b) => s + String.fromCharCode(b), "")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const words = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");
const wordList = (v: unknown, most = 12, max = 60) => (Array.isArray(v) ? v.slice(0, most).map((x) => words(x, max)).filter(Boolean) : []);
const answerList = (v: unknown): OwnAnswer[] =>
  (Array.isArray(v) ? v.slice(0, MOST_ANSWERS) : [])
    .map((a) => ({ ask: wordList(a?.[0], 10, 100).filter((q) => askWords(q).length), say: words(a?.[1], MOST_SAID) }))
    .filter((a) => a.ask.length && a.say);
const kindList = (v: unknown): TourKind[] =>
  (Array.isArray(v) ? v.slice(0, 12) : [])
    .map((k) => ({ id: words(k?.[0], 20), label: words(k?.[1], 40), one: words(k?.[2], 40), color: words(k?.[3], 7), words: wordList(k?.[4], 40).map(normalize).filter(Boolean) }))
    .filter((k) => /^[a-z0-9-]+$/.test(k.id) && k.label && k.one && HEX.test(k.color) && k.words.length);

/**
 * The map in a link. Anyone can write such a link, so every field is rebuilt from scratch:
 * plain text only, no web links. Null if it can't be read.
 */
export async function unpackMap(text: string, limit = PREVIEW_PLACES): Promise<TalkingMap | null> {
  try {
    const room = roomFor(limit);
    if (!text || text.length > room.packed * 1.4 || !/^[\w-]+$/.test(text)) return null;
    const raw = Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const json = await squeeze(raw, new DecompressionStream("deflate-raw") as never, room.unpacked);
    const m = JSON.parse(new TextDecoder().decode(json)) as Partial<Packed>;
    if (!Array.isArray(m.p)) return null;
    const order = Array.isArray(m.s) ? m.s : [];
    const all: Row[] = m.p.slice(0, limit).map((p, i) => ({
      ...(order.includes(i) ? { stop: order.indexOf(i) } : {}),
      name: words(p?.[0], 80),
      address: words(p?.[1], 140),
      line: words(p?.[2], 600),
      kind: words(p?.[3], 20),
      lng: Number(p?.[4]),
      lat: Number(p?.[5]),
      says: wordList(p?.[6]),
      area: words(p?.[7], 60),
      hours: parseHours(words(p?.[8], 160)) ? words(p?.[8], 160) : "",
      tags: wordList(p?.[9]),
    }));
    const rows = all.filter((r) => r.name && Number.isFinite(r.lng) && Number.isFinite(r.lat) && Math.abs(r.lng!) <= 180 && Math.abs(r.lat!) <= 85);
    const kinds = kindList(m.k);
    const places = toPlaces(rows, kindsOf({ kinds }));
    const stops = toStops(rows, places);
    const start = wordList(m.q, 3);
    const answers = answerList(m.a);
    const zone = words(m.z, 60);
    const [main, accent] = Array.isArray(m.c) ? m.c : [];
    const map: TalkingMap = {
      slug: "preview",
      name: words(m.n, 60) || "Your map",
      town: words(m.t, 60) || "here",
      travel: m.v === "d" ? "driving" : "walking",
      ...(knownZone(zone) ? { timezone: zone } : {}),
      colors: { ...(main && HEX.test(main) ? { main } : {}), ...(accent && HEX.test(accent) ? { accent } : {}) },
      ...(kinds.length ? { kinds } : {}),
      ...(start.length ? { start } : {}),
      ...(stops ? { stops } : {}),
      ...(answers.length ? { answers } : {}),
      places,
    };
    if (!map.timezone) for (const p of map.places) delete p.hours;
    return map.places.length ? map : null;
  } catch {
    return null;
  }
}

export function knownZone(zone: string): boolean {
  if (!/^[A-Za-z]+(\/[A-Za-z0-9_+-]+)+$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
