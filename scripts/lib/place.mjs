/**
 * Turns the words a guide uses ("behind the gas station in north La Perle")
 * into a point on the stand-in map. No guide publishes coordinates and we never
 * copy them off Rockstar's map, so every result is approximate: right part of
 * town, right side of the shore, next to a real street.
 *
 *   words → the most specific place they name → a step in the direction they
 *   give → the closest free spot on land (or in the water, for a wreck)
 */
import { metresBetween, shift, streetKey } from "./tiles.mjs";

export const norm = (s) =>
  (s ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the /, "");

const DIRS = {
  north: [0, 1], south: [0, -1], east: [1, 0], west: [-1, 0],
  northeast: [0.71, 0.71], northwest: [-0.71, 0.71], southeast: [0.71, -0.71], southwest: [-0.71, -0.71],
};
const D = "(north|south|east|west)(?:[- ]?(east|west))?(?:ern(?:most)?)?";
const dirOf = (a, b) => DIRS[`${a}${b ?? ""}`] ?? DIRS[a];

/** "north of X" is outside X; "the north end of X" is inside it. The text before a name has no trailing space. */
const PART = "side|end|edge|tip|corner|part|shore|coast|bank|half";
const OF = `(?: (${PART}))? of(?: the)?`;
/** Words that mean a place is only mentioned as a heading, not as where the thing is. */
const HEADING = /\b(towards?|from|than|like|not|leaves|called|mission|sells?|facing|via|until|unlike)( the)?$/;

/** Place names and aliases, longest first, so "Key Lento Marina" wins over "Key Lento". */
export function placeIndex(places) {
  const byName = new Map();
  const names = [];
  for (const p of places) {
    for (const n of [p.name, ...(p.aliases ?? [])]) {
      const key = norm(n);
      if (!key || byName.has(key)) continue;
      byName.set(key, p);
      names.push([key, p]);
    }
  }
  names.sort((a, b) => b[0].length - a[0].length);
  const find = (name) => byName.get(norm(name));
  const chain = (p) => {
    const out = [];
    for (let q = p; q && !out.includes(q); q = find(q.parent)) out.push(q);
    return out;
  };
  return { places, names, find, chain };
}

/** Everyday words that are also the name of a shop somewhere. */
const PLAIN = /^(?:beach (?:people|style)|city hall|sand castle|repair & service center|currency exchange|coming soon|paper trail|total zen|third eye|fifty fifty|green bowl|day break)$/i;

