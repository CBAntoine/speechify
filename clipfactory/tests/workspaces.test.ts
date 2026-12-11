import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

// The clipping manager end to end against a stand-in for YouTube: read a
// campaign brief (its channels get tracked), rank it, apply and join, group
// accounts into niche workspaces, research the niche's style, catch a new
// upload from the channel's feed the moment it's out, and clip it in the
// workspace's style for the workspace's accounts only.

const BEAST = "UCX6OQ3DkcsbYNE6H8uQQuVA";
const GAMES = "UCgames00000000000000000";
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const requests: URL[] = [];

const entry = (id: string, title: string, published: string, link = `https://www.youtube.com/watch?v=${id}`) => `
  <entry>
    <id>yt:video:${id}</id>
    <yt:videoId>${id}</yt:videoId>
    <title>${title}</title>
    <link rel="alternate" href="${link}"/>
    <published>${published}</published>
  </entry>`;

const feeds: Record<string, string> = {
  [BEAST]: `<?xml version="1.0" encoding="UTF-8"?><feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom"><title>MrBeast</title>
    ${entry("short01", "Would you do this? &#128561;", hoursAgo(0.5), "https://www.youtube.com/shorts/short01")}
    ${entry("long01", "I Survived 7 Days In An Abandoned City &amp; More", hoursAgo(2))}
    ${entry("old01", "Old video", hoursAgo(24 * 9))}
  </feed>`,
  [GAMES]: `<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">${entry("live01", "LIVE: Beast Games finale", hoursAgo(0.2))}</feed>`,
};

type Video = { id: string; title: string; dur: string; views: number; live?: string; published?: string };
const videos: Record<string, Video> = {
  long01: { id: "long01", title: "I Survived 7 Days In An Abandoned City", dur: "PT24M10S", views: 3_000_000 },
  live01: { id: "live01", title: "LIVE: Beast Games finale", dur: "P0D", views: 0, live: "live" },
};
for (let i = 1; i <= 8; i++) videos[`s${i}`] = { id: `s${i}`, title: i % 2 ? `He Gave Away $${i}00,000?` : `POV: you win the BEAST challenge ${i}`, dur: `PT${18 + i * 3}S`, views: 10_000_000 - i * 1_000_000, published: hoursAgo(24 * i) };

function route(url: URL): { status?: number; json?: unknown; xml?: string } {
  const p = url.pathname;
  if (p === "/feeds/videos.xml") {
    const xml = feeds[url.searchParams.get("channel_id") ?? ""];
    return xml ? { xml } : { status: 404, json: {} };
  }
  if (p === "/yt/channels") {
    const h = (url.searchParams.get("forHandle") ?? "").toLowerCase();
    const ch = h === "@mrbeast" ? { id: BEAST, title: "MrBeast" } : h === "@beastgames" ? { id: GAMES, title: "Beast Games" } : null;
    return { json: { items: ch ? [{ id: ch.id, snippet: { title: ch.title, customUrl: h }, statistics: { subscriberCount: "1000000" }, contentDetails: { relatedPlaylists: { uploads: `UU${ch.id.slice(2)}` } } }] : [] } };
  }
  if (p === "/yt/videos") {
    const ids = (url.searchParams.get("id") ?? "").split(",");
    return {
      json: {
        items: ids
          .map((id) => videos[id])
          .filter(Boolean)
          .map((v) => ({ id: v.id, snippet: { title: v.title, channelId: BEAST, channelTitle: "Clipper", publishedAt: v.published ?? hoursAgo(2), liveBroadcastContent: v.live ?? "none" }, contentDetails: { duration: v.dur }, statistics: { viewCount: String(v.views) } })),
      },
    };
  }
  if (p === "/yt/search") return { json: { items: Object.keys(videos).filter((id) => id.startsWith("s")).map((id) => ({ id: { videoId: id } })) } };
  if (p === "/yt/playlistItems") return { json: { items: [] } };
  return { status: 404, json: { error: { message: `no route ${p}` } } };
}

