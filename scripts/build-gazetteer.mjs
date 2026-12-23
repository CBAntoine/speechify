#!/usr/bin/env node
/**
 * Builds data/gazetteer.json: every place in the game with a known name (shops,
 * hotels, bars, gas stations, towers, bays), put on our map of the real Florida.
 *
 * The facts come from the open landmark list of gtadb.org, made by its editors
 * and shared under CC BY 4.0. We use names, kinds, streets, districts and the
 * real building behind each one. Its photos and its drawing of the game's map
 * aren't used, and the game's own coordinates never reach the site: see
 * scripts/lib/warp.mjs for how a place gets its spot here.
 *
 *   node scripts/build-gazetteer.mjs <landmarks.json> [--check] [--verbose]
 *   node scripts/build-gazetteer.mjs https://map.gtadb.org/data/6/landmarks.json
 *
 * --check changes nothing and exits 1 when the file would change.
 * --labels only says where the source would put the labels in data/places.json.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CLOSED, ELSEWHERE, LABELLED, NEAR, read, readAnchor } from "./lib/gazetteer.mjs";
import { norm, placeIndex, round5, settle } from "./lib/place.mjs";
import { Ground, metresBetween, streetKey } from "./lib/tiles.mjs";
import { PLACE_KINDS } from "../src/lib/place-kinds.ts";
import { LIFE, around, carry, flat, frame, km, median, unflat, weigh } from "./lib/warp.mjs";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "../data");
const args = process.argv.slice(2);
const check = args.includes("--check");
const verbose = args.includes("--verbose");
const from = args.find((a) => !a.startsWith("--"));
if (!from) throw new Error("Say where the landmark list is: a file or https://map.gtadb.org/data/6/landmarks.json");

const landmarks = JSON.parse(/^https:/.test(from) ? await fetch(from).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status} for ${from}`)))) : await readFile(from, "utf8"));
const places = JSON.parse(await readFile(join(DATA, "places.json"), "utf8"));
const index = placeIndex(places);

const spot = (p) => flat([p.lng, p.lat]);
const TOWN = new Set(["neighborhood", "town", "city", "island"]);
const AREA = new Set([...TOWN, "region", "park", "lake"]);
/** An area small enough to say where something is. "Kelly County" isn't. */
const local = (p) => !!p && (AREA.has(p.type) || p.name === "Gellhorn Raceway" || /Airport$/.test(p.name));
/** Nor is a swamp or a national park: there, what stands next to a place says more. */
const tight = (p) => local(p) && (TOWN.has(p.type) || p.radiusKm <= 6);

// ---- 1. What ties the game to the real map ----------------------------------
const known = Object.entries(landmarks).map(([id, r]) => readAnchor(id, r, index)).filter(Boolean);
const anchors = weigh(known.filter((a) => a.real && local(a.area) && km(a.to, spot(a.area)) <= a.area.radiusKm * 1.6 + 0.3));
const anchorOf = new Map(anchors.map((a) => [a.id, a]));
/**
 * Districts copied from one real neighborhood, where a place's neighbours say where it goes. In
 * Port Gellhorn or La Perle the buildings were gathered from all over town, so there the spot
 * within the district says more.
 */
const copied = new Set(
  [...Map.groupBy(anchors, (a) => a.area)]
    .filter(([, xs]) => {
      const off = xs.map((a) => a.off).filter((x) => x !== null).sort((a, b) => a - b);
      return off.length >= 4 && off[off.length >> 1] <= 0.4 && off.filter((x) => x < 0.5).length / off.length >= 0.55;
    })
    .map(([area]) => area),
);
const rows = Object.entries(landmarks).flatMap(([id, r]) => read(id, r, index));
const rowsByName = Map.groupBy(rows, (r) => norm(r.name));
/** A chain is the same kind of place everywhere: what the game's map says about one branch goes for the others. */
for (const xs of rowsByName.values()) {
  const icons = new Set(xs.filter((x) => x.sure).map((x) => x.kind));
  const vague = (x) => x.kind === "place" || x.kind === "shop";
  const said = Map.groupBy(xs.filter((x) => !vague(x)), (x) => x.kind);
  const most = [...said].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? (xs.some((x) => x.kind === "shop") ? "shop" : "place");
  for (const x of xs) if (!x.sure && (icons.size === 1 || vague(x))) x.kind = icons.size === 1 ? [...icons][0] : most;
}
const namesOf = (p) => [p.name, ...(p.aliases ?? [])].map(norm);
const sameName = (p) => namesOf(p).flatMap((n) => rowsByName.get(n) ?? []);

