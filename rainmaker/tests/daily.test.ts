import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ABOUT_MAX,
  DAILY_FROM,
  DAILY_KEEP_DAYS,
  DAILY_RETRY_MIN,
  DAILY_SUBJECTS,
  DAILY_TRIES,
  DAILY_WAITING,
  dailyChange,
  dailyConfig,
  dailyCost,
  dailyDue,
  dailyNeed,
  dailyNeeds,
  dailyToRemove,
  dailyToTidy,
  dailyWaiting,
  dayLabel,
  madeCount,
  makingText,
  rememberSubject,
  retryWait,
  startFailed,
  waitingSummary,
  todayLines,
  waitingNote,
  type DailyView,
} from "../src/lib/faceless/daily-plan.ts";
import type { FacelessScene, FacelessVideo } from "../src/lib/types.ts";

const VOICE = "voiceDefault01";
const DAY = 86_400_000;
const at = (iso: string) => Date.parse(iso);

const scene = (o: Partial<FacelessScene> = {}): FacelessScene => ({ id: `scn_${Math.random().toString(36).slice(2, 8)}`, narration: "Nobody knew why the clocks stopped.", visual: "a town square at dusk", ...o });
const voice = (voiceId = VOICE) => ({ assetId: "a_voice", seconds: 3, timingId: "a_time", voiceId });
const clip = (from = "a town square at dusk") => ({ assetId: "a_clip", from, seconds: 4, bytes: 900_000, cost: 0.12 });
const video = (o: Partial<FacelessVideo> = {}): FacelessVideo => ({
  id: "fv_1",
  topic: "The town where every clock stopped",
  angle: "",
  length: "short",
  visuals: "animated",
  style: "cartoon",
  music: "pad",
  title: "The town where every clock stopped",
  titleOptions: [],
  description: "",
  tags: [],
  scenes: [scene(), scene()],
  copied: [],
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  ...o,
});
const posted = (when: string) => ({ youtubeId: "abc", url: "https://www.youtube.com/shorts/abc", at: when, privacy: "public" as const });

test("the daily video starts as animated cartoon Shorts with soft music, switched off", () => {
  assert.deepEqual(dailyConfig(undefined), { on: false, formatId: undefined, visuals: "animated", style: "cartoon", voiceId: undefined, music: "pad", about: undefined });
  // Odd saved values fall back; a style is only kept for animated videos.
  assert.deepEqual(dailyConfig({ on: "yes" as never, visuals: "hologram" as never, style: "oil" as never, voiceId: "x", music: "loud" as never, about: "   " }), dailyConfig(undefined));
  assert.equal(dailyConfig({ visuals: "stock", style: "anime" }).style, undefined);
  assert.equal(dailyConfig({ visuals: "animated", style: "anime" }).style, "anime");
  assert.equal(dailyConfig({ voiceId: "cjVigY5qzO86Huf0OWal" }).voiceId, "cjVigY5qzO86Huf0OWal");
  assert.equal(dailyConfig({ voiceId: "not a voice!" }).voiceId, undefined);
  assert.equal(dailyConfig({ about: `  ${"a".repeat(ABOUT_MAX + 50)}  ` }).about?.length, ABOUT_MAX);
  assert.equal(dailyConfig({ on: true }).on, true);
});

test("a change from the screen touches only what was sent", () => {
  const cur = dailyConfig({ on: true, formatId: "fmt_1", visuals: "animated", style: "clay", about: "True stories from history", music: "none" });
  assert.deepEqual(dailyChange(cur, {}), cur);
  assert.deepEqual(dailyChange(cur, { on: false }), { ...cur, on: false });
  // An empty text clears it.
  assert.equal(dailyChange(cur, { about: "" }).about, undefined);
  assert.equal(dailyChange(cur, { formatId: "" }).formatId, undefined);
  assert.equal(dailyChange(cur, { voiceId: "" }).voiceId, undefined);
  // Stock photos have no animation style; coming back to animated starts from cartoon.
  const stock = dailyChange(cur, { visuals: "stock" });
  assert.equal(stock.style, undefined);
  assert.equal(dailyChange(stock, { visuals: "animated" }).style, "cartoon");
  // Nothing the screen doesn't offer gets in.
  assert.deepEqual(dailyChange(cur, { makingId: "fv_9", day: "2030-01-01", length: "long" }), cur);
});

