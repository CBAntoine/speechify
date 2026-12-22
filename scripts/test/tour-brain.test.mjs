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
  assert.match(at("is the crab shack open?").text, /closed now. It usually opens tomorrow at noon/);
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
  assert.match(at("is there an atm?").text, /help point: Toilets|anything about atm/);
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
