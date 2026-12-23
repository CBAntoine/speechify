#!/usr/bin/env node
/**
 * Turns a list of places into a talking map.
 *
 *   node --no-warnings scripts/build-map.mjs places.csv --slug old-town --name "Old Town guide" --town "Old Town"
 *
 * The file can be a spreadsheet saved as CSV or TSV (columns: name, address, what to say, and any of
 * stop number, kind, also called, tags, area, hours, website, button, lat, lng), a Google My Maps export
 * (KML) or GeoJSON. Places without coordinates are looked up on OpenStreetMap, one a second, and the answer is
 * printed so a person can see it's the right spot. Nothing is written while a place is missing or a check fails.
 * Hours look like "Mo-Fr 10:00-18:00; Sa 10:00-16:00". A concert or a market has dates instead:
 * "2027 Jun 12 20:00-22:00", "2027 Jun 12-13 10:00-18:00", or "2027 Jun 12 11:00+" with no known end.
 * A market or an art fair: give it several files, say places.csv rows.csv artists.csv, and --limit 400. The list of
 * artists needs "booth" and "name" (and maybe "business" and "medium"). Each row of booths is a place named
 * "Booths 301-340" with both ends on the map, 301 first: lat, lng, end lat, end lng. The booths line up in between.
 * What people ask that isn't about a place goes in the same file: the question as the name, the answer as
 * what to say, "question" as the kind, and other ways to ask it under "also called".
 *
 * Options: --near "Savannah, Georgia"   only look there
 *          --travel driving             for places spread over a region (default: walking)
 *          --zone America/New_York      time zone, needed for opening hours
 *          --hours                      fill in missing opening hours from OpenStreetMap
 *          --tour                       every place is a stop on a set tour, in the order of the file
 *                                       (a "stop number" column does the same for some of them)
 *          --main "#0b7285" --accent "#ffd23f" --logo /maps/old-town/logo.svg
 *          --owner "Old Town Trust" --owner-url https://example.org   --limit 60   --skip-missing
 *
 *   node --no-warnings scripts/build-map.mjs --check     checks every map in data/maps
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { frontDoor, roadOf } from "../src/lib/geo-utils.ts";
import { parseHours } from "../src/lib/hours.ts";
import { checkMap, hasHouseNumber, isAnswer, kindsOf, marketKinds, readRows, spreadBooths, toAnswers, toPlaces, toStops } from "../src/lib/tour-map.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const MAPS = join(root, "data/maps");
const CACHE = join(root, "node_modules/.cache/talking-maps/lookups.json");
const GEOCODER = (process.env.GEOCODER_URL || "https://nominatim.openstreetmap.org").replace(/\/$/, "");
const ROUTER = process.env.ROUTING_URL_WALKING || "https://routing.openstreetmap.de/routed-foot";

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    ...Object.fromEntries(["slug", "name", "town", "near", "travel", "zone", "main", "accent", "logo", "owner", "owner-url", "about", "credit", "limit"].map((k) => [k, { type: "string" }])),
    hours: { type: "boolean" },
    tour: { type: "boolean" },
    "skip-missing": { type: "boolean" },
    check: { type: "boolean" },
  },
});
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
const readJson = (file, otherwise) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : otherwise);

export function writeIndex() {
  const slugs = readdirSync(MAPS).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
  const name = (s) => s.replace(/-+(.)/g, (_, c) => c.toUpperCase()).replace(/^(\d)/, "m$1");
  writeFileSync(
    join(MAPS, "index.ts"),
    `// Written by scripts/build-map.mjs. One line per map in this folder.\n${slugs.map((s) => `import ${name(s)} from "./${s}.json";`).join("\n")}\n\nexport default [${slugs.map(name).join(", ")}];\n`,
  );
  return slugs;
}

if (o.check) {
  let bad = 0;
  for (const slug of writeIndex()) {
    const map = readJson(join(MAPS, `${slug}.json`));
    const problems = [...checkMap(map, 400), ...(map.slug === slug ? [] : [`the file is ${slug}.json but the map says "${map.slug}"`])];
    bad += problems.length;
    console.log(problems.length ? `${slug}: ${problems.length} to fix\n${problems.map((p) => `  - ${p}`).join("\n")}` : `${slug}: ${map.places.length} places, all good`);
  }
  process.exit(bad ? 1 : 0);
}

if (!positionals.length || !o.slug || !o.name || !o.town) stop('Usage: node --no-warnings scripts/build-map.mjs places.csv --slug old-town --name "Old Town guide" --town "Old Town"');
const target = join(MAPS, `${o.slug}.json`);
const before = readJson(target, null);

// ---------- Finding places, politely ----------
const cache = readJson(CACHE, {});
let last = 0;
async function ask(url, tidy) {
  if (cache[url]) return cache[url];
  for (let go = 0; ; go++) {
    const wait = last + 1500 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await fetch(url, { headers: { "User-Agent": "talking-map-builder/1.0", "Accept-Language": "en" }, signal: AbortSignal.timeout(15_000) });
    // The public address server sometimes turns a request away for no reason. Ask once more.
    if (res.status >= 500 && !go) continue;
    if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
    cache[url] = tidy(await res.json());
    mkdirSync(dirname(CACHE), { recursive: true });
    writeFileSync(CACHE, JSON.stringify(cache));
    return cache[url];
  }
}
const lookup = (params) =>
  ask(`${GEOCODER}/search?${new URLSearchParams({ ...params, addressdetails: "1" })}`, (hits) =>
    hits.map((h) => ({ lng: Number(h.lon), lat: Number(h.lat), label: h.display_name, box: h.boundingbox?.map(Number), hours: h.extratags?.opening_hours, road: roadOf(h) })),
  );
/** The pin at the front door instead of the middle of the building. */
async function atTheDoor(hit) {
  if (!hit.road) return hit;
  const ways = await ask(`${ROUTER}/nearest/v1/driving/${hit.lng},${hit.lat}?number=50`, (j) => (j.waypoints ?? []).map(({ name, distance, location }) => ({ name, distance, location }))).catch(() => []);
  const [lng, lat] = frontDoor([hit.lng, hit.lat], hit.road, ways);
  return { ...hit, lng, lat };
}