test("a day's video is due from 5 in the morning, the owner's time, once", () => {
  assert.equal(DAILY_FROM, 5);
  // Toronto is five hours behind UTC in December.
  assert.equal(dailyDue(at("2026-12-06T09:59:00Z"), "America/Toronto", undefined), undefined);
  assert.equal(dailyDue(at("2026-12-06T10:00:00Z"), "America/Toronto", undefined), "2026-12-06");
  assert.equal(dailyDue(at("2026-12-06T10:00:00Z"), "America/Toronto", "2026-12-05"), "2026-12-06");
  assert.equal(dailyDue(at("2026-12-06T10:30:00Z"), "America/Toronto", "2026-12-06"), undefined);
  // The same moment is 2 in the morning in Vancouver.
  assert.equal(dailyDue(at("2026-12-06T10:00:00Z"), "America/Vancouver", undefined), undefined);
  assert.equal(dailyDue(at("2026-12-06T13:00:00Z"), "America/Vancouver", undefined), "2026-12-06");
  // Switched on late, or the early checks were missed: it's caught up the same day.
  assert.equal(dailyDue(at("2026-12-07T03:30:00Z"), "America/Toronto", "2026-12-05"), "2026-12-06");
  // Until the owner's device has said its zone, Toronto's is used.
  assert.equal(dailyDue(at("2026-12-06T10:00:00Z"), undefined, undefined), "2026-12-06");
  assert.equal(dailyDue(at("2026-12-06T10:00:00Z"), "Not/AZone", undefined), "2026-12-06");
});

test("what has to be connected first, most basic thing first", () => {
  const all = { writer: true, voice: true, grok: true, stock: true };
  const animated = { visuals: "animated" as const };
  assert.equal(dailyNeed(animated, all), undefined);
  assert.equal(dailyNeeds(animated, all), undefined);
  assert.equal(dailyNeed(animated, { ...all, writer: false, voice: false, grok: false }), "writer");
  assert.equal(dailyNeed(animated, { ...all, voice: false, grok: false }), "voice");
  assert.equal(dailyNeed(animated, { ...all, grok: false }), "grok");
  assert.match(dailyNeeds(animated, { ...all, grok: false }) ?? "", /Grok \(xAI\).*Settings → Advanced.*Stock photos or Bold text/);
  // Grok is only needed for animated videos, Pexels only for stock photos.
  assert.equal(dailyNeed({ visuals: "stock" }, { ...all, grok: false }), undefined);
  assert.equal(dailyNeed({ visuals: "stock" }, { ...all, stock: false }), "stock");
  assert.equal(dailyNeed({ visuals: "text" }, { ...all, grok: false, stock: false }), undefined);
  assert.equal(dailyNeed({ visuals: "ai" }, { ...all, grok: false, stock: false }), undefined);
  for (const need of ["writer", "voice", "grok", "stock"] as const) {
    const have = { ...all, [need]: false };
    const text = dailyNeeds({ visuals: need === "stock" ? "stock" : "animated" }, have) ?? "";
    assert.ok(text.length > 40 && /Setup|Settings/.test(text), need);
  }
});

test("no new one is made while three wait unposted", () => {
  assert.equal(DAILY_WAITING, 3);
  const list = [video({ id: "a", daily: "2026-12-06" }), video({ id: "b" }), video({ id: "c", daily: "2026-12-05", posted: posted("2026-12-05T12:00:00Z") }), video({ id: "d", daily: "2026-12-04" })];
  // Only daily videos that aren't on YouTube yet count; ones the owner made by hand never do.
  assert.deepEqual(dailyWaiting(list).map((v) => v.id), ["a", "d"]);
  assert.match(waitingNote(3), /^3 daily videos are waiting to be posted/);
  assert.match(waitingNote(3), /Post or delete one/);
});

