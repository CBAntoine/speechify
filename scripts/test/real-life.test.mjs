/** The real places behind the game's: the list itself, and what Sol says about them. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createBrain } from "../../src/lib/guide-brain.ts";
import { REAL_NAMES } from "../../src/lib/real-names.ts";

const read = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), "utf8"));
const locations = read("locations");
const places = read("places");
const real = read("real-life");
const categories = Object.fromEntries([...new Set(locations.map((l) => l.category))].map((c) => [c, { label: c, plural: `${c}s` }]));
const brain = createBrain({ name: "Sol", locations, tips: read("tips"), news: read("news"), regions: read("regions"), places, categories, real });
const ask = (q, ctx = {}) => brain.understand(q, { found: new Set(), center: [-80.2, 25.78], ...ctx });
const plain = (s) => s.toLowerCase().replace(/^the /, "");

test("every real place is in Florida, sourced and complete", () => {
  const ids = new Set();
  for (const p of real) {
    assert.ok(!ids.has(p.id), `${p.id} twice`);
    ids.add(p.id);
    assert.ok(p.lng > -87.7 && p.lng < -79.9 && p.lat > 24.4 && p.lat < 31.1, `${p.id} is outside Florida`);
    for (const k of ["real", "inGame", "kind", "city", "area", "match", "about"]) assert.ok(p[k]?.trim(), `${p.id} has no ${k}`);
    assert.ok(["confirmed", "reported", "theory"].includes(p.confidence), p.id);
    assert.ok(p.sources.length && p.sources.every((s) => s.label && s.url.startsWith("https://")), `${p.id} needs https sources`);
  }
});

test("every in-game name is a place the map knows", () => {
  const known = new Set(places.flatMap((p) => [p.name, ...(p.aliases ?? [])]).map(plain));
  assert.deepEqual(real.filter((p) => !known.has(plain(p.inGame))).map((p) => p.inGame), []);
});

test("Sol says what any in-game place is in real life", () => {
  const wrong = [];
  for (const p of real) {
    for (const q of [`what is ${p.inGame} in real life?`, `where is ${p.inGame} irl`, `is ${p.inGame} based on a real place?`]) {
      const a = ask(q);
      if (!(a.act.type === "real" && a.act.id === p.id)) wrong.push(`${q} → ${a.act.type} ${a.act.id ?? ""}: ${a.reply.text.slice(0, 80)}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("and the other way round, by the real name", () => {
  const wrong = [];
  for (const p of real) {
    const a = ask(`is ${p.real.replace(/ \(.*/, "")} in the game?`);
    if (!(a.act.type === "real" && a.act.id === p.id)) wrong.push(`${p.real} → ${a.act.type} ${a.act.id ?? ""}: ${a.reply.text.slice(0, 80)}`);
  }
  assert.deepEqual(wrong, []);
});

test("towns and regions get their real name", () => {
  for (const [game, name] of REAL_NAMES) {
    const text = ask(`what is ${game} in real life?`).reply.text;
    if (name.startsWith("Nowhere")) {
      assert.match(text, /no real twin/);
      continue;
    }
    const first = name.replace(/^The /, "").split(/[,:]/)[0];
    assert.ok(text.includes(first) || real.some((p) => plain(p.inGame) === plain(game) && text.includes(p.real)), `${game}: ${text}`);
  }
});

test("asking for all of them switches the layer on", () => {
  for (const q of ["show me the real life locations", "which places are real?", "what real places are in the game", "real life locations"]) {
    const a = ask(q);
    assert.deepEqual([a.act.type, a.act.id ?? null], ["real", null], `${q}: ${a.reply.text}`);
  }
});

test("'is it real?' about a secret still means the evidence", () => {
  for (const id of ["skunk-ape-mr-mangrove", "alien-abduction-kelly-county"]) {
    const l = locations.find((x) => x.id === id) ?? locations.find((x) => x.category === "secret");
    const a = ask("is it real?", { pinId: l.id });
    assert.notEqual(a.act.type, "real", a.reply.text);
  }
});

test("everyday questions never land on a real place by accident", () => {
  for (const q of ["where can I find real money", "what's the best car", "secrets near me", "how do I make real progress", "what's new today", "plan a secret hunt", "where are the safes"]) {
    const a = ask(q);
    assert.notEqual(a.act.type, "real", `${q}: ${a.reply.text}`);
  }
});

test("a question about an area or a kind of place gets a list", () => {
  const keys = ask("what real places are in the keys").reply.text;
  for (const p of real.filter((x) => x.area === "The Keys")) assert.ok(keys.includes(p.inGame), `${p.inGame} missing from: ${keys}`);
  const hotels = ask("which hotels are real").reply.text;
  assert.match(hotels, /Ocean View Hotel/);
  assert.doesNotMatch(hotels, /Rusty Anchor/);
});

test("finds near a real place are the ones around it on the map", () => {
  const a = ask("secrets near the clevelander");
  assert.equal(a.act.type, "list", a.reply.text);
  assert.match(a.reply.text, /closest to Clevelander/);
});

test("the answer names the other half of the pair", () => {
  assert.match(ask("what is the rusty anchor in real life").reply.text, /^In real life, that's Caribbean Club in Key Largo\./);
  assert.match(ask("where is the caribbean club").reply.text, /^In the game, that's the Rusty Anchor\./);
  assert.match(ask("what is hamlet in real life").reply.text, /^In real life, that's Homestead\./);
});