test("the manager: brief → rank → join → workspace → style → feed pickup → clipped for the right accounts", async () => {
  let base = "";
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", base);
    requests.push(url);
    const r = route(url);
    res.writeHead(r.status ?? 200, { "Content-Type": r.xml ? "application/atom+xml" : "application/json" });
    res.end(r.xml ?? JSON.stringify(r.json ?? {}));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cf-mgr-"));
  Object.assign(process.env, {
    CF_ROOT: root,
    CF_WORKSPACE: path.join(root, "workspace"),
    CF_YOUTUBE_API_URL: `${base}/yt`,
    CF_YOUTUBE_FEED_URL: base,
    YOUTUBE_API_KEY: "test-key",
    TIKTOK_CLIENT_KEY: "ck",
    TIKTOK_CLIENT_SECRET: "cs",
  });
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  try {
    const { act, snapshot } = await import("../src/server/biz/api.ts");
    const { accountsFor, checkFeeds, planJob } = await import("../src/server/biz/autopilot.ts");
    const { parseFeed } = await import("../src/server/biz/rss.ts");
    const { biz, mutate } = await import("../src/server/biz/store.ts");
    const { writeSecret } = await import("../src/server/secrets.ts");
    const { getJob } = await import("../src/server/jobs.ts");

    // Feeds: YouTube's Atom (Shorts marked) and plain RSS 2.0 with a video enclosure.
    const items = parseFeed(feeds[BEAST]);
    assert.deepEqual(
      items.map((i) => [i.id, Boolean(i.short)]),
      [
        ["short01", true],
        ["long01", false],
        ["old01", false],
      ],
    );
    assert.equal(items[1].title, "I Survived 7 Days In An Abandoned City & More");
    assert.equal(items[0].title, "Would you do this? 😱");
    const rss = parseFeed(`<rss><channel><item><title><![CDATA[Ep. 12: The <b>wild</b> one]]></title><guid>ep12</guid><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate><enclosure url="https://cdn.example.com/ep12.mp4" type="video/mp4" length="1"/></item></channel></rss>`);
    assert.deepEqual(rss[0], { id: "ep12", title: "Ep. 12: The <b>wild</b> one", url: "https://cdn.example.com/ep12.mp4", publishedAt: "2026-12-08T10:00:00.000Z", short: false });

    // 1. A Vyro brief, pasted: its terms read by patterns (no Claude key here), its channels tracked.
    const brief = `MrBeast Shorts Clipping
$1.50 per 1K views · Prize pool: $25,000 · $18.2k remaining · Max payout $500 per clip
Platforms: TikTok, YouTube Shorts. Clips must be 15-60 seconds. Tag @MrBeast, add #ad.
Clip from https://www.youtube.com/@MrBeast and https://www.youtube.com/@BeastGames`;
    const imp = (await act({ action: "campaign.import", text: brief, url: "https://app.vyro.com/c/mrbeast" })) as { id: string; engine: string; tracked: string[] };
    assert.equal(imp.engine, "rules");
    assert.deepEqual(imp.tracked, ["MrBeast", "Beast Games"]);
    let k = biz().campaigns[0];
    assert.equal(k.source, "vyro");
    assert.equal(k.joined, false);
    assert.equal(k.ratePer1k, 1.5);
    assert.equal(k.budgetLeft, 18200);
    assert.deepEqual(k.creatorIds, ["youtube:mrbeast", "youtube:beastgames"]);
    assert.ok(biz().creators.every((c) => c.permission === "unknown" && !c.autopilot), "not joined yet: nobody is clipped");

    // 2. No accounts yet: it can't be posted, and the audit says what to connect.
    let v = snapshot();
    assert.equal(v.picks[0].priority, "skip");
    assert.match(v.audit.map((f) => f.text).join("\n"), /No posting accounts connected/);
    assert.match(v.audit.map((f) => `${f.text} ${f.fix}`).join("\n"), /MrBeast Shorts Clipping pays \$1\.50 per 1K views, but none of your accounts can post it\. Connect a TikTok or YouTube Shorts account/);
    assert.equal(v.proposals.length, 1, "a workspace is suggested for its niche");

    // 3. Two TikTok accounts: one for this niche, one for sports.
    for (const id of ["open1", "open2"]) writeSecret(`tiktok-${id}.json`, { openId: id, access_token: "t", refresh_token: "r", expiresAt: Date.now() + 86400_000, refreshExpiresAt: Date.now() + 300 * 86400_000, scope: "video.publish", username: id, mode: "direct" });
    mutate((d) => {
      d.accounts.push({ id: "tiktok:open1", platform: "tiktok", name: "@beastclips", creatorIds: [], dailyLimit: 4, addedAt: Date.now() });
      d.accounts.push({ id: "tiktok:open2", platform: "tiktok", name: "@sportsclips", creatorIds: [], dailyLimit: 4, addedAt: Date.now() });
    });

    // 4. Apply, then join: from then on its creators may be clipped.
    await act({ action: "campaign.applied", id: k.id, reason: "Pays $1.50/1K with $18.2k left" });
    assert.ok(biz().campaigns[0].appliedAt);
    await act({ action: "campaign.join", id: k.id });
    k = biz().campaigns[0];
    assert.equal(k.joined, true);
    assert.ok(biz().creators.every((c) => c.permission === "campaign" && c.autopilot));

    // 5. Workspaces: each account posts only its niche.
    const mr = (await act({ action: "workspace.save", workspace: { name: "MrBeast", niche: "MrBeast", creatorIds: k.creatorIds, accountIds: ["tiktok:open1"], campaignIds: [k.id], minScore: 65 } })) as { id: string };
    await act({ action: "workspace.save", workspace: { name: "Sports", niche: "sports", accountIds: ["tiktok:open2"] } });
    assert.deepEqual(
      accountsFor("youtube:mrbeast", k).map((a) => a.id),
      ["tiktok:open1"],
    );
    assert.deepEqual(accountsFor("youtube:someoneelse").map((a) => a.id), [], "grouped accounts don't take other niches");
    v = snapshot();
    assert.equal(v.picks[0].priority, "prioritize");
    assert.deepEqual(v.picks[0].covered, ["tiktok"]);
    assert.match(v.audit.map((f) => f.text).join("\n"), /pays on YouTube Shorts, and your MrBeast workspace has no YouTube Shorts account/);
    assert.equal(v.proposals.length, 0);

    // 6. Style research: the niche's most-viewed short clips, read for lengths and title habits.
    const res = (await act({ action: "workspace.research", id: mr.id })) as { engine: string; clips: number };
    assert.deepEqual(res, { ok: true, engine: "stats", clips: 8, note: undefined });
    const search = requests.find((u) => u.pathname === "/yt/search")!;
    assert.equal(search.searchParams.get("q"), "MrBeast Beast Games clips");
    assert.equal(search.searchParams.get("videoDuration"), "short");
    assert.equal(search.searchParams.get("order"), "viewCount");
    const style = biz().workspaces[0].style!;
    assert.equal(style.sample[0].id, "s1", "most viewed first");
    assert.ok(style.lengthSec[0] >= 15 && style.lengthSec[1] <= 60);
    assert.match(style.hookPatterns.join(" | "), /Ask the question the clip answers/);

    // 7. The job plan: the workspace's style inside the campaign's limits.
    const plan = planJob(biz().creators[0], k, {}, false);
    assert.equal(plan.workspaceId, mr.id);
    assert.equal(plan.options.minSec, Math.max(15, style.lengthSec[0]));
    assert.equal(plan.options.maxSec, Math.min(60, style.lengthSec[1]));
    assert.equal(plan.options.captionStyle, "pop");
    assert.match(plan.options.instructions!, /Hooks that win in this niche/);

    // 8. Feeds: the new long upload is clipped at once; the Short, the old one and the live stream aren't.
    await act({ action: "autopilot.update", patch: { enabled: true, maxJobsPerDay: 5 } });
    const r1 = await checkFeeds(true);
    assert.equal(r1.checked, 2);
    assert.equal(r1.started, 1);
    assert.deepEqual(r1.waiting, ["Beast Games: LIVE: Beast Games finale (still live)"]);
    const [jobId, meta] = Object.entries(biz().jobs)[0];
    assert.equal(getJob(jobId)!.options.url, "https://www.youtube.com/watch?v=long01");
    assert.equal(meta.workspaceId, mr.id);
    assert.ok(biz().creators[0].seenVods!.includes("long01"));
    assert.ok(!biz().creators[1].seenVods?.includes("live01"), "still live: checked again next time");
    assert.match(biz().status.log.map((l) => l.msg).join("\n"), /Clipping MrBeast \(new upload\): "I Survived 7 Days In An Abandoned City & More" for MrBeast Shorts Clipping/);
    const r2 = await checkFeeds(true);
    assert.equal(r2.started, 0, "the same upload isn't clipped twice");

    // 9. A workspace's own bar decides what gets posted.
    assert.equal(snapshot().workspaces[0].minScore, 65);
  } finally {
    server.close();
  }
});
