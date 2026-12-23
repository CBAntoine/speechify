import { test } from "node:test";
import assert from "node:assert/strict";
import { createBrain } from "../../src/lib/guide-brain.ts";
import { plainText } from "../../src/lib/find.ts";
import { TextIndex, contentWords, editDistance, realAddress } from "../../src/lib/find.ts";
import { orderStops, pathKm } from "../../src/lib/hunt.ts";

const src = [{ label: "VGC: guide", url: "https://example.com/guide" }];
const pin = (o) => ({ confidence: "confirmed", placement: "approximate", radiusKm: 2, details: [], sources: src, addedAt: "2026-12-22", ...o });

const DATA = {
  name: "Sol",
  categories: {
    secret: { label: "Secret", plural: "Secrets" },
    "easter-egg": { label: "Easter egg", plural: "Easter eggs" },
    safe: { label: "Safe", plural: "Safes & codes" },
    collectible: { label: "Loot", plural: "Collectibles" },
    wildlife: { label: "Wildlife", plural: "Wildlife" },
    vehicle: { label: "Vehicle", plural: "Vehicles" },
    mission: { label: "Side mission", plural: "Side missions" },
    money: { label: "Money", plural: "Money" },
    activity: { label: "Activity", plural: "Things to do" },
    story: { label: "Story", plural: "Story" },
    service: { label: "Service", plural: "Services" },
    tip: { label: "Tip", plural: "Tips" },
  },
  regions: [
    { id: "vice-city", name: "Vice City", short: "VC", tagline: "The neon metropolis.", label: [-80.1, 25.8], description: [], sources: [] },
    { id: "port-gellhorn", name: "Port Gellhorn", short: "PG", tagline: "A worn-down port.", label: [-85.6, 30.1], description: [], sources: [] },
    { id: "grassrivers", name: "Grassrivers", short: "GR", tagline: "Sawgrass and slow water.", label: [-81, 25.6], description: [], sources: [] },
    { id: "mount-kalaga", name: "Mount Kalaga National Park", short: "MK", tagline: "High ground.", label: [-82.9, 30.3], description: [], sources: [] },
  ],
  places: [
    { id: "crosstown", name: "Crosstown", type: "neighborhood", parent: "Vice City", region: "vice-city", about: "An inland neighbourhood", lng: -80.21, lat: 25.8, radiusKm: 1.5, sources: [] },
    { id: "lake-tallaloko", name: "Lake Tallaloko", type: "lake", parent: "Mount Kalaga", region: "mount-kalaga", lng: -82.8, lat: 30.2, radiusKm: 4, sources: [] },
  ],
  locations: [
    pin({ id: "tower-egg-nest", name: "The Literal Easter Egg", category: "easter-egg", region: "vice-city", area: "Top of the tallest tower in Vice City", summary: "A nest of painted eggs sits on top of the tallest tower.", steps: ["Get a helicopter.", "Land on the roof.", "Throw an egg."], tags: ["egg", "nest", "tower"], lng: -80.1918, lat: 25.7743 }),
    pin({ id: "marbelle-hotel", name: "Marbelle Hotel", category: "secret", region: "vice-city", place: "Crosstown", area: "NW 8th Street, southern Crosstown", summary: "A haunted, abandoned hotel with fog and flickering lights that nods to Silent Hill.", details: ["The lights only flicker after 10pm."], steps: ["Go in through the front.", "Climb to the top floor.", "Open the safe.", "Take the watch."], codes: [{ label: "Safe", code: "1204" }], rewards: ["Cash", "A unique watch"], tags: ["silent hill", "haunted", "hotel"], lng: -80.21, lat: 25.795 }),
    pin({ id: "brooks-boatworks-safe", name: "Brooks Boatworks Safe", category: "safe", region: "port-gellhorn", area: "Office on the left side of the main building", summary: "Gang safe in an office at the boatyard.", codes: [{ label: "Safe", code: "6823" }], steps: ["Clear the guards.", "Enter the office.", "Dial the code."], tags: ["kolt"], lng: -85.7, lat: 30.15 }),
    pin({ id: "kingpin-bowling-safe", name: "Kingpin Bowling Alley Safe", category: "safe", region: "port-gellhorn", area: "North-east office of the bowling alley", summary: "A gang safe in the bowling alley office.", codes: [{ label: "Safe", code: "0300" }], tags: ["bowling"], lng: -85.66, lat: 30.17 }),
    pin({ id: "alien-ufo", name: "Alien Abduction", category: "secret", region: "port-gellhorn", area: "A lonely road in Kelly County", summary: "Follow a trail of clothes at night to a woman in a UFO's light.", requirements: ["After Chapter 1", "Late at night"], rewards: ["The Truth Is Out There trophy"], tags: ["ufo", "alien", "abduction"], lng: -85.95, lat: 30.48 }),
    pin({ id: "skunk-ape", name: "The Skunk Ape", category: "secret", region: "grassrivers", area: "Swamps by the Pelican River", summary: "Help a cryptid hunter track Leonida's Bigfoot.", tags: ["bigfoot", "mr mangrove"], lng: -81.05, lat: 25.7 }),
    pin({ id: "kirk-ending", name: "Who Shot Mr Mangrove?", category: "story", region: "grassrivers", spoiler: true, area: "Pelican Valley", summary: "The choice at the end of the hunt.", lng: -81.1, lat: 25.72 }),
    pin({ id: "gliding-man", name: "The Gliding Man", category: "secret", region: "mount-kalaga", confidence: "theory", area: "Fire towers around the mountain", summary: "Nobody knows what the ranger logs mean yet.", tags: ["fire tower", "mystery"], lng: -83.2, lat: 30.6 }),
    pin({ id: "evergreen-cabin", name: "Evergreen Cabin", category: "secret", region: "mount-kalaga", place: "Lake Tallaloko", area: "Shore of Lake Tallaloko", summary: "A cult room and a unique knife behind a locked door.", rewards: ["Tallaloko Knife"], lng: -82.81, lat: 30.21 }),
    pin({ id: "black-fox", name: "Black Fox", category: "wildlife", region: "mount-kalaga", summary: "A rare fox for your Snapmatic album.", area: "Woods north of the lake", lng: -82.9, lat: 30.3 }),
    pin({ id: "no-map-yet", name: "Gullet Marsh Encounter", category: "story", region: null, placement: "unplaced", summary: "Something big crosses your path in a story mission.", area: "Gullet Marsh" }),
  ],
  tips: [
    { id: "lose-cops", title: "Break line of sight to lose the police", body: "Duck into a garage or an alley and wait for the stars to blink.", topic: "police", confidence: "confirmed", sources: src, addedAt: "2026-11-20" },
    { id: "floorboard-stash", title: "Bank your cash under the floorboards", body: "Money you carry can be lost. Money in the stash can't.", topic: "money", confidence: "confirmed", sources: src, addedAt: "2026-11-20" },
    { id: "manual-saves", title: "Keep a manual save before big choices", body: "Autosave only keeps one slot.", topic: "story", confidence: "reported", sources: src, addedAt: "2026-11-20" },
  ],
  news: {
    updatedAt: "2026-12-22T10:00:00Z",
    brief: { date: "2026-12-22", headline: "Patch 1.05 lands", bullets: [{ text: "A patch fixes missing saves." }, { text: "GTA Online gets a date window." }] },
    items: [
      { id: "a", title: "GTA Online for GTA 6 gets a launch window", url: "https://example.com/a", source: "IGN", publishedAt: "2026-12-22T09:00:00Z", tags: ["Online"] },
      { id: "b", title: "Patch 1.05 notes", url: "https://example.com/b", source: "VGC", publishedAt: "2026-12-21T09:00:00Z", tags: ["Patch"] },
    ],
  },
};