/**
 * Where each of our areas sits in the game: in the middle of the landmarks listed in it, at the
 * lake or island of that name, or among the buildings we know belong to it.
 */
const frames = new Map();
for (const p of places.filter(local)) {
  const own = known.filter((k) => k.area === p).map((k) => k.from);
  const same = sameName(p).map((r) => r.xy);
  const kids = places.filter((q) => q.parent === p.name && q.type === "landmark").flatMap((q) => sameName(q).slice(0, 1).map((r) => r.xy));
  const points = own.length >= 3 ? own : same.length ? same : own.length ? own : kids;
  if (points.length) frames.set(p, frame(points));
}
/** Real kilometres to one of the game's: towns are nearly life-size, the countryside isn't. */
for (const [p, f] of frames) f.scale = Math.min(TOWN.has(p.type) || p.type === "landmark" ? LIFE : 5, (0.85 * p.radiusKm) / Math.max(f.spread, 0.15));
/** The closest area we know, in the same county when that's all we were told. */
const closestArea = (xy, county) => {
  const fit = [...frames].filter(([p]) => !county || index.chain(p).includes(county));
  return (fit.length ? fit : [...frames]).reduce((best, f) => (km(f[1].c, xy) < km(best[1].c, xy) ? f : best))[0];
};

// ---- 2. The places with a name ----------------------------------------------
/** Big enough to be photographed from several sides, and never two of a name side by side. */
const WHOLE = new Set(["prison", "nature", "attraction", "industry", "airport", "park", "golf", "farm"]);
/** One place per name and corner: an aquarium photographed from thirteen sides is still one. */
const merged = [];
for (const row of rows) {
  const reach = WHOLE.has(row.kind) || index.find(row.name) ? 0.6 : 0.2;
  const twin = merged.find((m) => norm(m.name) === norm(row.name) && km(m.xy, row.xy) < reach);
  if (!twin) {
    merged.push(row);
    continue;
  }
  twin.enter ||= row.enter;
  twin.real ??= row.real;
  twin.street ??= row.street;
  twin.within ??= row.within;
  twin.area ??= row.area;
  if (twin.kind === "place") twin.kind = row.kind;
}

// ---- 3. Where each one goes -------------------------------------------------
const how = {};
const clamp = (p, area, share) => {
  const c = spot(area);
  const d = km(p, c);
  const most = area.radiusKm * share;
  return d <= most ? p : [c[0] + ((p[0] - c[0]) * most) / d, c[1] + ((p[1] - c[1]) * most) / d];
};
/**
 * Our own label for a place in the source. A name with a place to itself in the whole game is the
 * same place, whichever district the source files it under.
 */
const labels = new Map();
const fits = (p) => {
  const chain = index.chain(p);
  const same = merged.filter((o) => namesOf(p).includes(norm(o.name)) || LABELLED[o.id] === p.name);
  const here = same.filter((o) => !o.area || o.area.type === "county" || chain.includes(o.area) || index.chain(o.area).some((q) => q.name === p.parent));
  return here.length ? here : same.length === 1 && / /.test(same[0].name) ? same : [];
};
for (const p of places.filter((p) => p.type !== "county")) {
  const xs = fits(p).filter((o) => !labels.has(o));
  if (xs.length === 1) labels.set(xs[0], p);
}

