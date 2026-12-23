import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { BASICS_PAGE, BASIC_IDS, basicTalk } from "../../src/lib/basics.ts";
import { plainText } from "../../src/lib/find.ts";
import { createGazetteer } from "../../src/lib/gazetteer.ts";
import { createBrain } from "../../src/lib/guide-brain.ts";

const read = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url), "utf8"));
const basics = read("basics");
const talk = basicTalk(basics);
const find = (q, open = false) => talk.find(plainText(q), open)?.id ?? null;
const ctx = (o = {}) => ({ found: new Set(), center: [-80.19, 25.77], zoom: 11, maxStops: 20, ...o });

test("every quick answer is complete, short and has a source", () => {
  const groups = new Set(basics.groups.map((g) => g.id));
  assert.equal(new Set(basics.items.map((x) => x.id)).size, basics.items.length);
  for (const x of basics.items) {
    assert.ok(groups.has(x.group), x.id);
    assert.match(x.q, /\?$/, x.id);
    assert.ok(x.short.length <= 40, `${x.id}: "${x.short}" is too long for a button`);
    assert.ok(x.a.length <= 210, `${x.id}: too long to say out loud`);
    assert.ok(["confirmed", "reported", "theory"].includes(x.confidence), x.id);
    assert.ok(x.sources.length > 0 && x.sources.every((s) => s.label && s.url.startsWith("https://")), x.id);
  }
  for (const g of groups) assert.ok(basics.items.some((x) => x.group === g), g);
});

test("the guide can hear every one of them, and has an answer for everything it hears", () => {
  assert.deepEqual([...BASIC_IDS].sort(), basics.items.map((x) => x.id).sort());
  for (const x of basics.items) {
    assert.equal(find(x.q), x.id, x.q);
    assert.equal(find(x.short), x.id, x.short);
  }
});

