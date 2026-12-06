import { test } from "node:test";
import assert from "node:assert/strict";
import { DAY_MS, defaultAutopilot, morningWork } from "../src/lib/autopilot/plan.ts";
import { backgroundKey, backgroundPath, givenKey, keyAccepted } from "../src/lib/background/key.ts";
import {
  FALLBACK_ZONE, FASTEST_EVERY_MIN, MORNING_FROM, MORNING_UNTIL, SUGGESTED_EVERY_MIN, agoText, checkStatus, localClock, morningDue, noteArrival, validZone, type BgState,
} from "../src/lib/background/plan.ts";
import { BRIEF_VERSION, briefOf, briefUsable } from "../src/lib/brief.ts";
import { defaultMailSettings } from "../src/lib/mail/types.ts";
import { SCHEDULER } from "../src/lib/setup.ts";
import type { Draft, Lead, Order } from "../src/lib/types.ts";
import { sampleDb } from "./fixtures/samples.ts";

// Working while the app is closed: the private address an outside scheduler
// calls, when the morning jobs are due, whether checks are arriving, and the
// small summary a check reads instead of the whole document.

const DB_URL = "postgres://owner:s3cret@ep-example-123.us-east-1.aws.neon.tech/neondb?sslmode=require";
const req = (url: string, headers: Record<string, string> = {}) => ({ url, headers: { get: (n: string) => headers[n.toLowerCase()] ?? null } });