const brain = createBrain(DATA);
const ask = (q, ctx = {}) => brain.understand(q, { found: new Set(), center: [-80.19, 25.78], ...ctx });

test("spoken questions become the right pin", () => {
  const cases = {
    "Where's the egg nest?": "tower-egg-nest",
    "hey sol where is the literal easter egg": "tower-egg-nest",
    "Hey Saul, take me to the Marbelle Hotel": "marbelle-hotel",
    "show me the silent hill thing": "marbelle-hotel",
    "where's the haunted hotel": "marbelle-hotel",
    "find the marble hotel please": "marbelle-hotel",
    "how do I find the UFO": "alien-ufo",
    "where are the aliens": "alien-ufo",
    "where is bigfoot": "skunk-ape",
    "Evergreen cabin": "evergreen-cabin",
    "where's the tallaloko knife": "evergreen-cabin",
    "zoom into brooks boatworks": "brooks-boatworks-safe",
    "tell me about the gliding man": "gliding-man",
  };
  for (const [q, id] of Object.entries(cases)) {
    const p = ask(q);
    assert.equal(p.act.type, "pin", `${q} → ${JSON.stringify(p.act)}`);
    assert.equal(p.act.id, id, q);
  }
});

test("codes are read out, spaced for speech", () => {
  const p = ask("what's the code for the bowling alley safe?");
  assert.equal(p.act.id, "kingpin-bowling-safe");
  assert.match(p.reply.text, /0300/);
  assert.match(p.reply.speak, /0 3 0 0/);
  assert.match(ask("brooks boat works combination").reply.text, /6823/);
  assert.match(ask("What's the code?", { pinId: "marbelle-hotel" }).reply.text, /1204/);
  const all = ask("list all the safe codes");
  assert.equal(all.act.type, "list");
  assert.match(all.reply.text, /6823/);
  assert.match(all.reply.text, /0300/);
  const none = ask("what's the code for the evergreen cabin");
  assert.equal(none.act.id, "evergreen-cabin");
  assert.match(none.reply.text, /don't have a fixed code/);
});

test("follow-ups use the pin on screen", () => {
  const ctx = { pinId: "marbelle-hotel" };
  assert.match(ask("how do I do it?", ctx).reply.text, /1\. Go in through the front/);
  assert.match(ask("how do i get in there", ctx).reply.text, /step by step/);
  assert.match(ask("what do I get", ctx).reply.text, /unique watch/i);
  assert.match(ask("is it real?", ctx).reply.text, /confirmed/i);
  assert.match(ask("what time does it appear", ctx).reply.text, /10pm/i);
  assert.match(ask("what do i need", { pinId: "alien-ufo" }).reply.text, /Chapter 1/);
  assert.deepEqual(ask("route me there", ctx).act, { type: "route", to: "marbelle-hotel", from: undefined, mode: "driving" });
});

test("aspect questions with a name work from a cold start", () => {
  assert.match(ask("what do you get from the marbelle hotel").reply.text, /unique watch/i);
  assert.match(ask("how do i open the brooks boatworks safe").reply.text, /Dial the code/);
  assert.match(ask("is the gliding man real").reply.text, /theory/i);
});

test("routes keep both ends and the travel mode", () => {
  assert.deepEqual(ask("Route me from the egg nest to the Marbelle Hotel").act, { type: "route", from: "the egg nest", to: "the marbelle hotel", mode: "driving" });
  assert.deepEqual(ask("directions to Ocean Drive").act, { type: "route", to: "ocean drive", from: undefined, mode: "driving" });
  assert.deepEqual(ask("walk me to the marbelle hotel").act, { type: "route", to: "the marbelle hotel", from: undefined, mode: "walking" });
  assert.deepEqual(ask("plot a route to the bowling alley from ocean drive on foot").act, { type: "route", to: "the bowling alley", from: "ocean drive", mode: "walking" });
  assert.equal(ask("clear the route").act.cmd, "clear-route");
  // Where they start, before or after where they're going, or with "there" for what's open.
  const ctx = { pinId: "marbelle-hotel" };
  for (const q of ["route me there from Vice City", "take me there from Vice City", "directions from Vice City", "how do I get there from Vice City", "how far is it from Vice City"])
    assert.deepEqual(ask(q, ctx).act, { type: "route", to: "marbelle-hotel", from: "vice city", mode: "driving" }, q);
  assert.deepEqual(ask("take me there", { placeOpen: "here" }).act, { type: "route", to: "here", from: undefined, mode: "driving" });
  assert.deepEqual(ask("how far is the Marbelle Hotel from the egg nest").act, { type: "route", to: "the marbelle hotel", from: "the egg nest", mode: "driving" });
  assert.match(ask("directions from Vice City").reply.text, /^Where to\?/);
  assert.match(ask("take me there").reply.text, /^Where do you want to go\?/);
  // Worded the same, but not about a trip.
  for (const q of ["how do I get to the safe from the back door", "how do I get from chapter 1 to chapter 2"]) assert.notEqual(ask(q).act.type, "route", q);
});

test("lists filter by category, region and place", () => {
  // Only one fits, so it opens instead of a list of one.
  assert.deepEqual(ask("show me all the easter eggs in vice city").act, { type: "pin", id: "tower-egg-nest" });
  assert.deepEqual(ask("any animals near mount kalaga").act, { type: "pin", id: "black-fox" });
  const pg = ask("what secrets are in port gel horn");
  assert.equal(pg.act.type, "list");
  assert.ok(pg.act.ids.includes("brooks-boatworks-safe") && pg.act.ids.includes("alien-ufo"));
  assert.deepEqual(ask("what's in crosstown").act, { type: "gameplace", id: "crosstown" });
  const safes = ask("safes").act;
  assert.deepEqual([safes.type, safes.category, safes.ids.sort()], ["list", "safe", ["brooks-boatworks-safe", "kingpin-bowling-safe"]]);
  const creepy = ask("show me creepy secrets");
  assert.ok(creepy.act.ids.includes("marbelle-hotel") && !creepy.act.ids.includes("black-fox"));
});

test("regions open with what's left to find", () => {
  const p = ask("tell me about Vice City", { found: new Set(["tower-egg-nest"]) });
  assert.deepEqual(p.act, { type: "region", id: "vice-city" });
  assert.match(p.reply.text, /2 pins here, 1 still to find/);
  assert.equal(ask("mount calaga").act.id, "mount-kalaga");
});

test("news, tips and new finds", () => {
  assert.match(ask("What's new today?").reply.text, /Patch 1\.05 lands/);
  assert.match(ask("any news about gta online").reply.text, /launch window/);
  assert.equal(ask("newest secrets").act.type, "list");
  assert.match(ask("how do I lose the cops").reply.text, /line of sight/i);
  assert.match(ask("give me a money tip").reply.text, /floorboards/i);
  assert.match(ask("where should i keep my cash").reply.text, /floorboards/i);
  assert.ok(ask("give me a tip").reply.text.length > 20);
});

test("found it, progress and what's next", () => {
  const p = ask("I found it", { pinId: "marbelle-hotel" });
  assert.deepEqual(p.act, { type: "found", ids: ["marbelle-hotel"], found: true });
  assert.match(p.reply.text, /1 of 11/);
  assert.equal(ask("mark the skunk ape as done").act.ids[0], "skunk-ape");
  assert.equal(ask("i already did the marbelle hotel").act.ids[0], "marbelle-hotel");
  assert.equal(ask("unmark the marbelle hotel", { found: new Set(["marbelle-hotel"]) }).act.found, false);
  assert.match(ask("how many have I found", { found: new Set(["marbelle-hotel"]) }).reply.text, /1 of 11/);
  assert.notEqual(ask("where can i find the ufo").act.type, "found");
});

test("hunts scale with the time you have and skip what's found", () => {
  const p = ask("I've got 30 minutes, plan me a hunt in Port Gellhorn", { found: new Set(["alien-ufo"]) });
  assert.equal(p.act.type, "hunt");
  assert.deepEqual([...p.act.ids].sort(), ["brooks-boatworks-safe", "kingpin-bowling-safe"]);
  assert.equal(ask("what should I do next?").act.type, "hunt");
  const list = ["marbelle-hotel", "tower-egg-nest"];
  const next = ask("next one", { list, listPos: 0 });
  assert.equal(next.act.id, "tower-egg-nest");
  assert.equal(next.remember.listPos, 1);
  assert.equal(ask("the second one", { list }).act.id, "tower-egg-nest");
  assert.match(ask("next", { list, listPos: 1 }).reply.text, /end of that list/);
});

test("spoilers wait for a yes", () => {
  const p = ask("who shot mr mangrove");
  assert.equal(p.remember.spoilerFor, "kirk-ending");
  assert.doesNotMatch(p.reply.text, /choice at the end/);
  const yes = ask("yes spoil it", { spoilerFor: "kirk-ending", pinId: "kirk-ending" });
  assert.match(yes.reply.text, /choice at the end/);
  assert.equal(ask("no thanks", { spoilerFor: "kirk-ending" }).remember.spoilerFor, null);
});

test("real streets go to the street search, nonsense gets an honest no", () => {
  assert.deepEqual(ask("zoom into Ocean Drive").act, { type: "place", query: "ocean drive" });
  assert.deepEqual(ask("take me to 1400 Collins Avenue").act, { type: "place", query: "1400 collins avenue" });
  const p = ask("what is the capital of mongolia");
  assert.equal(p.act.type, "none");
  assert.match(p.reply.text, /don't have that charted/);
});

test("map controls and small talk don't trigger a search", () => {
  assert.equal(ask("zoom in").act.cmd, "in");
  assert.equal(ask("zoom out").act.cmd, "out");
  assert.equal(ask("reset the map").act.cmd, "reset");
  assert.equal(ask("stop").act.type, "hush");
  assert.equal(ask("thanks").act.type, "none");
  assert.equal(ask("hello").act.type, "none");
  assert.equal(ask("").act.type, "none");
  assert.equal(ask("what can you do").act.type, "none");
});

test("every reply is non-empty and never says undefined", () => {
  const qs = ["surprise me", "something creepy", "what's nearby", "nearby safes", "my progress", "crew pass", "is this the official map", "asdf qwer", "code", "tips", "news", "plan", "the last one", "how do i do it", "yes"];
  for (const q of qs)
    for (const ctx of [{}, { pinId: "marbelle-hotel" }, { pinId: "no-map-yet" }, { found: new Set(DATA.locations.map((l) => l.id)) }]) {
      const p = ask(q, ctx);
      assert.ok(p.reply.text.length > 3, q);
      assert.doesNotMatch(`${p.reply.text} ${p.reply.speak ?? ""} ${(p.reply.chips ?? []).join(" ")}`, /undefined|null|NaN|\[object/, `${q}: ${p.reply.text}`);
    }
});

test("search forgives slips but keeps exact names on top", () => {
  assert.equal(editDistance("marbel", "marbelle", 2), 2);
  assert.equal(editDistance("teh", "the", 1), 1);
  assert.deepEqual(contentWords("Where are the murals in Little Cuba?"), ["mural", "little", "cuba"]);
  const idx = new TextIndex(DATA.locations, (l) => [{ text: l.name, weight: 4, name: true }, { text: l.summary, weight: 1 }]);
  assert.equal(idx.search("evrgreen cabbin")[0].ref.id, "evergreen-cabin");
  assert.equal(plainText("Where's the nest? I'm lost, don't know"), "where is the nest i am lost dont know");
});

test("a hunt's stops are ordered without zig-zags", () => {
  const stops = [
    { id: "far", lng: -80, lat: 28 },
    { id: "near", lng: -80, lat: 25.1 },
    { id: "mid", lng: -80, lat: 26.5 },
  ];
  assert.deepEqual(orderStops(stops, [-80, 25]).map((s) => s.id), ["near", "mid", "far"]);
  assert.ok(pathKm(orderStops(stops, [-80, 25])) <= pathKm(stops));
});

test("'how far is it' is about the route on the map, and never passes off real miles as the game's", () => {
  const drive = { trip: { to: "Wasteland Off-Road", distance: "11 mi", time: "about 20 min" } };
  for (const q of ["how far is it?", "how long will it take", "How long's the drive?", "how far away is that"]) assert.match(ask(q, drive).reply.text, /11 mi.*real Florida roads/, q);
  assert.match(ask("how long will this take", { trip: { stops: 3 } }).reply.text, /roughly 30 minutes for all 3/);
  assert.match(ask("how long is the hunt", { trip: { stops: 12 } }).reply.text, /roughly 2 hours/);
  assert.match(ask("how far is it", { pinId: "marbelle-hotel" }).reply.chips[0], /Route me there/);
  // Still about progress, or about something else entirely.
  assert.doesNotMatch(ask("how far am I?", drive).reply.text, /Florida roads/);
  assert.doesNotMatch(ask("how long is the story", drive).reply.text, /Florida roads/);
});

test("a street address is looked up by its real name, and never answered with a find", () => {
  const brain = createBrain(DATA);
  const ask = (q) => brain.understand(q, { found: new Set(), center: [-80.2, 25.78] }).act;
  assert.deepEqual(ask("where's 1200 Collins Avenue Miami Beach"), { type: "place", query: "1200 collins avenue miami beach" });
  assert.deepEqual(ask("Hey Sol, show me 5th Street, Miami Beach"), { type: "place", query: "5th street miami beach" });
});

test("the game's town names become real ones for an address", () => {
  assert.equal(realAddress("1200 Collins Avenue, Vice Beach"), "1200 Collins Avenue, Miami Beach");
  assert.equal(realAddress("Key Lento marina"), "Key Largo marina");
  assert.equal(realAddress("Ocean Drive"), "Ocean Drive");
});

test("what's there to do: activities count wherever they have a branch", () => {
  const cinemas = pin({
    id: "cinemas", name: "Movie theaters", category: "activity", region: "vice-city", summary: "Buy a ticket and watch a film.", area: "Two towns", lng: -80.2, lat: 25.81,
    points: [
      { name: "Crosstown Cinema", place: "Crosstown", lng: -80.2, lat: 25.81 },
      { name: "Gellhorn Drive-in", place: "Port Gellhorn", lng: -85.6, lat: 30.1 },
    ],
  });
  const golf = pin({ id: "golf", name: "A round of golf", category: "activity", region: "vice-city", summary: "Nine holes by the airport.", area: "West of Crosstown", lng: -80.3, lat: 25.8 });
  const town = { id: "gellhorn-town", name: "Port Gellhorn", type: "town", region: "port-gellhorn", lng: -85.6, lat: 30.1, radiusKm: 5, sources: [] };
  const withFun = createBrain({ ...DATA, places: [...DATA.places, town], locations: [...DATA.locations, cinemas, golf] });
  const say = (q) => withFun.understand(q, { found: new Set(), center: [-80.19, 25.78] });
  for (const q of ["what is there to do in Vice City", "What's there to do in Vice City?", "things to do in vice city", "what can I do in Vice City", "any minigames in Vice City"]) {
    assert.deepEqual([...(say(q).act.ids ?? [])].sort(), ["cinemas", "golf"], q);
  }
  // "Besides missions" isn't a question about missions.
  assert.deepEqual([...(say("what is there to do besides missions?").act.ids ?? [])].sort(), ["cinemas", "golf"]);
  assert.deepEqual([...(say("anything to do between the story missions in Vice City").act.ids ?? [])].sort(), ["cinemas", "golf"]);
  // One place with one thing to do: straight to it.
  assert.deepEqual(say("anything to do in Port Gellhorn?").act, { type: "pin", id: "cinemas" });
  // Nothing there: say so, then the closest ones.
  const none = say("fun things to do near Lake Tallaloko");
  assert.match(none.reply.text, /^Nothing charted right in Lake Tallaloko\./);
  assert.deepEqual(none.act.ids, ["cinemas", "golf"]);
  // Words that only look like it.
  assert.equal(say("what to do next").act.type, "hunt");
  assert.notEqual(say("where can I find a sports car").act.category, "activity");
});

test("a wanted car: the whole list, or the entry that says the most about one", () => {
  const list = pin({
    id: "fence-list", name: "Randy's wish list: all 5 cars", category: "money", region: "vice-city", summary: "Randy pays for five cars.", tags: ["randy's cars"], lng: -80.28, lat: 25.82,
    points: [
      { name: "Truffade Thrax", place: "Dalton Island", see: "island-thrax", lng: -80.14, lat: 25.76 },
      { name: "Pegassi Tempesta", place: "Lake Tallaloko", see: "gold-tempesta", lng: -81.65, lat: 30.68 },
      { name: "Ubermacht Cypher", place: "Southside", area: "Outside the dealer", lng: -80.35, lat: 25.61 },
      { name: "Mamba GT", place: "Leaf Links", lng: -80.14, lat: 25.87 },
      { name: "Pfister Neon", place: "Belville", lng: -80.66, lat: 26.68 },
    ],
  });
  const rewards = pin({
    id: "gifts", name: "Vehicles you get as rewards", category: "vehicle", region: "vice-city", summary: "Special vehicles for finishing jobs.", lng: -80.2, lat: 25.77,
    points: [
      { name: "Randy's surprise car", place: "Balsero", lng: -80.28, lat: 25.82 },
      { name: "Yago's Elegy", place: "Salton", lng: -80.29, lat: 25.76 },
    ],
  });
  const own = [
    pin({ id: "island-thrax", name: "Randy's Thrax on Dalton Island", category: "vehicle", region: "vice-city", summary: "The last car on the list.", lng: -80.14, lat: 25.76 }),
    pin({ id: "custom-thrax", name: "Andrew's custom Thrax", category: "vehicle", region: "vice-city", summary: "An upgraded one with no tracker.", lng: -80.13, lat: 25.8 }),
    pin({ id: "gold-tempesta", name: "Pegassi Tempesta, plain or gold", category: "vehicle", region: "vice-city", summary: "The gold one is a standout.", lng: -80.12, lat: 25.81 }),
    pin({ id: "yago", name: "Yago the street racer", category: "mission", region: "vice-city", summary: "Teach Yago to race.", missable: true, requirements: ["One race is only there for a limited time"], lng: -80.3, lat: 25.76 }),
  ];
  const tequesta = { id: "tequesta", name: "Tequesta", type: "neighborhood", region: "vice-city", lng: -80.19, lat: 25.76, radiusKm: 1, sources: [] };
  const cars = createBrain({ ...DATA, places: [...DATA.places, tequesta], locations: [...DATA.locations, list, rewards, ...own], goals: { updatedAt: "2026-12-22", sources: [], completion: [], trophies: [] } });
  const say = (q, ctx = {}) => cars.understand(q, { found: new Set(), center: [-80.19, 25.78], ...ctx });
  // Several cars asked for: the list, not the one car with Randy's name on it.
  for (const q of ["where are Randy's cars", "randys cars", "Randy's wish list"]) assert.equal(say(q).act.id, "fence-list", q);
  assert.deepEqual(say("Randy's surprise car").act, { type: "pin", id: "gifts", item: 0 });
  // One car: its own entry when it has one, else its line in the list.
  assert.deepEqual(say("where is the tempesta").act, { type: "pin", id: "gold-tempesta" });
  assert.deepEqual(say("where is the cypher").act, { type: "pin", id: "fence-list", item: 2 });
  assert.deepEqual([...say("thrax").act.ids].sort(), ["custom-thrax", "island-thrax"]);
  // Finding one still ticks it on the list.
  assert.deepEqual(say("found the cypher").act.ids, ["fence-list/2"]);
  // "Missable" is about Yago's missions, not his car.
  const missable = say("is Yago missable?");
  assert.equal(missable.act.id, "yago");
  assert.match(missable.reply.text, /^Yes\. One race is only there for a limited time\./);
});

test("planes and boats find their own entries, and two of a kind are both offered", () => {
  const more = [
    pin({ id: "aircraft", name: "Special planes and helicopters", category: "vehicle", region: "grassrivers", summary: "Thirteen aircraft to fly home.", lng: -81, lat: 25.6 }),
    pin({ id: "boats", name: "Special boats and airboats", category: "vehicle", region: "leonida-keys", summary: "Seventeen boats.", lng: -80.4, lat: 25.1 }),
    pin({ id: "north-range", name: "Rodgers Shooting Range", category: "activity", region: "port-gellhorn", summary: "Six ranges for a small fee.", lng: -85.6, lat: 30.3 }),
    pin({ id: "city-range", name: "Griffin Shooting Range", category: "activity", region: "vice-city", summary: "Six obstacle courses.", lng: -80.29, lat: 25.83 }),
    pin({ id: "farm-lab", name: "Farm lab safe", category: "safe", region: "ambrosia", summary: "Upstairs in a biker lab.", rewards: ["Chronic Vatra submachine gun"], lng: -80.9, lat: 26.7 }),
  ];
  const tail = { id: "tail", title: "Aim for the tail of a police helicopter", body: "Hit the small rotor and the helicopter spins out.", topic: "police", confidence: "confirmed", sources: src, addedAt: "2026-11-20" };
  const wide = createBrain({ ...DATA, tips: [...DATA.tips, tail], locations: [...DATA.locations, ...more] });
  const say = (q) => wide.understand(q, { found: new Set(), center: [-80.19, 25.78] });
  for (const q of ["where can I find a helicopter", "how do I get a helicopter", "helicopters"]) assert.equal(say(q).act.id, "aircraft", q);
  assert.equal(say("I need a boat").act.id, "boats");
  assert.match(say("how do I shoot down a police helicopter").reply.text, /tail/);
  const two = say("where is the shooting range");
  assert.deepEqual([...two.act.ids].sort(), ["city-range", "north-range"]);
  assert.match(two.reply.text, /^There are two: .+ and .+\. Which one\?$/);
  assert.equal(say("Griffin shooting range").act.id, "city-range");
  // A reward by its full name leads to the find that gives it, however few words the others share.
  assert.equal(say("how do I get the Chronic Vatra submachine gun").act.id, "farm-lab");
});

test("a find of its own beats one line of a list that shares its words", () => {
  const at = { region: "vice-city", lng: -80.2, lat: 25.8 };
  const extra = [
    pin({ ...at, id: "stones", name: "Quiet Pines: the stones that hum", category: "secret", place: "Quiet Pines", summary: "Four stones in a care home." }),
    pin({
      ...at, id: "pool", name: "Pool tables", category: "activity", summary: "Bars and homes with a pool table.",
      points: [
        { name: "Quiet Pines", place: "Quiet Pines", lng: -80.2, lat: 25.8 },
        { name: "The Rusty Nail", place: "Harbor", lng: -80.3, lat: 25.7 },
        { name: "Airport bar", place: "Harbor", lng: -80.31, lat: 25.71 },
      ],
    }),
    pin({ ...at, id: "airports", name: "Airports and airstrips", category: "service", summary: "Free planes.", lng: -80.4 }),
    pin({ ...at, id: "lab-codes", name: "Brian's lockup", category: "safe", summary: "A door code from the mission Lab Fees.", tags: ["lab fees"], codes: [{ label: "Door", code: "1234" }] }),
    pin({ ...at, id: "last-lab", name: "Tyrone's last lab job", category: "mission", summary: "He pays back the fees you lost." }),
    pin({ ...at, id: "mine", name: "The blood trail in the gold mine", category: "secret", summary: "A trail nobody has followed." }),
    pin({ ...at, id: "gold", name: "Gold bars", category: "collectible", summary: "Gold hidden in walls." }),
    pin({
      ...at, id: "odd-rides", name: "Gellhorn odd rides", category: "vehicle", summary: "Four rides, one of them a monster truck.", tags: ["monster truck"],
      points: [
        { name: "Big Marshall", place: "Gellhorn", area: "Monster truck behind the diner", lng: -80.21, lat: 25.81 },
        { name: "Chrome Duster", place: "Gellhorn", area: "On the airstrip", lng: -80.22, lat: 25.82 },
        { name: "Rusty Bison", place: "Gellhorn", area: "By the pier", lng: -80.23, lat: 25.83 },
        { name: "Pink Faggio", place: "Gellhorn", area: "On the roof", lng: -80.24, lat: 25.84 },
      ],
    }),
    pin({
      ...at, id: "buyers", name: "Who buys stolen goods", category: "money", summary: "Two people who pay cash.",
      points: [
        { name: "Randy", place: "Balsero", area: "Workshop by the river", lng: -80.28, lat: 25.82 },
        { name: "Moses", place: "Gellhorn", area: "Cars only", lng: -80.29, lat: 25.83 },
      ],
    }),
    pin({ ...at, id: "wish-list", name: "Randy's wish list: all 22 cars", category: "money", summary: "Randy pays for 22 cars." }),
    pin({ ...at, id: "jumps", name: "130 stunt jumps: where to start", category: "activity", summary: "There are 130 jumps." }),
    pin({ ...at, id: "bret", name: "Bret's hunting jobs", category: "mission", summary: "A friend with a hunting business.", tags: ["hunt"] }),
    pin({ ...at, id: "ink", name: "Tattoo shops", category: "service", summary: "Where to get a tattoo." }),
  ];
  const b = createBrain({ ...DATA, places: [...DATA.places, { id: "quiet-pines", name: "Quiet Pines", type: "landmark", region: "vice-city", lng: -80.2, lat: 25.8, radiusKm: 0.3, sources: [] }], locations: [...DATA.locations, ...extra] });
  const say = (q, ctx = {}) => b.understand(q, { found: new Set(), center: [-80.19, 25.78], ...ctx });

  assert.deepEqual(say("I found Quiet Pines").act, { type: "found", ids: ["stones"], found: true }, "the find, not the pool table in there");
  const cases = {
    "where is the airport": { type: "pin", id: "airports" },
    "lab fees": { type: "pin", id: "lab-codes" },
    "where is the gold mine": { type: "pin", id: "mine" },
    // One thing in a set, even if the set is what mentions it.
    "how do I get a monster truck": { type: "pin", id: "odd-rides", item: 0 },
    // A person is where they are. Their list is something else.
    "where is Randy": { type: "pin", id: "buyers", item: 0 },
    "Randy's wish list": { type: "pin", id: "wish-list" },
    "how many stunt jumps are there": { type: "pin", id: "jumps" },
    "how many stunt jumps are there in total?": { type: "pin", id: "jumps" },
    // Shooting game and getting a tattoo aren't a tour of secrets.
    "where can I hunt": { type: "pin", id: "bret" },
    "where do I go for a tattoo": { type: "pin", id: "ink" },
  };
  for (const [q, act] of Object.entries(cases)) assert.deepEqual(say(q).act, act, q);
  assert.equal(say("plan me a hunt").act.type, "hunt");
  assert.equal(say("where do I start").act.type, "hunt");
  assert.equal(say("how many safes are there").act.type, "list");
  // No street is called Surfing.
  assert.equal(say("where can I go surfing").act.type, "none");
});
