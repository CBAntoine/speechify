import assert from "node:assert/strict";
import test from "node:test";
import { clusterPoints, zoomApart } from "../../src/lib/cluster.ts";
import { orderStops, pathKm } from "../../src/lib/hunt.ts";
import { goalKeys } from "../../src/lib/goal-logic.ts";
import { decodeFound, encodeFound, packSets, shortHash, unpackSets } from "../../src/lib/progress-code.ts";
import { readFileSync } from "node:fs";

const pin = (id, lng, lat) => ({ id, lng, lat });
// Deterministic scatter, so a failure can be repeated.
function scatter(n, seed = 7) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, (_, i) => pin(`p${i}`, -82.8 + rnd() * 2.7, 24.6 + rnd() * 5.8));
}

test("every pin ends up exactly once, on its own or in one group", () => {
  const pins = scatter(260);
  for (const zoom of [5, 6.25, 8, 11, 15]) {
    const { singles, clusters } = clusterPoints(pins, zoom);
    const ids = [...singles, ...clusters.flatMap((c) => c.members)].map((p) => p.id).sort();
    assert.deepEqual(ids, pins.map((p) => p.id).sort(), `zoom ${zoom}`);
    assert.ok(clusters.every((c) => c.members.length > 1));
  }
});

test("zooming in splits the groups apart; zooming out folds them together", () => {
  const pins = scatter(260);
  const marks = (z) => {
    const r = clusterPoints(pins, z);
    return r.singles.length + r.clusters.length;
  };
  assert.ok(marks(5) < 40, `${marks(5)} markers at state zoom is too many to read`);
  assert.ok(marks(5) < marks(8) && marks(8) < marks(11));
  assert.equal(clusterPoints(pins, 16).clusters.length, 0);
});

test("a group sits between its members and keeps its key when nothing changed", () => {
  const pins = [pin("a", -80.2, 25.77), pin("b", -80.19, 25.78), pin("c", -81.8, 24.55)];
  const one = clusterPoints(pins, 6);
  assert.equal(one.clusters.length, 1);
  assert.deepEqual(one.singles.map((s) => s.id), ["c"]);
  const c = one.clusters[0];
  assert.ok(c.lng > -80.2 && c.lng < -80.19 && c.lat > 25.77 && c.lat < 25.78);
  assert.equal(clusterPoints([...pins].reverse(), 6).clusters[0].key, c.key);
});

test("knows how far in to go before a group comes apart, and when it never will", () => {
  const metres = (n) => n / 100_000; // roughly, near the equator
  const row = (gap) => [0, 1, 2].map((i) => pin(`p${i}`, 0, metres(i * gap)));
  const zooms = [17, 18, 19, 20];
  assert.equal(zoomApart(row(40), zooms, 26), 17);
  assert.equal(zoomApart(row(3), zooms, 26), 20, "market stalls: near enough to see each one");
  assert.equal(zoomApart(row(0), zooms, 26), undefined, "three classes on one stage");
  assert.equal(zoomApart([...row(0), pin("bar", 0, metres(30))], zooms, 26), 17, "the bar next to the stage, and the stage");
});

test("a hunt visits every stop once and doesn't zigzag", () => {
  const line = [3, 0, 4, 1, 2].map((i) => ({ id: i, lng: -80 - i * 0.1, lat: 26 }));
  const ordered = orderStops(line, [-80, 26]);
  assert.deepEqual(ordered.map((s) => s.id), [0, 1, 2, 3, 4]);
  assert.ok(pathKm(ordered) < pathKm(line));
  assert.deepEqual(orderStops([]), []);
});

test("a progress link round-trips, and survives pins being added or removed", () => {
  const ids = ["alien-quest", "kingpin-safe", "murals", "murals/0", "murals/11"];
  const code = encodeFound(ids);
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeFound(code, ids).sort(), [...ids].sort());
  assert.deepEqual(decodeFound(code, ["brand-new-pin", ...ids.slice(1)]).sort(), ids.slice(1).sort());
  for (const bad of ["", "abc", "<script>", "a".repeat(13_000)]) assert.equal(decodeFound(bad, ids), null);
});

test("a finished set travels as one tick, a started one item by item", () => {
  const sizes = new Map([["flamingos", 3], ["murals", 2], ["safe", 0]]);
  const found = new Set(["flamingos", "flamingos/0", "flamingos/1", "flamingos/2", "murals/1", "safe", "goal:story"]);
  const packed = packSets(found, sizes);
  assert.deepEqual([...packed].sort(), ["flamingos", "goal:story", "murals/1", "safe"]);
  assert.deepEqual(unpackSets(packed, sizes).sort(), [...found].sort());
  // Ticked as a set with an item left over: nothing is dropped, nothing is added.
  const odd = new Set(["murals", "murals/0"]);
  assert.deepEqual(unpackSets(packSets(odd, sizes), sizes).sort(), [...odd].sort());
});

const read = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url), "utf8"));

test("everything ticked still fits in one link", () => {
  const locations = read("locations");
  const sizes = new Map(locations.map((l) => [l.id, l.points?.length ?? 0]));
  const all = [...locations.flatMap((l) => [l.id, ...(l.points ?? []).map((_, i) => `${l.id}/${i}`)]), ...goalKeys(read("goals"))];
  const code = encodeFound(packSets(new Set(all), sizes));
  assert.deepEqual(unpackSets(decodeFound(code, all), sizes).sort(), [...all].sort());
  // The worst case: one item short of finishing every set.
  const nearly = all.filter((k) => !sizes.get(k) && !k.endsWith("/0"));
  assert.ok(decodeFound(encodeFound(packSets(new Set(nearly), sizes)), all)?.length === nearly.length, `${nearly.length} ticks don't fit in a link`);
});

test("no two real pins share a progress code", () => {
  const locations = read("locations");
  const keys = [...locations.flatMap((l) => [l.id, ...(l.points ?? []).map((_, i) => `${l.id}/${i}`)]), ...goalKeys(read("goals"))];
  assert.equal(new Set(keys).size, keys.length, "duplicate ids");
  const seen = new Map();
  for (const k of keys) {
    const h = shortHash(k);
    assert.ok(!seen.has(h), `${k} and ${seen.get(h)} both hash to ${h}: rename one`);
    seen.set(h, k);
  }
});
