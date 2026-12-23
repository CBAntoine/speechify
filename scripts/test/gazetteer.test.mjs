import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createGazetteer, realAddressOf, realLine, realUrl } from "../../src/lib/gazetteer.ts";
import { haversineM } from "../../src/lib/geo-utils.ts";
import { KIND_IDS } from "../../src/lib/place-kinds.ts";

const read = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}.json`, import.meta.url), "utf8"));
const raw = read("gazetteer");
const places = read("places");
const G = createGazetteer(raw, places);
const names = (xs) => [...new Set(xs.map((p) => p.name))];
const none = (list, what) => assert.deepEqual(list, [], what);

test("the list is whole: every place has a name, a kind we know and a spot on the map", () => {
  assert.ok(G.places.length > 2000 && G.streets.length > 150, `${G.places.length} places, ${G.streets.length} streets`);
  none(raw.kinds.filter((k) => !KIND_IDS.includes(k)), "kinds the site doesn't know");
  none(raw.areas.filter((id) => !places.some((p) => p.id === id)), "districts the map doesn't know");
  none(G.places.filter((p) => !p.name.trim() || !p.kind || !(p.lng > -88 && p.lng < -79.5 && p.lat > 24.2 && p.lat < 31.2)).map((p) => p.name), "no name, no kind or off the map");
  none(raw.places.filter((r) => r.length > 12), "columns nobody declared");
  // One building can hold several shops, so its number can come back, but never with the same name.
  assert.equal(new Set(raw.places.map((r) => `${r[0]} ${r[1]}`)).size, raw.places.length, "a place twice");
});

test("every place and street has a link of its own that works in an address", () => {
  for (const xs of [G.places, G.streets]) {
    assert.equal(new Set(xs.map((x) => x.key)).size, xs.length, "a key twice");
    none(xs.filter((x) => !/^[a-z0-9][a-z0-9-]*$/.test(x.key)).map((x) => x.key), "keys that don't work in a link");
  }
  const p = G.places[352];
  assert.equal(G.byKey(p.key), p);
});

test("a street counts the places that are on it", () => {
  none(G.streets.filter((s) => s.count !== G.on(s).length).map((s) => `${s.name}: says ${s.count}, has ${G.on(s).length}`), "wrong counts");
  assert.ok(G.street("Thompson Avenue").count > 50);
  // Known from addresses alone. It still has a name and a spot.
  assert.ok(G.streets.some((s) => !s.count));
});

const km = (a, b) => haversineM([a.lng, a.lat], [b.lng, b.lat]) / 1000;

test("the shops of one mall, and the cabins of one camp, stand together", () => {
  const groups = Map.groupBy(G.places.filter((p) => p.within && p.within !== "Peregrine Bay"), (p) => p.within);
  const wide = [...groups].flatMap(([name, xs]) => {
    const most = Math.max(...xs.flatMap((a) => xs.map((b) => km(a, b))));
    return most > 1 ? [`${name}: ${most.toFixed(1)} km`] : [];
  });
  assert.ok(groups.size > 10);
  none(wide, "torn apart");
});

test("a find in a building with a name stands at it", () => {
  // After a rebuild of the list: scripts/place-finds.mjs --redo with these.
  const hints = read("../scripts/place-hints");
  const finds = new Map(read("locations").map((l) => [l.id, l]));
  const at = new Map(raw.places.map((r) => [r[0], { lng: r[7], lat: r[8] }]));
  const tied = Object.entries(hints).filter(([, h]) => h.ring);
  assert.ok(tied.length > 100);
  none(tied.filter(([, h]) => !at.has(h.ring)).map(([key]) => key), "tied to a number that isn't there");
  const off = tied.flatMap(([key, h]) => {
    const [id, i] = key.split("/");
    const spot = i == null ? finds.get(id) : finds.get(id).points[i];
    const far = km(spot, at.get(h.ring));
    return far > 0.15 ? [`${key}: ${far.toFixed(2)} km`] : [];
  });
  none(off, "away from their building");
});

test("somebody's home never gets an address", () => {
  const homes = G.places.filter((p) => p.home);
  assert.ok(homes.length > 0);
  none(raw.places.filter((r) => r[9] & 4 && r[10] && (r[10][0] || r[10][1])).map((r) => r[1]), "homes with a door");
  none(homes.filter((p) => realAddressOf(p) || realUrl(p) || !/private home/.test(realLine(p) ?? "private home")).map((p) => p.name), "homes with a link");
});

test("only facts we meant to keep: no map codes, markup or contact details", () => {
  const text = raw.places.flatMap((r) => [r[1], r[2], r[6], ...(r[10] ? r[10].slice(0, 2) : [])]).concat(raw.streetNames, raw.cities).filter((x) => typeof x === "string");
  none(text.filter((t) => /[<>{}]|https?:|@[a-z]+\.|\b[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}\b/.test(t)), "text that isn't a name or an address");
  assert.deepEqual(Object.keys(raw), ["source", "fields", "kinds", "areas", "streetNames", "cities", "streets", "places"]);
});

test("the people who made the list get their credit", () => {
  assert.deepEqual(raw.source, { name: "gtadb.org", url: "https://map.gtadb.org/", licence: "CC BY 4.0", licenceUrl: "https://creativecommons.org/licenses/by/4.0/" });
  const src = (f) => readFileSync(new URL(`../../src/${f}`, import.meta.url), "utf8");
  assert.match(src("app/(site)/about/page.tsx"), /id="places"[\s\S]*source\.url[\s\S]*source\.licenceUrl/);
  assert.match(src("components/map/named-layers.ts"), /gtadb\.org<\/a>, CC BY 4\.0/);
});

test("finds a place by name, with or without its district", () => {
  assert.deepEqual(names(G.called("Hoodwinks Bar")), ["Hoodwinks Bar"]);
  assert.deepEqual(names(G.called("hanks waffles")), ["Hank's Waffles"]);
  const all = G.called("Fleeca");
  const there = G.called("the Fleeca in Ocean Beach");
  assert.ok(all.length > there.length && there.length > 0);
  assert.ok(there.every((p) => p.area.name === "Ocean Beach"));
  assert.deepEqual(names(G.called("Ocean Beach Fleeca")), ["Fleeca"]);
  assert.deepEqual(G.called("Nowhere Diner"), []);
});

test("the search box forgives a slip, and keeps quiet about everything else", () => {
  const slip = (t) => names(G.search(t, { minCoverage: 0.7, minName: 0.4 }));
  assert.deepEqual(slip("hoodwnks"), ["Hoodwinks Bar"]);
  assert.deepEqual(slip("lombnak"), ["Lombank"]);
  assert.deepEqual(slip("marbel hotel"), ["Marbelle Hotel"]);
  for (const t of ["treasure", "safe codes", "secret mission", "unicorn"]) assert.deepEqual(slip(t), [], t);
});

test("part of a name will do, unless it's a real town or an everyday word", () => {
  assert.deepEqual(names(G.partly("hoodwinks")), ["Hoodwinks Bar"]);
  assert.deepEqual(names(G.partly("pitcher lounge")), ["Pitcher Lounge Sports Rock Café"]);
  assert.deepEqual(names(G.partly("xero")), ["Xero Gas Station"]);
  for (const t of ["Key West", "Ocala", "Orlando", "beach", "ocean", "n"]) assert.deepEqual(names(G.partly(t)), [], t);
  assert.ok(G.isTown("key west") && !G.isTown("hoodwinks"));
});

test("reads a street however it's written, a letter off too, but never the wrong number", () => {
  assert.equal(G.street("Thompson Ave").name, "Thompson Avenue");
  assert.equal(G.street("Miramar Drive").name, "Mirimar Drive");
  assert.equal(G.street("Southwest 4th Street").name, "SW 4th Street");
  assert.equal(G.street("SW 499th Street"), null);
  assert.equal(G.street("Hoodwinks Bar"), null);
});

test("knows what a question is after, and where", () => {
  const ask = (t) => {
    const a = G.ask(t);
    return a && { kind: a.kinds[0], area: a.area?.name, street: a.street?.name, nearest: a.nearest, rest: a.rest };
  };
  assert.deepEqual(ask("bars in crosstown"), { kind: "bar", area: "Crosstown", street: undefined, nearest: false, rest: [] });
  assert.deepEqual(ask("clothes shops on thompson avenue"), { kind: "clothes", area: undefined, street: "Thompson Avenue", nearest: false, rest: [] });
  assert.deepEqual(ask("where is the nearest gas station"), { kind: "gas", area: undefined, street: undefined, nearest: true, rest: [] });
  assert.equal(ask("restaurants in the game").area, undefined);
  assert.deepEqual(ask("a hotel with a ghost").rest, ["ghost"]);
  assert.equal(ask("the alligator with the hat"), null);
  // A pizza place is one sort of fast food: only the ones that say so.
  const pizza = G.answer(G.ask("pizza places"));
  assert.ok(pizza.length > 3 && pizza.every((p) => /pizz/i.test(`${p.name}${p.note}${p.real?.name}`)));
});

test("a district counts for its city and county, whichever copy of the list it comes from", () => {
  const copy = (id) => ({ ...places.find((p) => p.id === id) });
  const crosstown = G.of(["bar"], { area: copy("crosstown") });
  const city = G.of(["bar"], { area: copy("vice-city") });
  assert.ok(crosstown.length > 0 && city.length > crosstown.length);
  assert.ok(crosstown.every((p) => city.includes(p)));
});

test("a real building leads to the one in the game", () => {
  assert.deepEqual(names(G.basedOn("Club Space")), ["The Vault"]);
  assert.deepEqual(G.basedOn("Museum"), []);
  assert.ok(G.fromTown("Miami Beach").length > 100);
});