test("the key is made from the database's address: steady, private, and gone with no database", () => {
  const key = backgroundKey(DB_URL)!;
  assert.match(key, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(backgroundKey(DB_URL), key, "the same every time, so the address the owner pasted keeps working");
  assert.notEqual(backgroundKey(DB_URL.replace("s3cret", "other")), key, "a different database, a different key");
  assert.ok(!DB_URL.includes(key) && !key.includes("s3cret"), "it gives nothing of the database's address away");
  assert.equal(backgroundKey(undefined), undefined);
  assert.equal(backgroundKey(""), undefined);
});

test("a call is let in by the key in its address or in its header, and by nothing else", () => {
  const key = backgroundKey(DB_URL)!;
  const keys = [undefined, key];
  assert.equal(givenKey(req(`https://app.example${backgroundPath(key)}`)), key);
  assert.equal(givenKey(req("https://app.example/api/cron/tick", { authorization: `Bearer ${key}` })), key);
  assert.equal(givenKey(req("https://app.example/api/cron/tick")), "");
  assert.equal(givenKey(req("not a url")), "");
  assert.equal(keyAccepted(key, keys), true);
  assert.equal(keyAccepted(key, ["a-secret-the-host-holds", key]), true, "either key works");
  assert.equal(keyAccepted("a-secret-the-host-holds", ["a-secret-the-host-holds", key]), true);
  assert.equal(keyAccepted("", keys), false, "no key is never right, even when none is set");
  assert.equal(keyAccepted("", [undefined, undefined]), false);
  assert.equal(keyAccepted("undefined", [undefined]), false);
  assert.equal(keyAccepted(key.slice(0, -1), keys), false);
  assert.equal(keyAccepted(`${key}x`, keys), false);
  assert.equal(keyAccepted(key.toUpperCase(), keys), false);
});

test("the address carries the host's pass only when there is one", () => {
  assert.equal(backgroundPath("abc"), "/api/cron/tick?key=abc");
  assert.equal(backgroundPath("a b"), "/api/cron/tick?key=a%20b");
  const withPass = new URL(`https://app.example${backgroundPath("abc", "pass/1&2")}`);
  assert.equal(withPass.pathname, "/api/cron/tick");
  assert.equal(withPass.searchParams.get("key"), "abc");
  assert.equal(withPass.searchParams.get("x-vercel-protection-bypass"), "pass/1&2");
  assert.equal(givenKey(req(withPass.href)), "abc", "the key still reads back with the pass after it");
});

test("the owner's clock: their date and hour, summer and winter, and Toronto until the app knows better", () => {
  assert.deepEqual(localClock(Date.parse("2026-12-06T13:30:00Z"), "America/Toronto"), { day: "2026-12-06", hour: 8 });
  assert.deepEqual(localClock(Date.parse("2026-07-06T12:30:00Z"), "America/Toronto"), { day: "2026-07-06", hour: 8 }, "an hour earlier in UTC in summer");
  assert.deepEqual(localClock(Date.parse("2026-12-06T04:59:00Z"), "America/Toronto"), { day: "2026-12-05", hour: 23 }, "still yesterday for the owner");
  assert.deepEqual(localClock(Date.parse("2026-12-06T05:00:00Z"), "America/Toronto"), { day: "2026-12-06", hour: 0 }, "midnight is hour 0, not 24");
  assert.deepEqual(localClock(Date.parse("2026-12-06T16:30:00Z"), "Etc/GMT+8"), { day: "2026-12-06", hour: 8 }, "another zone, eight hours behind");
  assert.deepEqual(localClock(Date.parse("2026-12-06T13:30:00Z"), "Asia/Kolkata"), { day: "2026-12-06", hour: 19 }, "half-hour zones work");
  assert.equal(FALLBACK_ZONE, "America/Toronto");
  for (const bad of [undefined, "", "Mars/Olympus", "America/Toronto; drop table"]) assert.deepEqual(localClock(Date.parse("2026-12-06T13:30:00Z"), bad), { day: "2026-12-06", hour: 8 }, String(bad));
});

test("only real time zone names are kept", () => {
  for (const ok of ["America/Toronto", "America/Argentina/Buenos_Aires", "Europe/London", "UTC", "Etc/GMT+5"]) assert.equal(validZone(ok), true, ok);
  for (const bad of [undefined, null, 5, "", "Toronto", "America/Nowhere", "x".repeat(80), "America/Toronto\n", "<script>"]) assert.equal(validZone(bad), false, String(bad));
});

test("the morning jobs are due once a day, with the first check of the owner's morning", () => {
  const at = (utc: string) => Date.parse(utc);
  const tz = "America/Toronto"; // UTC-5 in December
  assert.equal(morningDue(at("2026-12-06T12:59:00Z"), tz, undefined), undefined, "7:59: too early");
  assert.equal(morningDue(at("2026-12-06T13:00:00Z"), tz, undefined), "2026-12-06", "8:00: due");
  assert.equal(morningDue(at("2026-12-06T13:30:00Z"), tz, "2026-12-05"), "2026-12-06", "yesterday's run doesn't count");
  assert.equal(morningDue(at("2026-12-06T13:30:00Z"), tz, "2026-12-06"), undefined, "already ran today");
  assert.equal(morningDue(at("2026-12-06T18:59:00Z"), tz, undefined), "2026-12-06", "13:59: a late first check still runs it");
  assert.equal(morningDue(at("2026-12-06T19:00:00Z"), tz, undefined), undefined, "14:00: a missed morning isn't made up in the afternoon");
  assert.equal(morningDue(at("2026-12-06T13:30:00Z"), "Pacific/Auckland", undefined), undefined, "the same moment is the middle of the night there");
  assert.ok(MORNING_FROM < MORNING_UNTIL);
  // Checks every half hour: exactly one of a day's 48 finds it due.
  let last: string | undefined;
  let runs = 0;
  for (let t = at("2026-12-06T05:00:00Z"); t < at("2026-12-07T05:00:00Z"); t += 30 * 60_000) {
    const day = morningDue(t, tz, last);
    if (day) {
      last = day;
      runs++;
    }
  }
  assert.equal(runs, 1);
});

test("arrivals are counted, and only the last few are kept", () => {
  let s: BgState | undefined;
  const t0 = Date.parse("2026-12-06T10:00:00Z");
  for (let k = 0; k < 20; k++) s = noteArrival(s, new Date(t0 + k * 30 * 60_000).toISOString());
  assert.equal(s!.count, 20);
  assert.equal(s!.firstAt, new Date(t0).toISOString());
  assert.equal(s!.lastAt, new Date(t0 + 19 * 30 * 60_000).toISOString());
  assert.equal(s!.recent!.length, 8);
  assert.equal(s!.recent!.at(-1), s!.lastAt);
  assert.equal(noteArrival({ autopilotDay: "2026-12-06", lastError: "x" }, "2026-12-06T10:00:00.000Z").autopilotDay, "2026-12-06", "what else it remembers is kept");
});

test("whether checks are arriving: never, on, too often, stopped", () => {
  const t0 = Date.parse("2026-12-06T10:00:00Z");
  const every = (min: number, n: number) => {
    let s: BgState | undefined;
    for (let k = 0; k < n; k++) s = noteArrival(s, new Date(t0 + k * min * 60_000).toISOString());
    return { s: s!, end: t0 + (n - 1) * min * 60_000 };
  };
  assert.deepEqual(checkStatus(undefined, t0), { state: "never" });
  assert.deepEqual(checkStatus({}, t0), { state: "never" });

  const one = every(30, 1);
  assert.equal(checkStatus(one.s, one.end + 60_000).state, "on", "the owner's first test run already shows as arriving");
  assert.equal(checkStatus(one.s, one.end + 60_000).everyMin, undefined, "too few to say how often");

  const half = every(SUGGESTED_EVERY_MIN, 8);
  assert.deepEqual(checkStatus(half.s, half.end + 5 * 60_000), { state: "on", lastAt: half.s.lastAt, everyMin: 30 });
  assert.equal(checkStatus(half.s, half.end + 70 * 60_000).state, "on", "one late check isn't a stop");
  assert.equal(checkStatus(half.s, half.end + 3 * 3_600_000).state, "stopped");

  assert.equal(checkStatus(every(FASTEST_EVERY_MIN, 8).s, t0 + 7 * 15 * 60_000 + 1).state, "on", "every 15 minutes is the fastest that's fine");
  const fast = every(5, 8);
  assert.deepEqual(checkStatus(fast.s, fast.end + 60_000), { state: "often", lastAt: fast.s.lastAt, everyMin: 5 });
  assert.equal(checkStatus(fast.s, fast.end + 3 * 3_600_000).state, "stopped", "stopped wins over too often");

  // A few test runs in a row, then the real schedule: the middle gap is what counts.
  let s: BgState | undefined;
  for (const min of [0, 1, 2, 30, 60, 90, 120, 150]) s = noteArrival(s, new Date(t0 + min * 60_000).toISOString());
  assert.equal(checkStatus(s, t0 + 151 * 60_000).state, "on");
  assert.equal(checkStatus(s, t0 + 151 * 60_000).everyMin, 30);

  // A slow schedule (every 4 hours) isn't "stopped" between checks.
  const slow = every(240, 6);
  assert.equal(checkStatus(slow.s, slow.end + 5 * 3_600_000).state, "on");
  assert.equal(checkStatus(slow.s, slow.end + 11 * 3_600_000).state, "stopped");
});

test("how long ago, in words", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  const ago = (min: number) => agoText(new Date(now - min * 60_000).toISOString(), now);
  assert.equal(ago(0), "just now");
  assert.equal(ago(1), "1 minute ago");
  assert.equal(ago(12), "12 minutes ago");
  assert.equal(ago(60), "1 hour ago");
  assert.equal(ago(200), "3 hours ago");
  assert.equal(ago(3 * 24 * 60), "3 days ago");
  assert.equal(agoText(new Date(now + 5 * 60_000).toISOString(), now), "just now", "a clock a little ahead doesn't say minus");
});