/** data/gazetteer.json as a book of buildings a guide may name: "behind Slator Towing". */
export function buildingBook({ places, areas, streetNames }) {
  const book = [];
  for (const [, name, , , area, street, , lng, lat, , , own] of places) {
    if (own || !/[ '&\d]/.test(name) || name.length < 6 || PLAIN.test(name)) continue;
    const said = name.replace(/^The /, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’]/g, "['’]").replace(/ (?:and|&|&) /g, " (?:and|&) ");
    // Names are written with capitals, so "the water tower" isn't the shop called "Water Tower".
    book.push({ name, area: areas[area - 1], street: streetNames[street - 1], lng, lat, re: new RegExp(`(?<![\\w'’])${said}(?![\\w])`) });
  }
  return book;
}

/** The named buildings a text mentions near `base`, as small places. One of a chain only counts when it's the only one there, or on a street the text gives. */
export function buildingsIn(text, base, book, index) {
  const hits = book.filter((b) => b.re.test(text));
  const out = [];
  for (const [name, all] of Map.groupBy(hits, (b) => b.name)) {
    const area = (b) => index.places.find((p) => p.id === b.area);
    const here = all.filter((b) => b.area === base.id || (area(b) && index.chain(area(b)).includes(base)) || metresBetween([b.lng, b.lat], [base.lng, base.lat]) < base.radiusKm * 1000);
    const near = here.length ? here : all.filter((b) => area(b) && index.chain(base).includes(area(b)) && area(b).type !== "county");
    const street = near.filter((b) => b.street && norm(text).includes(norm(b.street)));
    const one = near.length === 1 ? near[0] : street.length === 1 ? street[0] : null;
    if (one) out.push({ id: `building:${norm(name)}`, name, type: "building", parent: area(one)?.name ?? base.name, region: area(one)?.region ?? base.region, lng: one.lng, lat: one.lat, radiusKm: 0.1 });
  }
  return out;
}

/** Is `p` inside `base` (by name), or right next to it? */
function belongs(p, base, index) {
  if (!base || index.chain(p).includes(base)) return true;
  const m = metresBetween([p.lng, p.lat], [base.lng, base.lat]);
  return m < base.radiusKm * 1500 + 800;
}

/** Places the text names, with how it relates to each: at it, or a direction from it. */
export function mentions(text, base, index) {
  let rest = ` ${norm(text)} `;
  const out = [];
  const around = base ? index.chain(base) : [];
  for (const [key, p] of index.names) {
    const at = rest.indexOf(` ${key} `);
    if (at < 0) continue;
    const before = rest.slice(0, at).trimEnd();
    const after = rest.slice(at + key.length + 1);
    // Blank it out so a shorter name inside this one doesn't match again.
    rest = `${rest.slice(0, at + 1)}${"_".repeat(key.length)}${rest.slice(at + key.length + 1)}`;
    // The town a building is in says less than the building does.
    if (around.includes(p) || HEADING.test(before) || !belongs(p, base, index)) continue;
    const from = before.match(new RegExp(`(?:\\b(just|directly|right|a little|slightly|short way|close) )?\\b${D}${OF}$`));
    const to = after.match(new RegExp(`^ (?:is |sits )?(?:just )?(?:to|on) (?:its|the) ${D}\\b`));
    const inside = before.match(new RegExp(`\\b${D}$`));
    let dir = null;
    let within = false;
    if (from) [dir, within] = [dirOf(from[2], from[3]), !!from[4]];
    else if (to) dir = dirOf(to[1], to[2]).map((v) => -v);
    else if (inside) [dir, within] = [dirOf(inside[1], inside[2]), true];
    out.push({ place: p, dir, within, close: !!from?.[1], at });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** "in the north of town", "far southeast", "on the west side": a direction inside the place itself. */
export function compassWithin(text, base) {
  const t = norm(text);
  const re = new RegExp(`\\b(far |very )?${D}(?: (side|end|edge|tip|corner|part|shore|coast|bank|half|outskirts|border))?(?: of (?:the )?([a-z ]+))?`, "g");
  for (const m of t.matchAll(re)) {
    const [, far, a, b, part, of] = m;
    const before = t.slice(0, m.index).trimEnd();
    // "northwest 8th street", "north beach avenue": a street name, not a direction.
    if (/^ (?:\d|[a-z]+ (?:st|street|ave|avenue|blvd|dr|drive|rd|road)\b)/.test(t.slice(m.index + m[0].length)) && !part) continue;
    const ofBase = of && base && norm(of).startsWith(norm(base.name));
    // "north of the gas station" is measured from something we can't place.
    if (of && !ofBase && !/^(town|the town|city|island|district|state|county|map|area|key|islands|valley|swamp)\b/.test(of)) continue;
    if (!of && !part && !/\b(in|at|to|on|up|down)( the)?$/.test(before) && before) continue;
    return { dir: dirOf(a, b), reach: far || /tip|edge|border|end|outskirts/.test(part ?? "") ? 0.8 : 0.5 };
  }
  return null;
}

const STREET =
  /\b((?:(?:N|S|E|W|NW|NE|SW|SE|North|South|East|West|Northwest|Northeast|Southwest|Southeast)\.? )?(?:\d+(?:st|nd|rd|th)|[A-Z][\w'’]+(?: [A-Z][\w'’]+){0,2})) (St|Street|Ave|Avenue|Dr|Drive|Rd|Road|Blvd|Boulevard|Way|Ct|Court|Cir|Circle|Ln|Lane|Ter|Terrace|Highway|Hwy|Parkway|Pkwy|Causeway)\b\.?|\b(?:US|SR|CR|I)-\d+\b/g;
/** Street names in the text. */
export const streetsIn = (text) => [...new Set([...(text ?? "").matchAll(STREET)].map((m) => (m[1] ? `${m[1]} ${m[2]}` : m[0])))];

/** The closest point to `p` on a line of [lng, lat] points. */
function onLine(p, line) {
  const k = Math.cos((p[1] * Math.PI) / 180);
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const [dx, dy] = [(b[0] - a[0]) * k, b[1] - a[1]];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * k * dx + (p[1] - a[1]) * dy) / len)) : 0;
    const q = [a[0] + (b[0] - a[0]) * t, a[1] + dy * t];
    const m = metresBetween(p, q);
    if (!best || m < best.m) best = { q, m };
  }
  return best;
}