test("the ways people ask", () => {
  const asked = {
    release: ["when did gta 6 come out", "who made gta 6", "is it on xbox"],
    price: ["how much does gta 6 cost"],
    ultimate: ["ultimate edition", "is the ultimate edition worth it", "how do i upgrade to the ultimate edition"],
    offline: ["can you play gta 6 offline", "do i need ps plus"],
    "game-pass": ["is gta 6 on game pass", "is there a demo"],
    "gta-plus": ["what is gta+", "do i need gta plus"],
    keyboard: ["can i play with keyboard and mouse"],
    awards: ["did gta 6 win goty", "is gta 6 worth it", "is it worth buying gta 6"],
    age: ["is gta 6 for kids", "how old do you have to be to play gta 6"],
    "older-consoles": ["is it on ps4", "is it on nintendo switch"],
    "frame-rate": ["does it run at 60fps on ps5 pro"],
    "co-op": ["can i play with my brother", "is there split screen"],
    length: ["how long does it take to beat gta 6", "how many hours is the story"],
    missions: ["how many missions are there"],
    "map-size": ["how big is the map compared to gta 5", "how long does it take to drive across the map"],
    buildings: ["can you go into every building"],
    vehicles: ["how many cars are in the game"],
    radio: ["how many radio stations does gta 6 have"],
    songs: ["how many songs are in gta 6", "soundtrack"],
    switch: ["how do i switch to lucia"],
    replay: ["can you replay missions", "new game plus"],
    "after-story": ["what happens after the story", "can i keep playing after the credits"],
    wanted: ["what is the max wanted level", "how many wanted stars are there", "can you lose six stars"],
    "fast-travel": ["how do i fast travel"],
    save: ["how do i save the game", "can you save anywhere", "autosave"],
    difficulty: ["is there an easy mode", "how do i change the difficulty"],
    skip: ["can you skip cutscenes", "can you skip missions", "how do i restart a mission"],
    "map-open": ["is the whole map open from the start", "how do i unlock new areas", "can you leave vice city"],
    hud: ["how do i turn off the minimap"],
    crouch: ["how do i crouch", "can you go prone"],
    "day-length": ["how long is a day in gta 6"],
    relationship: ["what does the relationship meter do", "how do i raise trust"],
    phone: ["how do i use the phone", "is there social media"],
    "store-hours": ["do shops close at night", "are stores open 24 7"],
    "change-station": ["how do i change the radio station", "how do i turn off the radio"],
    cheats: ["is there a money cheat", "are there cheats"],
    heal: ["how do i heal", "how do i get my health back", "how do i get armor"],
    die: ["what happens when you die", "do i lose my guns when i die", "what happens when you get arrested"],
    surrender: ["can you surrender", "how do i put my hands up"],
    respray: ["do police recognize your car"],
    "eat-sleep": ["do i need to eat", "do you need to sleep"],
    animals: ["can alligators attack you", "are there sharks"],
    "steal-cars": ["how do i hotwire a car", "slim jim"],
    "buy-cars": ["can you buy cars", "is there a car dealership"],
    "keep-cars": ["how do i keep a stolen car", "how do i register a car"],
    "car-mods": ["how do i customize my car", "can you change your license plate"],
    trunk: ["how do i use the trunk", "how do i drop a gun"],
    "boats-planes": ["can i buy a boat", "can you own a helicopter"],
    fuel: ["do cars need gas", "how do i refuel"],
    "fastest-car": ["what's the fastest car", "what is the best car"],
    "fastest-bike": ["fastest bike", "best motorcycle"],
    "fastest-boat": ["what's the fastest boat"],
    "fastest-plane": ["fastest plane", "can you fly a jet"],
    money: ["how do i make money fast", "what's the best way to make money"],
    property: ["can you buy houses", "can i buy a business"],
    mug: ["how do i rob people", "can you take hostages"],
    carry: ["how many guns can i carry"],
    "loot-bags": ["how much loot can i carry", "can you get a bigger bag"],
    "best-gun": ["what's the best gun"],
    attachments: ["how do i customize weapons", "where can i get a suppressor"],
    locks: ["how do i pick locks", "what is a snap gun"],
    minigames: ["what mini games are there", "can you play darts"],
    hunting: ["how do i hunt"],
    fishing: ["how do i fish", "can you go fishing"],
    parachute: ["how do i open my parachute", "can you skydive"],
    pets: ["can you have a dog", "can you pet cats"],
    clothes: ["how do i change clothes", "can you customize your character"],
    weight: ["can you get fat", "how do i gain muscle"],
    movies: ["can you go to the movies", "can you watch tv"],
    drunk: ["can you get drunk", "can you smoke"],
    hurricanes: ["are there hurricanes", "does the weather change"],
    snow: ["does it snow", "is there a christmas event"],
    swim: ["can you swim", "can you go scuba diving"],
    "photo-mode": ["how do i take a selfie"],
    "jason-and-lucia": ["who is lucia", "how many characters can i play as"],
    cast: ["who plays jason"],
    "gta-5-first": ["do i need to play gta 5 first"],
    setting: ["where is gta 6 set"],
    year: ["what year is it set in"],
    endings: ["how many endings are there", "does jason die", "who is the villain"],
    "post-credits": ["is there a post credit scene"],
    returning: ["is trevor in gta 6", "are there gta 5 characters"],
    ages: ["how old is jason"],
    prison: ["why was lucia in prison"],
    sales: ["how many copies did gta 6 sell"],
    budget: ["how much did gta 6 cost to make", "how long did gta 6 take to make"],
    engine: ["what engine does gta 6 use", "does it have ray tracing"],
    "trailer-songs": ["what's the song in the trailer"],
    online: ["when does gta 6 online come out", "does it have crossplay"],
    pc: ["when is it coming to pc", "is gta 6 on steam", "can you use mods"],
    dlc: ["will there be dlc"],
  };
  for (const [id, qs] of Object.entries(asked)) for (const q of qs) assert.equal(find(q), id, q);
});

test("one word too many and it's about something else", () => {
  for (const q of [
    "how many missions does Brian have",
    "how long is the drive to Port Gellhorn",
    "how big is Lake Leonida",
    "where is the military base",
    "how do i lose the cops",
    "who is Brian Heder",
    "is the marbelle hotel worth it",
    "what buildings are in downtown",
    "where can i dive for treasure",
    "snapmatic",
    "how much does the garage cost",
    // Things a "how do I" could be about on the map itself.
    "how do i save my progress",
    "how do i clear the map",
    "where can i go hunting",
    "nearest gas station",
    "where can i get gas",
    "nearest pay n spray",
    "gun stores",
    "where is the christmas house",
    "pet cemetery",
    "base jumps",
    "how do i lose a wanted level",
    "what is the best fish",
  ])
    assert.equal(find(q), null, q);
});