const everything = spreadBooths(positionals.flatMap((file) => readRows(readFileSync(file, "utf8"), o.town)));
const rows = everything.filter((r) => !isAnswer(r));
const answers = toAnswers(everything);
let area = {};
if (o.near) {
  const [hit] = await lookup({ q: o.near, format: "jsonv2", limit: "1" });
  if (!hit) stop(`Can't find "${o.near}" on the map.`);
  const [s, n, w, e] = hit.box;
  const pad = 0.05;
  area = { viewbox: [w - pad, n + pad, e + pad, s - pad].join(","), bounded: "1" };
  console.log(`Looking around ${hit.label}\n`);
}
const missing = [];
for (const r of rows) {
  const old = before?.places.find((p) => p.name === r.name && (p.address === r.address || !r.address));
  if (r.lng === undefined && old) Object.assign(r, { lng: old.lng, lat: old.lat });
  const needsSpot = r.lng === undefined;
  if (needsSpot || (o.hours && !r.hours)) {
    let hit = null;
    const rest = needsSpot && r.address ? (hasHouseNumber(r.address) ? [r.address, r.name] : [r.name, r.address]) : [r.name];
    for (const q of new Set([[r.name, r.address].filter(Boolean).join(", "), ...rest])) {
      if (!q) continue;
      [hit] = await lookup({ q, format: "jsonv2", limit: "1", extratags: "1", ...area });
      if (hit) break;
    }
    if (needsSpot) {
      if (hit) {
        const door = await atTheDoor(hit);
        Object.assign(r, { lng: door.lng, lat: door.lat });
      } else missing.push(r.name);
      console.log(`${hit ? "found  " : "MISSING"}  ${r.name}${hit ? `  ->  ${hit.label}` : ""}`);
    }
    // Only take hours from the very same spot, not from a namesake across town.
    if (o.hours && !r.hours && hit?.hours && parseHours(hit.hours) && Math.hypot(hit.lng - r.lng, hit.lat - r.lat) < 0.0015) {
      r.hours = hit.hours;
      console.log(`hours    ${r.name}  ->  ${hit.hours}`);
    }
  }
}
if (missing.length && !o["skip-missing"]) stop(`\n${missing.length} not found: ${missing.join("; ")}.\nGive them a fuller address, or lat and lng columns, and run this again. Nothing was written.`);

if (o.tour) rows.forEach((r, i) => (r.stop = i));
const kinds = before?.kinds ?? marketKinds(rows);
const places = toPlaces(rows, kindsOf({ kinds }), before?.places, o.town);
// Without numbers in the file, a tour that was already there keeps the stops that are still on the map.
const stops = toStops(rows, places) ?? before?.stops?.filter((id) => places.some((p) => p.id === id));
const map = {
  slug: o.slug,
  name: o.name,
  town: o.town,
  about: o.about ?? before?.about ?? (stops ? `A tour of ${stops.length} stops around ${o.town} that talks you through it.` : `Ask about ${places.length} places around ${o.town}: what they are, what's near you, and how to get there.`),
  travel: o.travel ?? before?.travel ?? "walking",
  timezone: o.zone ?? before?.timezone,
  owner: o.owner ? { name: o.owner, ...(o["owner-url"] ? { url: o["owner-url"] } : {}) } : before?.owner,
  logo: o.logo ?? before?.logo,
  colors: o.main || o.accent ? { main: o.main, accent: o.accent } : before?.colors,
  kinds,
  start: before?.start,
  credit: o.credit ?? before?.credit,
  listed: before?.listed,
  stops,
  answers: answers.length ? answers : before?.answers,
  places,
};
const problems = checkMap(JSON.parse(JSON.stringify(map)), Number(o.limit ?? 60));
if (problems.length) stop(`\nNot ready yet:\n${problems.map((p) => `  - ${p}`).join("\n")}\nNothing was written.`);
writeFileSync(target, `${JSON.stringify(map, null, 1)}\n`);
writeIndex();
console.log(`\n${before ? "Updated" : "Made"} data/maps/${o.slug}.json: ${places.length} places${stops ? `, ${stops.length} of them stops on the tour` : ""}${map.answers ? `, and ${map.answers.length} answers` : ""}. See it at /m/${o.slug}, put it on a site from /m/${o.slug}/share.`);
