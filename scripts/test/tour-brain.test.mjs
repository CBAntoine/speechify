import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTourGuide, nextContext } from "../../src/lib/tour-brain.ts";

const map = JSON.parse(readFileSync(new URL("../../data/maps/south-beach.json", import.meta.url), "utf8"));
const guide = createTourGuide(map);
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
  assert.deepEqual(ids("somewhere for the kids").sort(), ["botanical-garden", "lummus-park", "south-pointe-park"], "the garden is tagged family");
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

// ---------- A map spread over a region, with areas and opening hours ----------
const place = (name, kind, area, lng, lat, more = {}) => ({ id: name.toLowerCase().replace(/[^a-z]+/g, "-"), name, kind, area, address: `${name} Rd`, line: `All about ${name}.`, tags: [], lng, lat, ...more });
const region = {
  town: "the coast",
  travel: "driving",
  timezone: "America/New_York",
  owner: { name: "Coast Trust" },
  places: [
    place("Lighthouse", "sight", "North Shore", -80, 27, { hours: "Mo-Su 09:00-17:00", tags: ["kids", "free"] }),
    place("Crab Shack", "food", "North Shore", -80.02, 27.03, { hours: "We-Su 12:00-22:00", link: { label: "Book", url: "https://example.org" } }),
    place("Marble Museum", "museum", "Harbour Town", -80.4, 26.4, { hours: "Tu-Sa 10:00-17:00" }),
    place("Noodle Bar", "food", "Harbour Town", -80.41, 26.41),
    place("Toilets by the pier", "help", "Harbour Town", -80.42, 26.42),
  ],
};
const TUESDAY_11AM = () => new Date("2026-12-22T16:00:00Z");
const drive = createTourGuide(region, TUESDAY_11AM);
const at = (q, ctx) => drive.answer(q, ctx);

test("knows the parts of a bigger map", () => {
  assert.equal(at("what's in Harbour Town?").ids.length, 3);
  assert.deepEqual(at("where can I eat in harbour town").ids, ["noodle-bar"]);
  assert.match(at("where can I eat in harbour town").text, /one place to eat in Harbour Town/);
  assert.equal(at("show me everything").ids.length, 5);
  const day = at("plan me a day in the north shore");
  assert.deepEqual([...day.ids].sort(), ["crab-shack", "lighthouse"]);
  assert.match(day.text, /drive for a day/);
});

