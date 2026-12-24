// "Close to" and "nearest … to …": how it's heard, and what the guide says to it against the real map data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { plainText } from "../../src/lib/find.ts";
import { createGazetteer } from "../../src/lib/gazetteer.ts";
import { createBrain } from "../../src/lib/guide-brain.ts";
import { nearIn } from "../../src/lib/near-ask.ts";

const read = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), "utf8"));
const locations = read("locations");
const dataSrc = readFileSync(new URL("../../src/lib/data.ts", import.meta.url), "utf8");
const categories = Object.fromEntries([...dataSrc.matchAll(/^\s+"?([a-z-]+)"?: \{ label: "([^"]+)", plural: "([^"]+)"/gm)].map((m) => [m[1], { label: m[2], plural: m[3] }]));
const G = createGazetteer(read("gazetteer"), read("places"));
const brain = createBrain({ name: "Sol", locations, tips: read("tips"), news: read("news"), regions: read("regions"), places: read("places"), categories, real: read("real-life"), goals: read("goals"), basics: read("basics"), missables: read("missables"), named: () => G });
const context = (more = {}) => ({ found: new Set(), center: [-80.19, 25.77], zoom: 11, maxStops: 20, ...more });
const ask = (q, more) => brain.understand(q, context(more));
const first = (q) => nearIn(plainText(q))[0];

/** Miles in "… is 3.8 mi away". */
const miles = (text) => {
  const m = text.match(/([\d.,]+) (mi|ft) away/);
  assert.ok(m, text);
  return Number(m[1].replace(/,/g, "")) / (m[2] === "ft" ? 5280 : 1);
};
const street = G.streets.find((s) => s.name === "Shore Drive");

test("what they want, and what it has to be close to", () => {
  const cases = {
    "nearest gun store to Ocean Drive": ["nearest gun store", "ocean drive", true, true],
    "what's the closest hotel to the Kaseya Center?": ["what is the closest hotel", "kaseya center", true, true],
    "bars near the Clevelander": ["bars", "clevelander", false, true],
    "gas stations close to Lincoln Road please": ["gas stations", "lincoln road", false, true],
    "the gun store closest to Ocean Drive": ["the gun store", "ocean drive", true, true],
    "what's near the arena": ["what is", "arena", false, true],
    // Could be about a price, a time or a place.
    "hotels by the water": ["hotels", "water", false, false],
    "bars around midnight": ["bars", "midnight", false, false],
  };
  for (const [q, [what, near, nearest, sure]] of Object.entries(cases)) assert.deepEqual(first(q), { what, near, nearest, sure }, q);
});

test("here, me and this town are the guide's own", () => {
  for (const q of ["what's near me", "secrets near here", "what's nearby", "safes near this one", "bars around town", "nearest gas station", "take me to the airport", "how do I get from the airport to Ocean Beach"]) {
    assert.ok(!nearIn(plainText(q)).some((x) => x.sure), q);
  }
  // Something to do there isn't somewhere to be close to. A street can start with the same word.
  for (const q of ["nearest place to stay", "nearest shop to buy guns", "closest place to park my car", "nearest spot to fish"]) assert.deepEqual(nearIn(plainText(q)), [], q);
  assert.equal(first("nearest bar to Park Avenue").near, "park avenue");
});

test("the closest one to a street, a building or a real place", () => {
  const { act, reply } = ask("nearest gun store to Ocean Drive");
  assert.equal(act.type, "named");
  assert.equal(G.places[act.i].kind, "guns");
  assert.match(reply.text, /^The closest gun store to Ocean Drive is /);
  assert.ok(miles(reply.text) < 6, reply.text);
  // Measured from the street, wherever the map happens to be.
  const far = ask("nearest gun store to Ocean Drive", { center: [-85.6, 30.1] });
  assert.deepEqual(far.act, act);
  for (const q of ["what is the closest gas station to the Clevelander", "nearest bar to Hoodwinks Bar", "which hotel is closest to the Kaseya Center", "nearest place to eat to Ocean Drive"]) {
    const p = ask(q);
    assert.equal(p.act.type, "named", q);
    assert.ok(miles(p.reply.text) < 2, `${q}: ${p.reply.text}`);
  }
});

test("what there is close to somewhere, closest first", () => {
  for (const [q, kind, title] of [["bars near the Clevelander", "bar", "Bars near Clevelander South Beach"], ["hotels near Ocean Drive", "hotel", "Hotels near Ocean Drive"], ["any good bars near Wynwood Walls", "bar", "Bars near Wynwood Walls"]]) {
    const { act } = ask(q);
    assert.equal(act.type, "nameds", q);
    assert.equal(act.title, title);
    assert.ok(act.ids.every((i) => G.places[i].kind === kind), q);
  }
  const { act, reply } = ask("what's near Wynwood Walls");
  assert.equal(act.type, "list");
  assert.match(reply.text, /^6 secrets closest to Wynwood Walls: /);
});

test("a secret isn't close to itself, and its name stays whole", () => {
  const near = ask("what's near the UFO bunker");
  assert.equal(near.act.type, "list");
  assert.ok(!near.act.ids.includes("ufo-bunker-door"));
  // "To", "from" and "near" can be part of a name.
  assert.equal(ask("nearest nods to Michael, Franklin and Mount Chiliad").act.id, "michael-franklin-nods");
  assert.deepEqual([ask("route me to the house from GTA San Andreas").act.to, ask("route me to the house from GTA San Andreas").act.from], ["the house from gta san andreas", undefined]);
  const trip = ask("take me to the house from GTA San Andreas from the airport").act;
  assert.deepEqual([trip.type, trip.to, trip.from], ["route", "the house from gta san andreas", "the airport"]);
  for (const [q, id] of [["Scarlet's stand by The Steel Drop", "scarlet-sun-aura-reading"], ["is the merman near Key Lento missable", "key-lento-merman"], ["secrets near Moreau", null]]) {
    const { act } = ask(q);
    if (id) assert.equal(act.id, id, q);
    else assert.equal(act.type, "list", q);
  }
});

test("the nearest of something there's only one find about", () => {
  assert.equal(ask("nearest python to Ocean Drive").act.id, "python-influencer");
  assert.equal(ask("nearest tractor").act.id, "manure-spreader");
  assert.match(ask("where can I find a tractor near the airport").reply.text, /^The closest to Vice City International Airport is .* mi away: The manure spreader/);
  assert.equal(ask("nearest helicopter to Ocean Drive").act.id, "planes-and-helicopters");
});

test("nobody has charted it: say so, and what is close", () => {
  const p = ask("nearest walmart to Ocean Drive");
  assert.match(p.reply.text, /^I don't have “walmart” charted near Ocean Drive\. 6 secrets are close to it: /);
  assert.equal(p.act.type, "list");
  // Which beach? From where the map is, and it says that.
  const beach = ask("gas stations near the beach");
  assert.equal(beach.act.type, "nameds");
  assert.match(beach.reply.text, /^I'm not sure where you mean by “beach”, so this is from where your map is\. /);
});

test("a street that isn't on file is looked up first", () => {
  const { act } = ask("gas stations near Lincoln Road");
  assert.equal(act.type, "around");
  for (const q of ["nearest gun store to Lincoln Road", "what is the closest gun store to 1500 Collins Avenue", "is there a hospital close to Lincoln Road"]) assert.equal(ask(q).act.type, "around", q);
  assert.deepEqual([act.ask.what, act.ask.near], ["gas stations", "lincoln road"]);
  const at = { name: "Lincoln Road", lng: -80.1386, lat: 25.7906 };
  const p = brain.nearSpot(act.ask, at, context());
  assert.equal(p.act.type, "nameds");
  assert.equal(p.act.title, "Gas stations near Lincoln Road");
  assert.equal(brain.nearSpot(ask("what's near Lincoln Road").act.ask, at, context()).act.type, "list");
  // Not found: no guessing.
  const none = brain.nearSpot(act.ask, null, context());
  assert.equal(none.act.type, "none");
  assert.match(none.reply.text, /^I can't find Lincoln Road on the map/);
});

test("questions that only sound like it", () => {
  const same = {
    "how do I win the race near Ocean Drive": "hit-n-run-street-races",
    "how do I get teniente manana, by albany": "nova-auto-junkyard-safe",
  };
  for (const [q, id] of Object.entries(same)) assert.equal(ask(q).act.id, id, q);
  assert.equal(ask("nearest place to stay").act.type, "named");
});

test("the street the guide measures from is on file", () => {
  assert.ok(street?.count > 20);
  assert.equal(G.streetLike("ocean drive")?.name, "Shore Drive");
});
