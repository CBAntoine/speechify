import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTourGuide, nextContext, reached } from "../../src/lib/tour-brain.ts";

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
  assert.match(at("what's open at 10 pm?").text, /^None of the \d+ places I have opening times for is open at 10 pm/, "not what's open now");
  assert.match(at("is the lighthouse open at 4:30?").text, /usually open at 4:30 pm, until 5 pm\. Usual hours/);
  assert.match(at("is the lighthouse open until 8?").text, /not open until 8 pm\. Usual hours/);
  assert.match(at("is Starbucks open at 9 am?").text, /isn't one of the/);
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
  assert.match(ask("where are the gates").text, /I know 2 gates: Gate A, on Bayshore Drive\. Then there's Gate B/);
  assert.match(ask("where are the stages").text, /I know 2 stages: Main Stage, by the seawall/);
  assert.equal(ask("take me to the nearest toilet").needs, "location");
  assert.deepEqual(ask("take me to the nearest toilet", { me }).ids, ["south"]);
  assert.deepEqual(ask("where's the accessible toilet").ids, ["north"]);
  assert.match(ask("take me to booth 14 from gate a").text, /^Booth 14: Pots by Sam is about \d+ minutes? on foot from Gate A/);
  assert.equal(ask("I'm lost").needs, "location");
  assert.match(ask("next stop").text, /plan a walk first/);
  assert.match(ask("how far is it").text, /^Where to\?/);
});

// ---------- What's on: a made-up festival, June 11 to 13, 2027 (Friday to Sunday) ----------
const event = (id, name, kind, address, hours, tags = [], more = {}) => ({ id, name, kind, address, tags, line: `${name} is worth the trip.`, lng: -70.5, lat: 41.6, hours, ...more });
const harbourDays = {
  town: "the harbour",
  timezone: "America/New_York",
  kinds: [
    { id: "class", label: "workshops", one: "workshop", color: "#c2255c", words: ["workshop", "workshops", "class", "classes"] },
    { id: "talk", label: "talks", one: "talk", color: "#7a4cc9", words: ["talk", "talks"] },
  ],
  places: [
    event("stage", "Pier Stage", "music", "next to the pier", undefined, ["music"], { lng: -70.501, says: ["the stage"] }),
    event("sisters", "The Salt Sisters", "music", "Pier Stage", "2027 Jun 12 20:00-22:00", ["folk", "free"], { lng: -70.5011 }),
    event("brass", "Brass on the Beach", "music", "Pier Stage", "2027 Jun 12 16:00-18:00", ["brass", "free"], { lng: -70.5012 }),
    event("fiddle", "Fiddle workshop", "class", "Pier Stage", "2027 Jun 12 13:00-14:00; 2027 Jun 13 13:00+", ["free", "kids"], { lng: -70.5013 }),
    event("knots", "Knots workshop", "class", "3 Quay Street", "2027 Jun 13 11:00-12:00", ["kids"], { lng: -70.503 }),
    event("market", "Makers' Market", "shopping", "Quay Street", "2027 Jun 11 12:00-18:00; 2027 Jun 12-13 10:00-18:00", ["crafts"], { lng: -70.504 }),
    event("parade", "Boat parade", "sight", "Harbour Road", "2027 Jun 13 15:00+", ["boats"], { lng: -70.506 }),
    event("nets", "Mending the nets", "talk", "The Boathouse Museum", "2027 Jun 12 11:00+", ["history"], { lng: -70.5071 }),
    event("museum", "The Boathouse Museum", "museum", "9 Harbour Road", undefined, ["history"], { lng: -70.507 }),
    event("cafe", "Anchor Café", "food", "5 Quay Street", "Mo-Su 08:00-17:00", ["coffee"], { lng: -70.508 }),
    event("parking", "Harbour car park", "help", "Mill Lane", undefined, ["parking"], { lng: -70.512 }),
    event("light", "Old Lighthouse", "sight", "12 Mill Lane", undefined, ["view"], { lng: -70.511 }),
  ],
};
const askAt = (when) => {
  const g = createTourGuide(harbourDays, () => new Date(`${when}-04:00`));
  return (q, ctx) => g.answer(q, ctx);
};
const BEFORE = "2027-05-20T10:00:00"; // a Thursday, three weeks early
const FRIDAY = "2027-06-11T19:00:00";
const SATURDAY = "2027-06-12T13:30:00";
const SUNDAY = "2027-06-13T15:20:00";

