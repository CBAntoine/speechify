// What the guide says about shops, buildings and streets, against the real map data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createGazetteer } from "../../src/lib/gazetteer.ts";
import { createBrain } from "../../src/lib/guide-brain.ts";
import { KIND_IDS } from "../../src/lib/place-kinds.ts";
import { ALSO, SETS, SORTS, pickNamed, pickNearest } from "../../src/lib/place-talk.ts";

const read = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), "utf8"));
const locations = read("locations");
const dataSrc = readFileSync(new URL("../../src/lib/data.ts", import.meta.url), "utf8");
const categories = Object.fromEntries([...dataSrc.matchAll(/^\s+"?([a-z-]+)"?: \{ label: "([^"]+)", plural: "([^"]+)"/gm)].map((m) => [m[1], { label: m[2], plural: m[3] }]));
const G = createGazetteer(read("gazetteer"), read("places"));
const brain = createBrain({ name: "Sol", locations, tips: read("tips"), news: read("news"), regions: read("regions"), places: read("places"), categories, real: read("real-life"), goals: read("goals"), missables: read("missables"), named: () => G });
const downtown = [-80.19, 25.775];
const ask = (q, ctx = {}) => brain.understand(q, { found: new Set(), center: downtown, zoom: 12, ...ctx });
const one = (q, ctx) => {
  const { act } = ask(q, ctx);
  assert.equal(act.type, "named", `"${q}" gives ${JSON.stringify(act).slice(0, 90)}`);
  return G.places[act.i];
};
const many = (q, ctx) => {
  const { act } = ask(q, ctx);
  assert.equal(act.type, "nameds", `"${q}" gives ${JSON.stringify(act).slice(0, 90)}`);
  return act.ids.map((i) => G.places[i]);
};

test("the finds that answer for a kind of place exist", () => {
  const ids = new Set(locations.map((l) => l.id));
  assert.deepEqual([...Object.values(SETS), ...Object.values(SORTS), ...Object.values(ALSO)].filter((id) => !ids.has(id)), []);
  assert.deepEqual(Object.keys(SETS).filter((k) => !KIND_IDS.includes(k)), []);
});

test("the nearest one, from where the map is or from a place they name", () => {
  assert.equal(one("where is the nearest gas station").kind, "gas");
  const p = one("nearest hospital to Ocean Beach");
  assert.equal(p.kind, "hospital");
  assert.equal(p.area.name, "Vice Beach");
  // Zoomed out there's nothing to measure from.
  assert.match(ask("nearest gas station", { zoom: 6, center: [-81.2, 27.4] }).reply.text, /Zoom in/);
});

test("a kind of place in a district or on a street, and nowhere else", () => {
  for (const [q, kind, area] of [["bars in Crosstown", "bar", "Crosstown"], ["hotels in Ocean Beach", "hotel", "Ocean Beach"], ["restaurants in Port Gellhorn", "restaurant", "Port Gellhorn"]]) {
    const xs = many(q);
    assert.ok(xs.every((p) => p.kind === kind && p.area.name === area), q);
  }
  assert.ok(many("clothes shops on Thompson Avenue").every((p) => p.street.includes("Thompson Avenue")));
  // None there: say so, and give the closest one.
  const none = ask("pubs in Grassrivers");
  assert.match(none.reply.text, /^I don't have a bar in Grassrivers\. The closest is /);
  assert.equal(none.act.type, "named");
});

test("shops by name, whole or in part, and the closest of a chain", () => {
  assert.equal(one("where is the Hoodwinks Bar").name, "Hoodwinks Bar");
  assert.equal(one("hoodwinks").name, "Hoodwinks Bar");
  for (const q of ["Fleeca in Ocean Beach", "the Ocean Beach Fleeca"]) assert.ok(many(q).every((p) => p.name === "Fleeca" && p.area.name === "Ocean Beach"), q);
  assert.equal(ask("Lombank in Ocean Beach").act.id, "lombank-ocean-beach-safes");
  assert.ok(many("Xero Gas Station").length > 5);
  for (const [q, name] of [["nearest Xero", "Xero Gas Station"], ["the nearest Xero Gas Station", "Xero Gas Station"], ["closest Burger Shot", "Burger Shot"], ["nearest Fleeca", "Fleeca"], ["nearest Lombank", "Lombank"]]) assert.equal(one(q).name, name, q);
  // A set of ours has every one of these, with more to say about each.
  assert.equal(ask("nearest Pay 'n' Spray").act.id, "pay-n-spray-locations");
  // Nobody has charted one: say so, not six other things.
  assert.match(ask("nearest unicorn").reply.text, /^I don't have that charted/);
});

test("a real building or road, and what it is in the game", () => {
  assert.equal(one("is Club Space in the game").name, "The Vault");
  assert.match(ask("what's Washington Avenue called in the game").reply.text, /Thompson Avenue/);
  assert.match(ask("what is Thompson Avenue in real life").reply.text, /Washington Avenue/);
  assert.match(ask("what is The Vault based on").reply.text, /Club Space/);
  assert.match(ask("what's the real Hoodwinks Bar").reply.text, /Miami/);
  // A real town isn't a shop with the same words in its name.
  assert.deepEqual(ask("take me to Key West").act, { type: "place", query: "key west" });
  assert.match(ask("is Key West in the game").reply.text, /don't know of a town/);
});

test("what's on a street", () => {
  assert.ok(many("what's on Huevo Street").every((p) => p.street.includes("Huevo Street")));
  const empty = G.streets.find((s) => !s.count);
  assert.match(ask(`what's on ${empty.name}`).reply.text, /don't have a shop or building/);
});

test("the finds still go first", () => {
  for (const [q, id] of [
    ["watches", "luxury-watches"],
    ["gun stores", "gun-stores-unique-weapons"],
    ["casino", "locked-casinos-and-go-karts"],
    ["pay n spray", "pay-n-spray-locations"],
    ["Marbelle Hotel", "marbelle-hotel"],
    ["taxi", "skip-the-drive-by-taxi"],
  ]) {
    const { act } = ask(q);
    assert.equal(act.id, id, `"${q}" gives ${JSON.stringify(act).slice(0, 90)}`);
  }
  // Everyday words that happen to be on a sign somewhere.
  for (const q of ["health", "where can I park", "how do I get a wanted level down"]) assert.ok(!ask(q).act.type.startsWith("named"), q);
});

test("the one that's open can be asked about and driven to", () => {
  const p = one("Hoodwinks Bar");
  assert.match(ask("can I go in", { namedI: p.i }).reply.text, /Hoodwinks Bar/);
  assert.deepEqual(ask("route me there", { namedI: p.i }).act.to, `@${p.i}`);
  assert.match(ask("what is it in real life", { namedI: p.i }).reply.text, /Miami/);
});

test("the route planner and the voice agent get one spot for what was said", () => {
  const pick = (q, o) => pickNamed(G, q, { here: downtown, part: true, ...o });
  assert.equal(pick("@352"), G.places[352]);
  assert.equal(pick("the nearest gas station").kind, "gas");
  assert.equal(pick("a hotel in Ocean Beach").area.name, "Ocean Beach");
  assert.equal(pick("nearest bank").kind, "bank");
  assert.equal(pick("Huevo St").name, "Huevo Street");
  assert.equal(pick("hoodwinks").name, "Hoodwinks Bar");
  for (const q of ["Collins Avenue", "Lincoln Road", "Key West", "Orlando", "the beach", "@99999"]) assert.equal(pick(q), null, q);
});

// ── Kinds of place that a find covers ──
const find = (id) => locations.find((l) => l.id === id);
const opens = (q, ctx) => {
  const { act } = ask(q, ctx);
  return act.type === "list" ? act.ids.join(" ") : act.item != null ? `${act.id}/#` : act.id;
};

test("hotel isn't the Y Hotel with a letter missing", () => {
  assert.equal(one("nearest hotel").kind, "hotel");
  for (const q of ["hotel", "where can i find a hotel", "hotels"]) assert.ok(many(q).every((p) => p.kind === "hotel"), q);
  assert.equal(ask("where is the Y Hotel").act.id, "y-hotel");
  // Nor is a saloon Salton, or a hotel's bar in Ocean Beach the power station.
  assert.equal(one("nearest saloon").kind, "bar");
  assert.equal(ask("nearest power station").act.id, "t-h-power-station");
  assert.match(ask("power station in Ocean Beach").reply.text, /^I don't have a power station in Ocean Beach/);
});

test("everyday words for a kind of place open the find about it", () => {
  for (const [q, id] of [
    ["ammu nation", "gun-stores-unique-weapons"],
    ["where can I find a tuning shop", "mod-shops"],
    ["body shop", "pay-n-spray-locations"],
    ["where can i get a haircut", "salons-and-tattoo-shops hairstyle-magazines"],
    ["barber", "salons-and-tattoo-shops"],
    ["tattoo studio", "salons-and-tattoo-shops"],
    ["jeweler", "pawn-and-jewelry-stores"],
    ["fitness center", "gyms-and-fitness"],
    ["airfield", "airports-and-airstrips"],
    ["garage", "garages-for-sale"],
    ["station", "vice-city-metro"],
    ["credit union", "banks-and-payday-loans"],
    ["bank", "banks-and-payday-loans bank-vaults"],
    ["shooting range", "griffin-shooting-range rodgers-ranch-shooting-range"],
    ["graveyard", "grayson-pet-cemetery deep-roots-memorial"],
    ["taxi company", "skip-the-drive-by-taxi"],
  ])
    assert.equal(opens(q), id, q);
  assert.match(ask("bank").reply.text, /^There are two: .+ and .+\. Which one\?$/);
  // A list of doors says more here.
  assert.ok(many("thrift stores").every((p) => p.kind === "thrift"));
  assert.match(ask("tennis courts").reply.text, /no match to play/);
  assert.match(ask("bowling alley").reply.text, /can't bowl/);
  // The name of one of them is still that one.
  for (const [q, id] of [["Capri station", "vice-city-metro/#"], ["Persistence Road Garage", "garages-for-sale/#"], ["Monument of Leonida", "waink-landmarks-sculptures/#"], ["Key Lento airstrip", "airports-and-airstrips/#"]]) assert.equal(opens(q), id, q);
});

test("the nearest one of a kind a find covers", () => {
  // The find's own spot when it has one there, as it says what it costs or that the door is locked.
  for (const [q, id] of [["nearest gym", "gyms-and-fitness/#"], ["nearest garage", "garages-for-sale/#"], ["closest gun store to Tequesta", "gun-stores-unique-weapons/#"], ["closest mod shop to the Stockyard", "mod-shops/#"], ["nearest airport", "airports-and-airstrips/#"], ["nearest race track", "race-tracks/#"], ["nearest shooting range", "griffin-shooting-range"], ["nearest casino", "locked-casinos-and-go-karts/#"], ["nearest cemetery", "deep-roots-memorial"], ["nearest taxi", "skip-the-drive-by-taxi"]])
    assert.equal(opens(q), id, q);
  // Else the building, with the find one tap away.
  for (const [q, kind, chip] of [["nearest bank", "bank", "banks"], ["nearest barber", "hair", "salons"], ["nearest thrift store", "thrift", "Clothes"], ["nearest pawnbroker", "pawn", "Pawn shops"]]) {
    assert.equal(one(q).kind, kind, q);
    assert.ok(ask(q).reply.chips.some((c) => c.startsWith("Show ") && c.includes(chip)), `${q}: ${ask(q).reply.chips}`);
  }
  assert.match(ask("nearest garage").reply.text, /^The closest garage you can buy is [\d.]+ mi away: /);
  assert.match(ask("nearest gym", { zoom: 6 }).reply.text, /Zoom in/);
  assert.match(ask("closest gym to Port Gellhorn").reply.text, /^The closest gym to Port Gellhorn is /);
  // Asked again, they want another. "Next" walks on.
  const first = ask("nearest gym").act.item;
  assert.notEqual(ask("nearest gym", { pinId: "gyms-and-fitness", item: first }).act.item, first);
  const hotel = one("nearest hotel");
  assert.notEqual(one("nearest hotel", { namedI: hotel.i, center: [hotel.lng, hotel.lat] }), hotel);
  assert.ok(ask("nearest barber").remember.list.length > 10);
});

test("a route goes to the same one the guide would show", () => {
  for (const q of ["gym", "hotel", "bank", "gun store", "garage", "station", "shooting range"]) {
    const { act } = ask(`nearest ${q}`);
    const key = act.type === "named" ? `@${act.i}` : act.item != null ? `${act.id}/${act.item}` : act.id;
    assert.equal(ask(`route me to the nearest ${q}`).act.to, key, q);
    const x = pickNearest(G, `the nearest ${q}`, downtown, find);
    assert.equal("named" in x ? `@${x.named.i}` : "item" in x ? `${x.item.loc.id}/${x.item.i}` : x.find.id, key, q);
  }
  assert.equal(pickNearest(G, "gyms in Crosstown", downtown, find), null);
  assert.equal(pickNearest(G, "the nearest mural", downtown, find), null);
});
