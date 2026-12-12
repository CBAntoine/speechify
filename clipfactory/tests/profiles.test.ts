import { test } from "node:test";
import assert from "node:assert/strict";
import type { Account, Creator } from "../src/lib/biz.ts";
import { auditAccounts, type Workspace } from "../src/lib/manager.ts";
import { planSteps } from "../src/lib/plan.ts";
import { nicheKeys, nicheMatch, summarizeProfile, topTerms, type ProfilePost } from "../src/lib/profiles.ts";

const NOW = Date.UTC(2026, 11, 12, 12);
const DAY = 86400_000;
const post = (title: string, daysAgo: number, views?: number): ProfilePost => ({ title, at: NOW - daysAgo * DAY, views, url: `https://example.com/${encodeURIComponent(title)}` });
const account = (id: string, platform: Account["platform"], over: Partial<Account> = {}): Account => ({ id, platform, name: id.split(":")[1], creatorIds: [], dailyLimit: 4, addedAt: 0, ...over });
const ws = (over: Partial<Workspace> = {}): Workspace => ({ id: "w1", name: "MrBeast", niche: "MrBeast challenges", creatorIds: ["youtube:mrbeast"], accountIds: [], campaignIds: [], minScore: 60, explore: 0, addedAt: 0, ...over });
const beast: Creator = { id: "youtube:mrbeast", platform: "youtube", handle: "MrBeast", name: "MrBeast", url: "https://www.youtube.com/@MrBeast", permission: "campaign", autopilot: true, addedAt: 0 };
const kai: Creator = { id: "twitch:kaicenat", platform: "twitch", handle: "kaicenat", name: "Kai Cenat", url: "https://www.twitch.tv/kaicenat", permission: "allowed", autopilot: true, addedAt: 0 };

test("a profile: median views of the last 28 days, posting rate, last post and what it posts about", () => {
  const p = summarizeProfile(
    {
      followers: 52_000,
      totalViews: 9_100_000,
      posts: 140,
      recent: [
        post("MrBeast gave away a private island #mrbeast", 1, 120_000),
        post("The $1 vs $1,000,000 hotel  room (MrBeast)", 3, 80_000),
        post("MrBeast's hardest challenge yet #shorts #mrbeast", 6, 40_000),
        post("Would you take the deal? #mrbeast #challenge", 10, 10_000),
        post("Last to leave the circle wins #challenge", 40, 900_000),
      ],
    },
    NOW,
  );
  assert.equal(p.fetchedAt, NOW);
  assert.equal(p.followers, 52_000);
  assert.equal(p.totalViews, 9_100_000);
  assert.equal(p.medianViews, 60_000, "the 40-day-old outlier is left out");
  assert.equal(p.postsPerWeek, 1, "4 posts in 4 weeks");
  assert.equal(p.lastPostAt, NOW - DAY);
  assert.equal(p.recent[1].title, "The $1 vs $1,000,000 hotel room (MrBeast)", "whitespace tidied");
  assert.deepEqual(p.terms.slice(0, 2), ["mrbeast", "challenge"], "hashtags count as words; 'shorts' says nothing");

  // A busy account: 12 posts in 3 days is 28 a week, not 3.
  const busy = summarizeProfile({ recent: Array.from({ length: 12 }, (_, i) => post(`clip ${i}`, i / 4, 1000 * (i + 1))) }, NOW);
  assert.equal(busy.postsPerWeek, 30.5);
  // No dates at all: no rate, no last post.
  const undated = summarizeProfile({ recent: [{ title: "a" }, { title: "b", views: 5 }] }, NOW);
  assert.equal(undated.postsPerWeek, undefined);
  assert.equal(undated.lastPostAt, undefined);
  assert.equal(undated.medianViews, 5);
  // Nothing posted.
  const empty = summarizeProfile({ followers: 3, recent: [] }, NOW);
  assert.deepEqual([empty.recent, empty.terms, empty.medianViews, empty.postsPerWeek], [[], [], undefined, undefined]);
});

test("top terms skip filler and stop words and need two titles once there are four", () => {
  // Most titles first (cenat and kai in 3), then gta (2); "funniest", "speed"… are in one title only.
  assert.deepEqual(topTerms(["Kai Cenat's funniest stream moment", "KAI CENAT reacts to the new GTA trailer", "Kai Cenat vs Speed", "GTA 6 is finally here #gta"]), ["cenat", "kai", "gta"]);
  assert.deepEqual(topTerms(["Only one title about cooking pasta"]), ["cooking", "pasta", "title"]);
  assert.deepEqual(topTerms([]), []);
});

