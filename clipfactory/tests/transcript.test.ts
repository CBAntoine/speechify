import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFixes, cleanFixes, fixText, formatTimecode, parseMoments, parseTimecode, searchWords, windowAround } from "../src/lib/transcript.ts";
import type { Word } from "../src/lib/types.ts";

function words(text: string, start: number, step = 0.4): Word[] {
  return text.split(" ").map((w, i) => ({ w, s: Math.round((start + i * step) * 1000) / 1000, e: Math.round((start + i * step + step * 0.8) * 1000) / 1000 }));
}

test("timecodes you type", () => {
  assert.equal(parseTimecode("1:02:03.5"), 3723.5);
  assert.equal(parseTimecode("12:30"), 750);
  assert.equal(parseTimecode("95"), 95);
  assert.equal(parseTimecode("1h2m3s"), 3723);
  assert.equal(parseTimecode("4m"), 240);
  assert.equal(parseTimecode(" 0:45,5 "), 45.5);
  assert.ok(Number.isNaN(parseTimecode("12:75")), "75 seconds isn't a time");
  assert.ok(Number.isNaN(parseTimecode("soon")));
  assert.ok(Number.isNaN(parseTimecode("")));
  assert.equal(formatTimecode(750), "12:30");
  assert.equal(formatTimecode(3723.5), "1:02:03.5");
  assert.equal(formatTimecode(0), "0:00");
});

test("moments: ranges, start+length, titles, several at once, and what's wrong with the rest", () => {
  const { moments, errors } = parseMoments("12:30-13:05 the clutch\n1:02:00+40; 5:00 to 5:20 \"the fall\", 20:00–20:15");
  assert.deepEqual(moments, [
    { start: 750, end: 785, title: "the clutch" },
    { start: 3720, end: 3760 },
    { start: 300, end: 320, title: "the fall" },
    { start: 1200, end: 1215 },
  ]);
  assert.deepEqual(errors, []);
  const bad = parseMoments("tomorrow\n5:00-4:00\n1:00-1:01\n0:00-10:00");
  assert.equal(bad.moments.length, 0);
  assert.equal(bad.errors.length, 4);
  assert.match(bad.errors[0], /start-end/);
  assert.match(bad.errors[1], /before the start/);
  assert.match(bad.errors[2], /3–180 s/);
  assert.match(bad.errors[3], /600 s/);
});

const VOD: Word[] = [
  ...words("okay chat we are going in", 10),
  ...words("Kai sennat just walked in the room no way", 30),
  ...words("that was insane", 34),
  ...words("later on we talk about the heist plan with Duke", 100),
  ...words("the plan for the heist is simple", 200),
];

test("search finds a phrase, a misheard spelling, and words said near each other", () => {
  const exact = searchWords(VOD, "walked in the room");
  assert.equal(exact.length, 1);
  assert.equal(exact[0].match, "walked in the room");
  assert.equal(exact[0].s, VOD.find((w) => w.w === "walked")!.s);
  assert.equal(exact[0].loose, undefined);
  assert.match(exact[0].before, /Kai sennat just$/);
  assert.match(exact[0].after, /^no way/);

  // Names get misheard: one letter off (5+ letters) or a longer form (4+) still counts, marked loose.
  const name = searchWords(VOD, "kai sennatt");
  assert.equal(name.length, 1);
  assert.equal(name[0].match, "Kai sennat");
  assert.equal(name[0].loose, true);

  // Not said as a phrase: every word within 8 s.
  const near = searchWords(VOD, "heist duke");
  assert.equal(near.length, 1);
  assert.equal(near[0].loose, true);
  assert.ok(near[0].s >= 100 && near[0].e < 110, `${near[0].s}–${near[0].e}`);

  // The same phrase twice comes back twice, in VOD order; limit caps it.
  const two = searchWords(VOD, "the heist");
  assert.deepEqual(two.map((h) => Math.floor(h.s)), [102, 201]);
  assert.equal(searchWords(VOD, "plan", { limit: 1 }).length, 1);
  assert.equal(searchWords(VOD, "plan").length, 2);
  assert.deepEqual(searchWords(VOD, "   "), []);
  assert.deepEqual(searchWords(VOD, "zebra"), []);
});