test("answers questions about opening times, and only when it knows them", () => {
  assert.deepEqual(at("what's open now?").ids.sort(), ["lighthouse", "marble-museum"]);
  assert.match(at("what time does the lighthouse close").text, /Lighthouse: usually open until 5 pm\. Usual hours: every day 9 am to 5 pm/);
  assert.match(at("is the crab shack open?").text, /closed today\. It usually opens tomorrow at noon/);
  assert.match(at("is it open?", { at: "marble-museum" }).text, /Marble Museum: usually open until 5 pm/);
  assert.match(at("when does the noodle bar open").text, /don't have opening times for Noodle Bar/);
  assert.match(at("tell me about the lighthouse").text, /Usually open until 5 pm\.$/);
  assert.match(createTourGuide({ ...region, timezone: undefined }).answer("what's open now").text, /don't have opening times/);
});

test("works from where the visitor is standing, once they've said so", () => {
  const me = { lng: -80.4, lat: 26.39 };
  assert.equal(at("what's near me?").needs, "location");
  assert.equal(at("what's near me?", { me }).ids[0], "marble-museum");
  assert.match(at("what's near me?", { me }).text, /Closest to you: Marble Museum/);
  assert.equal(at("where's the nearest toilet to me", { me }).ids[0], "toilets-by-the-pier");
  const way = at("take me to the noodle bar", { me });
  assert.deepEqual([way.route, way.fromMe, way.ids], [true, true, ["noodle-bar"]]);
  assert.equal(at("how do I get there?", { at: "lighthouse" }).needs, "location");
  assert.deepEqual(at("how do I get there?", { at: "lighthouse", me }).ids, ["lighthouse"]);
  assert.match(at("what's near me?", { me: { lng: -113.5, lat: 53.5 } }).text, /long way from the coast/);
});

test("travel times fit the way people travel", () => {
  assert.match(at("how far is it from the lighthouse to the marble museum").text, /about (an hour|an hour and a half) by car/);
  assert.match(at("how far is the crab shack from the lighthouse").text, /about \d+ minutes by car/);
  assert.match(guide.answer("how far is the pier from lincoln road").text, /minutes on foot/);
});

test("small talk doesn't confuse it", () => {
  assert.match(at("thanks!").text, /welcome/);
  assert.match(at("who made this map?").text, /Coast Trust/);
  assert.match(at("any places to stay?").text, /don't know any places to stay/);
  assert.match(at("is there an atm?").text, /anything about an ATM/);
  assert.equal(at("somewhere free").ids[0], "lighthouse");
  assert.equal(at("show me the museums").ids[0], "marble-museum", '"show me" isn\'t about shows');
});

test("keeps track of what the conversation is about", () => {
  let ctx = { at: null, walk: [] };
  const say = (q) => {
    const a = guide.answer(q, ctx);
    ctx = nextContext(ctx, a);
    return a;
  };
  say("plan me a walk of the museums");
  assert.equal(ctx.walk.length, 2, "even a two-stop walk can be followed");
  assert.deepEqual(say("next stop").ids, [ctx.walk[1]]);
  assert.match(say("next stop").text, /last stop/);
  say("walk me to the pier from lincoln road");
  assert.equal(ctx.at, "south-pointe-pier", "after directions, talk is about where you're going");
  assert.match(say("where are the toilets?").text, /South Pointe Park, at 1 Washington Avenue/);
  assert.match(say("any other toilets?").text, /South Pointe Park is one, and the next closest is/);
  say("show me everything");
  assert.equal(ctx.at, null);
  assert.ok(say("what about hotels").ids.includes("casa-casuarina"), "found by its tag");
  say("tell me about Lincoln Road");
  assert.match(say("where can I eat").text, /Lincoln Road Mall|Española Way, between 14th/);
  assert.match(guide.answer("is there parking?").text, /don't know anything about parking/);
});

test("knows what people call a place once they've seen its name", () => {
  const P = (id, name, kind, lng, lat) => ({ id, name, kind, address: "", line: "It's here.", tags: [], lng, lat });
  const whitby = createTourGuide({
    town: "Whitby",
    places: [P("abbey", "Whitby Abbey", "sight", -0.606, 54.488), P("magpie", "The Magpie Cafe", "food", -0.616, 54.49), P("cook", "Captain Cook Memorial Museum", "museum", -0.613, 54.485), P("way", "Cleveland Way", "outdoors", -0.61, 54.492)],
  });
  const ask = (q, ctx) => whitby.answer(q, ctx);
  assert.deepEqual(ask("take me from there to the abbey", { at: "magpie", walk: [] }).ids, ["magpie", "abbey"]);
  assert.deepEqual(ask("take me from there to the abbey", { at: "magpie", walk: [], me: { lng: -0.62, lat: 54.487 } }).ids, ["magpie", "abbey"], "not from where they're standing");
  assert.deepEqual(ask("how far is it from the museum to the cafe").ids, ["cook", "magpie"]);
  assert.deepEqual(ask("tell me about the abbey").ids, ["abbey"]);
  assert.deepEqual(ask("show me the way to the abbey", { at: "cook", walk: [] }).ids, ["cook", "abbey"], '"the way" isn\'t Cleveland Way');
  assert.deepEqual(ids("tell me about the diner"), ["11th-street-diner"]);
  assert.ok(ids("where are the museums").length > 1, "two museums, so no short name for either");
});

// ---------- The driving demo, with the questions that first went wrong on it ----------
const miami = JSON.parse(readFileSync(new URL("../../data/maps/miami-drive.json", import.meta.url), "utf8"));
const car = createTourGuide(miami, () => new Date("2026-12-22T18:00:00Z")); // a Tuesday, 1 pm
const go = (q, ctx) => car.answer(q, ctx);

test("knows a place by the word that sets it apart, and an area by its name", () => {
  assert.deepEqual(go("how far is it from Wynwood to Vizcaya").ids, ["wynwood-walls", "vizcaya-museum-and-gardens"]);
  const far = go("how long is the drive from south beach to key biscayne");
  assert.deepEqual(far.ids, ["ocean-drive", "cape-florida-lighthouse"]);
  assert.match(far.text, /Cape Florida Lighthouse in Key Biscayne is about \d+ minutes by car from Ocean Drive in South Beach/);
  assert.equal(go("take me to Little Havana").ids[1], "domino-park", "the place that also goes by the area's name");
  assert.equal(go("take me to the pier").ids[1], "south-pointe-park", "known by its nickname");
  assert.deepEqual(go("where can I go in south beach").ids, ["ocean-drive", "south-pointe-park", "lincoln-road"], "in, not to");
  assert.equal(go("what's near Bayside").ids.length, 4);
  assert.match(go("what's near Bayside").text, /Closest to Bayside Marketplace: Freedom Tower \(\d+ min walk\)/, "next door isn't worth driving to");
});

test("lists what was asked for, the closest match first", () => {
  assert.deepEqual(go("where can the kids swim?").ids, ["venetian-pool"], "both, not either");
  assert.equal(go("where can we get lunch").ids[0], "versailles-restaurant", "a restaurant before a park with coffee");
  assert.ok(!go("where can we get lunch").ids.includes("domino-park"));
  assert.deepEqual(go("any beaches?").ids, ["ocean-drive", "cape-florida-lighthouse"]);
  assert.equal(go("I like history").ids.length, 4);
  assert.match(go("I like history").text, /6 places for history/);
  assert.deepEqual(go("cuban food").ids, ["versailles-restaurant"]);
  assert.match(go("where can I swim").text, /places to swim/);
  assert.match(go("somewhere free").text, /4 places that are free: Ocean Drive/);
  assert.ok(!go("somewhere free").ids.includes("freedom-tower"));
  assert.deepEqual(go("where's the best sunset").ids, ["south-pointe-park"], "not every place with a view");
  assert.deepEqual(go("things to do in downtown").ids, ["freedom-tower", "bayside-marketplace", "perez-art-museum-miami"]);
});

test("is straight about what it doesn't have", () => {
  assert.match(go("where can I get pizza").text, /^Nothing here is marked "pizza", but I know 4 places to eat: Versailles/);
  assert.match(go("where can I eat in Wynwood").text, /don't know any places to eat in Wynwood\. The closest is Bayside Marketplace, about \d+ minutes away by car/);
  assert.match(go("where can I eat near Wynwood").text, /4 places to eat\. Nearest to Wynwood: Bayside Marketplace/);
  for (const q of ["where can I park", "can we park near bayside?", "where to park the car"]) assert.match(go(q).text, /don't know anything about parking/, q);
  assert.match(go("is there wheelchair access at vizcaya").text, /don't have Vizcaya Museum and Gardens down as a place with wheelchair access, so check the link/);
  assert.match(go("is it good for kids?", { at: "venetian-pool" }).text, /^Venetian Pool is a place for kids/);
  assert.match(go("how much are tickets for vizcaya").text, /don't have prices for Vizcaya Museum and Gardens, but the link below/);
  assert.match(go("is it raining?", { at: "vizcaya-museum-and-gardens" }).text, /can't see the weather/);
  assert.match(go("tell me about dolphins", { at: "vizcaya-museum-and-gardens" }).text, /won't guess/);
});

test("answers for the day somebody asks about", () => {
  assert.match(go("is vizcaya open today").text, /closed today\. It usually opens tomorrow at 9:30 am/);
  assert.match(go("is vizcaya open tomorrow").text, /usually open tomorrow, 9:30 am to 4:30 pm/);
  assert.match(go("is it closed on Tuesdays", { at: "vizcaya-museum-and-gardens" }).text, /closed today/);
  assert.match(go("what's open on Christmas Day").text, /None of the 5 places .* open on December 25/);
  assert.match(go("what's open on January 1st").text, /open on January 1: (Vizcaya|Wynwood)/);
  assert.deepEqual(go("what's open tonight").ids, ["little-haiti-cultural-complex"]);
  assert.equal(go("what's open near me?").needs, "location");
  const history = go("plan me a history tour");
  assert.ok(!history.ids.includes("vizcaya-museum-and-gardens"), "it's shut on Tuesdays");
  assert.match(history.text, /left out Vizcaya Museum and Gardens and The Barnacle Historic State Park, which are closed today/);
  assert.ok(go("plan me a history tour tomorrow").ids.includes("vizcaya-museum-and-gardens"));
  assert.match(go("plan me an hour and a half").text, /about an hour and a half/);
  for (const q of ["we have a day, what should we see?", "make it a whole day", "one day in Miami"]) assert.ok(go(q).plan, q);
  assert.match(go("we've got the afternoon").text, /^Here's a drive for about 4 hours/);
  assert.match(go("a couple of hours").text, /about 2 hours/);
  assert.match(go("what's open tomorrow evening?").text, /^Usually open tomorrow evening: Little Haiti Cultural Complex \(until 9 pm\)/);
  assert.match(go("what's open on Friday evening?").text, /on Friday evening\./, "Christmas Day");
  // Vizcaya's own hours cover Christmas Day but not New Year's Eve.
  assert.match(go("is vizcaya open on new year's eve?").text, /9:30 am to 4:30 pm.*Holiday hours can differ, so check first\.$/);
  assert.doesNotMatch(go("is vizcaya open on christmas day?").text, /can differ/);
  assert.doesNotMatch(go("is vizcaya open tomorrow?").text, /can differ/);
});

test("starts from where the visitor is when they ask it to", () => {
  const me = { lng: -80.1937, lat: 25.7743 };
  const route = go("take me to the lighthouse");
  assert.equal(route.chips[0], "Start from where I am");
  const ctx = nextContext({}, route);
  assert.equal(go(route.chips[0], ctx).needs, "location");
  assert.deepEqual([go(route.chips[0], { ...ctx, me }).fromMe, go(route.chips[0], { ...ctx, me }).ids], [true, ["cape-florida-lighthouse"]]);
  assert.match(go(route.chips[0], { ...ctx, me: { lng: -113.5, lat: 53.5 } }).text, /long way from Miami, so I'll start from the closest place/);
  assert.equal(go("take me to the nearest museum").needs, "location");
  assert.deepEqual(go("take me to the nearest museum", { me }).ids, ["freedom-tower"]);
  assert.equal(go("take me to the nearest coffee", { at: "wynwood-walls" }).ids.length, 2);
});

test("greetings and thanks don't swallow the question", () => {
  assert.equal(go("hi, where can I eat?").ids[0], "versailles-restaurant");
  assert.equal(go("cool, take me to the lighthouse").route, true);
  assert.match(go("hello there").text, /^Hi! I know 16 places/);
  assert.match(go("great, thank you so much").text, /welcome/);
  assert.match(go("tell me about Miami").text, /I know 16 places around Miami/);
});

test("finds its way around a festival: numbered booths, gates and rows", () => {
  const spot = (id, name, kind, address, tags, lng, lat, line = "Here all day.") => ({ id, name, kind, address, tags, lng, lat, line });
  const fest = createTourGuide({
    town: "the festival",
    places: [
      spot("main", "Main Stage", "music", "by the seawall", ["music"], -80.2401, 25.7291),
      spot("river", "River Stage", "music", "next to the playground", ["music", "dance"], -80.2412, 25.73),
      spot("food", "Food Court", "food", "behind the Main Stage", ["tacos", "pizza"], -80.2405, 25.7295),
      spot("north", "North toilets", "help", "by gate A", ["toilets", "wheelchair"], -80.2397, 25.7287),
      spot("south", "South toilets", "help", "by gate B", ["toilets"], -80.2411, 25.7287),
      spot("gate-a", "Gate A", "help", "Bayshore Drive", ["entrance"], -80.2396, 25.7285),
      spot("gate-b", "Gate B", "help", "McFarlane Road", ["entrance"], -80.2413, 25.7285),
      spot("b12", "Booth 12: Glass by Ana", "shopping", "row C", ["glass"], -80.2403, 25.7293),
      spot("b120", "Booth 120: Prints by Lee", "shopping", "row K", ["prints"], -80.2407, 25.7298),
      spot("b14", "Booth 14: Pots by Sam", "shopping", "row C", ["pottery"], -80.2404, 25.7294),
    ],
  });
  const ask = (q, ctx) => fest.answer(q, ctx);
  const me = { lng: -80.241, lat: 25.7289 };
  assert.deepEqual(ask("find booth 120").ids, ["b120"], "not booth 12");
  assert.deepEqual(ask("where's booth 12").ids, ["b12"]);
  assert.deepEqual(ask("what's in row C").ids, ["b12", "b14"]);
  assert.match(ask("where are the gates").text, /I know 2 gates: Gate A, at Bayshore Drive\. Then there's Gate B/);
  assert.match(ask("where are the stages").text, /I know 2 stages: Main Stage, by the seawall/);
  assert.equal(ask("take me to the nearest toilet").needs, "location");
  assert.deepEqual(ask("take me to the nearest toilet", { me }).ids, ["south"]);
  assert.deepEqual(ask("where's the accessible toilet").ids, ["north"]);
  assert.match(ask("take me to booth 14 from gate a").text, /^Booth 14: Pots by Sam is about \d+ minutes? on foot from Gate A/);
  assert.equal(ask("I'm lost").needs, "location");
  assert.match(ask("next stop").text, /plan a walk first/);
  assert.match(ask("how far is it").text, /^Where to\?/);
});

test("never breaks, whatever it's asked", () => {
  let seed = 7;
  const pick = (xs) => xs[(seed = (seed * 48271) % 2147483647) % xs.length];
  const guides = [guide, drive, car];
  const words = "take me to the from near how far is it what where open on sunday tomorrow kids beach coffee museum plan an hour two and a half next free park pool there here in at between Wynwood pier Vizcaya lighthouse Harbour Town Lincoln Road tonight january 5 close it's 24/7 ? , ' é 99 minutes".split(" ");
  for (let i = 0; i < 6000; i++) {
    const g = pick(guides);
    const q = Array.from({ length: 1 + (i % 9) }, () => pick(words)).join(" ");
    const known = (id) => !!g.place(id);
    const at = pick([null, "lincoln-road", "lighthouse", "venetian-pool"]);
    const a = g.answer(q, { at: at && known(at) ? at : null, walk: [], me: pick([null, { lng: -80.13, lat: 25.78 }, { lng: 0, lat: 0 }]) });
    assert.ok(a.text && !/undefined|NaN|null|\[object/.test(a.text), `${q} -> ${a.text}`);
    assert.ok(a.ids.every(known), q);
    assert.equal(new Set(a.ids).size, a.ids.length, `${q} -> ${a.ids}`);
    if (a.route) assert.ok(a.ids.length > 1 || a.fromMe, `${q} -> ${a.ids}`);
  }
});
