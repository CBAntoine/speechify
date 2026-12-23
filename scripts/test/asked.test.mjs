// What people type or say, asked of the real data. Every line here was once answered wrongly, or easily could be.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createBrain } from "../../src/lib/guide-brain.ts";
import { createGazetteer } from "../../src/lib/gazetteer.ts";

const read = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), "utf8"));
const locations = read("locations");
const labels = [...readFileSync(new URL("../../src/lib/data.ts", import.meta.url), "utf8").matchAll(/^\s+"?([a-z-]+)"?: \{ label: "([^"]+)", plural: "([^"]+)"/gm)];
const categories = Object.fromEntries(labels.map((m) => [m[1], { label: m[2], plural: m[3] }]));
const named = createGazetteer(read("gazetteer"), read("places"));
const brain = createBrain({ name: "Sol", locations, tips: read("tips"), basics: read("basics"), missables: read("missables"), news: read("news"), regions: read("regions"), places: read("places"), goals: read("goals"), categories, named: () => named });
const ask = (q) => brain.understand(q, { found: new Set(), center: [-80.19, 25.77], zoom: 11, maxStops: 20 });
/** The find a reply opens, or the ones it offers. */
const opens = (q) => {
  const { act } = ask(q);
  return act.type === "list" ? act.ids : act.type === "pin" ? [act.id] : [];
};

test("everyday words open the right find", () => {
  const first = {
    "where is the ghostbusters car": "movie-cars",
    "where are the movie cars": "movie-cars",
    "is there a delorean": "movie-cars",
    "where is the jurassic park car": "jurassic-park-van",
    "where is christine": "christine-car",
    "where are the magazines": "magazines-books-comics",
    "where do i find comics": "magazines-books-comics",
    "book swap": "book-swaps",
    "little library": "book-swaps",
    "messages in bottles": "messages-in-bottles",
    "where can i get free weapons": "bluegrass-weapons-warehouse",
    "where is the breaking bad house": "breaking-bad-houses",
    "influencer eaten by a snake": "python-influencer",
    "ferris wheel": "secret-romance-scenes",
    "lovers lookout": "waink-curiosities",
    // Names that nearly caught these: free guns, a red convertible, two scenes with Jason.
    "free car": "reward-vehicles",
    convertible: "buckingham-windsor-drop",
    tractor: "manure-spreader",
    jason: "jasons-house",
  };
  for (const [q, id] of Object.entries(first)) assert.equal(opens(q)[0], id, q);
});

test("the number in another game's name isn't the number of a spot", () => {
  for (const q of ["gta 4", "GTA IV", "gta 5", "gta v"]) {
    const { act } = ask(q);
    assert.equal(act.type, "pin", q);
    assert.ok(act.item == null, `${q} opened spot ${act.item} of ${act.id}`);
  }
  assert.deepEqual(opens("gta 4"), opens("gta iv"));
  assert.match(ask("are gta 5 characters in it").act.href ?? "", /#returning$/);
  assert.match(ask("is the map bigger than gta 5").act.href ?? "", /#map-size$/);
});

test("home and bed are Chapter 1's, and the later ones stay a secret", () => {
  for (const q of ["take me home", "home", "how do I get home", "where can I sleep", "where is my bed", "where does Jason live"]) {
    assert.deepEqual(opens(q), ["jasons-house"], q);
  }
  for (const q of ["take me home", "where can I sleep"]) assert.doesNotMatch(ask(q).reply.text, /Starlet|Bayside|Y Hotel|Pegassi/, q);
  assert.match(ask("is Jason's House missable").reply.text, /gone for good once "Tourist Trap" starts/);
  // This one is about the story, not the house.
  assert.match(ask("does Jason live").act.href ?? "", /#endings$/);
});

test("'whole' in a title ticks that one title", () => {
  const orca = locations.find((l) => l.id === "magazines-books-comics").points.findIndex((p) => /^Orca: A Whole/.test(p.name));
  assert.deepEqual(ask("I found Orca: A Whole Different Animal").act, { type: "found", ids: [`magazines-books-comics/${orca}`], found: true });
  assert.equal(ask("I found the whole set of book swaps").act.ids?.[0], "book-swaps");
});
