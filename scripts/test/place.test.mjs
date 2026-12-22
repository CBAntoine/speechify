import test from "node:test";
import assert from "node:assert/strict";
import { aim, compassWithin, isWet, mentions, placeIndex, streetsIn } from "../lib/place.mjs";

const index = placeIndex([
  { name: "Leonida Shores", type: "city", lng: -80.2, lat: 25.8, radiusKm: 10 },
  { name: "Crosstown", type: "neighborhood", parent: "Leonida Shores", lng: -80.2, lat: 25.8, radiusKm: 1.5 },
  { name: "The Stockyard", type: "neighborhood", parent: "Leonida Shores", lng: -80.2, lat: 25.83, radiusKm: 1.2, aliases: ["Stockyard district"] },
  { name: "Key Lento", type: "town", lng: -80.45, lat: 25.1, radiusKm: 6 },
  { name: "Key Lento Marina", type: "landmark", parent: "Key Lento", lng: -80.43, lat: 25.12, radiusKm: 0.4 },
]);
const city = index.find("Leonida Shores");
const at = (words, place = "Leonida Shores") => aim({ name: "Safe", area: words, place }, index);

test("finds a place by name, alias or without its The", () => {
  for (const n of ["The Stockyard", "stockyard", "Stockyard District"]) assert.equal(index.find(n)?.name, "The Stockyard");
});

test("the longest name wins", () => {
  const found = mentions("behind Key Lento Marina", null, index).map((m) => m.place.name);
  assert.deepEqual(found, ["Key Lento Marina"]);
});

test("north of a place is outside it, its north end is inside", () => {
  const crosstown = index.find("Crosstown");
  const outside = at("Just an alley, two blocks north of Crosstown");
  const inside = at("At the north end of Crosstown");
  const km = (t) => (t.at[1] - crosstown.lat) * 111;
  assert.ok(km(outside) > crosstown.radiusKm, `outside: ${km(outside)} km`);
  assert.ok(km(inside) > 0.3 && km(inside) < crosstown.radiusKm, `inside: ${km(inside)} km`);
  assert.equal(outside.how, "beside Crosstown");
  assert.equal(inside.how, "part of Crosstown");
});

test("reads directions with and without 'the', and the other way round", () => {
  const m = (t) => mentions(t, city, index)[0];
  assert.deepEqual(m("southwest of the Stockyard").dir, [-0.71, -0.71]);
  assert.deepEqual(m("Crosstown is just to its east").dir.map((v) => v + 0), [-1, 0]); // + 0 turns -0 into 0
  assert.equal(m("in the middle of Crosstown").dir, null);
});

test("a place that's only a heading isn't where the thing is", () => {
  assert.deepEqual(mentions("take the road towards Crosstown", city, index), []);
});

test("a side of the place itself", () => {
  assert.deepEqual(compassWithin("In the north of town", city).dir, [0, 1]);
  assert.ok(compassWithin("Far southeast of the city", city).reach > compassWithin("Southeast of the city", city).reach);
  assert.equal(compassWithin("On northwest 8th street", city), null);
  assert.equal(compassWithin("North of the gas station", city), null);
});

test("only real street names count as streets", () => {
  assert.deepEqual(streetsIn("Corner of Ocean Drive and NW 7th Ave"), ["Ocean Drive", "NW 7th Ave"]);
  assert.deepEqual(streetsIn("off Highway 404"), []);
});

test("knows a wreck from a boathouse", () => {
  for (const wet of ["On the seabed", "Sunken yacht", "Moored in the bay"]) assert.ok(isWet(wet), wet);
  for (const dry of ["By the water tower", "Rocks by the water", "Inside the boathouse, docked boats outside", "Behind a swimming pool"]) assert.ok(!isWet(dry), dry);
});
