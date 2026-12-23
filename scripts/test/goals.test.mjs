import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { completionOf, doneByItself, goalKey, isDone, midSentence, refsOf, rulesFor, ticked, trophyKey } from "../../src/lib/goal-logic.ts";
import { createGazetteer } from "../../src/lib/gazetteer.ts";
import { createBrain } from "../../src/lib/guide-brain.ts";

const read = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url), "utf8"));
const goals = read("goals");
const locations = read("locations");
const { completion, trophies } = goals;
const byId = new Map(locations.map((l) => [l.id, l]));
const items = (id) => byId.get(id)?.points?.length ?? 0;
const rules = rulesFor(goals, items);
const sum = (xs) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

test("the lists add up the way the game does", () => {
  assert.equal(sum(completion.map((g) => g.weight)), 100);
  assert.equal(trophies.length, 55);
  assert.equal(sum(trophies.map((t) => t.g)), 1000);
  const tiers = Object.groupBy(trophies, (t) => t.tier);
  assert.deepEqual(["platinum", "gold", "silver", "bronze"].map((t) => tiers[t].length), [1, 2, 6, 46]);
  for (const xs of [completion, trophies]) assert.equal(new Set(xs.map((x) => x.id)).size, xs.length, "duplicate ids");
});

test("every line is complete and points at finds that exist", () => {
  const goalIds = new Set(completion.map((g) => g.id));
  for (const x of [...completion, ...trophies]) {
    assert.ok(x.name && x.how, `${x.id} needs a name and how to do it`);
    assert.ok(x.how.length <= 420, `${x.id}: ${x.how.length} characters is too long to read on a phone`);
    if (x.opens) assert.match(x.opens, /^Chapter \d/, `${x.id}: the page says "Opens in ${x.opens}"`);
    for (const r of refsOf(x)) {
      const [id, n] = r.split("/");
      assert.ok(byId.has(id), `${x.id} points at "${id}", which isn't on the map`);
      if (n != null) assert.ok(Number(n) < items(id), `${x.id} points at item ${n} of ${id}, which has ${items(id)}`);
    }
    if (x.goal) assert.ok(x.goal === "all" || goalIds.has(x.goal), `${x.id} follows "${x.goal}", which isn't on the 100% list`);
  }
});

test("names keep their capitals in the middle of a sentence", () => {
  assert.equal(midSentence("Bank jobs"), "bank jobs");
  assert.equal(midSentence("Bret's target decks"), "Bret's target decks");
  assert.equal(midSentence("WAiNK spots scanned"), "WAiNK spots scanned");
  assert.equal(midSentence("Magazines, books and comics"), "magazines, books and comics");
});

test("a line that counts pins never needs more than the map has", () => {
  for (const g of completion) {
    if (!g.counts) continue;
    const have = g.whole ? g.counts.length : g.counts.reduce((n, id) => n + (items(id) || 1), 0);
    assert.ok(have >= g.need, `${g.id} needs ${g.need}, but the map only has ${have}`);
  }
});

test("ticking things off on the map fills in the checklist", () => {
  const found = new Set();
  const key = goalKey("flamingos");
  for (let i = 0; i < 99; i++) found.add(`cocaine-flamingos/${i}`);
  assert.equal(ticked(rules[key], found), 99);
  assert.equal(doneByItself(rules, key, found), false);
  found.add("cocaine-flamingos/99");
  assert.equal(doneByItself(rules, key, found), true, "any 100 of the 125 will do");
});

test("the story brings its trophies, and everything brings the platinum", () => {
  const story = new Set([goalKey("story")]);
  const come = trophies.filter((t) => t.kind === "story");
  assert.equal(come.length, 12);
  assert.ok(come.every((t) => isDone(rules, trophyKey(t.id), story)));
  assert.ok(trophies.filter((t) => t.kind !== "story").every((t) => !isDone(rules, trophyKey(t.id), story)));

  const all = new Set(completion.map((g) => goalKey(g.id)));
  assert.equal(completionOf(completion, rules, all), 100);
  assert.ok(isDone(rules, trophyKey("a-long-road"), all), "100% is a trophy of its own");
  assert.ok(!isDone(rules, trophyKey("platinum"), all), "100% alone isn't the platinum");
  for (const t of trophies) if (t.kind !== "all") all.add(trophyKey(t.id));
  assert.ok(isDone(rules, trophyKey("platinum"), all));
});

