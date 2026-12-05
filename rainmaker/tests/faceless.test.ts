import { test } from "node:test";
import assert from "node:assert/strict";
import { RUN, SIZES, captionChunks, cleanTags, cleanTranscript, copiedPhrases, descriptionWithCredits, estimateSeconds, fingerprint, freshTopics, sceneAt, sceneStarts, targetWords, transcriptStats, words, wordsFromAlignment } from "../src/lib/faceless/plan.ts";

const PASTED = `0:00
in 1987 a small town in Ohio woke up to find every clock had stopped at exactly the same minute
0:06
[Music]
nobody could explain it and what happened next is even stranger
0:12
the mayor called in a team from the state university
1:02:03
and that is where our story really begins`;

test("a transcript pasted from YouTube loses its timestamps and [Music] tags, and gives its length", () => {
  const { text, lastStamp } = cleanTranscript(PASTED);
  assert.ok(!/\d:\d\d/.test(text) && !text.includes("[Music]"));
  assert.match(text, /^in 1987 a small town in Ohio woke up/);
  assert.equal(lastStamp, 1 * 3600 + 2 * 60 + 3);
  assert.equal(cleanTranscript("no stamps here.").lastStamp, undefined);
});

test("pacing: words, words a minute, and sentence length only when it's punctuated", () => {
  const punctuated = "This is one. Here is two! And three? Four is here. Five now. Six ends it.";
  const st = transcriptStats(punctuated, 12);
  assert.equal(st.words, words(punctuated).length);
  assert.equal(st.wpm, Math.round(st.words / (12 / 60)));
  assert.equal(transcriptStats(punctuated, 6).wpm, undefined, "a clip under 10 seconds is too short to judge pace");
  assert.equal(st.avgSentenceWords, Math.round((st.words / 6) * 10) / 10);
  const auto = cleanTranscript(PASTED).text;
  assert.equal(transcriptStats(auto).avgSentenceWords, undefined, "auto captions have no punctuation: unknown");
  assert.equal(transcriptStats(auto).wpm, undefined, "no length given: unknown");
});

test("a script's length follows the model's pace, within sane limits", () => {
  assert.equal(targetWords("short", 150), Math.round(150 * SIZES.short.minutes));
  assert.equal(targetWords("long", 150), 1200);
  assert.equal(targetWords("long", 400), 210 * 8, "a sped-up transcript can't ask for 3,200 words");
  assert.equal(targetWords("short"), Math.round(155 * SIZES.short.minutes));
});

test("the copy check finds runs of 6+ words from the model video, and only those", () => {
  const model = cleanTranscript(PASTED).text;
  const print = fingerprint(model);
  assert.ok(print.length > 10 && print.every((h) => /^[0-9a-f]{8}$/.test(h)));
  assert.ok(!print.join(" ").includes("Ohio"), "the fingerprint holds hashes, not words");
  const fresh = "Picture a quiet mountain village where every church bell rang at midnight, though nobody touched the ropes.";
  assert.deepEqual(copiedPhrases(fresh, print), []);
  const lifted = "Here's the twist. Nobody could explain it and what happened next is even stranger, so let's look closer.";
  assert.deepEqual(copiedPhrases(lifted, print), ["nobody could explain it and what happened next is even stranger"]);
  assert.deepEqual(copiedPhrases("Every clock had stopped, they said.", print), [], "five words in a row is chance, not copying");
  assert.equal(RUN, 6);
  assert.deepEqual(copiedPhrases(lifted, []), []);
});

test("word timings come from the voice's per-character timing", () => {
  const text = "Hi there, friend.";
  const chars = [...text];
  const a = { characters: chars, character_start_times_seconds: chars.map((_, i) => i * 0.1), character_end_times_seconds: chars.map((_, i) => i * 0.1 + 0.08) };
  const w = wordsFromAlignment(a);
  assert.deepEqual(w.map((x) => x.w), ["Hi", "there,", "friend."]);
  assert.equal(w[0].s, 0);
  assert.equal(Math.round(w[1].s * 100) / 100, 0.3);
  assert.equal(Math.round(w[2].e * 100) / 100, 1.68);
});

test("captions go a few words at a time and break after punctuation", () => {
  const ws = "Nobody knew why. The clocks all stopped at midnight, every single one".split(" ").map((w, i) => ({ w, s: i, e: i + 0.9 }));
  const chunks = captionChunks(ws);
  assert.deepEqual(chunks.map((c) => c.text), ["Nobody knew why.", "The clocks all", "stopped at midnight,", "every single one"]);
  assert.ok(chunks.every((c) => c.words.length <= 3 && c.text.length <= 20));
  assert.equal(chunks[1].s, 3);
  assert.equal(chunks[1].e, 5.9);
});

test("scenes play one after another with a short pause, and the video ends with a little air", () => {
  const { starts, total } = sceneStarts([3, 4.5, 2]);
  assert.deepEqual(starts, [0, 3.25, 8]);
  assert.equal(total, 3 + 0.25 + 4.5 + 0.25 + 2 + 0.8);
  assert.equal(sceneAt(starts, 0), 0);
  assert.equal(sceneAt(starts, 3.3), 1);
  assert.equal(sceneAt(starts, 99), 2);
  assert.ok(Math.abs(estimateSeconds("one two three four five six seven eight nine ten eleven twelve thirteen") - 5) < 0.01);
});

test("the description credits stock photographers, and tags are cleaned for YouTube", () => {
  const scenes = [{ image: { assetId: "a", source: "stock" as const, from: "old clock", credit: { name: "Ana Ruiz", url: "https://www.pexels.com/photo/1" } } }, { image: { assetId: "b", source: "stock" as const, from: "old door", credit: { name: "Ana Ruiz", url: "x" } } }, {}];
  assert.equal(descriptionWithCredits("A story.", scenes), "A story.\n\nPhotos: Ana Ruiz on Pexels.");
  assert.equal(descriptionWithCredits("A story.", [{}]), "A story.");
  assert.deepEqual(cleanTags(["#history", "History", "small towns", "a<b", ""]), ["history", "small towns", "a b"]);
  const many = cleanTags(Array.from({ length: 200 }, (_, i) => `tag number ${i}`));
  assert.ok(many.join(",").length < 500);
});

test("suggested subjects skip ones already made, and repeats", () => {
  const list = [
    { topic: "The Lighthouse that kept its own log", angle: "a" },
    { topic: "The bridge  that sang", angle: "b" },
    { topic: "the bridge that sang!", angle: "c" },
    { topic: "  ", angle: "d" },
    { topic: "東京の地下鉄", angle: "e" },
    { topic: "Café society", angle: "f" },
    { topic: "Lake that froze", angle: "g" },
  ];
  const fresh = freshTopics(list, ["The lighthouse that kept its own log.", "Cafe Society"], 3);
  assert.deepEqual(fresh.map((t) => t.topic), ["The bridge that sang", "東京の地下鉄", "Lake that froze"]);
  assert.equal(fresh[0].angle, "b");
});