/** Where the real building it copies stands, when that's in the same part of the state. */
function twinSpot({ id, real, area }) {
  if (!real || real.home || !area || real.state !== "FL" || ELSEWHERE.has(id)) return null;
  const to = flat(real.at);
  const near = km(to, spot(area)) <= (local(area) ? area.radiusKm * 1.6 + 0.3 : area.radiusKm);
  return near && !(anchorOf.get(id)?.off > 1.2) ? to : null;
}
/** Everything that stands at its real twin, named or not. */
const twins = known.flatMap((k) => (twinSpot(k) ? [{ ...k, to: twinSpot(k) }] : []));
/** Our own labels that shops are inside of: a mall, a flea market. */
const halls = [...labels].filter(([, p]) => p.type === "landmark" && p.radiusKm <= 1).map(([o, p]) => ({ from: o.xy, to: spot(p), names: namesOf(p) }));
/** Next to something that never moves, as far apart as in the game. */
const beside = (xy, t, scale = LIFE) => [t.to[0] + (xy[0] - t.from[0]) * scale, t.to[1] + (xy[1] - t.from[1]) * scale];
/** Towns are nearly life-size; the empty miles between them are longer than in the game. */
const stretch = (d) => LIFE + Math.min(1.5, Math.max(0, d - 0.3) * 2);
const closest = (xy, xs) => xs.reduce((best, x) => (!best || km(x.from, xy) < km(best.from, xy) ? x : best), null);

function target(row) {
  const { xy } = row;
  const own = local(row.area);
  // The district it's in, or for one out in the country the closest area we do know.
  const host = own ? row.area : closestArea(xy, row.area);
  const twin = twinSpot(row);
  if (twin) return { at: twin, how: "its real twin", exact: true };
  // The shops of one mall stay together, also where the rest of the town was shuffled.
  const mall = row.within && closest(xy, [...twins.filter((t) => t.within === row.within && t.area === row.area), ...halls.filter((h) => h.names.includes(norm(row.within)))]);
  if (mall && km(mall.from, xy) < 0.5) return { at: beside(xy, mall), how: "the same building", leash: 150 };
  const near = around(xy, anchors, { reach: 1 });
  const sure = near.reduce((n, x) => n + (copied.has(x.area) ? x.w : -x.w), 0) > 0;
  if (sure && near.filter((n) => n.d < 0.7).length >= 3) {
    const p = carry(xy, near);
    if (km(p, spot(host)) <= host.radiusKm * 1.6 + 0.3) return { at: own ? clamp(p, host, 1.2) : p, how: "its neighbours", leash: 250 };
  }
  const door = own && closest(xy, twins.filter((t) => t.area === row.area));
  if (door && km(door.from, xy) < 0.08) return { at: beside(xy, door), how: "next door", leash: 150 };
  const f = frames.get(host);
  const c = spot(host);
  const p = [c[0] + (xy[0] - f.c[0]) * f.scale, c[1] + (xy[1] - f.c[1]) * f.scale];
  return { at: clamp(p, host, own ? 1 : 1.6), how: own ? "its district" : "the closest area", leash: own ? 600 : 1500 };
}

/**
 * Out in the country there's no district to go by, and real Florida is a lot bigger than the game.
 * So what stands together there stays together, next to the closest thing whose spot we do know:
 * one of our labels, something named after one ("Tucker's Citrus Farms Water Tower"), a place in
 * a town, or a building at its real twin.
 */
