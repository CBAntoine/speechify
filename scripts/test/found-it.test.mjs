// "Found it" by name, against the real map data: the tracker is only useful if the right thing gets ticked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGazetteer } from "../../src/lib/gazetteer.ts";
import { createBrain } from "../../src/lib/guide-brain.ts";
import { itemKey, itemTitle, itemsOf } from "../../src/lib/set-items.ts";

const read = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), "utf8"));
const locations = read("locations");
const categories = Object.fromEntries([...new Set(locations.map((l) => l.category))].map((c) => [c, { label: c, plural: `${c}s` }]));
const named = createGazetteer(read("gazetteer"), read("places"));
const brain = createBrain({ name: "Sol", locations, tips: read("tips"), news: read("news"), regions: read("regions"), places: read("places"), categories, named: () => named });
const ctx = (more = {}) => ({ found: new Set(), center: [-80.2, 25.78], zoom: 10, maxStops: 20, ...more });
const ticks = (p) => (p.act.type === "found" ? p.act.ids : null);

test("every find is ticked by its own name, or asks which one when it's a collection", () => {
  const wrong = locations.filter((l) => {
    const p = brain.understand(`found ${l.name}`, ctx());
    return !(ticks(p)?.[0] === l.id || (p.act.type === "pin" && p.act.id === l.id && itemsOf(l).length > 1));
  });
  assert.deepEqual(wrong.map((l) => l.id), []);
});

test("every item of an open set is ticked by its own name", () => {
  const wrong = [];
  for (const l of locations) {
    const set = itemsOf(l);
    for (const x of set.length > 1 ? set : []) {
      const p = brain.understand(`found ${itemTitle(x)}`, ctx({ pinId: l.id, center: [x.point.lng, x.point.lat] }));
      if (ticks(p)?.[0] !== itemKey(x)) wrong.push(itemKey(x));
    }
  }
  assert.deepEqual(wrong, []);
});

test("a name nobody knows ticks nothing", () => {
  for (const q of ["mark nothing like this xyz as found", "I found the Loch Ness monster", "found the golden toaster of Atlantis"]) {
    const p = brain.understand(q, ctx());
    assert.equal(p.act.type, "none", q);
    assert.match(p.reply.text, /haven't ticked anything off/, q);
  }
});

test("one thing out of a collection never ticks the lot", () => {
  const p = brain.understand("mark the pawn shop as found", ctx());
  assert.deepEqual(p.act, { type: "pin", id: "pawn-and-jewelry-stores", item: null });
  assert.match(p.reply.text, /^Which one\?/);
  // The buttons it offers do what they say.
  for (const chip of p.reply.chips) {
    const next = brain.understand(chip, ctx({ ...p.remember }));
    assert.equal(next.act.type, "found", chip);
    assert.equal(next.act.ids[0].startsWith("pawn-and-jewelry-stores"), true, chip);
    assert.equal(next.act.ids[0].includes("/"), !/all/.test(chip), chip);
  }
});

test("with an item open, 'found a watch' means that watch", () => {
  assert.deepEqual(ticks(brain.understand("found a watch", ctx({ pinId: "luxury-watches", item: 4 }))), ["luxury-watches/4"]);
  assert.deepEqual(ticks(brain.understand("found it", ctx({ pinId: "luxury-watches", item: 4 }))), ["luxury-watches/4"]);
  assert.deepEqual(ticks(brain.understand("found all the watches", ctx())), ["luxury-watches"]);
});

test("a secret with several spots is ticked as one", () => {
  assert.deepEqual(ticks(brain.understand("found the ghost ship", ctx())), ["ghost-ship-cursed-knife"]);
});

test("real Florida names mean the place that stands on them", () => {
  const act = (q) => brain.understand(q, ctx()).act;
  assert.equal(act("what's in Miami?").id, "vice-city");
  assert.equal(act("what's in Little Havana?").id, "little-cuba");
  assert.equal(act("take me to the Everglades").id, "grassrivers");
});

test("a hunt somewhere unknown says so, and one near a hotel isn't stuck inside it", () => {
  const lost = brain.understand("plan me a hunt in Atlantis", ctx());
  assert.equal(lost.act.type, "hunt");
  assert.match(lost.reply.text, /^I don't know Atlantis in the game/);
  const near = brain.understand("plan me a 60 minute hunt near the Marbelle Hotel", ctx());
  assert.equal(near.act.ids[0], "marbelle-hotel");
  assert.equal(near.act.ids.length, 6);
  assert.doesNotMatch(near.reply.text, /I don't know/);
});

test("putting something back only touches what's ticked", () => {
  const say = (q, found, more) => brain.understand(q, ctx({ found: new Set(found), ...more }));
  // Never ticked: nothing changes, and it says so.
  assert.equal(say("unmark the Marbelle Hotel", []).act.type, "none");
  assert.match(say("unmark the Marbelle Hotel", ["industrial-weed-grow"]).reply.text, /isn't ticked off|can't see that one/);
  assert.equal(say("unmark little cuba safe", []).act.type, "none");
  // Ticked: goes back, by full or partial name, or just "it".
  assert.deepEqual(say("unmark the Marbelle Hotel", ["marbelle-hotel"]).act, { type: "found", ids: ["marbelle-hotel"], found: false });
  assert.deepEqual(say("unmark it", ["marbelle-hotel"], { pinId: "marbelle-hotel" }).act, { type: "found", ids: ["marbelle-hotel"], found: false });
  assert.deepEqual(say("unmark it", ["luxury-watches/4", "luxury-watches/5"], { pinId: "luxury-watches", item: 4 }).act, { type: "found", ids: ["luxury-watches/4"], found: false });
  // One item of a set ticked: that's the one. Several: it asks, and its buttons work.
  assert.deepEqual(say("unmark the watches", ["luxury-watches/4"]).act, { type: "found", ids: ["luxury-watches/4"], found: false });
  const asks = say("unmark the watches", ["luxury-watches/4", "luxury-watches/5", "luxury-watches/6"]);
  assert.match(asks.reply.text, /^Which one\? You've ticked 3/);
  for (const chip of asks.reply.chips) {
    const next = say(chip, ["luxury-watches/4", "luxury-watches/5", "luxury-watches/6"], asks.remember);
    assert.equal(next.act.type === "found" && !next.act.found && next.act.ids.every((k) => k.startsWith("luxury-watches")), true, chip);
    assert.equal(next.act.ids.length, /all/.test(chip) ? 3 : 1, chip);
  }
});