test("a posted daily video's voice and clips go after two days; nothing else is touched", () => {
  assert.equal(DAILY_KEEP_DAYS, 2);
  const now = at("2026-12-10T12:00:00Z");
  const full = [scene({ voice: voice(), clip: clip() })];
  const old = video({ id: "old", daily: "2026-12-06", posted: posted("2026-12-08T11:00:00Z"), scenes: full });
  const fresh = video({ id: "fresh", daily: "2026-12-09", posted: posted("2026-12-08T12:00:01Z"), scenes: full });
  const waiting = video({ id: "waiting", daily: "2026-12-01", scenes: full });
  const byHand = video({ id: "byhand", posted: posted("2026-11-01T00:00:00Z"), scenes: full });
  const cleared = video({ id: "cleared", daily: "2026-12-01", posted: posted("2026-12-02T00:00:00Z"), scenes: [scene()] });
  const stillComing = video({ id: "coming", daily: "2026-12-01", posted: posted("2026-12-02T00:00:00Z"), scenes: [scene({ voice: voice(), clipJob: { requestId: "r1", from: "x", seconds: 4, startedAt: "2026-12-10T11:59:00Z" } })] });
  assert.deepEqual(dailyToTidy([old, fresh, waiting, byHand, cleared, stillComing], now).map((v) => v.id), ["old"]);
  // A voice alone, or a stock photo alone, is still something to clear.
  assert.equal(dailyToTidy([video({ daily: "2026-12-01", posted: posted("2026-12-02T00:00:00Z"), scenes: [scene({ image: { assetId: "i", source: "stock", from: "x" } })] })], now).length, 1);
  // Cleared once already, and the owner made its voice and clips again: those stay.
  assert.deepEqual(dailyToTidy([{ ...old, id: "again", cleared: "2026-12-09T05:00:00Z" }], now), []);
});

test("when the list is full, the daily video posted longest ago makes room", () => {
  const list = [
    video({ id: "new", daily: "2026-12-06", posted: posted("2026-12-06T12:00:00Z") }),
    video({ id: "oldest", daily: "2026-11-20", posted: posted("2026-11-21T08:00:00Z") }),
    video({ id: "unposted", daily: "2026-11-01" }),
    video({ id: "byhand", posted: posted("2026-10-01T00:00:00Z") }),
  ];
  assert.equal(dailyToRemove(list)?.id, "oldest");
  // Nothing the owner made by hand, and nothing still waiting, is ever removed for room.
  assert.equal(dailyToRemove([list[2], list[3]]), undefined);
});

test("how far a video has got: the voice, then the clips", () => {
  const a = scene();
  const b = scene();
  const none = video({ scenes: [a, b] });
  assert.equal(madeCount(none, VOICE), 0);
  assert.equal(makingText(none, VOICE), "Making the voice: 0 of 2 scenes done.");
  const voiced = video({ scenes: [{ ...a, voice: voice() }, { ...b, voice: voice() }] });
  assert.equal(madeCount(voiced, VOICE), 2);
  assert.equal(makingText(voiced, VOICE), "Making the clips: 0 of 2 done.");
  // A clip Grok is still drawing isn't counted: one that fails every time it's ordered would look like progress for ever.
  const ordered = video({ scenes: [{ ...a, voice: voice(), clipJob: { requestId: "r1", from: a.visual, seconds: 4, startedAt: "2026-12-06T10:00:00Z" } }, { ...b, voice: voice(), clip: clip(b.visual) }] });
  assert.equal(madeCount(ordered, VOICE), 3);
  assert.equal(makingText(ordered, VOICE), "Making the clips: 1 of 2 done.");
  // Nothing more is being ordered (it needs the owner), only what's already being drawn is collected: the card says so.
  assert.equal(makingText(ordered, VOICE, true), "Collecting the clips already ordered: 1 of 2 done.");
  const held = video({ scenes: [{ ...a, voice: voice(), clipJob: { requestId: "", from: a.visual, seconds: 4, startedAt: "2026-12-06T10:00:00Z" } }, { ...b, voice: voice() }] });
  assert.equal(madeCount(held, VOICE), 2);
  const done = video({ scenes: [{ ...a, voice: voice(), clip: clip(a.visual) }, { ...b, voice: voice(), clip: clip(b.visual) }] });
  assert.equal(madeCount(done, VOICE), 4);
  assert.equal(makingText(done, VOICE), "Finishing up…");
  // A voice read by a different voice than the video's doesn't count; bold text has no pictures to count.
  assert.equal(madeCount(video({ visuals: "text", style: undefined, scenes: [{ ...a, voice: voice("someoneElse9") }, { ...b, voice: voice() }] }), VOICE), 1);
  assert.equal(makingText(video({ visuals: "stock", style: undefined, scenes: [{ ...a, voice: voice() }, { ...b, voice: voice() }] }), VOICE), "Making the photos: 0 of 2 done.");
});

