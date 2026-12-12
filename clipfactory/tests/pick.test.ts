import { test } from "node:test";
import assert from "node:assert/strict";
import { callMoments, clipCalls, momentAt, snapEdges, type MomentInput } from "../src/server/pipeline/heuristics.ts";
import { covered, mergeSpans } from "../src/server/pipeline/moment.ts";
import { postingOrder } from "../src/server/pipeline/ship.ts";
import { cleanMoments, parseOptions } from "../src/server/options.ts";
import type { Short, Word } from "../src/lib/types.ts";

function words(text: string, start: number, step = 0.4): Word[] {
  return text.split(" ").map((w, i) => ({ w, s: start + i * step, e: start + i * step + step * 0.8 }));
}

// Two sentences: 10–12.32 and 12.4–15.92.
const TALK = words("Okay so here is the thing. We went into the bank and it was crazy.", 10);
// One sentence with no stops, 0–10.32.
const RUN_ON = words("a b c d e f g h i j k l m n o p q r s t u v w x y z", 0);

test("a moment you pick snaps out to whole sentences, a little at most", () => {
  assert.deepEqual(snapEdges(13, 15, TALK, 100), { start: 12.25, end: 16.27 });
  // The sentence starts 5 s back: too far, so only out of the word it cuts.
  assert.deepEqual(snapEdges(5, 6.1, RUN_ON, 100), { start: 4.7, end: 6.42 });
  // Edges in silence stay put; a short never gets shorter.
  assert.deepEqual(snapEdges(20, 30, TALK, 100), { start: 20, end: 30 });
  // Not past the end of the VOD.
  assert.equal(snapEdges(13, 15, TALK, 15.5).end, 15.5);
});

function input(w: Word[], over: Partial<MomentInput> = {}): MomentInput {
  const duration = over.duration ?? 120;
  return { duration, loudness: Array.from({ length: duration }, () => -30), words: w, cuts: [], count: 5, minSec: 10, maxSec: 20, sourceTitle: "GTA RP", ...over };
}

test("your times, title and hook are kept", () => {
  const exact = momentAt(input(TALK), 15, 13, { snap: false, title: "The bank job", hook: "no way" });
  assert.equal(exact.start, 13);
  assert.equal(exact.end, 15);
  assert.equal(exact.title, "The bank job");
  assert.equal(exact.headline, "The bank job");
  assert.equal(exact.hook, "NO WAY");
  assert.equal(exact.reason, "You picked 0:13–0:15.");
  assert.equal(exact.description, "The bank job — from GTA RP at 0:13.");
  const snapped = momentAt(input(TALK), 13, 15);
  assert.equal(snapped.start, 12.25);
  assert.equal(snapped.end, 16.27);
  assert.ok(snapped.title.length > 0 && snapped.hashtags.length > 0, "gets a title and tags like the scorer's picks");
});

const STREAM: Word[] = [
  ...words("he jumps off the roof and lands it no way", 20),
  ...words("CLIP THAT!", 24.2, 0.3),
  // Said again within 20 s: the same call.
  ...words("somebody clip that", 26, 0.3),
  // Not a call.
  ...words("I clip coupons on sundays", 60, 0.3),
  // A quiet play, then the call.
  ...words("chat clip it", 90, 0.3),
];

test("\"clip that\" calls are found, once each", () => {
  const calls = clipCalls(STREAM);
  assert.deepEqual(
    calls.map((c) => [Math.round(c.s * 10) / 10, c.text]),
    [
      [24.2, "clip that"],
      [90, "chat clip"],
    ],
  );
  assert.deepEqual(clipCalls(words("we clip videos all day and then clipped the best ones", 0)), []);
});

test("each call makes a short of what came just before, without the call in it", () => {
  const picks = callMoments(input(STREAM));
  assert.equal(picks.length, 2);
  const [a, b] = picks;
  // Ends after "no way" (23.92), before "CLIP" (24.2).
  assert.ok(a.end > 23.92 && a.end < 24.2, `first ends at ${a.end}`);
  assert.ok(a.end - a.start >= 10 && a.end - a.start <= 20.5, `first is ${a.end - a.start} s`);
  assert.ok(a.score >= 88);
  assert.match(a.reason, /^Someone said "clip that" at 0:24\./);
  // Nothing was said for 28 s before the second call: it still ends right before it.
  assert.ok(b.end > 89 && b.end < 90, `second ends at ${b.end}`);
  assert.ok(b.end - b.start >= 10);
  // A call before the shortest allowed length can't have a short before it.
  assert.deepEqual(callMoments(input(words("clip that", 4))), []);
});

test("re-transcribed spans merge, and a span inside them counts as done", () => {
  const spans = mergeSpans([
    [5, 10],
    [1, 3],
    [9.5, 12],
    [12.03, 13],
  ]);
  assert.deepEqual(spans, [
    [1, 3],
    [5, 13],
  ]);
  assert.equal(covered(6, 12.5, spans), true);
  assert.equal(covered(4, 6, spans), false);
});

test("posting order: by score the first time, then nothing gets renamed", () => {
  const s = (id: string, score: number, order?: number) => ({ id, score, order }) as Short;
  const first = postingOrder([s("a", 50), s("b", 90), s("c", 70)], []);
  assert.deepEqual([...first.entries()], [
    ["b", 1],
    ["c", 2],
    ["a", 3],
  ]);
  // A short added later goes to the end; one re-rendered keeps its number.
  const all = [s("a", 50, 3), s("b", 90, 1), s("c", 70, 2), s("d", 99)];
  const later = postingOrder(all, [all[0], all[3]]);
  assert.deepEqual(Object.fromEntries(later), { a: 3, b: 1, c: 2, d: 4 });
});

test("moments from the form or the API are checked", () => {
  assert.deepEqual(cleanMoments("1:00-1:30 the clutch; 2:00+10"), [
    { start: 60, end: 90, title: "the clutch" },
    { start: 120, end: 130 },
  ]);
  assert.deepEqual(
    cleanMoments([
      { start: 5, end: 4 },
      { start: -1, end: 10 },
      { start: 0, end: 2 },
      { start: 10, end: 400 },
      "nope",
      { start: 30.123, end: 45.678, title: "  ", hook: " wow " },
    ]),
    [{ start: 30.12, end: 45.68, hook: "wow" }],
  );
  const o = parseOptions({ moments: "12:30-13:05", clipCalls: false });
  assert.deepEqual(o.moments, [{ start: 750, end: 785 }]);
  assert.equal(o.clipCalls, false);
  const d = parseOptions({});
  assert.equal("moments" in d, false);
  assert.equal("clipCalls" in d, false);
});
