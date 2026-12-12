import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Clip Factory as Claude's MCP server, end to end against stand-ins for
// YouTube, TikTok and Instagram: the protocol, every account's own numbers
// read from its platform, the audit that uses them, the manager's workflow
// through tools, the HTTP checks, and the stdio bridge for Claude Desktop.

const DAY = 86400_000;
const MINE = `UC${"beastclips".padEnd(22, "0")}`;
const BEAST = "UCX6OQ3DkcsbYNE6H8uQQuVA";
const now = Date.now();
const isoAgo = (days: number) => new Date(now - days * DAY).toISOString();
const requests: URL[] = [];
let tiktokDown = false;

const ytVideos: Record<string, { title: string; views: number; days: number }> = {};
["MrBeast gave away a private island", "MrBeast's hardest challenge yet", "Last to leave the circle #mrbeast", "$1 vs $1,000,000 hotel (MrBeast)", "MrBeast vs 100 people", "Would you take MrBeast's deal?"].forEach((title, i) => (ytVideos[`m${i + 1}`] = { title, views: (i + 1) * 10_000, days: i * 3 + 1 }));

function route(method: string, url: URL): { status?: number; json: unknown } {
  const p = url.pathname;
  // YouTube Data API
  if (p === "/yt/channels") {
    const handle = url.searchParams.get("forHandle")?.toLowerCase();
    if (url.searchParams.get("id") === MINE) return { json: { items: [{ id: MINE, snippet: { title: "Beast Clips", customUrl: "@beastclips" }, statistics: { subscriberCount: "52000", viewCount: "9100000", videoCount: "140" }, contentDetails: { relatedPlaylists: { uploads: "UUmine" } } }] } };
    if (handle === "@mrbeast") return { json: { items: [{ id: BEAST, snippet: { title: "MrBeast", customUrl: "@mrbeast" }, statistics: { subscriberCount: "400000000" }, contentDetails: { relatedPlaylists: { uploads: "UUbeast" } } }] } };
    return { json: { items: [] } };
  }
  if (p === "/yt/playlistItems") return { json: { items: url.searchParams.get("playlistId") === "UUmine" ? Object.keys(ytVideos).map((id) => ({ contentDetails: { videoId: id } })) : [] } };
  if (p === "/yt/videos") {
    const ids = (url.searchParams.get("id") ?? "").split(",").filter((id) => ytVideos[id]);
    return { json: { items: ids.map((id) => ({ id, snippet: { title: ytVideos[id].title, channelId: MINE, channelTitle: "Beast Clips", publishedAt: isoAgo(ytVideos[id].days), liveBroadcastContent: "none" }, contentDetails: { duration: "PT41S" }, statistics: { viewCount: String(ytVideos[id].views) } })) } };
  }
  // TikTok: an account posting cooking, not MrBeast.
  if (p === "/tiktok/v2/user/info/" && tiktokDown) return { status: 500, json: { data: {}, error: { code: "internal_error", message: "Something went wrong. Please try again later." } } };
  if (p === "/tiktok/v2/user/info/") return { json: { data: { user: { open_id: "open1", display_name: "Cook Clips", follower_count: 3400, likes_count: 88000, video_count: 31 } }, error: { code: "ok" } } };
  if (p === "/tiktok/v2/video/list/" && method === "POST") {
    const titles = ["Easy garlic pasta", "5 minute ramen hack", "Crispy potatoes", "Pancake flip fail", "Lasagna for one", "Air fryer wings"];
    return { json: { data: { videos: titles.map((title, i) => ({ id: `73${i}`, title, create_time: Math.floor((now - (i + 2) * DAY) / 1000), view_count: 2000 + i * 100, share_url: `https://www.tiktok.com/@cookclips/video/73${i}` })), has_more: false }, error: { code: "ok" } } };
  }
  // Instagram (Instagram Login token): MrBeast reels, but nothing for 20 days, and no insights permission.
  if (p === "/ig/v24.0/me") return { json: { user_id: "1789", id: "1789", username: "beast_reels", followers_count: 1200, media_count: 48 } };
  if (p === "/ig/v24.0/me/media") return { json: { data: [0, 1, 2, 3, 4].map((i) => ({ id: `ig${i}`, caption: `MrBeast moment #${i + 1}\n#mrbeast #fyp`, timestamp: isoAgo(20 + i).replace(/\.\d+Z$/, "+0000"), permalink: `https://www.instagram.com/reel/ig${i}/`, media_type: "VIDEO", media_product_type: "REELS" })) } };
  if (/^\/ig\/v24\.0\/ig\d\/insights$/.test(p)) return { status: 400, json: { error: { message: "(#10) Application does not have permission for this action", code: 10 } } };
  return { status: 404, json: { error: { message: `no route ${method} ${p}` } } };
}

