// How people ask for a route, and what only sounds like one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { plainText } from "../../src/lib/find.ts";
import { tripIn } from "../../src/lib/trip-ask.ts";

const trip = (q, drawn) => {
  const x = tripIn(plainText(q), drawn);
  return x && [x.from ?? null, x.to];
};

test("both ends, in either order", () => {
  for (const q of ["Route me from the airport to Ocean Beach", "how do I get from the airport to Ocean Beach?", "what's the fastest way from the airport to Ocean Beach", "how far is it from the airport to Ocean Beach", "distance between the airport and Ocean Beach", "from the airport to Ocean Beach"])
    assert.deepEqual(trip(q), ["the airport", "ocean beach"], q);
  for (const q of ["take me to Ocean Beach from the airport", "how do I get to Ocean Beach from the airport", "how far is Ocean Beach from the airport?", "how far away is Ocean Beach from the airport", "drive to Ocean Beach from the airport"]) assert.deepEqual(trip(q), ["the airport", "ocean beach"], q);
  assert.deepEqual(trip("Vice City to Key Lento"), ["vice city", "key lento"]);
  assert.deepEqual(trip("route from here to Ocean Beach"), ["here", "ocean beach"]);
  for (const q of ["how long to get to Port Gellhorn", "how long does it take to drive to Port Gellhorn", "how long would it take me to reach Port Gellhorn"]) assert.equal(trip(q)?.[1], "port gellhorn", q);
});

test("'there' is what's open on the map", () => {
  for (const q of ["take me there from Ocean Beach", "route me there from Ocean Beach", "how do I get there from Ocean Beach", "directions from Ocean Beach", "show me the way from Ocean Beach", "how far is it from Ocean Beach", "how long does it take to get there from Ocean Beach", "take me from Ocean Beach to there", "drive there from Ocean Beach please", "could you take me there from Ocean Beach"])
    assert.deepEqual(trip(q), ["ocean beach", null], q);
  for (const q of ["take me there", "Can you take me there?", "how do I get there", "show me the way", "directions please", "get me there now", "walk me there", "let's go there", "what's the best way there", "take me to it"]) assert.deepEqual(trip(q), [null, null], q);
  // With a route on the map, just a start moves its start.
  assert.deepEqual(trip("no, from Ocean Beach", true), ["ocean beach", null]);
  assert.equal(trip("from Ocean Beach"), null);
});

test("how they travel isn't part of the place", () => {
  const by = (q) => tripIn(plainText(q));
  assert.deepEqual([by("take me there from Key Lento by boat").from, by("take me there from Key Lento by boat").mode], ["key lento", "driving"]);
  assert.equal(by("walk there from Ocean Beach").mode, "walking");
  assert.equal(by("how far is it from Ocean Beach by bike").mode, "cycling");
});

test("who's going, and how far it is", () => {
  const ask = (q) => tripIn(plainText(q));
  // "Take me to a hospital from the bank" is a trip. The money's isn't.
  assert.equal(ask("take me to a hospital from the bank").them, true);
  assert.equal(ask("how do I get to a hospital from the bank").them, true);
  assert.ok(!ask("how do I get the money from the bank to the garage")?.them);
  for (const q of ["how far is Orlando", "how far away is the lighthouse from the airport", "distance between the airport and Ocean Beach"]) assert.equal(ask(q).far, true, q);
  assert.ok(!ask("take me to Orlando from the airport").far);
});

test("what isn't a trip, or only might be one", () => {
  for (const q of ["how do I get the money from the bank", "get it from the lawyer", "take this", "how long is the game", "how far am I", "what do I get for the nest", "go to Ocean Beach", "clear the route", "secrets from the trailer", "who is it from", "how to get into the safe"]) assert.equal(trip(q), null, q);
  // Worded like a trip: only when both ends are places.
  for (const q of ["how do I get to the vault from the back door", "how do I get from chapter 1 to chapter 2", "how long does it take to walk from one side of the map to the other", "take me there from the airport"]) assert.equal(tripIn(plainText(q)).maybe, true, q);
  assert.equal(tripIn(plainText("directions from the airport to 1100 5th St")).maybe, false);
});