/**
 * Where a street of the game runs on our map, as close to `at` as it gets: along the real road it
 * follows, or past the places known to stand on it. The names in a guide are the game's own, so
 * its NW 8th Street has nothing to do with Miami's.
 */
export function streetBook({ places, streets, streetNames, areas }) {
  const book = new Map();
  for (const [name, inAreas, lng, lat, , road, lines] of streets) {
    const stops = places.filter((p) => streetNames[p[5] - 1]?.split(" & ").includes(name)).map((p) => [p[7], p[8]]);
    book.set(streetKey(name), { name, areas: inAreas.map((a) => areas[a - 1]), road, lines: lines ?? [], stops: stops.length ? stops : [[lng, lat]] });
  }
  return {
    find(name, at, metres) {
      const s = book.get(streetKey(name));
      if (!s) return null;
      const hits = s.lines.length ? s.lines.map((l) => onLine(at, l)) : s.stops.map((q) => ({ q, m: metresBetween(at, q) }));
      const best = hits.reduce((a, b) => (b.m < a.m ? b : a));
      return best.m <= metres ? { at: best.q, metres: best.m, name: s.name } : null;
    },
  };
}

const WET =
  /\b(sea ?floor|seabed|sea bed|underwater|under water|sunken|sunk|shipwreck|wreck of|wrecked (?:ship|boat|plane|galleon|yacht)|reef|offshore|dive site|deep water|at sea|out in the (?:middle|water|lake|bay)|in the (?:sea|water|bay|lake|ocean|river|canal)|on the water|off the (?:[a-z]+ )?(?:coast|shore)|moored|docked)\b/i;
