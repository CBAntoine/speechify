import { test } from "node:test";
import assert from "node:assert/strict";
import { createBrain } from "../../src/lib/guide-brain.ts";
import { itemFinder, itemKey, itemTitle, setNoun, walkFrom } from "../../src/lib/set-items.ts";
import { shortName, subtitle } from "../../src/lib/names.ts";

const src = [{ label: "VGC: guide", url: "https://example.com/guide" }];
const pin = (o) => ({ confidence: "confirmed", placement: "approximate", radiusKm: 2, details: [], sources: src, addedAt: "2026-12-22", region: "vice-city", ...o });
const spot = (name, place, lng, lat, more = {}) => ({ name, place, lng, lat, ...more });

const locations = [
  pin({
    id: "paint-shops", name: "All 4 Pay 'n' Spray shops", category: "service", area: "Four shops across Leonida", summary: "Lose the police and get a new paint job.",
    tags: ["pay n spray", "respray"], lng: -80.2, lat: 25.8,
    points: [spot("Downtown", "Downtown", -80.19, 25.775), spot("Salton", "Salton", -80.24, 25.82), spot("Key Lento", "Key Lento", -80.45, 25.09), spot("Port Gellhorn", "Port Gellhorn", -85.66, 30.16)],
  }),
  pin({
    id: "container-cars", name: "Every car locked in a Scoop container", category: "vehicle", area: "Yellow containers all over the state", summary: "Cut the lock to get a special car.",
    tags: ["scoop"], lng: -80.17, lat: 25.76,
    points: [spot("Cuban Hermes", "Draper Island", -80.16, 25.75, { area: "Bottom of a pile" }), spot("Gold Schafter", "Port Vice City", -80.17, 25.77), spot("Matte Bison", "Hamlet", -80.48, 25.47)],
  }),
  pin({
    id: "jewelry-codes", name: "Yasmani's jewelry jobs: the codes", category: "safe", area: "Two stores", summary: "Codes for the jewelry jobs.", lng: -80.13, lat: 25.78,
    codes: [{ label: "Donovan Banks & Co.", code: "0104" }, { label: "Fleeca, Ocean Beach", code: "9283" }],
    points: [spot("Fleeca", "Ocean Beach", -80.13, 25.78), spot("Donovan Banks & Co.", "Downtown", -80.188, 25.778, { area: "Long room at the back" })],
  }),
  pin({ id: "marbelle-hotel", name: "Marbelle Hotel: a nod to Silent Hill", category: "secret", place: "Crosstown", area: "NW 8th Street", summary: "A boarded-up hotel.", codes: [{ label: "Door", code: "955214" }], lng: -80.2, lat: 25.79 }),
  pin({ id: "marbelle-hotel-safe", name: "Marbelle Hotel safe", category: "safe", place: "Crosstown", area: "Second floor", summary: "A safe in the hotel.", codes: [{ label: "Safe", code: "1111" }], lng: -80.2, lat: 25.7901 }),
  pin({
    id: "hidden-set", name: "What the killer left behind", category: "story", spoiler: true, area: "Three places", summary: "The end of a story.", lng: -80.3, lat: 25.7,
    points: [spot("Red scarf", "Hamlet", -80.48, 25.47), spot("Broken doll", "Salton", -80.24, 25.82)],
  }),
];
const DATA = {
  name: "Sol",
  categories: Object.fromEntries(["secret", "easter-egg", "safe", "collectible", "wildlife", "vehicle", "mission", "money", "activity", "story", "service", "tip"].map((c) => [c, { label: c, plural: `${c}s` }])),
  regions: [{ id: "vice-city", name: "Vice City", short: "VC", tagline: "Neon.", label: [-80.2, 25.8], description: [], sources: [] }],
  places: [
    { id: "crosstown", name: "Crosstown", type: "neighborhood", parent: "Vice City", region: "vice-city", about: "Inland neighbourhood", lng: -80.205, lat: 25.795, radiusKm: 1.5 },
    { id: "key-lento", name: "Key Lento", type: "town", region: "vice-city", about: "Jason's home town", lng: -80.45, lat: 25.09, radiusKm: 3 },
  ],
  locations,
  tips: [],
  news: { updatedAt: "2026-12-22T10:00:00Z", brief: null, items: [] },
};
const downtown = [-80.19, 25.775];
const brain = createBrain(DATA);
const ask = (q, ctx = {}) => brain.understand(q, { found: new Set(), center: downtown, zoom: 13, ...ctx });
const finder = itemFinder(locations);

test("names split into what people say and the explanation", () => {
  assert.equal(shortName("Marbelle Hotel: a nod to Silent Hill"), "Marbelle Hotel");
  assert.equal(subtitle("Marbelle Hotel: a nod to Silent Hill"), "a nod to Silent Hill");
  assert.equal(shortName("The vault"), "The vault");
  assert.equal(setNoun(locations[0]), "Pay 'n' Spray shops");
  assert.equal(itemTitle(finder.byKey("paint-shops/1")), "Pay 'n' Spray shops: Salton", "a bare town name says what it is");
  assert.equal(itemTitle(finder.byKey("container-cars/0")), "Cuban Hermes");
});

