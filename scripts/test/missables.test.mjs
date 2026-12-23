/** What you can lose for good: the list itself, and what the guide says about it. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createBrain } from "../../src/lib/guide-brain.ts";
import { MISSABLES_PAGE, missKey, missKeys, missOf, missTalk } from "../../src/lib/missables.ts";
import { decodeFound, encodeFound } from "../../src/lib/progress-code.ts";

const read = (n) => JSON.parse(readFileSync(new URL(`../../data/${n}.json`, import.meta.url), "utf8"));
const file = read("missables");
const locations = read("locations");
const byId = new Map(locations.map((l) => [l.id, l]));
const items = file.chapters.flatMap((c) => c.items);

const categories = Object.fromEntries(["secret", "easter-egg", "safe", "collectible", "wildlife", "vehicle", "mission", "money", "activity", "story", "service", "tip"].map((c) => [c, { label: c, plural: `${c}s` }]));
const brain = createBrain({ name: "Sol", locations, tips: read("tips"), news: read("news"), regions: read("regions"), places: read("places"), categories, real: read("real-life"), goals: read("goals"), basics: read("basics"), missables: file });
const ctx = (more = {}) => ({ found: new Set(), center: [-80.19, 25.77], zoom: 11, maxStops: 20, ...more });
const ask = (q, more) => brain.understand(q, ctx(more));

test("the list is complete, and every pin on it exists", () => {
  assert.deepEqual(file.chapters.map((c) => c.n), [1, 2, 3, 4]);
  assert.equal(new Set(items.map((x) => x.id)).size, items.length, "ids are unique");
  assert.equal(new Set(items.map(missKey)).size, items.length, "no two lines share a tick");
  for (const c of file.chapters) {
    assert.ok(c.opens && c.said && c.goes.length && c.stays.length && c.sources.length, `chapter ${c.n}`);
    for (const k of ["money", "guns", "cars", "home"]) assert.ok(c.asks[k], `chapter ${c.n} says nothing about ${k}`);
  }
  for (const x of items) {
    assert.ok(x.name && x.how && x.until && x.short && x.sources.length, x.id);
    assert.match(x.until, /^(Before|During|By|At|As soon as)\b/, x.id);
    assert.match(x.short, /^[a-z]/, `${x.id}: the guide says this in the middle of a sentence`);
    for (const s of x.sources) assert.match(s.url, /^https:\/\//, x.id);
    assert.ok(!(x.pin && x.see), `${x.id}: a pin or a find to see, not both`);
    for (const pin of [x.pin, x.see, ...(x.also ?? [])].filter(Boolean)) {
      const [id, n] = pin.split("/");
      assert.ok(byId.has(id), pin);
      if (n !== undefined) assert.ok(byId.get(id).points?.[Number(n)], pin);
    }
  }
});

test("every find marked missable is on the list", () => {
  // Sixteen cars from sixteen jobs: the ones you can miss have lines of their own.
  const several = new Set(["reward-vehicles"]);
  const listed = new Set(items.flatMap((x) => [x.pin, ...(x.also ?? [])].filter(Boolean).map((p) => p.split("/")[0])));
  assert.deepEqual(locations.filter((l) => l.missable && !several.has(l.id) && !listed.has(l.id)).map((l) => l.id), []);
});

test("a line with a pin shares its tick with the map, the others travel in a progress link", () => {
  const gun = items.find((x) => x.id === "montys-pistol");
  assert.equal(missKey(gun), gun.pin);
  const own = missKeys(file);
  assert.equal(own.length, items.filter((x) => !x.pin).length);
  assert.ok(own.every((k) => k.startsWith("miss:")));
  assert.deepEqual(decodeFound(encodeFound(own), own).sort(), [...own].sort());
  assert.equal(missOf(file, gun.pin).chapter.n, 3);
  assert.equal(missOf(file, "story-guns"), null, "six guns from four chapters: no single answer for the set");
});

test("what can I miss, in general", () => {
  for (const q of ["is anything missable?", "what is missable", "what can i miss", "missables", "can i miss a trophy?", "are any achievements missable", "is 100% missable", "what can you permanently miss in gta 6"]) {
    const p = ask(q);
    assert.match(p.reply.text, /^Nothing that counts toward 100% or a trophy\..*"Tourist Trap".*"Sunset"/, q);
    assert.equal(p.act.type, "list", q);
    assert.equal(p.link.href, MISSABLES_PAGE, q);
  }
});

test("one chapter at a time, by number or by mission", () => {
  const chapter = {
    1: ["what can i miss in chapter 1", "chapter 1 missables", "what should i do before tourist trap", "what should i do before chapter 2", "anything to do before i finish chapter 1?", "what should i do in chapter 1", "what do i need to do before i start chapter two"],
    2: ["what should i do before checking out", "is there anything i should do before moving to vice city", "chapter 2 checklist", "what can i miss in the second chapter"],
    3: ["what to do before the cartel heist", "what should i do before chapter 4", "what's missable in chapter three"],
    4: ["what should i do before sunset", "what can i miss in chapter 4", "what should i do before starting chapter 5"],
  };
  for (const [n, qs] of Object.entries(chapter))
    for (const q of qs) {
      const c = file.chapters[n - 1];
      const p = ask(q);
      assert.ok(p.reply.text.startsWith(`Before "${c.mission}", which ends Chapter ${n}:`), `${q}: ${p.reply.text.slice(0, 80)}`);
      assert.equal(p.link?.href, `${MISSABLES_PAGE}#chapter-${n}`, q);
      assert.ok(p.remember.list.every((key) => c.items.some((x) => (x.pin ?? x.see) === key)), q);
    }
  assert.match(ask("what can i miss in chapter 5").reply.text, /Chapter 5/);
});

test("Sol asks which chapter you're in, and understands the reply", () => {
  const asked = ask("is anything missable?");
  assert.match(asked.reply.text, /Which chapter are you in\?$/);
  assert.equal(asked.remember.asks, "chapter");
  const said = { asks: "chapter", list: asked.remember.list, listPos: -1 };
  const replies = {
    1: ["1", "one", "the first one", "I just started", "still at Jason's house", "the prologue", "I haven't started yet"],
    2: ["2", "two", "the second", "chapter two", "I'm in chapter 2", "chapter too", "still at the motel", "um, chapter 2 I think"],
    3: ["the third", "I'm at the apartment", "I just started chapter 3", "I finished chapter 2"],
    4: ["number four", "chapter for", "I'm at the Y Hotel", "at the start of chapter 4"],
  };
  for (const [n, qs] of Object.entries(replies)) for (const q of qs) assert.equal(ask(q, said).link?.href, `${MISSABLES_PAGE}#chapter-${n}`, q);
  for (const q of ["the last one", "5", "I finished the story", "chapter 5"]) assert.equal(ask(q, said).act.href, `${MISSABLES_PAGE}#chapter-5`, q);
  // No idea? Sol says how to tell, and still waits for the number.
  const help = ask("no idea", said);
  assert.match(help.reply.text, /^Go by where you live\. Jason's house in Key Lento is Chapter 1, the Starlet Motel is Chapter 2/);
  assert.equal(help.remember.asks, "chapter");
  // Another question is another question, and a bare number means nothing when nobody asked.
  assert.deepEqual(ask("show me the first one", said).act, { type: "pin", id: "story-guns", item: 0 });
  assert.notEqual(ask("where is the nearest motel", said).link?.href, `${MISSABLES_PAGE}#chapter-2`);
  for (const q of ["two", "still at the motel", "I just started"]) assert.equal(missTalk(file).answer(q.toLowerCase(), ctx()), null, q);
});

test("saying where you are is enough", () => {
  for (const [q, n] of [["chapter 2", 2], ["I'm on chapter three", 3], ["I just started chapter 2", 2], ["I finished chapter 1", 2], ["I finished chapter 4", 5]]) {
    const p = ask(q);
    assert.equal(p.link?.href ?? p.act.href, `${MISSABLES_PAGE}#chapter-${n}`, q);
  }
  assert.match(ask("what happens in chapter 3").reply.text, /^No story spoilers from me\./);
  assert.match(ask("which chapter am I in?").reply.text, /Story Recap/);
});

test("what's ticked off isn't on the list anymore", () => {
  const [first, ...rest] = file.chapters[0].items;
  const p = ask("what should i do before tourist trap", { found: new Set([missKey(first)]) });
  assert.match(p.reply.text, /^1 of \d+ done\. Still to do before "Tourist Trap"/);
  assert.ok(!p.reply.text.includes(first.short));
  assert.ok(p.reply.text.includes(rest[0].short));
  const all = ask("what should i do before tourist trap", { found: new Set(file.chapters[0].items.map(missKey)) });
  assert.match(all.reply.text, /^You've ticked off everything for Chapter 1\./);
});

test("what goes and what stays, one thing at a time", () => {
  const one = file.chapters[0].asks;
  const says = [
    ["do i lose my money after chapter 1", one.money],
    ["do you keep your guns after tourist trap?", one.guns],
    ["do i keep my car after chapter 1", one.cars],
    ["do i lose my clothes after chapter 1", one.clothes],
    ["can i go back to jason's house", one.home],
    ["can i go back to the motel?", file.chapters[1].asks.home],
    ["what carries over to chapter 2", file.chapters[0].said],
    ["what do i lose when i start checking out", file.chapters[1].said],
    ["what happens if i start tourist trap", file.chapters[0].said],
    ["should i start sunset", file.chapters[3].said],
  ];
  for (const [q, a] of says) assert.equal(ask(q).reply.text, a, q);
  assert.match(ask("where did all my money go?").reply.text, /^If Chapter 1 just ended/);
  assert.match(ask("is there a point of no return").reply.text, /^There are four: "Tourist Trap" ends Chapter 1/);
  assert.match(ask("how much money do i need for checking out").reply.text, /\$15,000/);
  assert.match(ask("when does tourist trap start").reply.text, /last main mission of Chapter 1/);
});

test("is this one missable?", () => {
  assert.match(ask("is it missable?", { pinId: "murals-1010" }).reply.text, /^Yes\. Do it by about the middle of Chapter 3\./);
  assert.match(ask("is this missable", { pinId: "story-guns", item: 2 }).reply.text, /^Yes\. Get it during "The Missing Link"\./);
  const p = ask("is Monty's pistol missable?");
  assert.deepEqual([p.act.id, p.act.item], ["story-guns", 2]);
  assert.match(p.reply.text, /^Yes\. Get it during "The Missing Link"\./);
  assert.match(ask("which guns are missable").reply.text, /^Nine one-off guns you can miss\. Chapter 1: Donnie's/);
  assert.match(ask("is this missable?", { pinId: "cocaine-flamingos" }).reply.text, /^No\./);
  assert.match(ask("is this missable?").reply.text, /^Nothing that counts toward 100%/);
  assert.match(ask("is Eddie Acosta's rooftop pitch missable?").reply.text, /^Maybe\./, "guides disagree");
  assert.match(ask("is Pilot Pete's rifle missable?").reply.text, /^Maybe\. Get it before "Sunset"/);
  assert.match(ask("are Donnie's Aviators missable?").reply.text, /^Yes\. Get them during "Don Gone"/);
  assert.equal(ask("is the motel shotgun missable?").act.href, `${MISSABLES_PAGE}#motel-shotgun`, "no pin, so its line on the page");
  for (const q of ["are cards missable", "are basketball hoops missable", "is the Final Chapter hideout missable", "can you miss the hideouts"]) assert.match(ask(q).reply.text, /^No\./, q);
});

test("everyday questions with the same words aren't about this", () => {
  const talk = missTalk(file);
  for (const q of [
    "i am checking out the map",
    "where can i watch the sunset",
    "sunset",
    "what should i do",
    "what should i do next",
    "where should i go first",
    "how do i lose the cops",
    "how do i keep a car",
    "do i lose my guns when i die",
    "how do i get to vice city",
    "take me back to the motel",
    "how many chapters are there",
    "how long is chapter 3",
    "what missions are in chapter 2",
    "missing people",
    "the missing link",
    "how do i transfer my progress",
  ])
    assert.equal(talk.answer(q, ctx()), null, q);
});
