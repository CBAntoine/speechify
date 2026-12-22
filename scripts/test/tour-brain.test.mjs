import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTourGuide } from "../../src/lib/tour-brain.ts";

const places = JSON.parse(readFileSync(new URL("../../data/demo-miami-beach.json", import.meta.url), "utf8"));
const guide = createTourGuide(places, "South Beach");
const ids = (q, ctx) => guide.answer(q, ctx).ids;

test("finds a place by name, nickname or a misheard name", () => {
  assert.equal(ids("tell me about the pier")[0], "south-pointe-pier");
  assert.equal(ids("where is espanola way?")[0], "espanola-way");
  assert.equal(ids("where's the bass museum")[0], "the-bass");
  assert.equal(ids("villa casa casarina")[0], "casa-casuarina");
});

test("answers what visitors actually ask", () => {
  assert.ok(ids("where can I eat?").includes("11th-street-diner"));
  assert.ok(ids("I'm hungry, what's near the pier?")[0] === "joes-stone-crab");
  assert.deepEqual(ids("somewhere for the kids").sort(), ["lummus-park", "south-pointe-park"]);
  assert.ok(ids("can I bring my dog anywhere").includes("botanical-garden"));
  assert.ok(ids("it's raining, what can we do").includes("the-bass"));
});

test("plans a walk that fits the time, then moves through it", () => {
  const short = guide.answer("make it 30 minutes");
  const long = guide.answer("plan me a two hour walk");
  assert.ok(short.route && long.route);
  assert.ok(short.ids.length >= 2 && short.ids.length < long.ids.length);
  assert.equal(new Set(long.ids).size, long.ids.length);
  const next = guide.answer("next stop", { at: long.ids[0], walk: long.ids });
  assert.deepEqual(next.ids, [long.ids[1]]);
  assert.match(guide.answer("next", { at: long.ids.at(-1), walk: long.ids }).text, /last stop/);
});

test("gives directions the right way round", () => {
  assert.deepEqual(ids("walk me from lincoln road to the pier"), ["lincoln-road", "south-pointe-pier"]);
  assert.deepEqual(ids("how do I get to the pier from lincoln road"), ["lincoln-road", "south-pointe-pier"]);
  assert.deepEqual(ids("walk me to The Carlyle", { at: "lummus-park" }), ["lummus-park", "carlyle"]);
});

test("says so instead of guessing", () => {
  const a = guide.answer("where is the eiffel tower");
  assert.deepEqual(a.ids, []);
  assert.match(a.text, /won't guess/);
});