test("niche match: creator names (spaced, hashtagged or handle) and niche words", () => {
  assert.deepEqual(nicheKeys(ws({ creatorIds: ["youtube:mrbeast", "twitch:kaicenat"], niche: "MrBeast challenges" }), [beast, kai]).sort(), ["challenge", "kai cenat", "kaicenat", "mrbeast"]);
  const titles = ["Mr Beast built a city", "#kaicenat goes crazy", "who wins this CHALLENGE?", "cooking pasta", "my morning routine"];
  const prof = summarizeProfile({ recent: titles.map((t, i) => post(t, i + 1)) }, NOW);
  assert.deepEqual(nicheMatch(prof, ws({ creatorIds: ["youtube:mrbeast", "twitch:kaicenat"] }), [beast, kai]), { hits: 3, of: 5 });
  // Too few posts to say.
  assert.equal(nicheMatch(summarizeProfile({ recent: titles.slice(0, 4).map((t, i) => post(t, i)) }, NOW), ws(), [beast]), undefined);
  assert.equal(nicheMatch(undefined, ws(), [beast]), undefined);
});

test("the audit flags quiet accounts, off-niche accounts, and says which workspace a loose account fits", () => {
  const beastTitles = ["MrBeast gave away an island", "MrBeast's hardest challenge", "#mrbeast last to leave", "MrBeast vs 100 people", "mrbeast hotel"];
  const cooking = ["Easy pasta", "Garlic bread", "Lasagna night", "Pancakes", "Ramen hack"];
  const profile = (titles: string[], lastDaysAgo: number) => summarizeProfile({ recent: titles.map((t, i) => post(t, lastDaysAgo + i, 1000)) }, NOW);
  const accounts = [
    account("youtube:UCa", "youtube", { profile: profile(beastTitles, 1) }),
    account("tiktok:offniche", "tiktok", { profile: profile(cooking, 2) }),
    account("instagram:loose", "instagram", { profile: profile(beastTitles, 20) }),
  ];
  const ready = { "youtube:UCa": true, "tiktok:offniche": true, "instagram:loose": true };
  const workspaces = [ws({ accountIds: ["youtube:UCa", "tiktok:offniche"] })];
  const text = auditAccounts(accounts, ready, workspaces, [], [beast], NOW).map((f) => `${f.level}: ${f.text} → ${f.fix ?? ""}`);
  assert.ok(text.includes("warn: Only 0 of offniche's last 5 posts are about MrBeast challenges, the niche of its workspace MrBeast. → Post only MrBeast challenges clips on it, or move it to the workspace that matches what it posts."), text.join("\n"));
  assert.ok(text.includes("warn: loose isn't in a workspace, so it takes shorts of any creator. → Add it to MrBeast: 5 of its last 5 posts are about MrBeast challenges."), text.join("\n"));
  assert.ok(text.includes("warn: loose hasn't posted in 20 days. → Put it in a workspace so the autopilot posts to it, or disconnect it."), text.join("\n"));
  assert.ok(!text.some((t) => t.includes("UCa")), "the on-niche, active account has nothing to fix");
  // Without profiles, the audit is what it was.
  const bare = auditAccounts([account("tiktok:x", "tiktok")], { "tiktok:x": true }, [], [], [], NOW);
  assert.deepEqual(bare.map((f) => f.fix), ["Add it to the workspace whose niche it posts."]);
});

test("the plan's steps read the same state the dashboard shows", () => {
  const steps = planSteps(
    {
      campaigns: [],
      accounts: [],
      accountsReady: {},
      workspaces: [],
      creators: [],
      posts: [],
      audit: [],
      picks: [],
      autopilot: { enabled: false, scanEveryMin: 30, maxJobsPerDay: 6, shortsPerVod: 8, minScore: 60, postHours: [10, 23], spacingMin: 90, privacy: "public", maxVodAgeHours: 72, options: {}, approvePosts: true, rssEveryMin: 5 },
      status: { running: false, jobsToday: 0, log: [] },
      earnings: { total: { key: "all", label: "All", posts: 0, views: 0, usd: 0, paid: 0, toSubmit: 0 }, byCampaign: [], byCreator: [], byPlatform: [], submit: [], daily: [] },
      setup: { twitch: false, kick: false, youtubeKey: false, claude: false, youtubeAnalytics: false },
    },
    NOW,
  );
  assert.deepEqual(
    steps.map((s) => [s.n, s.done]),
    [
      [1, false],
      [2, false],
      [3, false],
      [4, false],
      [5, false],
      [6, false],
      [7, false],
    ],
  );
  assert.equal(steps[0].next, "Paste a campaign's brief under Campaigns (Read a brief).");
  assert.equal(steps[4].state, "0 creator feeds watched every 5 min, last read never; posting score ≥ 60");
});
