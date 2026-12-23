import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import nextConfig from "../../next.config.ts";
import { haversineM } from "../../src/lib/geo-utils.ts";

const read = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url), "utf8"));
const src = (f) => readFileSync(new URL(`../../src/${f}`, import.meta.url), "utf8");
const finds = read("locations.json");
const places = read("places.json");
const tips = read("tips.json");
const regions = read("regions.json");

const CATEGORIES = ["secret", "easter-egg", "safe", "collectible", "wildlife", "vehicle", "mission", "money", "activity", "story", "service", "tip"];
const TOPICS = ["money", "police", "combat", "exploration", "vehicles", "settings", "story"];
const CONFIDENCE = ["confirmed", "reported", "theory"];
const DATE = /^20\d\d-\d\d-\d\d$/;
const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
const regionIds = new Set(regions.map((r) => r.id));
const findIds = new Set(finds.map((l) => l.id));
const has = (x) => typeof x.lng === "number" && typeof x.lat === "number";
/** Real-world Florida with a little sea round it: the whole map. */
const onMap = (x) => x.lng > -88 && x.lng < -79.5 && x.lat > 24.2 && x.lat < 31.2;
const places_ = new Set(places.flatMap((p) => [p.name, ...(p.aliases ?? [])]).map((n) => n.toLowerCase()));

/** Lists everything wrong at once, not just the first. */
const none = (list, what) => assert.deepEqual(list, [], what);

test("ids are unique and make clean web addresses", () => {
  for (const [name, list] of Object.entries({ finds, places, tips, regions })) {
    const ids = list.map((x) => x.id);
    none(ids.filter((id, i) => ids.indexOf(id) !== i), `${name}: used twice`);
    none(ids.filter((id) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)), `${name}: not a clean id`);
  }
});

test("every find says what it is, how sure we are and when it was added", () => {
  none(
    finds
      .filter(
        (l) =>
          !l.name?.trim() ||
          !l.summary?.trim() ||
          l.summary.length > 170 ||
          !Array.isArray(l.details) ||
          !CATEGORIES.includes(l.category) ||
          !CONFIDENCE.includes(l.confidence) ||
          !(l.region === null || regionIds.has(l.region)) ||
          !DATE.test(l.addedAt) ||
          l.addedAt > tomorrow ||
          (l.updatedAt && (!DATE.test(l.updatedAt) || l.updatedAt < l.addedAt || l.updatedAt > tomorrow)),
      )
      .map((l) => l.id),
    "finds with a missing or wrong field",
  );
});

test("everything we call confirmed or reported links to where it was published", () => {
  const badLink = (s) => !s.label?.trim() || !/^https:\/\/[^\s]+\.[^\s]+$/.test(s.url);
  none([...finds, ...tips].filter((x) => x.confidence !== "theory" && !x.sources?.length).map((x) => x.id), "no source");
  none([...finds, ...tips, ...regions].filter((x) => (x.sources ?? []).some(badLink)).map((x) => x.id), "a source without a name or a proper link");
});

test("pins are on the map, and only finds without a spot are left off it", () => {
  none(finds.filter((l) => (l.placement === "unplaced") === has(l)).map((l) => l.id), "placement doesn't match the coordinates");
  none([...finds, ...places].filter((x) => has(x) && !onMap(x)).map((x) => x.id), "outside the map");
  none(finds.filter((l) => l.radiusKm != null && !(l.radiusKm > 0 && l.radiusKm <= 40)).map((l) => l.id), "odd search radius");
  const items = finds.flatMap((l) => (l.points ?? []).map((p, i) => ({ key: `${l.id}/${i}`, ...p })));
  none(items.filter((p) => !p.name?.trim() || (has(p) && !onMap(p)) || (p.lng == null) !== (p.lat == null)).map((p) => p.key), "broken items");
  // Run `node scripts/place-finds.mjs` after adding finds to place these.
  none(items.filter((p) => !has(p) && p.place && places_.has(p.place.toLowerCase())).map((p) => p.key), "items with a known place but no position");
});

test("a spot with an entry of its own points at one that exists", () => {
  const byId = new Map(finds.map((l) => [l.id, l]));
  const links = finds.flatMap((l) => (l.points ?? []).map((p, i) => ({ key: `${l.id}/${i} → ${p.see}`, from: l.id, see: p.see })).filter((p) => p.see));
  assert.ok(links.length > 0);
  none(links.filter((p) => !byId.has(p.see) || p.see === p.from).map((p) => p.key), "no such find");
  // The list shows a "More" button for it, so it can't give away a story find without a warning.
  none(links.filter((p) => byId.get(p.see)?.spoiler).map((p) => p.key), "leads to a spoiler");
});

test("a car that's in two lists stands at one spot", () => {
  const cars = finds.filter((l) => l.category === "vehicle").flatMap((l) => (l.points ?? []).map((p, i) => ({ ...p, set: l.id, key: `${l.id}/${i}`, name: p.name.toLowerCase() }))).filter(has);
  const twice = cars.flatMap((a, n) =>
    cars.slice(n + 1).flatMap((b) => {
      if (a.set === b.set || a.name !== b.name || a.place !== b.place) return [];
      const km = haversineM([a.lng, a.lat], [b.lng, b.lat]) / 1000;
      return [{ keys: `${a.key} and ${b.key}: ${km.toFixed(2)} km`, km }];
    }),
  );
  assert.ok(twice.length > 5);
  none(twice.filter((x) => x.km > 0.3).map((x) => x.keys), "two spots for one car");
});

test("a find's place is one the map knows", () => {
  none(finds.filter((l) => l.place && !places_.has(l.place.toLowerCase())).map((l) => `${l.id}: ${l.place}`), "add it to data/places.json");
});

test("codes are printed only where every player's is the same", () => {
  none(finds.filter((l) => (l.codes ?? []).some((c) => !c.label?.trim() || !String(c.code).trim())).map((l) => l.id), "empty codes");
  // The bunker's code is different in every save, so any number we printed would be wrong for most people.
  none(finds.filter((l) => /ufo/.test(l.id) && l.codes?.length).map((l) => l.id), "UFO bunker codes");
});

test("tips are complete and point at finds that exist", () => {
  none(
    tips
      .filter((t) => !t.title?.trim() || !t.body?.trim() || !TOPICS.includes(t.topic) || !CONFIDENCE.includes(t.confidence) || !DATE.test(t.addedAt))
      .map((t) => t.id),
    "tips with a missing or wrong field",
  );
  none(tips.filter((t) => t.locationId && !findIds.has(t.locationId)).map((t) => `${t.id} → ${t.locationId}`), "dead links");
});

test("old addresses still lead somewhere", async () => {
  const hubs = [...src("lib/hubs.ts").matchAll(/slug: "([^"]+)"/g)].map((m) => `/${m[1]}`);
  const pages = new Set([...finds.map((l) => `/locations/${l.id}`), ...hubs]);
  const moved = await nextConfig.redirects();
  assert.ok(moved.length >= 6);
  none(moved.filter((r) => !pages.has(r.destination)).map((r) => r.destination), "redirects to a page that doesn't exist");
  none(moved.filter((r) => pages.has(r.source)).map((r) => r.source), "redirects that hide a live page");
});