type RpcReply = { jsonrpc: "2.0"; id: number | string | null; result?: Record<string, unknown> & { content?: { type: string; text: string }[]; isError?: boolean }; error?: { code: number; message: string } };

const bridgeScript = fileURLToPath(new URL("../scripts/mcp.ts", import.meta.url));

/** Run the stdio bridge with these messages on stdin; its stdout lines, parsed. */
function bridge(url: string, msgs: object[], env: Record<string, string> = {}): Promise<RpcReply[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", bridgeScript], { env: { ...process.env, CF_MCP_URL: url, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (b: Buffer) => (out += b.toString()));
    child.on("error", reject);
    child.on("exit", () => resolve(out.split("\n").filter(Boolean).map((l) => JSON.parse(l) as RpcReply)));
    for (const m of msgs) child.stdin.write(`${JSON.stringify(m)}\n`);
    child.stdin.end();
  });
}

test("Clip Factory's own MCP server: accounts read from their platforms, the manager run through tools", async () => {
  let base = "";
  const fake = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", base);
    requests.push(url);
    const r = route(req.method ?? "GET", url);
    res.writeHead(r.status ?? 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(r.json));
  });
  await new Promise<void>((r) => fake.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cf-mcp-"));
  Object.assign(process.env, {
    CF_ROOT: root,
    CF_WORKSPACE: path.join(root, "workspace"),
    CF_YOUTUBE_API_URL: `${base}/yt`,
    YOUTUBE_API_KEY: "test-key",
    YOUTUBE_CLIENT_ID: "client-id",
    CF_TIKTOK_API_URL: `${base}/tiktok`,
    TIKTOK_CLIENT_KEY: "ck",
    TIKTOK_CLIENT_SECRET: "cs",
    CF_IG_API_URL: `${base}/ig`,
  });
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CF_MCP_TOKEN", "CF_ALLOWED_HOSTS"]) delete process.env[k];
  // The YouTube channel as the OAuth login leaves it.
  fs.mkdirSync(path.join(root, ".secrets"), { recursive: true });
  fs.writeFileSync(path.join(root, ".secrets", "youtube-token.json"), JSON.stringify({ access_token: "at", refresh_token: "rt", expiry: now + 3600_000, scope: "https://www.googleapis.com/auth/youtube.upload", channel: { id: MINE, title: "Beast Clips", handle: "@beastclips" } }));
  let mcpServer: http.Server | null = null;
  try {
    const { act, addTiktokAccount, snapshot } = await import("../src/server/biz/api.ts");
    const { createMcp, mcpHttp, PROTOCOL_VERSIONS } = await import("../src/server/mcp.ts");
    const { readSecret, removeSecret, writeSecret } = await import("../src/server/secrets.ts");
    const mcp = createMcp({ act, snapshot });
    let n = 0;
    const rpc = async (method: string, params?: object) => (await mcp.handle({ jsonrpc: "2.0", id: ++n, method, params })) as RpcReply;
    // Every tool answers in JSON text (or a sentence); errors come back flagged, for the model to read.
    const call = async (name: string, args: object = {}) => {
      const r = await rpc("tools/call", { name, arguments: args });
      if (r.error) throw new Error(`${r.error.code}: ${r.error.message}`);
      const text = r.result!.content![0].text;
      let json: any;
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
      return { isError: r.result!.isError === true, text, json };
    };

    // 1. The protocol: version negotiation, notifications, ping, the tool list.
    let r = await rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    assert.equal(r.result!.protocolVersion, "2025-03-26");
    assert.deepEqual(r.result!.serverInfo, { name: "clip-factory", title: "Clip Factory", version: "0.1.0" });
    assert.deepEqual(r.result!.capabilities, { tools: { listChanged: false } });
    assert.match(String(r.result!.instructions), /have no API/);
    r = await rpc("initialize", { protocolVersion: "2099-01-01" });
    assert.equal(r.result!.protocolVersion, PROTOCOL_VERSIONS[0], "an unknown version gets the newest");
    assert.equal(await mcp.handle({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
    assert.deepEqual((await rpc("ping")).result, {});
    assert.equal((await rpc("resources/list")).error!.code, -32601);
    assert.equal((await rpc("tools/call", { name: "hack_the_planet" })).error!.code, -32602);
    assert.deepEqual(await mcp.handle([{ jsonrpc: "2.0", id: "a", method: "ping" }, { jsonrpc: "2.0", method: "notifications/cancelled" }]), [{ jsonrpc: "2.0", id: "a", result: {} }]);
    const tools = (await rpc("tools/list")).result!.tools as { name: string; title: string; description: string; inputSchema: { type: string; required?: string[] }; annotations: { readOnlyHint?: boolean; title?: string } }[];
    assert.deepEqual(
      tools.map((t) => t.name),
      ["get_overview", "audit_accounts", "refresh_accounts", "list_campaigns", "read_campaign_brief", "update_campaign", "who_to_clip", "add_creator", "update_creator", "clip_now", "list_workspaces", "save_workspace", "research_style", "check_feeds", "scan_now", "set_autopilot", "list_posts", "approve_post", "update_post", "check_post", "cancel_post", "get_earnings", "tune_workspaces", "list_jobs", "list_shorts", "search_transcript", "make_short", "edit_short", "rerender_short", "delete_short", "fix_words", "get_activity_log"],
    );
    for (const t of tools) {
      assert.equal(t.inputSchema.type, "object", t.name);
      assert.ok(t.description.length > 40 && t.annotations.title, t.name);
    }
    assert.deepEqual(
      tools.filter((t) => t.annotations.readOnlyHint).map((t) => t.name),
      ["get_overview", "audit_accounts", "list_campaigns", "who_to_clip", "list_workspaces", "list_posts", "get_earnings", "list_jobs", "list_shorts", "search_transcript", "get_activity_log"],
    );

    // 2. The overview before anything: the plan starts at step 1; the connected YouTube channel is an account by itself.
    let o = await call("get_overview");
    assert.equal(o.json.plan[0].state, "None yet");
    assert.equal(o.json.plan.length, 7);
    assert.equal(o.json.counts.accounts, 1);

    // 3. A TikTok login (with the follower-count scopes) and an Instagram token, then every account read from its platform.
    writeSecret("tiktok-open1.json", { openId: "open1", access_token: "tt", refresh_token: "rt", expiresAt: now + DAY, refreshExpiresAt: now + 300 * DAY, scope: "user.info.basic,user.info.profile,user.info.stats,video.upload,video.list", username: "cookclips", mode: "draft" });
    addTiktokAccount("tiktok:open1", "@cookclips", "cookclips", undefined, "draft");
    await act({ action: "instagram.connect", token: "IGAAtesttokentesttokentest" });
    const ref = await call("refresh_accounts");
    assert.equal(ref.isError, false, ref.text);
    assert.equal(ref.json.refreshed, 3);
    assert.deepEqual(ref.json.failed, []);
    const acc = (id: string) => ref.json.accounts.find((a: { id: string }) => a.id === id);
    const yt = acc(`youtube:${MINE}`).profile;
    assert.deepEqual([yt.followers, yt.totalViews, yt.posts, yt.medianViews, yt.postsPerWeek], [52_000, 9_100_000, 140, 35_000, 1.5]);
    assert.equal(yt.about[0], "mrbeast");
    assert.ok(requests.some((u) => u.pathname === "/yt/channels" && u.searchParams.get("id") === MINE && u.searchParams.get("key") === "test-key"));
    const tt = acc("tiktok:open1").profile;
    assert.deepEqual([tt.followers, tt.totalLikes, tt.posts, tt.medianViews, tt.note], [3400, 88_000, 31, 2250, undefined]);
    const userInfo = requests.find((u) => u.pathname === "/tiktok/v2/user/info/")!;
    assert.equal(userInfo.searchParams.get("fields"), "open_id,display_name,follower_count,likes_count,video_count");
    const ig = acc("instagram:1789").profile;
    assert.deepEqual([ig.followers, ig.posts, ig.medianViews], [1200, 48, undefined]);
    assert.match(ig.note, /instagram_business_manage_insights/);
    assert.equal(Math.round((now - Date.parse(ig.lastPostAt)) / DAY), 20, "Instagram's +0000 timestamps read right");
    assert.equal(requests.filter((u) => u.pathname.endsWith("/insights")).length, 1, "after one refused insights call it stops asking");
    // A platform that fails: the account keeps its last numbers and says why; only this refresh's failures are reported.
    tiktokDown = true;
    const bad = await call("refresh_accounts", { account_ids: ["tiktok:open1"] });
    tiktokDown = false;
    const why = "TikTok: Something went wrong. Please try again later.";
    assert.deepEqual([bad.json.refreshed, bad.json.failed], [0, [`@cookclips: ${why}`]]);
    const kept = bad.json.accounts.find((a: { id: string }) => a.id === "tiktok:open1").profile;
    assert.deepEqual([kept.followers, kept.medianViews, kept.refreshError], [3400, 2250, why]);
    // Disconnected, it isn't read at all, and its old error isn't reported as this refresh's.
    const login = readSecret("tiktok-open1.json");
    removeSecret("tiktok-open1.json");
    const all = await call("refresh_accounts");
    writeSecret("tiktok-open1.json", login);
    assert.deepEqual([all.json.refreshed, all.json.failed], [2, []]);

    // 4. A campaign from its brief (no Claude key here: read by patterns), applied to, joined.
    const brief = `MrBeast Shorts Clipping
$1.50 per 1K views · Prize pool: $25,000 · $18.2k remaining
Platforms: TikTok, YouTube Shorts, Instagram Reels. Clips must be 15-60 seconds.
Clip from https://www.youtube.com/@MrBeast`;
    const imp = await call("read_campaign_brief", { text: brief, url: "https://app.vyro.com/c/mrbeast" });
    assert.equal(imp.isError, false, imp.text);
    assert.deepEqual(imp.json.tracked, ["MrBeast"]);
    const k = imp.json.campaign;
    assert.deepEqual([k.name, k.source, k.joined, k.ratePer1kUsd, k.budgetLeftUsd], ["MrBeast Shorts Clipping", "vyro", false, 1.5, 18_200]);
    assert.deepEqual([...k.yourPlatforms].sort(), ["Instagram Reels", "TikTok", "YouTube Shorts"]);
    assert.match((await call("update_campaign", { campaign_id: k.id })).text, /Say applied or joined/);
    assert.equal((await call("update_campaign", { campaign_id: "nope", joined: true })).isError, true);
    let u = await call("update_campaign", { campaign_id: k.id, applied: true, note: "Sent my channel's numbers" });
    assert.ok(u.json.campaign.appliedAt && !u.json.campaign.joined);
    u = await call("update_campaign", { campaign_id: k.id, joined: true });
    assert.equal(u.json.campaign.joined, true);
    let who = await call("who_to_clip");
    assert.deepEqual(
      who.json.tracked.map((c: { id: string; permission: string; autopilot: boolean }) => [c.id, c.permission, c.autopilot]),
      [["youtube:mrbeast", "campaign", true]],
    );

    // 5. A workspace for the niche, changed a field at a time.
    assert.match((await call("save_workspace", { niche: "x" })).text, /name is required/);
    const w = await call("save_workspace", { name: "MrBeast", niche: "MrBeast challenges", creator_ids: ["youtube:mrbeast"], account_ids: [`youtube:${MINE}`, "tiktok:open1"], campaign_ids: [k.id], style_query: "mrbeast shorts" });
    assert.deepEqual(
      w.json.accounts.map((a: { name: string }) => a.name),
      ["Beast Clips", "@cookclips"],
    );
    const w2 = await call("save_workspace", { workspace_id: w.json.id, min_score: 72 });
    assert.deepEqual([w2.json.minScore, w2.json.accounts.length, w2.json.creators.length, w2.json.campaigns.length, w2.json.styleQuery], [72, 2, 1, 1, "mrbeast shorts"], "fields left out stay");
    assert.equal((await call("list_workspaces")).json.workspaces[0].style, "not researched");

    // 6. The audit, with the accounts' own posts: TikTok posts cooking in the MrBeast workspace; Instagram posts MrBeast but sits outside it, and has gone quiet.
    const audit = await call("audit_accounts", { recent_posts: true });
    const lines = audit.json.audit.map((f: { level: string; text: string; fix?: string }) => `${f.level}: ${f.text} → ${f.fix ?? ""}`);
    assert.ok(lines.includes("warn: Only 0 of @cookclips's last 6 posts are about MrBeast challenges, the niche of its workspace MrBeast. → Post only MrBeast challenges clips on it, or move it to the workspace that matches what it posts."), lines.join("\n"));
    assert.ok(lines.includes("warn: @beast_reels isn't in a workspace, so it takes shorts of any creator. → Add it to MrBeast: 5 of its last 5 posts are about MrBeast challenges."), lines.join("\n"));
    assert.ok(lines.includes("warn: @beast_reels hasn't posted in 20 days. → Put it in a workspace so the autopilot posts to it, or disconnect it."), lines.join("\n"));
    assert.ok(!lines.some((l: string) => l.includes("Beast Clips")), "the on-niche, active channel is fine");
    const withPosts = audit.json.accounts.find((a: { id: string }) => a.id === `youtube:${MINE}`);
    assert.equal(withPosts.workspace, "MrBeast");
    assert.equal(withPosts.profile.recent.length, 6);
    assert.match(withPosts.profile.recent[0].url, /^https:\/\/www\.youtube\.com\/shorts\/m1$/);

    // 7. The rest of the workflow's tools.
    const cr = await call("update_creator", { creator_id: "youtube:mrbeast", vocabulary: ["Karl", "Chandler"] });
    assert.deepEqual(cr.json.vocabulary, ["Karl", "Chandler"]);
    const ap = await call("set_autopilot", { enabled: true, ask_before_posting: true, post_hours: [9, 22], youtube_privacy: "unlisted" });
    assert.deepEqual([ap.json.on, ap.json.askBeforePosting, ap.json.postHours, ap.json.youtubePrivacy], [true, true, [9, 22], "unlisted"]);
    await call("set_autopilot", { enabled: false });
    assert.deepEqual((await call("list_posts")).json.posts, []);
    assert.match((await call("update_post", { post_id: "nope", submitted: true })).text, /No such post/);
    assert.equal((await call("get_earnings")).json.total.views, 0);
    const picks = (await call("list_campaigns")).json.campaigns;
    assert.equal(picks[0].priority, "prioritize");
    o = await call("get_overview");
    assert.deepEqual(
      o.json.plan.map((s: { done: boolean }) => s.done),
      [true, false, true, false, false, false, false],
    );
    const log = (await call("get_activity_log")).json.log.join("\n");
    assert.match(log, /Read the brief for MrBeast Shorts Clipping/);
    assert.match(log, /Joined MrBeast Shorts Clipping/);

    // 8. HTTP: this computer needs no token; other sites and other hosts are refused; a set token is always required.
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      mcpHttp(new Request("http://127.0.0.1:3200/api/mcp", { method: "POST", headers: { host: "127.0.0.1:3200", "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }), mcp);
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    let res = await post(ping);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { jsonrpc: "2.0", id: 1, result: {} });
    res = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
    assert.deepEqual([res.status, await res.text()], [202, ""]);
    res = await post("{nope");
    assert.deepEqual([res.status, ((await res.json()) as RpcReply).error!.code], [400, -32700]);
    assert.equal((await post(ping, { "mcp-protocol-version": "1999-01-01" })).status, 400);
    assert.equal((await post(ping, { "mcp-protocol-version": "2025-06-18" })).status, 200);
    assert.equal((await post(ping, { origin: "https://evil.example" })).status, 403, "a web page can't drive it");
    assert.equal((await post(ping, { "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await post(ping, { host: "evil.example" })).status, 403, "DNS rebinding");
    process.env.CF_ALLOWED_HOSTS = "clips.example.com";
    res = await post(ping, { host: "clips.example.com" });
    assert.equal(res.status, 403);
    assert.match(((await res.json()) as { error: string }).error, /CF_MCP_TOKEN/);
    process.env.CF_MCP_TOKEN = "t0ken-for-the-tests-1234567890";
    assert.equal((await post(ping, { host: "clips.example.com" })).status, 401);
    assert.equal((await post(ping, { host: "clips.example.com", authorization: "Bearer wrong" })).status, 401);
    assert.equal((await post(ping, { host: "clips.example.com", authorization: "Bearer t0ken-for-the-tests-1234567890" })).status, 200);
    assert.equal((await post(ping)).status, 401, "once set, the token is needed here too");
    assert.equal((await post(ping, { authorization: "Bearer t0ken-for-the-tests-1234567890" })).status, 200);

    // 9. The stdio bridge (Claude Desktop): each line forwarded to /api/mcp, the token sent along, notifications answered with nothing.
    mcpServer = http.createServer(async (req, res2) => {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const headers = new Headers();
      for (const [key, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(key, v);
      const out = await mcpHttp(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body: new Uint8Array(Buffer.concat(chunks)) }), mcp);
      res2.writeHead(out.status, Object.fromEntries(out.headers));
      res2.end(Buffer.from(await out.arrayBuffer()));
    });
    await new Promise<void>((resolve) => mcpServer!.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(mcpServer.address() as AddressInfo).port}/api/mcp`;
    const msgs = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "desktop", version: "1" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_overview", arguments: {} } },
    ];
    const out = await bridge(url, msgs, { CF_MCP_TOKEN: process.env.CF_MCP_TOKEN! });
    assert.deepEqual(
      out.map((m) => m.id),
      [1, 2, 3],
    );
    assert.equal(out[0].result!.protocolVersion, "2025-06-18");
    // Over the bridge: the same tools as in-process.
    assert.deepEqual(
      (out[1].result!.tools as { name: string }[]).map((t) => t.name),
      tools.map((t) => t.name),
    );
    assert.equal(JSON.parse(out[2].result!.content![0].text).plan.length, 7);
    const noToken = await bridge(url, msgs.slice(0, 1), { CF_MCP_TOKEN: "" });
    assert.deepEqual([noToken[0].id, noToken[0].error!.code], [1, -32000]);
    assert.match(noToken[0].error!.message, /Missing or wrong MCP token/);
    const down = await bridge("http://127.0.0.1:9/api/mcp", msgs.slice(0, 3));
    assert.deepEqual(
      down.map((m) => [m.id, m.error?.code]),
      [
        [1, -32000],
        [2, -32000],
      ],
    );
    assert.match(down[0].error!.message, /Clip Factory isn't running at http:\/\/127\.0\.0\.1:9/);
  } finally {
    delete process.env.CF_MCP_TOKEN;
    delete process.env.CF_ALLOWED_HOSTS;
    fake.close();
    mcpServer?.close();
  }
});