test("what a day and a month of animated Shorts cost in clips", () => {
  assert.deepEqual(dailyCost("animated", 0.03), { day: 1.67, month: 50 });
  assert.deepEqual(dailyCost("animated", 0.14), { day: 7.81, month: 234 });
  for (const kind of ["ai", "stock", "text"] as const) assert.equal(dailyCost(kind, 0.03), undefined);
  assert.equal(dailyCost("animated", 0), undefined);
  assert.equal(dailyCost("animated", NaN), undefined);
});

test("after a try that got nowhere, the next waits a few minutes; a day's start is tried a few times", () => {
  const now = at("2026-12-06T10:30:00Z");
  assert.equal(retryWait(undefined, now), false);
  assert.equal(retryWait("nonsense", now), false);
  assert.equal(retryWait(new Date(now - (DAILY_RETRY_MIN - 1) * 60_000).toISOString(), now), true);
  assert.equal(retryWait(new Date(now - DAILY_RETRY_MIN * 60_000).toISOString(), now), false);
  assert.deepEqual(startFailed(undefined, "2026-12-06", "t1"), { day: "2026-12-06", n: 1, at: "t1" });
  assert.deepEqual(startFailed({ day: "2026-12-06", n: 2, at: "t1" }, "2026-12-06", "t2"), { day: "2026-12-06", n: 3, at: "t2" });
  // A new day starts counting again.
  assert.deepEqual(startFailed({ day: "2026-12-05", n: DAILY_TRIES, at: "t0" }, "2026-12-06", "t3"), { day: "2026-12-06", n: 1, at: "t3" });
  assert.ok(DAILY_TRIES >= 2);
});

test("subjects made are remembered, so a deleted video's subject isn't made again", () => {
  assert.deepEqual(rememberSubject(undefined, "  The town   that moved its clocks "), ["The town that moved its clocks"]);
  // Newest first, and one made again (by hand, say) moves to the front instead of being listed twice.
  assert.deepEqual(rememberSubject(["B", "A"], "C"), ["C", "B", "A"]);
  assert.deepEqual(rememberSubject(["B", "A"], "a"), ["a", "B"]);
  assert.deepEqual(rememberSubject(["B"], "   "), ["B"]);
  assert.deepEqual(rememberSubject("nonsense" as never, "A"), ["A"]);
  const many = Array.from({ length: DAILY_SUBJECTS + 20 }, (_, k) => `Subject ${k}`);
  const kept = rememberSubject(many, "New one");
  assert.equal(kept.length, DAILY_SUBJECTS);
  assert.equal(kept[0], "New one");
  assert.equal(kept[1], "Subject 0");
});

test("the folded card counts the ones a tap away apart from the ones that need finishing", () => {
  const w = (ready: boolean, copied = false) => ({ id: "v", title: "T", day: "2026-12-05", ready, copied });
  assert.equal(waitingSummary([w(true)]), "1 waiting for your OK.");
  assert.equal(waitingSummary([w(true), w(true), w(true)]), "3 waiting for your OK.");
  assert.equal(waitingSummary([w(true), w(false)]), "1 waiting for your OK, 1 to finish first.");
  // Lines to reword count as needing the owner first, even with the voice and clips all made.
  assert.equal(waitingSummary([w(true, true), w(false)]), "2 to finish first.");
});

