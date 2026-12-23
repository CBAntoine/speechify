// Safe codes, against the real map data. A wrong code is the worst answer the guide can give.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGazetteer } from "../../src/lib/gazetteer.ts";
import { createBrain } from "../../src/lib/guide-brain.ts";
import { codesOf, itemTitle, itemsOf } from "../../src/lib/set-items.ts";
import { haversineM } from "../../src/lib/geo-utils.ts";

const read = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), "utf8"));
const locations = read("locations");
const categories = Object.fromEntries([...new Set(locations.map((l) => l.category))].map((c) => [c, { label: c, plural: `${c}s` }]));
const named = createGazetteer(read("gazetteer"), read("places"));
const brain = createBrain({ name: "Sol", locations, tips: read("tips"), news: read("news"), regions: read("regions"), places: read("places"), categories, named: () => named });
const ask = (q, ctx = {}) => brain.understand(q, { found: new Set(), center: [-80.2, 25.78], ...ctx }).reply.text;

test("asking for any code by name gets that code", () => {
  const wrong = [];
  for (const l of locations) {
    if (!l.codes?.length || l.spoiler) continue;
    if (!l.points?.length && !l.codes.every((c) => ask(`what's the code for ${l.name}`).includes(c.code))) wrong.push(l.id);
    for (const x of itemsOf(l)) {
      for (const c of codesOf(x)) {
        if (!ask(`what's the code for ${itemTitle(x)}`).includes(c.code)) wrong.push(`${l.id}/${x.i}`);
        if (!ask("what's the code?", { pinId: l.id, item: x.i }).includes(c.code)) wrong.push(`${l.id}/${x.i} when open`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test("an open item never gets a neighbour's code", () => {
  const wrong = [];
  for (const l of locations) {
    if (l.spoiler) continue;
    for (const x of itemsOf(l)) {
      const own = codesOf(x).map((c) => c.code);
      const said = ask("what's the code?", { pinId: l.id, item: x.i });
      const others = (l.codes ?? []).filter((c) => c.spot != null && !own.includes(c.code) && !`${x.point.name} ${x.point.area}`.includes(c.code));
      if (others.some((c) => said.includes(c.code))) wrong.push(`${l.id}/${x.i}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("a place gets every code in it, and says so when there are none", () => {
  const cuba = ask("what's the code for the Little Cuba safe?");
  assert.match(cuba, /Saber Shipping Yard[^\n]*8046/);
  assert.match(cuba, /Casa Guardia[^\n]*1965/);
  assert.doesNotMatch(cuba, /1122/);
  assert.match(ask("code for the vespucci mansion"), /don't have a code/);
});

test("a set's codes point at an item that's in it", () => {
  const bad = locations.flatMap((l) => (l.codes ?? []).filter((c) => c.spot != null && !l.points?.[c.spot]).map((c) => `${l.id}: ${c.label}`));
  assert.deepEqual(bad, []);
});

test("one safe is one spot on the map, however many finds mention it", () => {
  const pins = locations.flatMap((l) => (l.points?.length ? itemsOf(l).flatMap((x) => codesOf(x).map((c) => ({ id: `${l.id}/${x.i}`, code: c.code, at: x.point }))) : (l.codes ?? []).filter(() => l.lng != null).map((c) => ({ id: l.id, code: c.code, at: l }))));
  // Different doors can share a number, but not on the same block.
  const split = pins.flatMap((a, i) =>
    pins.slice(i + 1).flatMap((b) => {
      const km = haversineM([a.at.lng, a.at.lat], [b.at.lng, b.at.lat]) / 1000;
      return a.code === b.code && km > 0.5 && km < 20 ? [`${a.id} and ${b.id}: ${km.toFixed(1)} km`] : [];
    }),
  );
  assert.deepEqual(split, []);
});

test("'next one' on an open set walks its spots, each with its own code", () => {
  let ctx = { pinId: "hideouts-guardia-brothers" };
  const said = [];
  for (let n = 0; n < 3; n++) {
    const p = brain.understand("next one", { found: new Set(), center: [-80.2, 25.78], ...ctx });
    ctx = { ...ctx, ...p.remember };
    said.push(p.reply.text);
  }
  assert.match(said[0], /Saber Shipping Facility.*1122/s);
  assert.match(said[1], /Saber Shipping Yard.*8046/s);
  assert.match(said[2], /Casa Guardia.*1965/s);
});