test("'it' is the game only when nothing on the map is open", () => {
  assert.equal(find("how long is it"), "length");
  assert.equal(find("how long is it", true), null);
  assert.equal(talk.answer("how long is it", ctx({ pinId: "race-tracks" })), null);
  // Naming the game settles it.
  assert.equal(talk.answer("how long is gta 6", ctx({ pinId: "race-tracks" })).act.href, `${BASICS_PAGE}#length`);
});

test("a quick answer opens its spot on the map while it talks", () => {
  // One spot: its pin. One place out of a set: that place.
  const car = talk.answer("what's the fastest car", ctx());
  assert.deepEqual(car.act, { type: "pin", id: "fathom-fr36" });
  assert.equal(car.link.href, `${BASICS_PAGE}#fastest-car`);
  assert.equal(car.remember.pinId, "fathom-fr36");
  assert.deepEqual(talk.answer("fastest plane", ctx()).act, { type: "pin", id: "airports-and-airstrips", item: 1 });
  // Several: a list to walk through.
  const games = talk.answer("what mini games are there", ctx());
  assert.equal(games.act.type, "list");
  assert.deepEqual(games.remember.list, games.act.ids);
  // Half an answer shows the map only when the spot belongs to that half.
  assert.equal(talk.answer("can you get armor", ctx()).act.type, "link");
  assert.equal(talk.answer("are there tornadoes", ctx()).act.id, "freddies-bunker");
  // Every pin is on the map, and none of them is a spoiler.
  for (const x of basics.items)
    for (const pin of x.pins ?? []) {
      const [id, n] = pin.split("/");
      const l = locations.find((y) => y.id === id);
      assert.ok(l && !l.spoiler, `${x.id}: ${pin}`);
      if (n) assert.ok(l.points[Number(n)], `${x.id}: ${pin}`);
    }
});

test("what a quick answer offers next leads somewhere", () => {
  for (const x of basics.items) {
    const { reply: { chips }, remember } = talk.answer(plainText(x.q), ctx());
    assert.ok(chips.length >= 2 && new Set(chips).size === chips.length, x.id);
    for (const c of x.followUps ?? []) {
      assert.ok(chips.includes(c), `${x.id}: ${c}`);
      // Asked straight after, as it would be.
      assert.notEqual(ask(c, remember).act.type, "none", `${x.id}: ${c}`);
    }
  }
});

test("who comes back and how it ends stay a surprise", () => {
  for (const q of ["is niko in gta 6", "is cj in gta 6", "is tommy vercetti in gta 6"]) assert.doesNotMatch(talk.answer(plainText(q), ctx()).reply.text, /^(Yes|No)\b|Niko|\bCJ\b|Vercetti/, q);
});

test("a yes comes first only when that was the question", () => {
  const yes = talk.answer("can you swim", ctx());
  assert.match(yes.reply.text, /^Yes\. /);
  assert.deepEqual(yes.act, { type: "link", href: `${BASICS_PAGE}#swim`, label: "More quick answers" });
  assert.doesNotMatch(talk.answer("cheats", ctx()).reply.text, /^(Yes|No)\b/);
  // The endings stay unspoiled, however it's put.
  for (const q of ["does jason die", "who dies"]) assert.match(talk.answer(q, ctx()).reply.text, /^No spoilers from me/, q);
  // What isn't official says so in writing. Out loud it's just the answer.
  const long = talk.answer("how long is gta 6", ctx());
  assert.match(long.reply.text, /\(Reported, not official\.\)$/);
  assert.doesNotMatch(long.reply.speak, /Reported/);
  assert.equal(long.reply.chips.length, 3);
  for (const c of long.reply.chips) assert.ok(find(c), c);
});