test("the scheduler is asked for a pace the free database can afford", () => {
  assert.equal(SCHEDULER.everyMin, SUGGESTED_EVERY_MIN);
  // Each check keeps a sleeping database awake about five minutes at a quarter of a compute unit.
  const hoursAMonth = (everyMin: number) => ((30 * 24 * 60) / everyMin) * Math.min(everyMin, 5) / 60 / 4;
  assert.ok(hoursAMonth(SUGGESTED_EVERY_MIN) <= 35, `every ${SUGGESTED_EVERY_MIN} minutes: ${hoursAMonth(SUGGESTED_EVERY_MIN)} of 100 hours`);
  assert.ok(hoursAMonth(FASTEST_EVERY_MIN) <= 65, `the fastest that isn't warned about leaves room for the owner's own use`);
  assert.ok(hoursAMonth(5) > 100, "every five minutes would use it all up");
});

test("the brief holds what a check needs and nothing it doesn't", () => {
  const db = sampleDb();
  const none = briefOf(db);
  assert.equal(none.v, BRIEF_VERSION);
  assert.equal(none.mail.account, undefined);
  assert.deepEqual(none.mail.settings, defaultMailSettings());
  assert.equal(none.mail.newsletters, 0);
  assert.deepEqual(none.autopilot, { enabled: false });
  assert.deepEqual(none.youtube, { account: undefined });
  assert.deepEqual(none.videos, { daily: false, day: undefined, making: false });
  assert.equal(none.timeZone, undefined);
  assert.ok(JSON.stringify(none).length < 1500, "small: this is what every check reads");
  assert.ok(!JSON.stringify(none).includes(db.leads[0].name), "no leads in it");

  db.profile.timeZone = "America/Edmonton";
  db.autopilot.config.enabled = true;
  db.mail = {
    account: { email: "sam@example.com", token: "sealed", scope: "s", connectedAt: "2026-12-01T00:00:00Z", workspace: false },
    settings: { ...defaultMailSettings(), dailyCap: 40 },
    siteUrl: "https://rainmaker.example",
    broadcasts: [{ status: "scheduled" }, { status: "sending" }, { status: "sent" }, { status: "draft" }],
  } as unknown as typeof db.mail;
  const b = briefOf(db);
  assert.equal(b.mail.account?.email, "sam@example.com");
  assert.equal(b.mail.settings.dailyCap, 40);
  assert.equal(b.mail.newsletters, 2, "only the ones waiting or going out");
  assert.equal(b.mail.siteUrl, "https://rainmaker.example");
  assert.deepEqual(b.autopilot, { enabled: true });
  assert.equal(b.timeZone, "America/Edmonton");

  // The YouTube channel (a piece of a video is sent without loading everything) and where the daily video has got to.
  db.youtube = { account: { channelId: "UC1", channelTitle: "North Peak", token: "sealed", scope: "s", connectedAt: "2026-12-01T00:00:00Z" }, privacy: "unlisted" };
  db.faceless = { formats: [], videos: [], daily: { on: true, visuals: "animated", music: "pad", day: "2026-12-06", makingId: "fv_1" } };
  const withVideos = briefOf(db);
  assert.equal(withVideos.youtube.account?.channelTitle, "North Peak");
  assert.deepEqual(withVideos.videos, { daily: true, day: "2026-12-06", making: true });
  assert.ok(JSON.stringify(withVideos).length < 2500, "still small");

  assert.equal(briefUsable(b), true);
  assert.equal(briefUsable(JSON.parse(JSON.stringify(b))), true, "as it comes back from the database");
  for (const old of [null, undefined, "x", {}, { ...b, v: BRIEF_VERSION - 1 }, { v: BRIEF_VERSION }]) assert.equal(briefUsable(old), false, JSON.stringify(old));
  // One saved before the brief knew about YouTube and daily videos is worked out again.
  assert.equal(briefUsable({ v: BRIEF_VERSION, mail: b.mail, autopilot: b.autopilot }), false);
});