// ---------- Asking about them ----------
const dataSrc = readFileSync(new URL("../../src/lib/data.ts", import.meta.url), "utf8");
const categories = Object.fromEntries([...dataSrc.matchAll(/^\s+"?([a-z-]+)"?: \{ label: "([^"]+)", plural: "([^"]+)"/gm)].map((m) => [m[1], { label: m[2], plural: m[3] }]));
const named = createGazetteer(read("gazetteer"), read("places"));
const brain = createBrain({ name: "Sol", locations, tips: read("tips"), news: read("news"), regions: read("regions"), places: read("places"), categories, real: read("real-life"), goals, named: () => named, missables: read("missables") });
const ask = (q, ctx = {}) => brain.understand(q, { found: new Set(), center: [-80.19, 25.77], zoom: 11, ...ctx });

test("the guide answers questions about 100%", () => {
  for (const q of ["what do I need for 100%?", "how do I get 100 percent", "100% completion"]) {
    const p = ask(q);
    assert.equal(p.act.type, "link", q);
    assert.match(p.act.href, /100-percent/, q);
    assert.match(p.reply.text, /35 things/, q);
  }
  const flamingos = ask("how many flamingos do I need for 100%?");
  assert.deepEqual([flamingos.act.type, flamingos.act.id], ["pin", "cocaine-flamingos"]);
  assert.match(flamingos.reply.text, /100 of 125/);
  assert.match(ask("how long does 100% take").reply.text, /hours/);
  assert.match(ask("what's left for 100%?", { found: new Set([goalKey("story")]) }).reply.text, /^You're at 50%/);
});

test("the guide answers questions about trophies", () => {
  assert.match(ask("how many trophies are there?").reply.text, /^There are 55/);
  assert.match(ask("how do I get the Ten Pin trophy?").reply.text, /^Ten Pin \(bronze\)/);
  assert.match(ask("how do I get the UFO trophy").reply.text, /^The Truth Is Out There/);
  assert.match(ask("how do I steal a tank?").reply.text, /^Challenging Tank/);
  assert.match(ask("how do I get the platinum").reply.text, /other 54/);
  assert.match(ask("do cheats disable trophies").reply.text, /^Yes/);
  assert.match(ask("will I get banned for an achievement").reply.text, /Activity Feed/);
  assert.equal(ask("the Banana Hammock trophy").act.type, "link", "no such trophy, so the whole list");
});

test("says what can be missed, in general and about what's open", () => {
  const p = ask("is anything missable?");
  assert.match(p.reply.text, /^Nothing that counts toward 100%/);
  assert.ok(p.remember.list.length > 15, "the finds that go with it");
  assert.deepEqual(p.act.ids, [...new Set(p.remember.list.map((key) => key.split("/")[0]))], "each find once on the map");
  assert.match(ask("is this missable?", { pinId: "cocaine-flamingos" }).reply.text, /^No\./);
  assert.match(ask("is it missable?", { pinId: "murals-1010" }).reply.text, /^Yes\./);
  assert.match(ask("does this count toward 100%?", { pinId: "cocaine-flamingos" }).reply.text, /^Yes\. For 100%, it goes toward/);
});

test("ticks a trophy off by voice, and puts it back", () => {
  const got = ask("I got the Ten Pin trophy");
  assert.deepEqual(got.act, { type: "found", ids: [trophyKey("ten-pin")], found: true });
  const back = ask("un-tick the Ten Pin trophy", { found: new Set([trophyKey("ten-pin")]) });
  assert.deepEqual(back.act, { type: "found", ids: [trophyKey("ten-pin")], found: false });
  const story = ask("I finished the story");
  assert.deepEqual(story.act, { type: "found", ids: [goalKey("story")], found: true });
  assert.match(story.reply.text, /50%/);
});

test("trophies don't get in the way of the map", () => {
  // A colour, a name on the map and a question about trust.
  assert.equal(ask("where is Crowex Ambassador, platinum and diamond").act.id, "luxury-watches");
  assert.equal(ask("mod shops").act.id, "mod-shops");
  assert.doesNotMatch(ask("are you 100% sure?", { pinId: "murals-1010" }).reply.text, /checklist|35 things/);
  assert.match(ask("how do I get rich").act.type, /none|pin/);
  assert.doesNotMatch(ask("how do I get rich").reply.text, /Rococo Rich/);
});
