import { test } from "node:test";
import assert from "node:assert/strict";
import type { Account, Campaign, Creator, PostRecord } from "../src/lib/biz.ts";
import { auditAccounts, metricsFrom, rankCampaigns, reward, suggestWorkspaces, tune, workspaceOptions, type Workspace } from "../src/lib/manager.ts";
import { briefByRules } from "../src/server/biz/brief.ts";

const campaign = (over: Partial<Campaign> = {}): Campaign => ({ id: "k1", name: "MrBeast clipping", creatorIds: ["youtube:mrbeast"], ratePer1k: 1.5, status: "active", rules: {}, addedAt: 0, ...over });
const account = (id: string, platform: Account["platform"], over: Partial<Account> = {}): Account => ({ id, platform, name: id, creatorIds: [], dailyLimit: 4, addedAt: 0, ...over });
const ws = (over: Partial<Workspace> = {}): Workspace => ({ id: "w1", name: "MrBeast", niche: "MrBeast", creatorIds: ["youtube:mrbeast"], accountIds: [], campaignIds: ["k1"], minScore: 60, explore: 0, addedAt: 0, ...over });
const creator = (id: string, over: Partial<Creator> = {}): Creator => ({ id, platform: "youtube", handle: id.split(":")[1], name: id.split(":")[1], url: "https://youtube.com", permission: "campaign", autopilot: true, addedAt: 0, ...over });

test("campaigns rank by rate, budget left, platforms you can post and niche fit", () => {
  const ready = { "tiktok:a": true, "youtube:b": true };
  const accounts = [account("tiktok:a", "tiktok"), account("youtube:b", "youtube")];
  const picks = rankCampaigns(
    [
      campaign({ id: "rich", name: "Rich", ratePer1k: 2, budget: 20000, budgetLeft: 15000, rules: { platforms: ["tiktok", "youtube"] } }),
      campaign({ id: "ig", name: "IG only", ratePer1k: 3, budgetLeft: 9000, rules: { platforms: ["instagram"] } }),
      campaign({ id: "dry", name: "Dry", ratePer1k: 2, budgetLeft: 40 }),
      campaign({ id: "cheap", name: "Cheap", ratePer1k: 0.4, budgetLeft: 800, joined: false }),
    ],
    accounts,
    ready,
    [ws({ campaignIds: ["rich"], accountIds: ["tiktok:a", "youtube:b"] })],
  );
  assert.deepEqual(
    picks.map((p) => [p.campaignId, p.priority]),
    [
      ["rich", "prioritize"],
      ["cheap", "good"],
      ["ig", "skip"],
      ["dry", "skip"],
    ],
  );
  const rich = picks[0];
  assert.deepEqual(rich.covered, ["tiktok", "youtube"]);
  assert.equal(rich.workspaceId, "w1");
  assert.match(rich.reasons.join(" | "), /\$2\.00 per 1K views/);
  assert.match(rich.reasons.join(" | "), /\$15,000 of \$20,000 left/);
  assert.equal(picks.find((p) => p.campaignId === "cheap")!.joined, false);
  assert.match(picks.find((p) => p.campaignId === "ig")!.reasons[0], /Connect an account/);
  assert.match(picks.find((p) => p.campaignId === "dry")!.reasons[0], /Budget almost gone/);
  // Skipped only for want of an account (worth flagging), versus skipped on its own merits.
  assert.deepEqual(
    picks.map((p) => [p.campaignId, p.needsAccount]),
    [
      ["rich", false],
      ["cheap", false],
      ["ig", true],
      ["dry", false],
    ],
  );
});

