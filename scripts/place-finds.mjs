/**
 * Puts finds on the map. Gives a position to every find, and every item of a
 * set, that has a `place` but no coordinates yet. Finds that already have a
 * position are never moved.
 *
 *   node scripts/place-finds.mjs            fill in what's missing
 *   node scripts/place-finds.mjs --check    only list what's missing (exit 1 if anything is)
 *   node scripts/place-finds.mjs --redo id  forget those positions first (comma-separated ids, "id/3" for one item, "id/pin" for a set's own pin, or "all")
 *   --verbose                               say how each one was placed
 *
 * How a position is worked out: scripts/lib/place.mjs.
 */
import { readFile, writeFile } from "node:fs/promises";
import { aim, buildingBook, buildingsIn, isWet, norm, placeIndex, round5, settle, streetBook, streetsIn } from "./lib/place.mjs";
import { Ground, metresBetween } from "./lib/tiles.mjs";

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? null : (process.argv[i + 1] ?? "");
};
const has = (name) => process.argv.includes(name);
const dataDir = arg("--data") ?? new URL("../data/", import.meta.url).pathname;
const read = async (f) => JSON.parse(await readFile(`${dataDir}/${f}`, "utf8"));

const places = await read("places.json");
const finds = await read("locations.json");
/**
 * Aims set by hand, for finds whose own words don't say enough:
 * { "<find id>": …, "<find id>/<n>": …, "<find id>/*": every item of the set }, with any of
 * place, area, at: [lng, lat], radiusKm, wet, wild, gap, or
 * ring: the number of the named place in data/gazetteer.json that it's in, or right next to.
 */
const hints = JSON.parse(await readFile(new URL("place-hints.json", import.meta.url), "utf8"));
const index = placeIndex(places);
const gazetteer = await read("gazetteer.json");
const book = buildingBook(gazetteer);
const roads = streetBook(gazetteer);
const ground = new Ground();

const placed = (x) => typeof x.lng === "number" && typeof x.lat === "number";
const redo = arg("--redo");
if (redo) {
  const ids = new Set(redo.split(","));
  for (const f of finds) {
    const whole = redo === "all" || ids.has(f.id);
    for (const [i, x] of (f.points ?? []).entries()) {
      if (!whole && !ids.has(`${f.id}/${i}`)) continue;
      delete x.lng;
      delete x.lat;
    }
    if (!whole && !ids.has(`${f.id}/pin`)) continue;
    delete f.lng;
    delete f.lat;
    delete f.radiusKm;
    f.placement = "unplaced";
  }
}

const missing = finds.flatMap((f) => [
  ...(f.place && !placed(f) ? [f.id] : []),
  ...(f.points ?? []).flatMap((p, i) => (placed(p) || !index.find(p.place ?? f.place) ? [] : [`${f.id}/${i}`])),
]);
if (has("--aims")) {
  // For a change to the places or the rules: what each find's words point at now.
  for (const f of finds) {
    for (const [i, p] of [[null, f], ...(f.points ?? []).entries()]) {
      const key = i === null ? f.id : `${f.id}/${i}`;
      const words = { name: p.name, area: i === null && (f.points?.length ?? 0) > 2 ? "" : p.area, place: p.place ?? f.place };
      const hint = { ...hints[key.replace(/\/\d+$/, "/*")], ...hints[key] };
      const t = words.place && aimAt({ ...words, ...hint });
      if (t) console.log(JSON.stringify([key, hint.at ?? t.at, hint.at ? "by hand" : `${t.how}${t.road ? ` on ${t.road}` : ""}`, placed(p) ? [p.lng, p.lat] : null, streetsIn(p.area)]));
    }
  }
  process.exit(0);
}
if (has("--check")) {
  console.log(missing.length ? `${missing.length} without a position:\n${missing.join("\n")}` : "Everything with a known place is on the map.");
  process.exit(missing.length ? 1 : 0);
}

function isDoor(p) {
  return p.type === "building" || (p.type === "landmark" && p.radiusKm <= 1.2);
}

/** Where the words point, taking in every building and street of the game they name. A find that already stands at a landmark stays there. */
function aimAt(words) {
  const base = index.find(words.place);
  if (words.ring) {
    const row = gazetteer.places.find((r) => r[0] === words.ring);
    if (!row) throw new Error(`No named place ${words.ring} in data/gazetteer.json (${words.name})`);
    const [, name, , , , , , lng, lat] = row;
    return { base, anchor: { name, type: "building", region: base?.region, radiusKm: 0.1 }, at: [lng, lat], leash: 250, radiusKm: 0.3, how: `at ${name}` };
  }
  const there = base && isDoor(base);
  const named = base && !there ? buildingsIn(`${words.name}. ${words.area ?? ""}`, base, book, index) : [];
  const target = aim(words, named.length ? placeIndex([...places, ...named]) : index);
  // A building stands where it stands, whatever street the text adds.
  if (!target || there || isDoor(target.anchor)) return target;
  let on = null;
  for (const name of streetsIn(words.area)) {
    const hit = roads.find(name, on?.at ?? target.at, Math.max(1500, target.leash * 1.5));
    if (hit) on ??= hit;
  }
  return on ? { ...target, at: on.at, road: on.name, leash: Math.min(target.leash, 500) } : target;
}

