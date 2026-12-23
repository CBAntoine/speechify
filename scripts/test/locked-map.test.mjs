import assert from "node:assert/strict";
import { test } from "node:test";
import { lock, lockedFile, readShort, unlock } from "../../src/lib/locked-map.ts";
import { PREVIEW_PLACES, packMap, unpackMap } from "../../src/lib/tour-map.ts";

const place = (i) => ({ id: `stop-${i}`, name: `Stop ${i}`, kind: "sight", address: `${i} Harbour Road`, line: `The story of stop ${i}.`, tags: ["photo"], lng: -80 - i / 1000, lat: 25 + i / 1000 });
const map = (n) => ({ slug: "sample", name: "Harbour tour", town: "the harbour", travel: "driving", start: ["Where can we eat?"], stops: Array.from({ length: n }, (_, i) => `stop-${i}`), places: Array.from({ length: n }, (_, i) => place(i)) });

test("a short link opens the whole map, even one bigger than people can make themselves", async () => {
  const { id, key, file } = await lock(await packMap(map(37), 60));
  const hash = `${id}.${key}`;
  assert.deepEqual(readShort(hash), { id, key });
  assert.match(lockedFile(id), /^\/p\/[a-z0-9]{8}\.bin$/);
  assert.ok(hash.length < 40);
  const back = await unpackMap(await unlock(file, key), 60);
  assert.equal(back.name, "Harbour tour");
  assert.equal(back.places.length, 37);
  assert.equal(back.stops.length, 37);
  assert.deepEqual(back.start, ["Where can we eat?"]);
});

test("a short link holds a whole festival; a link people make themselves doesn't", async () => {
  const { key, file } = await lock(await packMap(map(400), 400));
  assert.equal((await unpackMap(await unlock(file, key), 400)).places.length, 400);
  assert.equal((await unpackMap(await packMap(map(400)))).places.length, PREVIEW_PLACES);
  assert.equal((await unpackMap(await packMap(map(400), 400))).places.length, PREVIEW_PLACES, "whatever somebody puts in the link");
});

test("the published file gives nothing away and opens with its own key only", async () => {
  const one = await lock(await packMap(map(3)));
  const two = await lock(await packMap(map(3)));
  assert.ok(!Buffer.from(one.file).toString("latin1").includes("Harbour"));
  assert.notDeepEqual(one.file, two.file);
  assert.equal(await unlock(one.file, two.key), null);
  const damaged = one.file.slice();
  damaged[damaged.length - 1] ^= 1;
  assert.equal(await unlock(damaged, one.key), null);
  assert.equal(await unlock(new Uint8Array(4), one.key), null);
});

test("a link that has been sent can show a newer map", async () => {
  const sent = await lock(await packMap(map(3)));
  const newer = await lock(await packMap(map(5)), { id: sent.id, key: sent.key });
  assert.equal(`${newer.id}.${newer.key}`, `${sent.id}.${sent.key}`);
  assert.equal((await unpackMap(await unlock(newer.file, sent.key))).places.length, 5);
  assert.notDeepEqual(newer.file.slice(0, 12), sent.file.slice(0, 12), "never the same starting value twice with one key");
});

test("long preview links and half a short link aren't taken for short ones", async () => {
  assert.equal(readShort(await packMap(map(3))), null);
  for (const x of ["", "abcd2345", "abcd2345.", "abcd2345.short", "ABCD2345.aaaaaaaaaaaaaaaaaaaaaa", "../../etc.aaaaaaaaaaaaaaaaaaaaaa"]) assert.equal(readShort(x), null, x);
});