test("the morning run is skipped when it would have nothing to do", () => {
  const NOW = Date.parse("2026-12-06T13:30:00Z");
  const iso = (daysAgo: number) => new Date(NOW - daysAgo * DAY_MS).toISOString();
  const order = (patch: Partial<Order>): Order => ({ id: "o1", provider: "stripe", offerId: "starter", offerName: "Starter", interval: "month", amount: 297, setupFee: 0, currency: "cad", status: "active", payments: [], createdAt: iso(2), updatedAt: iso(2), ...patch });
  const base = () => ({ autopilot: defaultAutopilot(), orders: [] as Order[], leads: [] as Lead[], drafts: [] as Draft[], reddit: undefined });

  assert.equal(morningWork(base(), NOW), false, "nothing switched on, nothing waiting");

  const on = base();
  on.autopilot.config.enabled = true;
  assert.equal(morningWork(on, NOW), true, "Autopilot is on");

  const reddit = { ...base(), reddit: { config: { morning: true } } } as unknown as Parameters<typeof morningWork>[0];
  assert.equal(morningWork(reddit, NOW), true, "the Reddit morning scan is on");

  // The Autopilot screen promises these even with Autopilot off.
  assert.equal(morningWork({ ...base(), orders: [order({})] }, NOW), true, "a paid order is waiting to be onboarded");
  assert.equal(morningWork({ ...base(), orders: [order({ fulfillment: { status: "done", steps: [], updatedAt: iso(1) } })] }, NOW), false, "already onboarded");
  assert.equal(morningWork({ ...base(), orders: [order({ test: true })] }, NOW), false, "a test purchase is never onboarded");
  assert.equal(morningWork({ ...base(), orders: [order({ status: "pending", email: "a@b.example" })] }, NOW), true, "an unfinished checkout to nudge");
  assert.equal(morningWork({ ...base(), orders: [order({ status: "pending", email: "a@b.example", nudgedAt: iso(1) })] }, NOW), false, "already nudged");

  const lead: Lead = { id: "l1", name: "Maple Roofing", niche: "roofer", source: "openstreetmap", stage: "contacted", score: 80, createdAt: iso(9), updatedAt: iso(9), sequence: [{ dayOffset: 3, subject: "re", body: "2" }] };
  const sent: Draft = { id: "d1", leadId: "l1", channel: "email", body: "hi", status: "sent", sentAt: iso(4), createdBy: "agent:autopilot", createdAt: iso(4) };
  assert.equal(morningWork({ ...base(), leads: [lead], drafts: [sent] }, NOW), true, "a follow-up is due");
  assert.equal(morningWork({ ...base(), leads: [lead], drafts: [{ ...sent, sentAt: iso(1) }] }, NOW), false, "not due yet");

  // Each kind of work can be switched off.
  const off = base();
  off.autopilot.config.fulfillOrders = false;
  off.autopilot.config.followUps = false;
  assert.equal(morningWork({ ...off, orders: [order({}), order({ id: "o2", status: "pending", email: "a@b.example" })], leads: [lead], drafts: [sent] }, NOW), false);
});