test("fixing a misheard name keeps timing, punctuation and case, and runs twice safely", () => {
  const w: Word[] = [
    { w: "Kai", s: 1, e: 1.3, sp: 0 },
    { w: "sennat!", s: 1.3, e: 2, sp: 0, em: true },
    { w: "kai", s: 5, e: 5.2 },
    { w: "sennat", s: 5.2, e: 5.8 },
    { w: "KAI", s: 9, e: 9.2 },
    { w: "SENNAT", s: 9.2, e: 9.9 },
  ];
  const fix = [{ from: "kai sennat", to: "kai cenat" }];
  const r = applyFixes(w, fix);
  assert.equal(r.changed, 3);
  assert.deepEqual(
    r.words.map((x) => x.w),
    ["Kai", "cenat!", "kai", "cenat", "KAI", "CENAT"],
  );
  // Timing: the fix spans the same seconds; the speaker and stress stay.
  assert.equal(r.words[0].s, 1);
  assert.equal(r.words[1].e, 2);
  assert.equal(r.words[1].sp, 0);
  assert.equal(r.words[1].em, true);
  // Typed with capitals: used as typed.
  const named = applyFixes(w, [{ from: "kai sennat", to: "Kai Cenat" }]);
  assert.deepEqual(
    named.words.map((x) => x.w),
    ["Kai", "Cenat!", "Kai", "Cenat", "Kai", "Cenat"],
  );
  // Running it again changes nothing.
  assert.equal(applyFixes(named.words, [{ from: "kai sennat", to: "Kai Cenat" }]).changed, 0);
  // A fix that contains the misheard word ("cenat" → "Kai Cenat") won't double up where it's already right.
  const grow = applyFixes([{ w: "Kai", s: 0, e: 0.3 }, { w: "Cenat", s: 0.3, e: 0.9 }, { w: "and", s: 1, e: 1.1 }, { w: "cenat", s: 1.1, e: 1.6 }], [{ from: "cenat", to: "Kai Cenat" }]);
  assert.deepEqual(
    grow.words.map((x) => x.w),
    ["Kai", "Cenat", "and", "Kai", "Cenat"],
  );
  assert.equal(grow.changed, 1);
  assert.equal(grow.words[3].s, 1.1);
  assert.equal(grow.words[4].e, 1.6);
  // Case only: "mrbeast" → "MrBeast", once.
  const cased = applyFixes([{ w: "mrbeast,", s: 0, e: 0.5 }, { w: "MrBeast", s: 1, e: 1.5 }], [{ from: "mrbeast", to: "MrBeast" }]);
  assert.deepEqual(
    cased.words.map((x) => x.w),
    ["MrBeast,", "MrBeast"],
  );
  assert.equal(cased.changed, 1);
  // An empty fix cuts the words.
  const cut = applyFixes([{ w: "um", s: 0, e: 0.2 }, { w: "yes", s: 0.3, e: 0.6 }], [{ from: "um", to: "" }]);
  assert.deepEqual(
    cut.words.map((x) => x.w),
    ["yes"],
  );
});

test("the same fixes in titles and descriptions, whole words only", () => {
  const fixes = [{ from: "kai sennat", to: "Kai Cenat" }, { from: "duk", to: "duke" }];
  assert.equal(fixText("KAI SENNAT LOSES IT", [{ from: "kai sennat", to: "kai cenat" }]), "KAI CENAT LOSES IT");
  assert.equal(fixText("kai sennat and duk vs dukes", fixes), "Kai Cenat and duke vs dukes");
  assert.equal(fixText("Duk wins", fixes), "Duke wins");
  assert.equal(fixText("nothing here", fixes), "nothing here");
});

test("a window around something said: mostly setup before it", () => {
  assert.deepEqual(windowAround(100, 101, 30, 3600), { start: 82.6, end: 112.6 });
  assert.deepEqual(windowAround(3, 4, 30, 3600), { start: 0, end: 30 });
  assert.deepEqual(windowAround(3595, 3596, 30, 3600), { start: 3570, end: 3600 });
  // A long match gets its full length plus a little.
  const w = windowAround(10, 60, 30, 3600);
  assert.ok(w.start < 10 && w.end > 60);
});

test("fixes from the outside are cleaned", () => {
  assert.deepEqual(cleanFixes([{ from: " kai  sennat ", to: " Kai Cenat " }, { from: "!!", to: "x" }, { from: "KAI SENNAT", to: "Kai Cenat!" }, "junk", null]), [{ from: "KAI SENNAT", to: "Kai Cenat!" }]);
  assert.deepEqual(cleanFixes("nope"), []);
});