const country = new Map();
{
  const countyOf = (p) => (p ? index.chain(p).find((q) => q.type === "county") : null);
  const out = merged.filter((o) => (NEAR[o.id] || !tight(o.area)) && !twinSpot(o) && !labels.has(o));
  const fixed = [
    ...[...labels].map(([o, p]) => ({ from: o.xy, to: spot(p), county: countyOf(p), name: p.name, p })),
    ...twins.map((t) => ({ from: t.from, to: t.to, county: countyOf(t.area), name: `${t.id} at its twin` })),
    ...known.filter((k) => tight(k.area)).map((k) => ({ from: k.from, to: target({ ...k, xy: k.from }).at, county: countyOf(k.area), name: `${k.id} in ${k.area.name}` })),
  ];
  // Named after a label, or inside it. The name of a town, a river or a big region only says roughly where.
  const says = (p) => ["landmark", "lake", "region", "park"].includes(p.type) && p.radiusKm <= 6;
  const names = places.flatMap((p) => namesOf(p).filter((n) => n.length >= 8 || / /.test(n)).map((n) => [n, p])).sort((a, b) => b[0].length - a[0].length);
  const after = (o) => {
    const hit = [names.find(([n]) => ` ${norm(o.name)} `.includes(` ${n} `)), o.within && names.find(([n]) => n === norm(o.within))].find((h) => h && says(h[1]));
    const p = typeof NEAR[o.id] === "string" ? index.find(NEAR[o.id]) : hit?.[1];
    return p && { p, own: [...labels].find(([, q]) => q === p)?.[0].xy };
  };
  const kin = Map.groupBy(out.filter((o) => after(o)), (o) => after(o).p);
  for (const [p, xs] of kin) {
    const c = after(xs[0]).own ?? [0, 1].map((k) => xs.reduce((n, x) => n + x.xy[k], 0) / xs.length);
    for (const o of xs) {
      const to = beside(o.xy, { from: c, to: spot(p) });
      country.set(o, { at: km(to, spot(p)) > 4 ? clamp(to, p, 1) : to, how: "its namesake", leash: 600 });
      fixed.push({ from: o.xy, to: country.get(o).at, county: countyOf(p) });
    }
  }
  // A few whose spot the guides describe.
  for (const o of out) {
    if (!Array.isArray(NEAR[o.id])) continue;
    country.set(o, { at: flat(NEAR[o.id]), how: "by hand", leash: 300 });
    fixed.push({ from: o.xy, to: country.get(o).at, county: countyOf(o.area) });
  }
  // The rest goes in groups, each as a whole.
  const loose = new Set(out.filter((o) => !country.has(o)));
  while (loose.size) {
    const group = [loose.values().next().value];
    loose.delete(group[0]);
    for (const a of group) for (const b of loose) if (km(a.xy, b.xy) <= 0.25) loose.delete(b), group.push(b);
    let best = null;
    for (const o of group) for (const f of fixed) {
      const d = km(o.xy, f.from) * (o.area && f.county && o.area !== f.county ? 1.5 : 1);
      if (!best || d < best.d) best = { d, o, f };
    }
    const d = km(best.o.xy, best.f.from);
    const at = beside(best.o.xy, best.f, stretch(d));
    for (const o of group) country.set(o, { at: beside(o.xy, { from: best.o.xy, to: at }), how: "what's next to it", leash: 600 });
  }
  if (args.includes("--labels")) {
    // Our own labels came from what guides wrote. This is where the source would put them.
    const rowsOf = [...labels].map(([o, p]) => ({ o, p }));
    for (const { o, p } of rowsOf) {
      const others = fixed.filter((f) => f.p !== p);
      const t = twinSpot(o) ? { at: twinSpot(o), how: "its real twin" } : tight(o.area) ? target(o) : null;
      const f = t ? null : closest(o.xy, others);
      const at = t?.at ?? beside(o.xy, f, stretch(km(f.from, o.xy)));
      const off = km(at, spot(p));
      if (off < 0.4) continue;
      const [lng, lat] = unflat(at);
      console.log(`${off.toFixed(1).padStart(6)} km  ${p.id} (${p.type}, in ${p.parent}, ${p.radiusKm} km) ${p.lng},${p.lat} → ${lng.toFixed(4)},${lat.toFixed(4)}  ${t ? `${t.how} in ${o.area.name}` : `${km(f.from, o.xy).toFixed(2)} km from ${f.name}`}  [${o.id} ${o.name}]`);
    }
    process.exit(0);
  }
}

const ground = new Ground();
const WATER = /\b(?:river|creek|bayou|canal|bay|sound|straits?|bight|ocean|gulf|pass|inlet|lagoon|lake|reservoir|sandbars|bridge|causeway)$/i;
const taken = [];
const out = [];
// Those that stand where they really are come first; the rest make room for them.
const queue = merged.map((row) => ({ row, t: country.get(row) ?? target(row) })).sort((a, b) => Number(!!b.t.exact) - Number(!!a.t.exact));
for (const { row, t } of queue) {
  how[t.how] = (how[t.how] ?? 0) + 1;
  let p = unflat(t.at);
  if (t.exact) {
    // Shops in one building would sit on top of each other.
    for (let k = 1; taken.some((q) => metresBetween(p, q) < 9) && k < 60; k++) {
      const r = 9 * Math.sqrt(k);
      p = unflat([t.at[0] + (Math.cos(k * 2.4) * r) / 1000, t.at[1] + (Math.sin(k * 2.4) * r) / 1000]);
    }
  } else if (!WATER.test(row.name)) {
    p = (await settle(row.id + row.name, { at: p, leash: t.leash }, ground, { gap: 20, taken }))?.p ?? p;
  }
  taken.push(p);
  out.push({ ...row, row, at: p, exact: !!t.exact, how: t.how });
}