const DRY = /\b(beach(?:ed)?|driveway|rocks|by the water|near the water|next to the water|water tower|water'?s edge|swimming pool|building|garage|house|roof|parking|boathouse|motel|shed|above|door|hillside|bunker|on an? (?:[a-z]+ )?island)\b/i;
export const isWet = (text) => WET.test(text ?? "") && !DRY.test(text ?? "");

/** Where the words point, before looking at the ground. Distances in metres. */
export function aim({ name, area, place, placeParent }, index) {
  const base = index.find(place) ?? index.find(placeParent);
  if (!base) return null;
  const text = `${name ?? ""}. ${area ?? ""}`;
  const centre = [base.lng, base.lat];
  const reach = base.radiusKm * 1000;
  const named = mentions(text, base, index);
  // Its own name beats anything in the description; "at" beats "north of".
  const inName = mentions(name ?? "", base, index).find((m) => !m.dir);
  const pick = inName ?? named.find((m) => !m.dir) ?? named[0];
  const small = base.radiusKm <= 1.2 && !["neighborhood", "town", "city", "region"].includes(base.type);
  if (pick && !(small && pick.place.radiusKm >= base.radiusKm)) {
    const p = pick.place;
    const r = p.radiusKm * 1000;
    const step = !pick.dir ? 0 : p.type === "building" ? (pick.within ? 0 : pick.close ? 40 : 90) : pick.within ? r * 0.5 : r * (pick.close ? 0.7 : 1) + 250;
    const at = pick.dir ? shift([p.lng, p.lat], pick.dir[0] * step, pick.dir[1] * step) : [p.lng, p.lat];
    const door = p.type === "building";
    return { base, anchor: p, at, leash: door ? 250 : Math.max(500, r * 1.1 + step * 0.4), radiusKm: door ? 0.3 : Math.max(0.5, p.radiusKm * (pick.dir ? 1.2 : 1)), how: `${pick.dir ? (pick.within ? "part of" : "beside") : "at"} ${p.name}` };
  }
  // For a single building, "north" is where in town it stands, and its own position already says that.
  const single = base.radiusKm <= 2 && ["landmark", "street"].includes(base.type);
  const inner = single ? null : compassWithin(area, base);
  if (inner) {
    return { base, anchor: base, at: shift(centre, inner.dir[0] * reach * inner.reach, inner.dir[1] * reach * inner.reach), leash: reach * 0.6 + 300, radiusKm: Math.max(0.5, base.radiusKm * 0.6), how: `side of ${base.name}` };
  }
  return { base, anchor: base, at: centre, leash: reach * 1.05 + 200, radiusKm: base.radiusKm, how: `in ${base.name}` };
}

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16_777_619) >>> 0, 2_166_136_261);

/**
 * Closest free spot to `target.at`: right ground, `gap` metres from anything in
 * `taken`, inside the leash. Spirals outwards, so the same words always land on
 * the same point. A swamp with no mapped water, or an island that only exists
 * in the game, gets the best ground there is.
 */
export async function settle(key, target, ground, opts = {}) {
  return (
    (await spiral(key, target, ground, opts)) ??
    (opts.wet ? await spiral(key, target, ground, { ...opts, wet: false, wild: true }) : null) ??
    (await spiral(key, { ...target, leash: target.leash * 2.5 }, ground, opts)) ??
    (await spiral(key, target, ground, { ...opts, wet: true }))
  );
}

async function spiral(key, target, ground, { gap = 120, wet = false, wild = false, taken = [] } = {}) {
  const start = target.at;
  const phase = (hash(key) % 360) * (Math.PI / 180);
  const free = (p) => taken.every((q) => metresBetween(p, q) >= gap);
  let fallback = null;
  // Dense near the target, then in ever wider steps out to the leash.
  for (let k = 0; ; k++) {
    const r = gap * 0.62 * Math.sqrt(k) * 1.012 ** Math.max(0, k - 160);
    if (r > Math.max(target.leash, gap * 2)) break;
    let p = shift(start, Math.cos(phase + k * GOLDEN) * r, Math.sin(phase + k * GOLDEN) * r);
    if (wet) {
      if (!free(p)) continue;
      if (await ground.isOpenWater(p)) return { p, ground: "water" };
      if (!fallback && (await ground.isWater(p))) fallback = { p, ground: "shallows" };
      continue;
    }
    if (!wild) {
      const street = await ground.nearestStreet(p, 140);
      if (street) {
        // Stand on the kerb, not on the centre line, on the side we came from.
        const [e, n] = street.along;
        const side = (p[0] - street.at[0]) * -n + (p[1] - street.at[1]) * e >= 0 ? 1 : -1;
        p = shift(street.at, -n * 16 * side, e * 16 * side);
      }
    }
    if (!free(p) || (await ground.isWater(p))) continue;
    return { p, ground: "land" };
  }
  return fallback;
}

export const round5 = ([lng, lat]) => ({ lng: Math.round(lng * 1e5) / 1e5, lat: Math.round(lat * 1e5) / 1e5 });