test("the same words, one short of a yes or no", () => {
  assert.match(talk.answer("can you skip missions", ctx()).reply.text, /^Not a whole mission/);
  assert.doesNotMatch(talk.answer("how do i pet a dog", ctx()).reply.text, /^Yes/);
  assert.match(talk.answer("can you pet dogs", ctx()).reply.text, /^Yes\. /);
});

const dataSrc = readFileSync(new URL("../../src/lib/data.ts", import.meta.url), "utf8");
const categories = Object.fromEntries([...dataSrc.matchAll(/^\s+"?([a-z-]+)"?: \{ label: "([^"]+)", plural: "([^"]+)"/gm)].map((m) => [m[1], { label: m[2], plural: m[3] }]));
const locations = read("locations");
const named = createGazetteer(read("gazetteer"), read("places"));
const brain = createBrain({ name: "Sol", locations, tips: read("tips"), news: read("news"), regions: read("regions"), places: read("places"), categories, real: read("real-life"), goals: read("goals"), basics, missables: read("missables"), named: () => named });
const ask = (q, o) => brain.understand(q, ctx(o));

test("questions about this map itself", () => {
  assert.match(ask("Is this free?").reply.text, /^Yes, everything on the map is free/);
  assert.match(ask("do I need an account").reply.text, /^No account needed/);
  assert.match(ask("Is there an app?").reply.text, /no app to install/);
  assert.match(ask("how do I reset my progress").reply.text, /clear this site's data/);
  assert.match(ask("how do I save my progress").reply.text, /save themselves/);
  assert.match(ask("does this work offline").reply.text, /needs a connection/);
  assert.match(ask("are you up to date").reply.text, /The news comes in every day, last on [A-Z][a-z]+ \d+/);
  assert.match(ask("how many places are on this map").reply.text, new RegExp(`^${locations.length} finds, plus [\\d,]+ shops, bars and buildings and ${named.streets.length} streets by name`));
});

test("how many there are, for what the game or the map counts", () => {
  assert.match(ask("how many hideouts are there").reply.text, /^There are 39, and 100% needs them all\. /);
  assert.match(ask("how many animals are there in the game").reply.text, /^There are 255\. You need 100 for 100%\. /);
  assert.match(ask("how many banks are there").reply.text, /^There are 22, /);
  assert.match(ask("how many stores can you rob").reply.text, /^There are 91\. /);
  assert.equal(ask("how many counties are there").reply.text, "5 counties: Vice-Dale County, Mariana County, Kelly County, Leonard County and Lummox County.");
  assert.match(ask("how many islands are there").reply.text, /^\d+ islands: .+ and \d+ more\.$/);
  assert.match(ask("how many streets are there").reply.text, /^\d+ on this map have a name\./);
  // Two finds about tattoos don't mean there are two tattoos.
  assert.match(ask("how many tattoos are there").reply.text, /^I have two finds for that: /);
  assert.match(ask("tattoos").reply.text, /^There are two: /);
});

test("the fastest car is one car, not every car", () => {
  assert.equal(ask("what's the fastest car").act.id, "fathom-fr36");
  assert.equal(ask("fastest bike").act.id, "nagasaki-sfb-1000");
});

test("a yes-or-no question gets no find that only mentions the word in passing", () => {
  for (const q of ["can you surf", "can you ride a horse", "can you use spotify", "can you have kids", "can you hide in the trunk"]) {
    const p = ask(q);
    assert.equal(p.act.type, "none", q);
    assert.match(p.reply.text, /^I don't have that charted/, q);
  }
  // Something that is about it still answers.
  assert.equal(ask("can you rob stores").act.id, "store-stick-ups");
  assert.equal(ask("can you lift weights").act.id, "gyms-and-fitness");
  assert.equal(ask("can you gamble").act.id, "locked-casinos-and-go-karts");
  assert.equal(ask("can you play tennis").act.id, "locked-casinos-and-go-karts");
  assert.equal(ask("can you play basketball").act.id, "basketball-hoops");
  assert.equal(ask("can you store cars").act.id, "garages-for-sale");
  // And a request is still a request.
  assert.equal(ask("can you show me the Stranger Things cave").act.id, "stranger-things-cave");
});