const WILD = new Set(["region", "park", "lake", "river", "county"]);
/** Animals roam; a wreck is under water; everything else stands beside a street if there is one. */
async function locate(key, words, category, taken, gap) {
  const hint = { ...hints[key.replace(/\/\d+$/, "/*")], ...hints[key] };
  const target = aimAt({ ...words, ...hint });
  if (!target) return null;
  if (hint.at) Object.assign(target, { at: hint.at, radiusKm: hint.radiusKm ?? target.radiusKm, how: "by hand" });
  if (hint.radiusKm) target.radiusKm = hint.radiusKm;
  const text = `${words.name}. ${words.area ?? ""}`;
  const wet = hint.wet ?? isWet(text);
  const wild = hint.wild ?? (category === "wildlife" || (WILD.has(target.anchor.type) && !/\b(house|building|store|shop|garage|motel|street|road|avenue)\b/i.test(text)));
  // Room to breathe matters in a town. At a building or a small landmark, being there matters more.
  const near = target.anchor.type === "building" ? 25 : isDoor(target.anchor) ? 45 : gap;
  const spot = await settle(key, target, ground, { gap: hint.gap ?? Math.min(gap, near), wet, wild, taken });
  return spot && { ...target, ...spot, wet };
}

const log = (key, words, r) => {
  if (!has("--verbose")) return;
  const moved = Math.round(metresBetween(r.at, r.p));
  console.log([key, words.name, words.place, r.how, r.road ? `on ${r.road}` : "", r.ground, `${moved} m off`, `${r.p[0].toFixed(4)},${r.p[1].toFixed(4)}`, words.area ?? ""].join(" | "));
};

const taken = finds.filter(placed).map((f) => [f.lng, f.lat]);
const failed = [];
let done = 0;
for (const f of finds) {
  if (f.place && !placed(f)) {
    // A set's description lists places all over; its items have their own. The set itself goes by its place alone.
    const words = { name: f.name, area: (f.points?.length ?? 0) > 2 ? "" : f.area, place: f.place };
    // Room to breathe: 130 m apart in a neighbourhood, up to 400 m in a big town.
    const gap = Math.min(400, Math.max(130, index.find(f.place).radiusKm * 90));
    const r = await locate(f.id, words, f.category, taken, gap);
    if (!r) failed.push(f.id);
    else {
      taken.push(r.p);
      Object.assign(f, round5(r.p), { placement: "approximate", radiusKm: Math.min(25, Math.round(r.radiusKm * 10) / 10), region: r.anchor.region ?? f.region });
      log(f.id, words, r);
      done++;
    }
  }
  const siblings = (f.points ?? []).filter(placed).map((p) => [p.lng, p.lat]);
  for (const [i, p] of (f.points ?? []).entries()) {
    const place = p.place ?? f.place;
    if (placed(p) || !index.find(place)) continue;
    const words = { name: p.name, area: p.area, place };
    const r = await locate(`${f.id}/${i}`, words, f.category, siblings, 60);
    if (!r) {
      failed.push(`${f.id}/${i}`);
      continue;
    }
    siblings.push(r.p);
    Object.assign(p, round5(r.p));
    log(`${f.id}/${i}`, words, r);
    done++;
  }
  const items = (f.points ?? []).filter(placed);
  // A set that's all over the state has no place of its own: its pin goes next to its first item.
  if (!f.place && !placed(f) && items.length) {
    const at = [items[0].lng, items[0].lat];
    const spot = await settle(f.id, { at, leash: 900 }, ground, { gap: 130, taken: [...taken, at] });
    Object.assign(f, round5(spot?.p ?? at), { placement: "approximate" });
    taken.push([f.lng, f.lat]);
  }
  // One search circle can't cover a set whose items lie outside it.
  if (f.radiusKm && items.some((p) => metresBetween([f.lng, f.lat], [p.lng, p.lat]) > f.radiusKm * 1000)) delete f.radiusKm;
}

if (done) await writeFile(`${dataDir}/locations.json`, `${JSON.stringify(finds, null, 1)}\n`);
console.log(`${done} placed, ${failed.length} not placed${failed.length ? `: ${failed.join(", ")}` : ""}. ${ground.downloaded} map tiles downloaded.`);
const nowhere = finds.filter((f) => !placed(f));
if (nowhere.length) console.log(`No single place, so not pinned: ${nowhere.map((f) => f.id).join(", ")}`);
const unknown = [...new Set(finds.flatMap((f) => [f, ...(f.points ?? [])]).map((x) => x.place).filter((p) => p && !index.find(p)))];
if (unknown.length) console.log(`Places that aren't in places.json: ${unknown.map((p) => `"${p}" (${norm(p)})`).join(", ")}`);