// ---- 4. The streets -----------------------------------------------------------
/** The same road under its other name. */
const ALSO = { "arthur godfrey road": "41st street", "old highway": "overseas highway", "us 1": "overseas highway", "southwest 177th avenue": "krome avenue" };
const tally = (xs) => [...Map.groupBy(xs, (x) => x)].map(([x, all]) => [x, all.length]).sort((a, b) => b[1] - a[1]);
/** "2800 N Biscayne Blvd" → "biscayne boulevard": the ends of one road count as one road. */
const roadKey = (address) => {
  const key = plain(streetKey(address.replace(/^[\d-]+[a-z]?\s+/i, "")));
  return ALSO[key] ?? key;
};
const plain = (key) => key.replace(/^(?:north|south|east|west) (?=\S+ \S)/, "");
const along = known.filter((k) => k.street).flatMap((k) => k.street.split(" & ").map((name) => ({ ...k, name, xy: k.from })));
const streets = [];
for (const [name, xs] of Map.groupBy(along, (k) => k.name)) {
  const areas = tally(xs.map((x) => x.area).filter(Boolean));
  if (!areas.length) continue;
  const area = areas[0][0];
  const here = xs.filter((x) => x.area === area);
  // The real road under it, when at least three of its buildings stand on the same one and few don't.
  const roads = tally(here.filter((x) => anchorOf.has(x.id) && x.real.street).map((x) => roadKey(x.real.street)));
  const all = roads.reduce((n, r) => n + r[1], 0);
  let road = roads.length && roads[0][1] >= 3 && roads[0][1] / all >= 0.6 ? roads[0][0] : null;
  const spots = here.map((x) => unflat(target(x).at));
  let lines = [];
  if (road) {
    const reach = Math.max(1500, ...spots.map((p) => metresBetween(p, [area.lng, area.lat]))) + 300;
    lines = trim(await ground.linesNamed((k) => (ALSO[plain(k)] ?? plain(k)) === road, [area.lng, area.lat], Math.min(reach, 9000)));
    if (!lines.length) road = null;
  }
  const mid = [median(spots.map((p) => p[0])), median(spots.map((p) => p[1]))];
  // One stray address doesn't stretch a street into the next district, unless that's all there is.
  const often = areas.filter(([, n]) => n >= 2);
  streets.push({ name, areas: (often.length ? often : areas).slice(0, 4).map(([p]) => p.id), area, at: mid, count: xs.length, road, lines });
}
streets.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

/** Drops the second lane of a divided road and the points that don't bend it. */
function trim(lines) {
  const out = [];
  for (const line of lines.toSorted((a, b) => b.length - a.length)) {
    const kept = line.filter((p, i) => i === 0 || i === line.length - 1 || bend(line[i - 1], p, line[i + 1]) > 3);
    // Halfway along its middle piece: an end would touch the next tile's piece of the same road.
    const i = kept.length >> 1;
    const mid = [0, 1].map((k) => (kept[i - 1][k] + kept[i][k]) / 2);
    if (out.some((o) => o.some((q, i) => i && offLine(mid, o[i - 1], q) < 30))) continue;
    if (kept.reduce((m, p, i) => m + (i ? metresBetween(kept[i - 1], p) : 0), 0) < 40) continue;
    out.push(kept.map((p) => p.map((v) => Math.round(v * 1e5) / 1e5)));
  }
  return out;
}
function offLine(p, a, b) {
  const [ax, ay, bx, by] = [a, b].flatMap((q) => flat(q).map((v) => v * 1000));
  const [px, py] = flat(p).map((v) => v * 1000);
  const len = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len)) : 0;
  return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
}
function bend(a, p, b) {
  return offLine(p, a, b);
}

// ---- 5. Write it down -------------------------------------------------------
/** Its own label on the map already, from data/places.json: listed, but not drawn a second time. */
const mine = new Map();
const placedAs = new Map(out.map((o) => [o.row, o]));
for (const p of places.filter((p) => p.type !== "county")) {
  const xs = fits(p)
    .map((row) => placedAs.get(row))
    .filter((o) => !mine.has(o))
    .sort((a, b) => metresBetween(a.at, [p.lng, p.lat]) - metresBetween(b.at, [p.lng, p.lat]));
  if (xs.length) mine.set(xs[0], p);
}

