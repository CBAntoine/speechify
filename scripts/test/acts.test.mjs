/** Whatever the guide answers, the map has to be able to show it: every id exists, and a list is made of whole finds. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createGazetteer } from "../../src/lib/gazetteer.ts";
import { createBrain } from "../../src/lib/guide-brain.ts";

const read = (n) => JSON.parse(readFileSync(new URL(`../../data/${n}.json`, import.meta.url), "utf8"));
const [locations, places, regions, real, goals, basics, missables] = ["locations", "places", "regions", "real-life", "goals", "basics", "missables"].map(read);
const G = createGazetteer(read("gazetteer"), places);
const categories = Object.fromEntries(["secret", "easter-egg", "safe", "collectible", "wildlife", "vehicle", "mission", "money", "activity", "story", "service", "tip"].map((c) => [c, { label: c, plural: `${c}s` }]));
const brain = createBrain({ name: "Sol", locations, tips: read("tips"), news: read("news"), regions, places, categories, real, goals, basics, missables, named: () => G });

const finds = new Map(locations.map((l) => [l.id, l]));
const inGame = new Set(places.map((p) => p.id));
const context = (more = {}) => ({ found: new Set(), center: [-80.19, 25.77], zoom: 11, maxStops: 20, ...more });

/** What's wrong with an answer, if anything. */
function trouble({ act, link, reply, remember }) {
  if (!reply?.text) return "says nothing";
  for (const to of [link?.href, act.type === "link" ? act.href : null]) if (to != null && !/^(?:\/|#|https:\/\/)/.test(to)) return `links to ${to}`;
  for (const key of remember?.list ?? []) if (!brain.entryPlan(key, context())) return `can't walk to ${key}`;
  switch (act.type) {
    case "pin": {
      const loc = finds.get(act.id);
      if (!loc) return `opens ${act.id}`;
      return act.item != null && !loc.points?.[act.item] ? `opens ${act.id}/${act.item}` : null;
    }
    case "list":
      return act.ids.length ? (act.ids.filter((id) => !finds.has(id)).map((id) => `lists ${id}`)[0] ?? null) : "lists nothing";
    case "hunt":
      return act.ids.filter((id) => !finds.has(id)).map((id) => `hunts ${id}`)[0] ?? null;
    case "gameplace":
      return inGame.has(act.id) ? null : `flies to ${act.id}`;
    case "nameds":
      return act.ids.every((i) => G.places[i]) ? null : "lists a place that isn't there";
    case "named":
      return G.places[act.i] ? null : `opens place ${act.i}`;
    case "around": {
      // Once the street search has it, there has to be an answer.
      const p = brain.nearSpot(act.ask, { name: "Lincoln Road", lng: -80.1386, lat: 25.7906 }, context());
      return p.act.type === "around" ? "looks it up twice" : trouble(p);
    }
    default:
      return null;
  }
}

function check(questions, more) {
  const next = new Set();
  for (const q of questions) {
    const p = brain.understand(q, context(more));
    assert.equal(trouble(p), null, q);
    for (const c of p.reply.chips ?? []) next.add(c);
  }
  return next;
}

test("quick answers, missables and goals", () => {
  const chapters = missables.chapters.flatMap((c) => [`what can I miss in chapter ${c.n}`, `what should I do before ${c.mission}`, `what do I lose after chapter ${c.n}`, `chapter ${c.n}`]);
  const next = check([
    "is anything missable?",
    "which guns are missable",
    "which side jobs can I miss",
    ...chapters,
    ...missables.chapters.flatMap((c) => c.items.map((x) => `is ${x.name} missable?`)),
    ...basics.items.flatMap((x) => [x.q, x.short]),
    ...[...goals.trophies, ...goals.completion].flatMap((x) => [x.name, `how do I get ${x.name}`]),
  ]);
  // And everything those answers offer to say next.
  check(next);
});

test("every find, by name", () => {
  check(locations.map((l) => `where is ${l.name}`));
});