const view = (o: Partial<DailyView> = {}): DailyView => ({ cfg: dailyConfig({ on: true }), busy: false, waiting: [], full: false, max: 3, today: "2026-12-06", startedToday: true, pastStart: true, startAgain: false, from: 5, keepDays: 2, ...o });
const waits = (o: Partial<DailyView["waiting"][number]> = {}) => ({ id: "fv_a1", title: "Why the bells rang", day: "2026-12-06", ready: true, copied: false, ...o });
const yt = { channel: "Quiet Mysteries", privacy: "Public" };

test("Today: one tap posts the video that's ready, and says where it goes", () => {
  assert.deepEqual(todayLines(view(), yt), []);
  assert.deepEqual(todayLines(view({ waiting: [waits()] }), yt), [
    { href: "/faceless?v=fv_a1&post=1", title: "Post today's video", sub: "Goes to Quiet Mysteries as Public when you tap: “Why the bells rang”.", tone: "hot" },
  ]);
  // Yesterday's, with another behind it.
  const two = todayLines(view({ waiting: [waits({ day: "2026-12-05" }), waits({ id: "fv_b2", day: "2026-12-04" })] }), yt)[0];
  assert.equal(two.title, "Post the daily video from Dec 5");
  assert.match(two.sub, /1 more is waiting\.$/);
  assert.match(todayLines(view({ waiting: [waits(), waits({ id: "b" }), waits({ id: "c" })] }), yt)[0].sub, /2 more are waiting\.$/);
});

test("Today: nothing is posted by a tap when YouTube isn't connected or lines need rewording", () => {
  const noYt = todayLines(view({ waiting: [waits()] }), undefined)[0];
  assert.equal(noYt.href, "/faceless?v=fv_a1");
  assert.equal(noYt.title, "Today's video is ready");
  assert.match(noYt.sub, /connect YouTube/);
  const copied = todayLines(view({ waiting: [waits({ copied: true })] }), yt)[0];
  assert.equal(copied.href, "/faceless?v=fv_a1");
  assert.match(copied.sub, /^Has lines to reword/);
  // A part-made one isn't offered for posting; the newest ready one is.
  const mixed = todayLines(view({ waiting: [waits({ id: "part", ready: false }), waits({ id: "ok", day: "2026-12-05" })] }), yt)[0];
  assert.match(mixed.href, /v=ok&post=1$/);
});

test("Today: what stopped the daily video is said once, most pressing first", () => {
  const note = todayLines(view({ note: "The daily video “X” is part made: Grok is out of credits.", noteFor: "fv_x9" }), yt);
  assert.deepEqual(note, [{ href: "/faceless?v=fv_x9", title: "The daily video needs you", sub: "The daily video “X” is part made: Grok is out of credits.", tone: "warm" }]);
  assert.equal(todayLines(view({ note: "Couldn't be started." }), yt)[0].href, "/faceless");
  const needs = todayLines(view({ needs: "Animated clips need Grok (xAI)." }), yt);
  assert.equal(needs[0].title, "The daily video can't be made yet");
  // Switched off: what's missing isn't nagged about.
  assert.deepEqual(todayLines(view({ cfg: dailyConfig({ on: false }), needs: "Animated clips need Grok (xAI)." }), yt), []);
  // Three part-made ones in the way.
  const stuck = todayLines(view({ full: true, waiting: [waits({ ready: false }), waits({ id: "b", ready: false }), waits({ id: "c", ready: false })] }), yt);
  assert.equal(stuck[0].title, "Daily videos are waiting on you");
  // With one ready to post, that line says enough.
  assert.equal(todayLines(view({ full: true, waiting: [waits(), waits({ id: "b" }), waits({ id: "c" })] }), yt).length, 1);
});

test("days read as short dates", () => {
  assert.equal(dayLabel("2026-12-06"), "Dec 6");
  assert.equal(dayLabel("2027-01-31"), "Jan 31");
  assert.equal(dayLabel("soon"), "soon");
});