test("item keys are the ones the found list saves", () => {
  assert.equal(itemKey(finder.byKey("container-cars/2")), "container-cars/2");
  assert.equal(finder.byKey("container-cars/9"), null);
  assert.equal(finder.byKey("nope/0"), null);
  assert.equal(finder.byKey("container-cars"), null);
});

test("one item of a set opens by name", () => {
  assert.deepEqual(ask("where's the Cuban Hermes?").act, { type: "pin", id: "container-cars", item: 0 });
  assert.deepEqual(ask("show me the gold schafter").act, { type: "pin", id: "container-cars", item: 1 });
  assert.deepEqual(ask("where are the pay and spray shops").act, { type: "pin", id: "paint-shops" }, "the set's own name opens the set");
});

test("nearest means nearest to where you are, or to the place you name", () => {
  assert.deepEqual(ask("nearest pay 'n' spray").act, { type: "pin", id: "paint-shops", item: 0 });
  assert.deepEqual(ask("nearest pay and spray to key lento").act, { type: "pin", id: "paint-shops", item: 2 });
  const zoomedOut = ask("nearest pay 'n' spray", { zoom: 6 });
  assert.notEqual(zoomedOut.act.item, 0, "with the whole state on screen there is no 'here'");
  assert.match(zoomedOut.reply.text, /name a place|zoom in/i);
});

test("a found item is skipped and ticked by its own key", () => {
  assert.equal(ask("nearest pay 'n' spray", { found: new Set(["paint-shops/0"]) }).act.item, 1);
  assert.deepEqual(ask("found it", { pinId: "paint-shops", item: 0 }).act, { type: "found", ids: ["paint-shops/0"], found: true });
  assert.deepEqual(ask("I found the cuban hermes").act, { type: "found", ids: ["container-cars/0"], found: true });
  assert.deepEqual(ask("I found all of them", { pinId: "paint-shops" }).act, { type: "found", ids: ["paint-shops"], found: true });
});

test("next walks the set, closest first", () => {
  assert.deepEqual(ask("next one", { pinId: "paint-shops", item: 0 }).act, { type: "pin", id: "paint-shops", item: 1 });
  assert.deepEqual(walkFrom(finder.byKey("paint-shops/0")).map((x) => x.i), [0, 1, 2, 3], "from where you stand, outwards");
  assert.deepEqual(walkFrom(finder.byKey("paint-shops/2")).map((x) => x.i), [2, 0, 1, 3]);
  assert.deepEqual(ask("show the whole set", { pinId: "paint-shops", item: 0 }).act, { type: "pin", id: "paint-shops", item: null });
});

test("a code is found by the door it opens", () => {
  const donovan = ask("what's the code for Donovan Banks?");
  assert.deepEqual(donovan.act, { type: "pin", id: "jewelry-codes", item: 1 });
  assert.match(donovan.reply.text, /0104/);
  assert.doesNotMatch(donovan.reply.text, /9283/);
  assert.match(ask("code for the marbelle hotel").reply.text, /955214/);
});

test("the hotel beats the safe inside it, unless you ask for the safe", () => {
  assert.equal(ask("where's the marbelle hotel").act.id, "marbelle-hotel");
  assert.equal(ask("marbelle hotel safe").act.id, "marbelle-hotel-safe");
  assert.deepEqual(ask("mark the marbelle hotel as done").act.ids, ["marbelle-hotel"]);
});

test("routes go to the exact item", () => {
  const act = ask("route me to the nearest pay 'n' spray").act;
  assert.equal(act.type, "route");
  assert.equal(act.to, "paint-shops/0");
});

test("spoiler sets never leak an item", () => {
  assert.equal(finder.named("red scarf"), null);
  assert.equal(finder.nearest("broken doll", downtown), null);
  const asked = ask("where's the red scarf");
  assert.equal(asked.act.item ?? null, null);
  assert.doesNotMatch(asked.reply.text, /scarf|Hamlet/i, "it asks first, without giving away the item or its place");
  assert.equal(finder.byKey("hidden-set/0")?.loc.id, "hidden-set", "a direct key still opens it");
});

test("a place's answer counts items without calling a statewide set local", () => {
  const { text } = ask("what's in crosstown").reply;
  assert.match(text, /Marbelle Hotel/);
  assert.doesNotMatch(text, /secrets? around there:[^.]*Pay 'n' Spray/);
});

test("hunts have one stop per building and say when there's nothing", () => {
  const act = ask("plan me a hunt").act;
  assert.equal(act.type, "hunt");
  assert.equal(act.ids.filter((id) => id.startsWith("marbelle-hotel")).length, 1);
  assert.match(ask("plan me a hunt for animals in crosstown").reply.text, /don't have animals in Crosstown/);
  assert.match(ask("plan me a hunt in crosstown", { found: new Set(["marbelle-hotel", "marbelle-hotel-safe"]) }).reply.text, /cleared/);
  assert.match(ask("plan me a hunt, I've got 90 minutes").reply.text, /90 minutes/);
});