test("weeks before a festival, a weekday means the festival's own", () => {
  const ask = askAt(BEFORE);
  assert.equal(ask("What's on Saturday evening?").text, "On the evening of Saturday, June 12: The Salt Sisters (8 pm to 10 pm).");
  assert.equal(ask("what's on Friday night").text, "There's nothing on the evening of Friday, June 11. Next is Makers' Market, on Friday, June 11 at noon.");
  assert.deepEqual(ask("What's on on Sunday?").ids, ["market", "knots", "fiddle", "parade"], "in the order they start");
  assert.equal(ask("What's on now?").text, "There's nothing right now. Next is Makers' Market, on Friday, June 11 at noon.");
  assert.match(ask("When is it?").text, /^It runs from Friday, June 11 to Sunday, June 13\. First up is Makers' Market, at noon\.$/);
  assert.equal(ask("Show me the schedule").text, "It runs from Friday, June 11 to Sunday, June 13. Friday has 1 thing on, Saturday 5 and Sunday 4. Which day would you like?");
  assert.deepEqual(ask("Show me the schedule").chips, ["What's on Friday?", "What's on Saturday?", "What's on Sunday?"]);
  assert.match(ask("what's on this weekend").text, /^On Saturday, June 12: .* Sunday has 4 more\.$/);
  assert.match(ask("is it open on Sunday morning").text, /^On the morning of Sunday, June 13: Makers' Market .* and Knots workshop/);
  assert.match(ask("plan me a walk on Saturday afternoon").text, /Makers' Market/, "the market is on by then");
  assert.doesNotMatch(ask("plan me a one-hour walk").text, /Market|Sisters|workshop|car park/, "today it isn't, and a car park is never a sight");
});

test("says what's on now, later and next", () => {
  const ask = askAt(SATURDAY);
  assert.equal(ask("What's on now?").text, "On now: Fiddle workshop (until 2 pm) and Makers' Market (until 6 pm).");
  assert.equal(ask("What's next?").text, "Next is Brass on the Beach, at 4 pm. Then The Salt Sisters at 8 pm.");
  assert.equal(ask("what's on tonight").text, "This evening: The Salt Sisters (8 pm to 10 pm).");
  assert.equal(ask("what's on at 5 pm").text, "At 5 pm: Makers' Market (until 6 pm) and Brass on the Beach (until 6 pm).");
  assert.equal(ask("what's on at the stage?").text, "On now at Pier Stage: Fiddle workshop (until 2 pm).");
  assert.deepEqual(ask("who's playing tomorrow").ids, ["brass"], "nobody is, so the next band");
  assert.match(ask("who's playing tonight").text, /The Salt Sisters/);
  assert.match(ask("is the parade on now").text, /^Boat parade, on Harbour Road: not right now\. Tomorrow, 3 pm\.$/);
  assert.match(ask("is the market still open").text, /^Makers' Market, on Quay Street: on now, until 6 pm\. Then tomorrow, 10 am to 6 pm\.$/);
  assert.match(ask("Tell me about the stage").text, /On there now: Fiddle workshop\.$/);
  assert.match(ask("Tell me about the museum").text, /worth the trip\.$/, "the talk there is over");
  assert.match(askAt(FRIDAY)("what's on tomorrow morning").text, /^Tomorrow morning: Makers' Market \(10 am to 6 pm\) and Mending the nets \(11 am\)\.$/);
});

test("lists classes, bands and talks with their times", () => {
  const ask = askAt(SATURDAY);
  assert.equal(ask("any workshops?").text, "I know 2 workshops: Fiddle workshop (on now, until 2 pm) and Knots workshop (tomorrow at 11 am).");
  assert.equal(ask("any workshops tomorrow?").text, "Tomorrow: Knots workshop (11 am to noon) and Fiddle workshop (1 pm).");
  assert.match(ask("any live music?").text, /^I know 2 .*, all at Pier Stage: Brass on the Beach \(4 pm\) and The Salt Sisters \(8 pm\)\.$/, "the bands, not the stage they're on");
  assert.match(ask("what time do the bands start").text, /Brass on the Beach \(4 pm\)/);
  assert.match(ask("any talks left?").text, /^I know one talk, but it's over now: Mending the nets\.$|It's over now\.$/);
  assert.match(ask("what's on for kids").text, /^On now: Fiddle workshop/);
  assert.match(ask("is the Boathouse Museum open on Saturday").text, /^I don't have opening times for The Boathouse Museum\./);
  assert.match(ask("what's open now").text, /Anchor Café until 5 pm/);
});

test("knows when it's nearly over, and when it is", () => {
  const ask = askAt(SUNDAY);
  assert.equal(ask("What's on now?").text, "On now: Boat parade (since 3 pm) and Makers' Market (until 6 pm).");
  assert.match(ask("What's next?").text, /^Nothing else starts after this\. Still on: Boat parade \(since 3 pm\) and Makers' Market \(until 6 pm\)\.$/);
  assert.equal(ask("what's on tomorrow").text, "There's nothing tomorrow. Today is the last day.");
  assert.match(ask("any workshops now?").text, /^There's nothing else like that to come\. Still on: /);
  assert.match(ask("what time does it finish").text, /^It's on until the end of today\. Today's last one is Makers' Market, 10 am to 6 pm\.$/);
  const after = askAt("2027-06-14T12:00:00");
  for (const q of ["What's on now?", "What's next?", "When is it?", "what's on tomorrow"]) assert.match(after(q).text, /^It's over now\./, q);
  assert.match(after("tell me about the parade").text, /It's over now\.$/);
  assert.match(after("where can I eat").text, /Anchor Café/, "the café is still there");
  assert.match(askAt("2028-06-01T12:00:00")("What's on now?").text, /^It's over now\./, "last year's dates don't come round again");
});

test("event questions leave everything else alone", () => {
  const ask = askAt(SATURDAY);
  assert.match(ask("where can I park?").text, /Harbour car park/);
  assert.match(ask("how do I get to the lighthouse").text, /^Old Lighthouse is about/);
  assert.match(ask("what's on Quay Street").text, /on Quay Street/, "the street, not the programme");
  assert.match(ask("what's next to the museum").text, /^Closest to The Boathouse Museum/);
  assert.match(ask("how much are tickets").text, /^I don't have prices\. What I do know is free: The Salt Sisters, Brass on the Beach and Fiddle workshop\.$/);
  assert.match(ask("how long does it take to walk to the lighthouse").text, /minutes? on foot/);
  // A town with ordinary hours never talks about a programme.
  assert.doesNotMatch(guide.answer("what's on tonight").text, /nothing this evening|over now/);
  const times = createTourGuide(harbourDays, () => new Date(`${SATURDAY}-04:00`)).times();
  assert.equal(times.sisters, "Today, 8 pm to 10 pm");
  assert.equal(times.market, "On now, until 6 pm");
  assert.equal(times.nets, "Over now");
  assert.equal(times.cafe, undefined);
});

// ---------- The owner's own tour: a set route, stop by stop ----------
const ROUTE = ["wynwood-walls", "freedom-tower", "bayside-marketplace", "domino-park", "vizcaya-museum-and-gardens"];
const touring = createTourGuide({ ...miami, start: undefined, stops: ROUTE }, () => new Date("2026-12-23T18:00:00Z")); // a Wednesday, 1 pm
/** Talks to the guide the way the page does: each answer sets the scene for the next question. */
function talk(guide, more = {}) {
  let ctx = { at: null, walk: guide.tour, stop: -1, me: null, ...more };
  const take = (a) => {
    if (a) ctx = nextContext(ctx, a);
    return a;
  };
  return {
    say: (q) => take(guide.answer(q, ctx)),
    /** The visitor moves. */
    go: (lng, lat, accuracy = 10) => {
      ctx = { ...ctx, me: { lng, lat } };
      return take(guide.arrive(ctx, accuracy));
    },
    get ctx() {
      return ctx;
    },
  };
}
const SPOT = Object.fromEntries(miami.places.map((p) => [p.id, [p.lng, p.lat]]));

test("leads people along the owner's own route", () => {
  assert.equal(touring.start[0], "Start the tour");
  assert.match(touring.answer("hello").text, /This tour has 5 stops around Miami\. Say "start the tour"/);
  const { say } = talk(touring);
  const first = say("start the tour");
  assert.deepEqual([first.route, first.plan, first.ids], [true, true, ROUTE]);
  assert.match(first.text, /^The tour has 5 stops\. Stop 1 is Wynwood Walls, at 2516 NW 2nd Avenue\./);
  assert.match(say("next stop").text, /^Stop 2 of 5, about \d+ minutes by car: Freedom Tower\./);
  assert.match(say("what's next?").text, /^Stop 3 of 5, about \d+ minutes? by car: Bayside Marketplace\./, "by car on a driving tour, even to next door");
  assert.match(say("go back").text, /^Stop 2 of 5/);
  assert.match(say("how many stops are left?").text, /You're on stop 2 of 5, Freedom Tower\. 3 to go\. Next is Bayside Marketplace, about/);
  assert.match(say("skip to Vizcaya").text, /^Stop 5 of 5.*That's the last stop\.$/);
  assert.match(say("next stop").text, /That was the last stop/);
  assert.match(say("next stop").text, /^Stop 1 of 5: Wynwood/, "and round again");
});

test("starting the tour can be said in plenty of ways, and planning still works", () => {
  for (const q of ["start", "let's go", "begin the walk", "take the tour", "Give me a tour", "start over", "OK, start the route", "follow the trail", "I'm ready"]) assert.deepEqual([touring.answer(q).plan, touring.answer(q).ids], [true, ROUTE], q);
  for (const q of ["plan me two hours", "a two hour tour", "plan a museum tour"]) {
    const a = touring.answer(q);
    assert.ok(a.plan && a.ids.join() !== ROUTE.join(), q);
  }
  assert.ok(touring.answer("what museums are on the tour").ids.includes("freedom-tower"));
  assert.equal(touring.answer("what museums are on the tour").route, undefined);
  assert.deepEqual(touring.answer("show me the route to the lighthouse", { at: "wynwood-walls" }).ids, ["wynwood-walls", "cape-florida-lighthouse"]);
});

test("a question along the way doesn't lose anyone's place", () => {
  const { say, ctx } = talk(touring);
  assert.equal(ctx.stop, -1);
  const t = talk(touring);
  t.say("start the tour");
  t.say("next stop");
  const lunch = t.say("where can I eat?");
  assert.equal(lunch.chips[0], "Next stop", "the way back is always offered");
  t.say("tell me about Vizcaya");
  t.say("take me from Vizcaya to Domino Park");
  t.say("we want to go to a museum");
  assert.match(t.say("next stop").text, /^Stop 3 of 5/);
  assert.match(t.say("we're at Domino Park now").text, /^Stop 4 of 5: Domino Park\./, "so that's where they are");
  assert.match(t.say("say that again").text, /^Stop 4 of 5: Domino Park\./);
  assert.match(t.say("next stop").text, /^Stop 5 of 5/);
  t.say("stop the tour");
  assert.deepEqual([t.ctx.stop, t.ctx.walk], [-1, ROUTE]);
  // The same goes for a walk the guide planned itself.
  const walk = talk(guide);
  const planned = walk.say("plan me a two hour walk");
  walk.say("where can I eat?");
  assert.deepEqual(walk.say("next stop").ids, [planned.ids[1]]);
  walk.say("end the walk");
  assert.deepEqual(walk.ctx.walk, []);
  assert.match(say("next stop").text, /^Stop 1 of 5/);
});

test("knows the stops by number", () => {
  const t = talk(touring);
  t.say("start the tour");
  assert.match(t.say("stop 4").text, /^Stop 4 of 5, about \d+ minutes by car: Domino Park/);
  assert.equal(t.say("tell me about stop five").ids[0], "vizcaya-museum-and-gardens");
  assert.equal(t.ctx.stop, 3, "asking about a stop isn't going there");
  assert.match(t.say("is stop 5 open on Tuesday?").text, /Vizcaya Museum and Gardens: closed on Tuesday/);
  assert.match(t.say("how far is the last stop from the first stop").text, /Vizcaya|Wynwood/);
  assert.match(t.say("skip to the second stop").text, /^Stop 2 of 5/);
  assert.match(t.say("stop 12").text, /5 stops, so there's no stop 12/);
  assert.equal(t.ctx.stop, 1);
  assert.match(t.say("what are the stops?").text, /^The tour has 5 stops, with about .* of driving between them: Wynwood Walls, Freedom Tower/);
  assert.match(t.say("where does the tour start?").text, /starts at Wynwood Walls, at 2516 NW 2nd Avenue, and ends at Vizcaya/);
  assert.match(t.say("what time does the tour start").text, /not the times or prices/);
  assert.equal(t.say("stop").quiet, true);
  assert.equal(t.ctx.stop, 1);
});

test("speaks up when somebody reaches a stop, and only then", () => {
  const t = talk(touring);
  t.say("start the tour");
  assert.equal(t.say("hands-free").needs, "location");
  assert.equal(t.go(...SPOT["wynwood-walls"]), null, "stop 1 has been told already");
  const on = t.say("hands-free");
  assert.equal(on.handsFree, true);
  assert.match(on.text, /Next is Freedom Tower, about \d+ minutes by car/);
  assert.equal(t.go(-80.195, 25.79), null, "on the way");
  assert.match(t.say("how far is the next stop?").text, /on stop 1 of 5, Wynwood Walls, about \d+ minutes by car from here\. 4 to go\. Next is Freedom Tower, about \d+ minutes by car from here/);
  const there = t.go(-80.1899, 25.7806);
  assert.match(there.text, /^Stop 2 of 5: Freedom Tower\. .* Next is Bayside Marketplace, about \d+ minutes? by car\.$/);
  assert.equal(t.go(-80.1898, 25.7805), null, "said once");
  assert.equal(t.go(...SPOT["bayside-marketplace"], 900), null, "a wild guess at where they are doesn't count");
  assert.match(t.go(...SPOT["domino-park"]).text, /^Stop 4 of 5/, "they skipped one");
  const end = t.go(...SPOT["vizcaya-museum-and-gardens"]);
  assert.match(end.text, /That's the last stop\.$/);
  assert.equal(end.handsFree, false);
  assert.equal(t.say("turn off hands-free").handsFree, false);
  // Trying it from the other side of the continent
  assert.match(talk(touring, { me: { lng: -113.5, lat: 53.5 } }).say("hands-free").text, /long way from Miami/);
  assert.match(talk(car).say("tell me when I get there").text, /ask me to plan a drive first/);
});

test("stops close together don't claim each other's spot", () => {
  const line = [0, 60, 120, 5000].map((m) => ({ lng: m / 100_000, lat: 0 }));
  const at = (m) => ({ lng: m / 100_000, lat: 0 });
  assert.equal(reached(line, 0, at(2), 5, false), null);
  assert.equal(reached(line, 0, at(58), 5, false), 1);
  assert.equal(reached(line, 1, at(62), 5, false), null, "still at the second");
  assert.equal(reached(line, 1, at(118), 5, false), 2);
  assert.equal(reached(line, 0, at(4970), 5, false), 3, "one of the next three");
  assert.equal(reached([...line, at(9000)], 0, at(9000), 5, false), null, "but not the fourth");
  assert.equal(reached(line, -1, at(4990), 5, false), 3, "before setting off, anywhere will do");
  // Two hotels side by side, 26 m apart, with the pins 25 m back from where people walk.
  const street = (x) => ({ lng: x / 100_000, lat: 25 / 111_195 });
  const row = [-60, 0, 26].map((m) => ({ lng: m / 100_000, lat: 0 }));
  assert.equal(reached(row, 0, street(-2), 8, false), 1);
  assert.equal(reached(row, 1, street(8), 8, false), null);
  assert.equal(reached(row, 1, street(22), 8, false), 2);
  // Two stops in one building: the second can follow as soon as the first is told.
  assert.equal(reached([at(0), at(0), at(900)], 0, at(3), 8, false), 1);
  assert.equal(reached([at(0), at(0), at(900)], 1, at(3), 8, false), null);
});

test("picks the tour up again after the page is reloaded", () => {
  const back = touring.resume(ROUTE, 2);
  assert.match(back.text, /^Welcome back\. You were at stop 3 of 5, Bayside Marketplace\./);
  const ctx = nextContext({}, back);
  assert.match(touring.answer("next stop", ctx).text, /^Stop 4 of 5/);
  for (const [walk, stop] of [[null, 0], [ROUTE, 9], [ROUTE, -1], [ROUTE, "2"], [["gone", "domino-park"], 0], [["domino-park"], 0]]) assert.equal(touring.resume(walk, stop), null);
});

test("never breaks, whatever it's asked", () => {
  let seed = 7;
  const pick = (xs) => xs[(seed = (seed * 48271) % 2147483647) % xs.length];
  const guides = [guide, drive, car, touring, ...[BEFORE, FRIDAY, SATURDAY, SUNDAY, "2027-07-01T09:00:00"].map((t) => createTourGuide(harbourDays, () => new Date(`${t}-04:00`)))];
  const words = "on's now what's who's playing schedule any workshops talks band stage market museum over yet last weekend morning afternoon night june 12 stop 2 stops tour start left skip back hands-free last where's take me to the from near how far is it what where open on sunday tomorrow kids beach coffee museum plan an hour two and a half next free park pool there here in at between Wynwood pier Vizcaya lighthouse Harbour Town Lincoln Road tonight january 5 close it's 24/7 ? , ' é 99 minutes".split(" ");
  for (let i = 0; i < 16000; i++) {
    const g = pick(guides);
    const q = Array.from({ length: 1 + (i % 9) }, () => pick(words)).join(" ");
    const known = (id) => !!g.place(id);
    const at = pick([null, "lincoln-road", "lighthouse", "venetian-pool", "stage", "fiddle", "cafe"]);
    const walk = pick([[], g.tour, g.answer("plan me a day").ids]);
    const ctx = { at: at && known(at) ? at : null, walk, stop: walk.length ? pick([-1, 0, 1, walk.length - 1]) : -1, me: pick([null, { lng: -80.13, lat: 25.78 }, { lng: 0, lat: 0 }]) };
    const a = g.answer(q, ctx);
    const then = nextContext(ctx, a);
    assert.ok(then.stop < 0 || then.stop < then.walk.length, `${q} -> stop ${then.stop} of ${then.walk.length}`);
    assert.ok(a.text && !/undefined|NaN|null|\[object|\(\)|  |\.\.|: \.|, ,/.test(a.text), `${q} -> ${a.text}`);
    assert.ok(a.ids.every(known), q);
    assert.equal(new Set(a.ids).size, a.ids.length, `${q} -> ${a.ids}`);
    if (a.route) assert.ok(a.ids.length > 1 || a.fromMe, `${q} -> ${a.ids}`);
  }
});

// ---------- What the owner says about everything that isn't a place ----------
const tourMap = {
  ...map,
  answers: [
    { ask: ["Can I bring my dog?", "leash"], say: "Dogs are welcome on a leash, but not inside the museums." },
    { ask: ["What happens if it rains?"], say: "We walk in light rain, and move you to another day if there's a storm." },
    { ask: ["Can I cancel?", "Can I get a refund?"], say: "Cancel a day before and you get all your money back." },
    { ask: ["How much is the tour?"], say: "It's $35, and $15 for children." },
    { ask: ["How much is parking?", "Where can I park?"], say: "The garage on 7th Street is $2 an hour." },
    { ask: ["Where does the tour start?"], say: "We meet in front of the Art Deco Welcome Center." },
    { ask: ["What time does the tour start?"], say: "Every day at 10 am and 2 pm." },
    { ask: ["How long is the tour?"], say: "About two hours." },
    { ask: ["Is food included?"], say: "No, but we stop for coffee." },
  ],
};
const owned = createTourGuide(tourMap);
const said = (q, ctx) => owned.answer(q, ctx).text;

test("gives the owner's answer, however the question is put", () => {
  for (const q of ["Can I bring my dog?", "are pets allowed", "dogs?", "is it OK to take a puppy on the tour", "do they need a leash"]) assert.match(said(q), /on a leash/, q);
  for (const q of ["what if it rains", "what happens when the weather is bad"]) assert.match(said(q), /light rain/, q);
  for (const q of ["can I get my money back", "what's your refund policy", "how do I cancel"]) assert.match(said(q), /a day before/, q);
  for (const q of ["how much is it", "what does the tour cost", "is it free?", "how much are tickets for students"]) assert.match(said(q), /\$35/, q);
  for (const q of ["how long does it take", "how long does the tour last"]) assert.match(said(q), /two hours/, q);
});

test("keeps where, when and how much apart", () => {
  assert.match(said("where does it start"), /Welcome Center/);
  assert.match(said("when does it start"), /10 am/);
  assert.match(said("tour start time"), /10 am/);
  assert.match(said("how much is parking"), /7th Street/);
  assert.match(said("where can I park"), /7th Street/);
  assert.equal(said("how much is the tour and is food included"), "It's $35, and $15 for children. No, but we stop for coffee.");
});

test("knows a part of town from the addresses that share it", () => {
  const at = (id, name, address, lng, tags = []) => ({ id, name, address, kind: tags.includes("parking") ? "help" : "sight", line: `This is ${name}.`, tags, lng, lat: 45 });
  const g = createTourGuide({
    town: "Millbrook",
    places: [at("mill", "Old Mill", "1 River Road, Northside", -75.01), at("p1", "Mill Garage", "9 Water Lane, Northside", -75.011, ["parking"]), at("fort", "Hill Fort", "2 Castle Hill, Old Town", -75.06), at("p2", "Castle Garage", "5 Gate Street, Old Town", -75.061, ["parking"])],
    stops: ["mill", "fort"],
  });
  assert.deepEqual(g.answer("where can I park in Old Town").ids, ["p2"]);
  assert.match(g.answer("what's in Northside?").text, /2 places in Northside: Old Mill and Mill Garage/);
  const also = createTourGuide({ town: "Millbrook", places: [at("mill", "Old Mill", "1 River Road, Northside", -75.01), { ...at("fort", "Hill Fort", "Hill Fort at Castle Hill, Old Town", -75.06), says: ["Old Town"] }, at("inn", "Gate Inn", "5 Gate Street, Old Town", -75.061)] });
  assert.match(also.answer("what's in the Old Town").text, /2 places in Old Town/, "all of it, though one place goes by that name");
  assert.equal(also.answer("how do I get to Old Town from the mill").ids.at(-1), "fort");
  const going = { at: "mill", walk: ["mill", "fort"], stop: 0 };
  for (const q of ["where to now?", "what now", "where next"]) assert.match(g.answer(q, going).text, /^Stop 2 of 2/, q);
  for (const q of ["what am I looking at?", "what's that?"]) assert.match(g.answer(q, going).text, /This is Old Mill/, q);
});

test("tells what to bring from what's banned, and a rule from a place", () => {
  const g = createTourGuide({ ...map, answers: [{ ask: ["What should I bring?"], say: "Water and a hat." }, { ask: ["What can't I bring?"], say: "No glass." }, { ask: ["Can I drink on the beach?"], say: "No alcohol on the beach." }] });
  for (const q of ["what should we wear", "do I need to bring anything", "what to pack"]) assert.equal(g.answer(q).text, "Water and a hat.", q);
  for (const q of ["what's not allowed", "what is prohibited"]) assert.equal(g.answer(q).text, "No glass.", q);
  assert.equal(g.answer("can we drink on the beach").text, "No alcohol on the beach.");
  assert.doesNotMatch(g.answer("drinks").text, /alcohol/, "somebody looking for a bar");
  assert.match(g.answer("take me to the beach").text, /Lummus Park is about/);
});

test("knows where the tour goes, when it leaves and who can come", () => {
  const g = createTourGuide({ ...map, answers: [{ ask: ["Where does the tour go?"], say: "Four parts of town." }, { ask: ["When does the tour start?"], say: "At 1 pm and 7 pm." }, { ask: ["Is it OK for children?"], say: "Adults only, sorry." }] });
  for (const q of ["what do we see?", "what did we see on the tour", "what are the stops", "which stops are on the tour", "where are we going"]) assert.equal(g.answer(q).text, "Four parts of town.", q);
  for (const q of ["what time does it leave", "when does the bus depart", "departure times"]) assert.equal(g.answer(q).text, "At 1 pm and 7 pm.", q);
  for (const q of ["can my son come, he's 12", "are teenagers allowed"]) assert.equal(g.answer(q).text, "Adults only, sorry.", q);
  assert.doesNotMatch(g.answer("where can I leave my bags").text, /1 pm/);
  assert.match(g.answer("where can I take the kids").text, /places for kids/, "after places, not permission");
  assert.doesNotMatch(g.answer("somewhere to eat before the tour").text, /Here's a walk/, "not asking for a plan");
});

test("understands pick-ups, breakdowns and the game a tour is about", () => {
  const g = createTourGuide({
    ...map,
    answers: [
      { ask: ["Do you pick us up?", "Our hotel has no driveway"], say: "At your hotel, if it has a driveway." },
      { ask: ["What if I break down?"], say: "Call the office." },
      { ask: ["Do I need to know the game?"], say: "No, not at all." },
      { ask: ["When's the best time to go?"], say: "At dusk." },
      { ask: ["Can my friend ride too?"], say: "Only as a passenger." },
      { ask: ["How many miles are included?"], say: "200 a day." },
      { ask: ["How many miles is the route?"], say: "62." },
    ],
  });
  for (const q of ["do you pick us up at the airport", "is there a hotel pick-up", "we don't have a driveway at the hotel"]) assert.match(g.answer(q).text, /^At your hotel/, q);
  for (const q of ["my bike broke down", "we've had a breakdown"]) assert.equal(g.answer(q).text, "Call the office.", q);
  for (const q of ["I've never played GTA", "what if I don't play video games", "do we have to know the game"]) assert.equal(g.answer(q).text, "No, not at all.", q);
  for (const q of ["when should we go", "what's the best time"]) assert.equal(g.answer(q).text, "At dusk.", q);
  assert.equal(g.answer("can my wife ride the bike").text, "Only as a passenger.");
  const either = g.answer("how many miles");
  assert.equal(either.text, 'Do you mean "How many miles are included?" or "How many miles is the route?"');
  assert.deepEqual(either.chips, ["How many miles are included?", "How many miles is the route?"], "one tap away");
  assert.match(g.answer("is it air conditioned").text, /won't guess/, "not the open-air mall");
});

test("starts the owner's tour, even with a stop called the start", () => {
  const g = createTourGuide({ ...map, stops: ["art-deco-center", "lummus-park", "south-pointe-pier"], places: map.places.map((p) => (p.id === "art-deco-center" ? { ...p, says: ["start"] } : p)) });
  for (const q of ["Start the tour", "begin the tour please"]) assert.match(g.answer(q).text, /^The tour has 3 stops/, q);
});

test("says what's included", () => {
  const g = createTourGuide({ ...map, answers: [{ ask: ["What's included?"], say: "A guide, the van and bottled water." }, { ask: ["How much is the tour?"], say: "It's $129." }, { ask: ["Is there a boat ride?"], say: "Yes, on Sundays." }] });
  for (const q of ["what is included in the price", "what does the tour include?", "what do we get", "what do I get for my money", "what comes with the tour", "what's covered"]) assert.equal(g.answer(q).text, "A guide, the van and bottled water.", q);
  assert.equal(g.answer("is a boat ride included").text, "Yes, on Sundays.");
  assert.equal(g.answer("how much is it").text, "It's $129.");
});

test("shows the places an answer names, and only those", () => {
  assert.deepEqual(owned.answer("where do we start").ids, ["art-deco-center"]);
  assert.deepEqual(owned.answer("can I bring my dog").ids, [], "\"dogs are welcome\" isn't the Welcome Center");
  const names = map.places.slice(0, 6).map((p) => p.name);
  const all = createTourGuide({ ...map, answers: [{ ask: ["What did we see?"], say: `You saw ${names.join(", ")}.` }] }).answer("what did we see");
  assert.equal(all.ids.length, 6, "all of them, however many it names");
  assert.equal(all.overview, true);
});

test("leaves questions about places to the places", () => {
  assert.match(said("how much is the Jewish Museum"), /don't have prices for Jewish Museum/);
  assert.match(said("how much is it", { at: "jewish-museum" }), /don't have prices for Jewish Museum/);
  assert.match(said("how much is the tour", { at: "jewish-museum" }), /\$35/);
  assert.match(said("can I take my dog to Lummus Park"), /Lummus Park is a place where dogs are welcome/);
  assert.match(said("where can I have lunch"), /places to eat/);
  assert.match(said("somewhere for the kids"), /places for kids/);
  assert.match(said("what's free"), /places that are free/);
  assert.match(said("start the tour"), /Here's a walk/, "a command, not a question");
  assert.doesNotMatch(said("when does the parade start"), /10 am/);
  assert.match(said("is there wifi"), /won't guess/);
});

test("knows which row a booth is in", () => {
  const p = (name, kind, address, lng, lat, line) => ({ id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), name, kind, address, line, tags: [], lng, lat });
  const fair = createTourGuide({
    town: "the Harvest Fair",
    places: [
      p("Booths 101–126", "shopping", "Mill Lane", -2, 54, "Pottery and glass."),
      p("Booths 201–248", "shopping", "River Road", -2.001, 54.001, "Paintings and prints."),
      p("Booth 130: Honey by Lou", "shopping", "Mill Lane", -2.0005, 54.0002, "Three kinds of honey."),
      p("Main Stage", "music", "Market Square", -2.0022, 54.0001, "Bands all day."),
    ],
  });
  assert.match(fair.answer("where's booth 215?").text, /^Booth 215 is in Booths 201–248, on River Road\. Paintings/);
  assert.deepEqual(fair.answer("where is 104").ids, ["booths-101-126"]);
  assert.deepEqual(fair.answer("booth 130").ids, ["booth-130-honey-by-lou"], "a booth of its own comes before a row");
  assert.match(fair.answer("walk me from the main stage to booth 104").text, /^Booth 104 is about .* from Main Stage/);
  assert.match(fair.answer("booth 300").text, /don't have booth 300.*101 to 248/);
});

test("runs a street fair: opening days, gates, rows, artists and corners", () => {
  const p = (id, name, kind, address, lng, lat, line, tags = [], says = []) => ({ id, name, kind, address, line, tags, says, lng, lat });
  const fair = createTourGuide({
    town: "Harbour Fair",
    kinds: [
      { id: "row", label: "rows of booths", one: "row of booths", color: "#cc3333", words: ["booths", "rows"] },
      { id: "artist", label: "artists", one: "artist", color: "#7744cc", words: ["artist", "artists"] },
    ],
    places: [
      p("r100", "Booths 101–140", "row", "Mill Street, on the river side", -2.003, 54.001, "Between Lock Lane and 5th Avenue."),
      p("r400", "Booths 401–440", "row", "Mill Street, on the town side", -2.0032, 54.0012, "Between Lock Lane and 5th Avenue."),
      p("b105", "Booth 105: Ann Example", "artist", "Mill Street", -2.0031, 54.0009, "Clay bowls."),
      p("b106", "Booth 106: Bo Sample", "artist", "Mill Street", -2.0032, 54.0008, "Woodcuts."),
      p("stage", "River Stage", "music", "Mill Park", -2.006, 54.0, "Bands all day.", ["live music"]),
      p("crafts", "Craft Corner", "fun", "Mill Park", -2.0062, 54.0003, "Paint a tile.", ["kids"]),
      p("info", "Information", "help", "Mill Street at 5th Avenue", -2.001, 54.0015, "Ask us anything.", ["information"]),
      p("aid", "First Aid", "help", "Mill Street at 5th Avenue", -2.0011, 54.0016, "Next to Information.", ["first aid"]),
      p("north", "Lock Lane gate", "help", "Lock Lane, near the top", -2.0055, 54.001, "Tickets.", ["tickets", "entrance"]),
      p("east", "5th Avenue gate", "help", "5th Avenue", -2.0008, 54.0018, "Tickets.", ["tickets", "entrance"]),
      p("wc", "Restrooms by the river", "help", "Mill Street, behind booth 120", -2.0025, 54.0006, "Six of them.", ["restroom"]),
      p("cars", "Parking on Lock Lane", "help", "Lock Lane, by the bank", -2.0065, 54.0014, "All day.", ["parking"]),
    ],
    answers: [
      { ask: ["What time does the fair open?", "When does the fair close?", "When is the fair?"], say: "Saturday and Sunday, 10 am to 6 pm." },
      { ask: ["Where is the fair?"], say: "Along Mill Street." },
      { ask: ["How do I get there?"], say: "Take the 14 bus." },
      { ask: ["Who runs the fair?"], say: "The Harbour Trust. Call 555-010-0420." },
      { ask: ["I have a problem with my ticket"], say: "Email the ticket office." },
      { ask: ["Can I leave with my drink?"], say: "Drinks stay at the fair." },
    ],
  });
  const ask = (q, ctx) => fair.answer(q, ctx);
  for (const q of ["is it open on Sunday", "what time do you close on Saturday", "is the fair open on sunday", "when is it?", "is it open", "what's open on Sunday?"]) assert.match(ask(q).text, /^Saturday and Sunday/, q);
  assert.equal(ask("where is it?").text, "Along Mill Street.");
  for (const q of ["how do I get there", "how can we get to the fair", "what's the best way to get there"]) assert.equal(ask(q).text, "Take the 14 bus.", q);
  assert.doesNotMatch(ask("how do I get there", { at: "stage" }).text, /bus/, "there is the stage they're looking at");
  assert.deepEqual(ask("who runs this").ids, [], "a phone number isn't booth 420");
  assert.match(ask("I bought the wrong ticket").text, /ticket office/);
  assert.match(ask("can I leave with my beer").text, /stay at the fair/);

  assert.match(ask("booth 500").text, /don't have booth 500.*101 to 440/);
  assert.deepEqual(ask("where's Ann Example").ids, ["b105"]);
  assert.match(ask("how many artists are there").text, /^I know 2 artists/);
  assert.match(ask("where's the entrance").text, /^I know 2 entrances: Lock Lane gate, near the top/);
  assert.match(ask("what's at the 5th avenue corner").text, /^I know 3 places at 5th Avenue/);
  assert.match(ask("what should I see").text, /^Start with River Stage and Craft Corner/, "not the first rows of booths");
  assert.doesNotMatch(ask("plan me a one-hour walk").text, /Ann Example/, "the row covers her booth");
  assert.deepEqual(ask("who's playing").ids, ["stage"]);

  assert.deepEqual(ask("walk me to booth 105").ids, ["north", "b105"], "from the way in, not from its own row");
  assert.deepEqual(ask("how far is it from the parking to booth 105").ids, ["cars", "b105"]);
  assert.match(ask("how far are the toilets from booth 105").text, /^Restrooms by the river are about/);
});

test("puts people first when somebody's lost or hurt", () => {
  const p = (id, name, lng, tags) => ({ id, name, kind: "help", address: "Mill Street", line: name, tags, lng, lat: 54 });
  const fair = createTourGuide({ town: "Harbour Fair", places: [p("info", "Information", -2, ["information"]), p("aid", "First Aid", -2.01, ["first aid"]), { ...p("play", "Play Tent", -2.02, ["kids"]), kind: "fun" }, { ...p("police", "Police Museum", -2.03, ["museum"]), kind: "museum" }] });
  for (const q of ["my kid is lost", "I can't find my daughter", "our son has gone missing"]) assert.match(fair.answer(q).text, /^Tell the nearest member of staff.*Information/, q);
  for (const q of ["my friend is hurt", "call an ambulance", "someone collapsed"]) assert.match(fair.answer(q).text, /emergency services first.*First Aid/, q);
  assert.deepEqual(fair.answer("something for the kids").ids, ["play"]);
  assert.deepEqual(fair.answer("I need the police museum").ids, ["police"]);
  assert.doesNotMatch(fair.answer("where's the emergency exit").text, /ambulance|emergency services/);
});

test("finds one artist among hundreds, and doesn't mix up a rule with a place", () => {
  const first = "Ana Ben Cleo Dina Eli Faye Gus Hana Ivo June Kit Lena Milo Nell Otis Pia Quin Rhea Seth Tess".split(" ");
  const last = "Marsh Okafor Lindqvist Romero Haddad Novak Tanaka Fischer Costa Brandt Kaplan Moreau Petrov Walsh Duarte".split(" ");
  const places = Array.from({ length: 300 }, (_, i) => {
    const no = (Math.floor(i / 30) + 1) * 100 + (i % 30) + 1;
    return { id: `b${no}`, name: `Booth ${no}: ${first[i % 20]} ${last[i % 15]}${i >= 60 ? ` ${i}` : ""}`, kind: "artist", address: `Row ${Math.floor(i / 30) + 1}`, line: "Come and look.", tags: [i % 3 ? "ceramics" : "glass"], lng: -2 + i / 1e4, lat: 54 };
  });
  const fair = createTourGuide({ town: "the fair", kinds: [{ id: "artist", label: "artists", one: "artist", color: "#7744cc", words: ["artist", "artists"] }], places });
  assert.deepEqual(fair.answer("where is Cleo Lindqvist").ids, ["b103"]);
  assert.match(fair.answer("who sells pottery").text, /^I know 200 artists for ceramics/, "in the words the fair uses");
  assert.match(fair.answer("where can I find Duarte").text, /artists called Duarte/);

  const g = createTourGuide({ ...map, answers: [{ ask: ["How do I get around without a car?"], say: "Take the free trolley." }, { ask: ["Can I drink on the beach?", "alcohol"], say: "No alcohol on the beach." }] });
  for (const q of ["is the car show still on", "how do I get to the car show"]) assert.doesNotMatch(g.answer(q).text, /trolley/, q);
  for (const q of ["where can I get a beer", "any wine", "what about the beach"]) assert.doesNotMatch(g.answer(q).text, /No alcohol/, q);
  assert.equal(g.answer("can I bring beer").text, "No alcohol on the beach.");
  assert.match(g.answer("which streets are closed").text, /can't see which streets/);
  assert.match(createTourGuide(map).answer("OK, start the route").text, /^Here's a walk/, "there's no tour to start");
});

test("talks about a fair by who's there, not by booth numbers alone", () => {
  const names = ["Ana Marsh", "Ben Okafor", "Cleo Haddad", "Dina Novak", "Eli Costa", "Faye Walsh", "Gus Petrov", "Hana Brandt"];
  const crafts = ["glass", "claywork", "fiber", "glass"];
  const stall = (n, i) => ({ id: `b${11 + i}`, name: `Booth ${11 + i}: ${n}`, kind: "artist", address: "Mill Street", line: "Come and look.", tags: [crafts[i % 4]], says: i === 1 ? ["Tide & Co"] : [], lng: -2 - i / 20_000, lat: 54 });
  const more = (id, name, kind, tags, lng, address = "Mill Street") => ({ id, name, kind, address, line: "By the river.", tags, lng, lat: 54.0001 });
  const map = {
    town: "the fair",
    kinds: [
      { id: "artist", label: "artists", one: "artist", color: "#7744cc", words: ["artist", "artists"] },
      { id: "row", label: "rows of booths", one: "row of booths", color: "#cc3333", words: ["row", "rows", "booths"] },
    ],
    places: [more("row", "Booths 11–18", "row", [], -2.0002), more("loo", "Restrooms", "help", ["restroom"], -2.0004, "Mill Street, by the bridge"), more("gate", "Main gate", "help", ["entrance"], -2.001), ...names.map(stall)],
  };
  const g = createTourGuide(map);
  const say = (q, ctx) => g.answer(q, ctx).text;
  assert.deepEqual(g.start, ["Where's booth 11?", "Show me the glass", "Where are the restrooms?"]);
  for (const q of g.start) assert.ok(g.answer(q).ids.length, q);
  assert.match(say("hi"), /^Hi! There are 8 artists here\. Ask for one by name or number, or tell me what you like: glass, claywork and fiber\.$/);
  assert.deepEqual(g.answer("what should we see").chips, ["Show me the glass", "Show me the claywork", "Show me the fiber"]);
  assert.match(say("who sells pottery"), /^I know 2 artists for claywork: Ben Okafor \(booth 12\), on Mill Street\. Then there's Faye Walsh \(booth 16\)\.$/);
  for (const [q, craft] of [["any glassblowers?", "glass"], ["where are the weavers", "fiber"], ["show me some textiles", "fiber"]]) assert.match(say(q), new RegExp(`artists? for ${craft}`), q);
  assert.deepEqual(g.answer("where's Tide & Co").ids, ["b12"]);
  assert.equal(say("what's next to booth 14"), "Closest to booth 14: Cleo Haddad (booth 13), Eli Costa (booth 15) and Faye Walsh (booth 16).", "not the row it's in");
  assert.match(say("plan me a half hour walk past the glass"), /^Here's a walk for about 30 minutes, \d stops: Booth 11: Ana Marsh/);

  // What the map writes by its pins
  assert.equal(g.intro, "There are 8 artists here");
  assert.deepEqual([g.tag("b12"), g.tag("loo")], [{ name: "Ben Okafor", booth: "12" }, { name: "Restrooms" }]);
  assert.equal(g.span(["b12", "b13", "row", "b14"]), "12–14");
  for (const ids of [["b11", "b18"], ["b12", "loo", "gate"], ["loo", "gate"]]) assert.equal(g.span(ids), undefined, ids.join());

  // On other maps nothing changes: a place is a place.
  assert.match(createTourGuide(harbourDays).answer("hi").text, /^Hi! I know 12 places around the harbour/);
});

test("lists what shares one spot, what's on first", () => {
  const at = (when) => createTourGuide(harbourDays, () => new Date(`${when}-04:00`)).here(["sisters", "brass", "fiddle", "stage"]);
  const now = at(SATURDAY);
  assert.equal(now.text, "Pier Stage. 3 things are on here: Fiddle workshop (on now, until 2 pm), Brass on the Beach (4 pm) and The Salt Sisters (8 pm).");
  assert.deepEqual(now.chips, ["Pier Stage", "Fiddle workshop", "Brass on the Beach", "The Salt Sisters"]);
  assert.deepEqual([now.overview, now.ids.length], [true, 4], "the number on the map stays");
  assert.match(at("2027-06-20T10:00:00").text, /3 things are on here: .*over now/, "after the festival");
  const g = createTourGuide(harbourDays);
  assert.equal(g.venue(["sisters", "stage", "brass"]), "Pier Stage");
  assert.equal(g.venue(["sisters", "brass"]), "Pier Stage", "the stage has its own dot");
  for (const ids of [["stage", "cafe"], ["cafe", "museum"], ["knots", "market"], ["stage"]]) assert.equal(g.venue(ids), undefined, ids.join());
  assert.equal(g.here(["cafe", "museum"]).text, "There are 2 places at this spot: Anchor Café and The Boathouse Museum. Which one?");
  for (const chip of [...now.chips, ...g.here(["cafe", "museum"]).chips]) assert.equal(g.answer(chip).ids.length, 1, chip);
});

// ---------- A drive with a street in its name, and an owner who gets asked who can drive ----------
const drives = {
  town: "Port Ann",
  travel: "driving",
  places: [
    { id: "strip", name: "Harbor Drive", kind: "sight", address: "Harbor Drive at 3rd Street", line: "Neon hotels on one side, the beach on the other.", tags: ["photo"], lng: -80.13, lat: 25.78 },
    { id: "green", name: "Lantern Park", kind: "outdoors", address: "1 Lantern Lane", line: "Lawns and a pier.", tags: ["free"], lng: -80.134, lat: 25.77 },
    { id: "cars", name: "Lantern Garage", kind: "help", address: "9 Lantern Lane", line: "Open all night.", tags: ["parking"], lng: -80.135, lat: 25.771 },
    { id: "walls", name: "Paint Walls", kind: "sight", address: "2 Mural Street", line: "Murals, wall after wall.", tags: ["art"], lng: -80.199, lat: 25.8 },
  ],
  start: ["What if it rains?", "Who can drive?"],
  answers: [
    { ask: ["Who can drive?", "Do I need a license?"], say: "Anyone over 21 with a license." },
    { ask: ["What if it rains?"], say: "You get a new date." },
    { ask: ["Is parking included?", "parking"], say: "Yes, at the garage." },
    { ask: ["How much is the deposit?"], say: "It's $100." },
  ],
};

test("a street called a drive isn't a question about who can drive", () => {
  const g = createTourGuide(drives);
  for (const q of ["who can drive", "can my friend drive", "can my girlfriend drive on Harbor Drive?"]) assert.match(g.answer(q).text, /over 21/, q);
  for (const q of ["what's on Harbor Drive?", "directions to Harbor Drive", "where is Harbor Drive", "can we drive over the Long Causeway?"]) assert.doesNotMatch(g.answer(q).text, /over 21/, q);
  assert.match(g.answer("Can I ride down Harbor Drive?").text, /can't see if Harbor Drive is open to traffic.*Neon hotels/);
  assert.match(g.answer("what's in Lantern Park?").text, /^Lantern Park\. Lawns/, "nor is a park about parking");
  assert.match(g.answer("is parking included").text, /at the garage/);

  // The owner's answer about one street isn't an answer about driving in general, and neither is the street.
  const other = createTourGuide({ ...drives, start: undefined, answers: [{ ask: ["Can I drive down Harbor Drive?"], say: "Only before noon." }] });
  assert.equal(other.answer("can I drive down Harbor Drive").text, "Only before noon.");
  assert.match(other.answer("who can drive?").text, /won't guess/);
});

test("is honest about the rain", () => {
  const { answers, ...rest } = drives;
  const dry = createTourGuide(rest);
  assert.match(dry.answer("What do I do if it rains?").text, /don't know if plans change in the rain, and nothing on this map/);
  assert.match(dry.answer("will it rain tomorrow?").text, /can't see the weather/);
  const wet = guide.answer("what do we do if it rains?");
  assert.match(wet.text, /^I don't know if plans change in the rain, but .+ are good when it's wet\.$/);
  assert.ok(wet.ids.includes("the-bass"));
  assert.match(guide.answer("somewhere for a rainy day").text, /places for a rainy day/);
});

test("doesn't measure to a place it doesn't know", () => {
  const g = createTourGuide(drives);
  for (const q of ["how far is the airport from Paint Walls?", "how far is Paint Walls from the airport"]) assert.match(g.answer(q).text, /^I know Paint Walls, but the other end/, q);
  assert.match(g.answer("how do I get from my hotel to Paint Walls").text, /don't know where your hotel is/);
  assert.equal(g.answer("how far is Paint Walls from our hotel").needs, "location");
  assert.deepEqual(g.answer("how far is Paint Walls from Harbor Drive").ids, ["strip", "walls"]);
  assert.match(g.answer("how long is the drive from Harbor Drive to Paint Walls").text, /^Paint Walls is about/);
});

test("only suggests sights when that's the question", () => {
  const { answers, ...rest } = drives;
  const g = createTourGuide(rest);
  for (const q of ["what should we do", "what is there to do here", "where do we start", "where should we go", "what to see", "anything to do?"]) assert.match(g.answer(q).text, /^Start with/, q);
  for (const q of ["where do we meet", "what do I need", "who do I call", "when do we leave"]) assert.doesNotMatch(g.answer(q).text, /^Start with/, q);
});

test("offers the next question, not the one just asked", () => {
  const g = createTourGuide(drives);
  assert.deepEqual(g.answer("What if it rains?").chips, ["Who can drive?", "Is parking included?", "How much is the deposit?"]);
  assert.deepEqual(g.answer("is there a deposit").chips, ["What if it rains?", "Who can drive?", "Is parking included?"]);
});
