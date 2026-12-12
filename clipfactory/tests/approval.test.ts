import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPost, rejection, type CheckInput } from "../src/lib/approval.ts";
import type { Campaign } from "../src/lib/biz.ts";

const NOW = Date.parse("2026-12-12T12:00:00Z");
const HOUR = 3600_000;

const CAMPAIGN: Campaign = {
  id: "k1",
  name: "Kai Clips",
  creatorIds: ["c1"],
  ratePer1k: 1.5,
  budgetLeft: 5000,
  status: "active",
  rules: { requiredText: "#ad", hashtags: ["kaicenat"], mentions: ["kaicenat"], minSec: 15, maxSec: 60, platforms: ["tiktok", "youtube"], disclosure: "#ad", watermark: "@myclips" },
  addedAt: 0,
};

function check(over: { post?: Partial<CheckInput["post"]>; campaign?: Partial<Campaign> | null } & Partial<Omit<CheckInput, "post" | "campaign">> = {}) {
  const post: CheckInput["post"] = { id: "p1", platform: "tiktok", accountId: "a1", jobId: "j1", shortId: "short_01", creatorId: "c1", campaignId: "k1", status: "scheduled", at: new Date(NOW + HOUR).toISOString(), caption: "He did WHAT 😭 #ad #kaicenat @kaicenat", ...over.post };
  const campaign = over.campaign === null ? undefined : { ...CAMPAIGN, ...over.campaign, rules: { ...CAMPAIGN.rules, ...over.campaign?.rules } };
  return checkPost({
    short: { duration: 30, status: "done", file: "short_01.mp4", qa: { ok: true, notes: [] } },
    options: { watermark: "@myclips", disclosure: "#ad" },
    account: { name: "@myclips" },
    accountReady: true,
    posts: [post],
    now: NOW,
    ...over,
    post,
    campaign,
  });
}

const rules = (v: ReturnType<typeof checkPost>, level: "fail" | "warn") => v.problems.filter((p) => p.level === level).map((p) => p.rule);

test("a post that meets every rule passes", () => {
  const v = check();
  assert.deepEqual(v, { pass: true, problems: [] });
  assert.equal(rejection(v), undefined);
});

test("the caption has to carry the required text, the tags and the mentions", () => {
  const v = check({ post: { caption: "He did WHAT" } });
  assert.equal(v.pass, false);
  assert.deepEqual(rules(v, "fail"), ["caption", "caption", "caption"]);
  assert.equal(rejection(v), 'Would be rejected: The caption is missing "#ad" (+2 more)');
  // A longer tag isn't the tag; case doesn't matter.
  assert.equal(check({ post: { caption: "#ad #KaiCenatFan @kaicenat" } }).pass, false);
  assert.equal(check({ post: { caption: "#AD #KaiCenat @KaiCenat" } }).pass, true);
});

test("length, with a frame or two of slack", () => {
  const len = (duration: number) => check({ short: { duration, status: "done", file: "f.mp4" } });
  assert.equal(len(60.2).pass, true);
  assert.equal(len(14.8).pass, true);
  assert.deepEqual(rules(len(61), "fail"), ["length"]);
  assert.match(len(14.7).problems[0].text, /^14\.7 s: Kai Clips wants at least 15 s$/);
});

test("platform, on-screen disclosure and watermark, creator", () => {
  assert.match(check({ post: { platform: "instagram" } }).problems[0].text, /doesn't pay for Instagram Reels \(only TikTok, YouTube Shorts\)/);
  assert.deepEqual(rules(check({ options: {} }), "fail"), ["disclosure", "watermark"]);
  assert.deepEqual(rules(check({ post: { creatorId: "c2" } }), "fail"), ["creator"]);
  // Not linked to a creator: a warning, not a rejection.
  const loose = check({ post: { creatorId: undefined } });
  assert.equal(loose.pass, true);
  assert.deepEqual(rules(loose, "warn"), ["creator"]);
});

test("the campaign has to be joined, running, funded and still on", () => {
  assert.deepEqual(rules(check({ campaign: { status: "paused" } }), "fail"), ["open"]);
  assert.deepEqual(rules(check({ campaign: { joined: false } }), "fail"), ["open"]);
  assert.deepEqual(rules(check({ campaign: { budgetLeft: 0 } }), "fail"), ["open"]);
  const low = check({ campaign: { budgetLeft: 20 } });
  assert.equal(low.pass, true);
  assert.match(low.problems[0].text, /Only \$20 left/);
  assert.deepEqual(rules(check({ campaign: { endsAt: new Date(NOW + HOUR / 2).toISOString() } }), "fail"), ["open"]);
  const soon = check({ campaign: { endsAt: new Date(NOW + 13 * HOUR).toISOString() } });
  assert.equal(soon.pass, true);
  assert.match(soon.problems[0].text, /ends within 12 h of posting/);
  assert.match(check({ campaign: { submitWithinMin: 30 } }).problems[0].text, /^Submit its link within 30 min/);
  // Removed from the list: nothing to check it against, so it doesn't go.
  assert.equal(rejection(check({ campaign: null })), "Would be rejected: Its campaign was removed");
});

test("the same short twice: a duplicate fails, another campaign warns, a failed try doesn't count", () => {
  const twin = { id: "p2", jobId: "j1", shortId: "short_01", campaignId: "k1", platform: "tiktok" as const, status: "posted" as const };
  const self = { id: "p1", jobId: "j1", shortId: "short_01", campaignId: "k1", platform: "tiktok" as const, status: "scheduled" as const };
  assert.deepEqual(rules(check({ posts: [self, twin] }), "fail"), ["duplicate"]);
  assert.equal(check({ posts: [self, { ...twin, status: "failed" }] }).pass, true);
  assert.equal(check({ posts: [self, { ...twin, platform: "youtube" }] }).pass, true);
  const reused = check({ posts: [self, { ...twin, campaignId: "k2" }] });
  assert.equal(reused.pass, true);
  assert.deepEqual(rules(reused, "warn"), ["reuse"]);
});

test("the account and the file come first, campaign or not", () => {
  assert.deepEqual(rules(check({ account: undefined }), "fail"), ["account"]);
  assert.match(check({ account: { name: "@me", error: "token expired" } }).problems[0].text, /@me: token expired/);
  assert.deepEqual(rules(check({ accountReady: false }), "fail"), ["account"]);
  assert.deepEqual(rules(check({ short: undefined }), "fail"), ["render"]);
  assert.match(check({ short: { duration: 30, status: "failed", error: "ffmpeg died" } }).problems[0].text, /didn't render: ffmpeg died/);
  assert.deepEqual(rules(check({ short: { duration: 30, status: "done" } }), "fail"), ["render"]);
  const rerendering = check({ short: { duration: 30, status: "rendering", file: "f.mp4" } });
  assert.equal(rerendering.pass, true);
  assert.deepEqual(rules(rerendering, "warn"), ["render"]);
  assert.deepEqual(rules(check({ short: { duration: 30, status: "done", file: "f.mp4", qa: { ok: false, notes: ["black frames"] } } }), "warn"), ["qa"]);
  // A post for no campaign only needs those.
  assert.equal(check({ campaign: null, post: { campaignId: undefined, caption: "" } }).pass, true);
});