const text = (s) => (s ? s.replace(/[<>"\\\u0000-\u001f]/g, "").slice(0, 80) : 0);
const col = (values) => {
  const list = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, "en"));
  return { list, of: (v) => (v ? list.indexOf(v) + 1 : 0) };
};
const kinds = Object.keys(PLACE_KINDS);
const areas = col([...out.map((o) => o.area?.id), ...streets.flatMap((x) => x.areas)]);
const roads = col(out.map((o) => o.street));
const cities = col(out.filter((o) => o.real).map((o) => cityOf(o.real)));
function cityOf(r) {
  return [r.city, r.country ?? (r.state === "FL" ? null : r.state)].filter(Boolean).join(", ");
}
const GONE = { closed: 1, demolished: 2 };

const lines = out
  .map((o) => ({ ...o, own: mine.get(o) }))
  .sort((a, b) => (a.area?.id ?? "~").localeCompare(b.area?.id ?? "~") || a.name.localeCompare(b.name, "en") || Number(a.id.slice(1)) - Number(b.id.slice(1)))
  .map((o) => {
    const at = round5(o.own ? [o.own.lng, o.own.lat] : o.at);
    const r = o.real;
    const twin = r && [text(r.name), text(r.street), cities.of(cityOf(r)), GONE[r.gone] ?? 0, ...(o.exact || r.home ? [] : Object.values(round5(r.at)))];
    return [Number(o.id.slice(1)), text(o.name), text(o.note), kinds.indexOf(o.kind), areas.of(o.area?.id), roads.of(o.street), text(o.within), at.lng, at.lat, (o.enter && !CLOSED.has(o.id) ? 1 : 0) | (o.exact && !o.own ? 2 : 0) | (r?.home ? 4 : 0), twin || 0, ...(o.own ? [o.own.id] : [])];
  });
const doc = {
  source: { name: "gtadb.org", url: "https://map.gtadb.org/", licence: "CC BY 4.0", licenceUrl: "https://creativecommons.org/licenses/by/4.0/" },
  fields: ["id", "name", "note", "kind", "area", "street", "within", "lng", "lat", "flags: 1 you can go in, 2 at its real twin, 4 somebody's home", "twin: name, street, city, 1 closed 2 demolished, lng, lat", "place"],
  kinds,
  areas: areas.list,
  streetNames: roads.list,
  cities: cities.list,
  streets: streets.map((x) => [x.name, x.areas.map(areas.of), ...Object.values(round5(x.at)), x.count, x.road ?? 0, ...(x.lines.length ? [x.lines] : [])]),
  places: lines,
};
const rowsOf = (xs) => `[\n${xs.map((x) => `  ${JSON.stringify(x)}`).join(",\n")}\n ]`;
const json = `{\n${Object.entries(doc).map(([k, v]) => ` ${JSON.stringify(k)}: ${k === "places" || k === "streets" ? rowsOf(v) : JSON.stringify(v)}`).join(",\n")}\n}\n`;

if (verbose) {
  console.log("Copied street by street:", [...copied].map((p) => p.name).join(", "));
  console.log(`${rows.length} named records, ${merged.length} places, ${mine.size} with a label already. Placed by`, how, `(${ground.downloaded} map tiles fetched)`);
  for (const x of streets.filter((x) => x.road)) console.log(`  ${x.name} (${x.area.name}) follows ${x.road}: ${x.lines.length} pieces`);
}
const file = join(DATA, "gazetteer.json");
const before = await readFile(file, "utf8").catch(() => "");
if (before) {
  // A broken or half-finished list upstream shouldn't empty ours.
  const was = JSON.parse(before).places.length;
  if (lines.length < was * 0.9) throw new Error(`Only ${lines.length} places, down from ${was}. Look at the source before writing this.`);
}
if (json === before) console.log(`Nothing changed: ${lines.length} places, ${streets.length} streets.`);
else if (check) {
  console.log(`data/gazetteer.json would change: ${lines.length} places, ${streets.length} streets.`);
  process.exitCode = 1;
} else {
  await writeFile(file, json);
  console.log(`Wrote data/gazetteer.json: ${lines.length} places, ${streets.length} streets, ${Math.round(json.length / 1024)} KB.`);
}
export { out };