test("the audit flags missing platforms, loose accounts and high-paying campaigns nothing can post", () => {
  const accounts = [account("tiktok:a", "tiktok"), account("youtube:b", "youtube")];
  const ready = { "tiktok:a": true, "youtube:b": true };
  const workspaces = [ws({ accountIds: ["tiktok:a"] })];
  const campaigns = [campaign({ rules: { platforms: ["tiktok", "instagram"] }, budgetLeft: 8000, ratePer1k: 2 }), campaign({ id: "k2", name: "Sports clips", niche: "sports", creatorIds: [], ratePer1k: 1.8, rules: { platforms: ["instagram"] } })];
  const picks = rankCampaigns(campaigns, accounts, ready, workspaces);
  const f = auditAccounts(accounts, ready, workspaces, picks, [creator("youtube:mrbeast")]);
  const text = f.map((x) => `${x.level}: ${x.text} → ${x.fix ?? ""}`).join("\n");
  assert.match(text, /gap: MrBeast clipping pays on Instagram Reels, and your MrBeast workspace has no Instagram Reels account/);
  assert.match(text, /warn: youtube:b isn't in a workspace/);
  assert.match(text, /gap: Sports clips pays \$1\.80 per 1K views, but none of your accounts can post it\. → Connect an Instagram Reels account that posts sports clips, and make a workspace for it/);
  assert.ok(!f.some((x) => x.level === "ok"));
});

test("workspaces are suggested per campaign niche, with the theme pages already posting them", () => {
  const props = suggestWorkspaces(
    [campaign({ niche: "MrBeast" }), campaign({ id: "k2", name: "Beast games", niche: "mrbeast", creatorIds: ["youtube:beastgames"] }), campaign({ id: "k3", name: "Pods", niche: "comedy podcasts", creatorIds: ["youtube:pod"] })],
    [],
    [account("tiktok:beastclips", "tiktok", { creatorIds: ["youtube:mrbeast"] }), account("tiktok:other", "tiktok")],
    [],
  );
  assert.equal(props.length, 2);
  assert.deepEqual(props[0].campaignIds, ["k1", "k2"]);
  assert.deepEqual(props[0].creatorIds, ["youtube:mrbeast", "youtube:beastgames"]);
  assert.deepEqual(props[0].accountIds, ["tiktok:beastclips"]);
  assert.equal(props[1].name, "Comedy Podcasts");
  assert.match(props[1].why, /no account posts them yet/);
});

test("a workspace's style becomes job options, and exploration tries one knob differently", () => {
  const w = ws({ explore: 0.2, style: { researchedAt: 0, query: "mrbeast clips", engine: "stats", sample: [], hookPatterns: ["Open on the reaction"], titleFormulas: ["I [did X] for [time]"], lengthSec: [20, 35], pacing: "Payoff by 10 s.", captionStyle: "karaoke", coldOpen: true, notes: "" } });
  const plain = workspaceOptions(w, () => 0.99);
  assert.equal(plain.variant, undefined);
  assert.equal(plain.options.minSec, 20);
  assert.equal(plain.options.maxSec, 35);
  assert.equal(plain.options.captionStyle, "karaoke");
  assert.equal(plain.options.teaser, true);
  assert.match(plain.options.instructions!, /Open on the reaction/);
  // rand: 0.1 explores; 0.4 → knob 1 (cold open) flipped.
  const seq = [0.1, 0.4];
  const tried = workspaceOptions(w, () => seq.shift() ?? 0);
  assert.deepEqual(tried.variant, { knob: "coldOpen", value: "false" });
  assert.equal(tried.options.teaser, false);
  // The tuner's choice beats the style guide.
  const tuned = workspaceOptions({ ...w, tuning: { lengthSec: [35, 50], decisions: [] } }, () => 0.99);
  assert.equal(tuned.options.minSec, 35);
});

test("retention metrics come from engaged views, watch time and interactions", () => {
  const m = metricsFrom({ views: 1000, engagedViews: 700, avgViewSec: 18, durationSec: 30, likes: 40, comments: 5, shares: 5 });
  assert.ok(Math.abs(m.skipRate! - 0.3) < 1e-9);
  assert.equal(m.avgViewPct, 0.6);
  assert.equal(m.engagementRate, 0.05);
  assert.equal(metricsFrom({ views: 10, avgViewPct: 1.1 }).avgViewPct, 1.1, "looping past 100% stays");
  const good = { views: 50_000, metrics: { avgViewPct: 0.9 } } as PostRecord;
  const skipped = { views: 50_000, metrics: { avgViewPct: 0.3 } } as PostRecord;
  assert.ok(reward(good) > reward(skipped));
});

test("the tuner switches to what wins by 5%+ with 3+ settled posts per side, and says why", () => {
  const now = Date.now();
  const p = (durationSec: number, views: number, pct: number, over: Partial<PostRecord> = {}): PostRecord =>
    ({ id: `${Math.random()}`, platform: "tiktok", accountId: "a", jobId: "j", shortId: `${Math.random()}`, title: "", caption: "", status: "posted", at: "", postedAt: now - 3 * 86400_000, statsAt: now, views, workspaceId: "w1", durationSec, teaser: true, captionStyle: "pop", metrics: { avgViewPct: pct }, ...over }) as PostRecord;
  const w = ws({ style: { researchedAt: 0, query: "", engine: "stats", sample: [], hookPatterns: [], titleFormulas: [], lengthSec: [35, 50], pacing: "", captionStyle: "pop", coldOpen: true, notes: "" } });
  const posts = [p(25, 90_000, 0.8), p(28, 120_000, 0.85), p(22, 70_000, 0.75), p(40, 8_000, 0.4), p(45, 12_000, 0.45), p(42, 9_000, 0.35)];
  const { tuning, changed } = tune(w, posts, now);
  assert.deepEqual(tuning.lengthSec, [20, 35]);
  assert.equal(changed.length, 1);
  assert.equal(changed[0].knob, "length");
  assert.match(changed[0].why, /20–35 s clips: median 90K views, 80% watched \(n=3\) vs 35–50 s clips: median 9K views, 40% watched \(n=3\)/);
  assert.equal(tuning.decisions[0], changed[0]);
  // Too few posts, or too fresh: nothing changes.
  assert.equal(tune(w, posts.slice(0, 5), now).changed.length, 0);
  assert.equal(tune(w, posts.map((x) => ({ ...x, postedAt: now - 3600_000 })), now).changed.length, 0);
  // Already on the winner: no change.
  assert.equal(tune({ ...w, tuning }, posts, now).changed.length, 0);
});

test("a pasted brief is read into a campaign by patterns when Claude isn't there", () => {
  const brief = `MrBeast Shorts Clipping
Vyro campaign · $1.50 per 1K views · Prize pool: $25,000 · $18.2k remaining
Max payout $500 per clip. Min 5,000 views to qualify.
Platforms: TikTok, Instagram Reels, YouTube Shorts, X
Clips must be 15-60 seconds. Include #mrbeast and tag @MrBeast. Add #ad for disclosure.
Clip from: https://www.youtube.com/@MrBeast and https://youtube.com/@BeastGames.
Ends 2027-01-31`;
  const d = briefByRules(brief, "https://app.vyro.com/campaigns/abc");
  assert.equal(d.name, "MrBeast Shorts Clipping");
  assert.equal(d.source, "vyro");
  assert.equal(d.ratePer1k, 1.5);
  assert.equal(d.budget, 25000);
  assert.equal(d.budgetLeft, 18200);
  assert.equal(d.maxPerPost, 500);
  assert.equal(d.minViews, 5000);
  assert.equal(d.endsAt, "2027-01-31");
  assert.deepEqual(d.rules.platforms, ["tiktok", "instagram", "youtube"]);
  assert.deepEqual(d.otherPlatforms, ["X"]);
  assert.equal(d.rules.minSec, 15);
  assert.equal(d.rules.maxSec, 60);
  assert.deepEqual(d.rules.hashtags, ["mrbeast"]);
  assert.deepEqual(d.rules.mentions, ["@MrBeast"]);
  assert.equal(d.rules.disclosure, "#ad");
  assert.deepEqual(d.sourceLinks, ["https://www.youtube.com/@MrBeast", "https://youtube.com/@BeastGames"]);

  const cr = briefByRules("Podcast clips on Content Rewards\n$2 CPM, budget $10k, 40% of budget used. Submit within 30 minutes of posting.");
  assert.equal(cr.source, "contentrewards");
  assert.equal(cr.ratePer1k, 2);
  assert.equal(cr.budgetLeft, 6000);
  assert.equal(cr.submitWithinMin, 30);
  assert.equal(cr.feePct, 10);
  assert.equal(briefByRules("Big one: $300 per 1M views").ratePer1k, 0.3);

  // The cap with its label first, as campaign pages lay it out.
  assert.equal(briefByRules("Gaming clips\n$1 per 1K views\nMax payout per clip: $500").maxPerPost, 500);
  assert.equal(briefByRules("Gaming clips\n$1 per 1K views\nPer-clip cap: $1,000").maxPerPost, 1000);
  assert.equal(briefByRules("Gaming clips\n$1 per 1K views\nMaximum earnings per video $2k").maxPerPost, 2000);
  assert.equal(briefByRules("Gaming clips\n$1 per 1K views, budget $5,000").maxPerPost, undefined);
});
