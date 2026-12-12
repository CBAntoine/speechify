import crypto from "node:crypto";
import { PLATFORM_NAME, postValue, type BizView, type PostRecord } from "../lib/biz.ts";
import { planSteps } from "../lib/plan.ts";
import { guard } from "./guard.ts";

// Clip Factory as an MCP server: your own "Creator OS". Claude (Claude Code,
// Claude Desktop or any MCP client) gets the clipping manager's tools and runs
// the workflow on your accounts. It talks to this app, and the app talks to
// YouTube, TikTok and Instagram with the logins you connected: no third-party
// service in between and no access code from anyone else.
//
// Transport: MCP Streamable HTTP at /api/mcp (POST JSON-RPC, a JSON reply per
// POST, no sessions). scripts/mcp.ts bridges stdio-only clients to it. From
// this computer no token is needed; from any other address CF_MCP_TOKEN must
// be set and sent as a Bearer token.

export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER = { name: "clip-factory", title: "Clip Factory", version: "0.1.0" };

const INSTRUCTIONS = `Clip Factory runs a short-form clipping business on the user's own YouTube, TikTok and Instagram accounts: it finds what to clip, cuts and captions shorts, posts them, tracks views and earnings, and tunes itself from the results.
Start with get_overview and walk the user through the 7-step plan (campaigns → accounts & workspaces → apply & join → style research → clip new uploads → post & submit → learn & tune) before changing things.
Campaign sites (Vyro, Whop Content Rewards and the like) have no API: the user applies, joins and submits post links on those sites. Record what they did with update_campaign and update_post; never claim something was submitted or applied for when it wasn't.
Only creators with permission are clipped: a joined campaign that pays for them, or their stated OK (add_creator / update_creator with a note of where they said it).
The user can steer the shorts: search_transcript finds a moment they remember, make_short cuts it, edit_short trims or retitles one, fix_words corrects a misheard name everywhere (and remembers it). Only the touched shorts render again.
Posting is real and public. approve_post publishes at once, and set_autopilot can make the app post on its own: confirm with the user before either.
All numbers come from the platforms' own APIs. When a number is missing, say so and say how to get it (the tool output usually says); don't estimate it.`;

export interface McpDeps {
  act: (body: Record<string, unknown>) => Promise<unknown>;
  snapshot: () => BizView;
}

type Args = Record<string, unknown>;

interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
  run: (a: Args, d: McpDeps) => Promise<unknown>;
}

/** Bad arguments from the client: reported as a tool error, so the model can fix the call. */
class ArgError extends Error {}

// ── Schemas and arguments ────────────────────────────────────────────

const schema = (properties: Record<string, unknown> = {}, required: string[] = []) => ({ type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false });
const str = (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra });
const bool = (description: string) => ({ type: "boolean", description });
const numb = (description: string, minimum: number, maximum: number) => ({ type: "number", description, minimum, maximum });
const ids = (description: string) => ({ type: "array", items: { type: "string" }, description });

function need(a: Args, k: string): string {
  const v = a[k];
  if (typeof v !== "string" || !v.trim()) throw new ArgError(`${k} is required.`);
  return v.trim();
}
const optStr = (a: Args, k: string) => (typeof a[k] === "string" ? (a[k] as string) : undefined);
const optBool = (a: Args, k: string) => (typeof a[k] === "boolean" ? (a[k] as boolean) : undefined);
const optNum = (a: Args, k: string) => (typeof a[k] === "number" && Number.isFinite(a[k]) ? (a[k] as number) : undefined);
const optIds = (a: Args, k: string) => (Array.isArray(a[k]) ? (a[k] as unknown[]).filter((x): x is string => typeof x === "string") : undefined);

const iso = (t?: number) => (t ? new Date(t).toISOString() : undefined);

// ── What the tools return ─────────────────────────────────────────────

function names(v: BizView) {
  const creator = (id: string) => v.creators.find((c) => c.id === id)?.name ?? id;
  const account = (id: string) => v.accounts.find((a) => a.id === id)?.name ?? id;
  const campaign = (id: string) => v.campaigns.find((k) => k.id === id)?.name ?? id;
  return { creator, account, campaign };
}

function accountsOut(v: BizView, recent: boolean) {
  const n = names(v);
  return v.accounts.map((a) => {
    const p = a.profile;
    return {
      id: a.id,
      platform: PLATFORM_NAME[a.platform],
      name: a.name,
      ready: v.accountsReady[a.id] ?? false,
      error: a.error,
      workspace: v.workspaces.find((w) => w.accountIds.includes(a.id))?.name ?? null,
      themeCreators: a.creatorIds.map(n.creator),
      postsPerDayLimit: a.dailyLimit,
      profile: p
        ? {
            readAt: iso(p.fetchedAt),
            followers: p.followers,
            totalViews: p.totalViews,
            totalLikes: p.likes,
            posts: p.posts,
            medianViews: p.medianViews,
            postsPerWeek: p.postsPerWeek,
            lastPostAt: iso(p.lastPostAt),
            about: p.terms,
            note: p.note,
            refreshError: p.error,
            recent: recent ? p.recent.map((r) => ({ title: r.title, views: r.views, at: iso(r.at), url: r.url })) : undefined,
          }
        : "not read yet",
    };
  });
}

function campaignsOut(v: BizView) {
  const n = names(v);
  return v.picks.map((p) => {
    const k = v.campaigns.find((c) => c.id === p.campaignId)!;
    return {
      id: k.id,
      name: k.name,
      source: k.source,
      url: k.url,
      niche: k.niche,
      priority: p.needsAccount ? "needs an account" : p.priority,
      score: p.score,
      reasons: p.reasons,
      status: k.status,
      joined: k.joined !== false,
      appliedAt: iso(k.appliedAt),
      ratePer1kUsd: k.ratePer1k,
      minViews: k.minViews,
      maxPerPostUsd: k.maxPerPost,
      budgetUsd: k.budget,
      budgetLeftUsd: k.budgetLeft,
      feePct: k.feePct,
      submitWithinMin: k.submitWithinMin,
      endsAt: k.endsAt,
      rules: k.rules,
      creators: k.creatorIds.map(n.creator),
      yourPlatforms: p.covered.map((x) => PLATFORM_NAME[x]),
      missingPlatforms: p.missing.map((x) => PLATFORM_NAME[x]),
      workspace: p.workspaceId ? v.workspaces.find((w) => w.id === p.workspaceId)?.name : undefined,
    };
  });
}

function workspacesOut(v: BizView) {
  const n = names(v);
  return {
    workspaces: v.workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      niche: w.niche,
      minScore: w.minScore,
      explore: w.explore,
      creators: w.creatorIds.map((id) => ({ id, name: n.creator(id) })),
      accounts: w.accountIds.map((id) => ({ id, name: n.account(id) })),
      campaigns: w.campaignIds.map((id) => ({ id, name: n.campaign(id) })),
      styleQuery: w.styleQuery,
      style: w.style
        ? { researchedAt: iso(w.style.researchedAt), query: w.style.query, clipsStudied: w.style.sample.length, hookPatterns: w.style.hookPatterns, titleFormulas: w.style.titleFormulas, lengthSec: w.style.lengthSec, pacing: w.style.pacing, captionStyle: w.style.captionStyle, coldOpen: w.style.coldOpen, notes: w.style.notes }
        : "not researched",
      tuning: w.tuning ? { lengthSec: w.tuning.lengthSec, coldOpen: w.tuning.coldOpen, captionStyle: w.tuning.captionStyle, tunedAt: iso(w.tuning.tunedAt), lastChanges: w.tuning.decisions.slice(-5).map((x) => ({ at: iso(x.t), knob: x.knob, value: x.value, why: x.why })) } : undefined,
    })),
    suggested: v.proposals.map((p) => ({ name: p.name, niche: p.niche, why: p.why, creatorIds: p.creatorIds, accountIds: p.accountIds, campaignIds: p.campaignIds })),
  };
}

function postOut(v: BizView, p: PostRecord) {
  const n = names(v);
  const k = p.campaignId ? v.campaigns.find((c) => c.id === p.campaignId) : undefined;
  const val = postValue(p.views, k, p);
  return {
    id: p.id,
    status: p.status,
    waitingForYourOk: p.status === "scheduled" && v.autopilot.approvePosts && !p.approved ? true : undefined,
    platform: PLATFORM_NAME[p.platform],
    account: n.account(p.accountId),
    title: p.title,
    at: p.at,
    postedAt: iso(p.postedAt),
    url: p.url,
    views: p.views,
    likes: p.likes,
    comments: p.comments,
    creator: p.creatorId ? n.creator(p.creatorId) : undefined,
    campaign: k?.name,
    earnedUsd: k ? val.usd : undefined,
    viewsToPayout: k && !val.eligible && val.toGo ? val.toGo : undefined,
    submittedAt: iso(p.submittedAt),
    paidUsd: p.paid,
    error: p.error,
    campaignCheck: checkOut(v.checks?.[p.id]),
    postAnyway: p.override || undefined,
  };
}

/** "Will it pass?" in a line or two: what would get it rejected, what to watch. */
function checkOut(c: BizView["checks"][string] | undefined) {
  if (!c) return undefined;
  const of = (level: "fail" | "warn") => c.problems.filter((x) => x.level === level).map((x) => x.text);
  const rejected = of("fail");
  const warnings = of("warn");
  return { passes: c.pass, ...(rejected.length ? { wouldBeRejectedFor: rejected } : {}), ...(warnings.length ? { warnings } : {}) };
}

// ── The tools ──────────────────────────────────────────────────────────

const READ = { readOnlyHint: true, openWorldHint: false };

const TOOLS: Tool[] = [
  {
    name: "get_overview",
    title: "Plan and status",
    description: "Where the clipping business stands: the 7-step plan with each step's state and next action, the autopilot, totals, and how many audit gaps and posts to submit there are. Call this first.",
    inputSchema: schema(),
    annotations: READ,
    run: async (_a, d) => {
      const v = d.snapshot();
      return {
        plan: planSteps(v),
        autopilot: { on: v.autopilot.enabled, running: v.status.running, askBeforePosting: v.autopilot.approvePosts, minScore: v.autopilot.minScore, maxJobsPerDay: v.autopilot.maxJobsPerDay, shortsPerVod: v.autopilot.shortsPerVod, postHours: v.autopilot.postHours, lastScanAt: iso(v.status.lastScanAt), nextScanAt: iso(v.status.nextScanAt), jobsToday: v.status.jobsToday, lastError: v.status.lastError },
        counts: { creators: v.creators.length, campaigns: v.campaigns.length, accounts: v.accounts.length, workspaces: v.workspaces.length, postsScheduled: v.posts.filter((p) => p.status === "scheduled").length, postsPosted: v.posts.filter((p) => p.status === "posted").length },
        earnings: { views: v.earnings.total.views, earnedUsd: v.earnings.total.usd, paidUsd: v.earnings.total.paid, toSubmit: v.earnings.submit.filter((x) => !x.missed).length },
        audit: { gaps: v.audit.filter((f) => f.level === "gap").length, warnings: v.audit.filter((f) => f.level === "warn").length },
        connected: { youtubeData: v.connections.youtubeData, twitch: v.setup.twitch, kick: v.setup.kick, claude: v.setup.claude, youtubeAnalytics: v.setup.youtubeAnalytics, tiktokApp: Boolean(v.setup.tiktokApp) },
      };
    },
  },
  {
    name: "audit_accounts",
    title: "Accounts and audit",
    description: "Every connected posting account with its own numbers read from its platform (followers, median views, posts per week, last post, what it posts about), plus the audit: broken logins, accounts outside a workspace or off their niche, quiet accounts, and platforms your campaigns pay for that you have no account on.",
    inputSchema: schema({ recent_posts: bool("Include each account's 12 newest posts (titles, views, links).") }),
    annotations: READ,
    run: async (a, d) => {
      const v = d.snapshot();
      return { accounts: accountsOut(v, optBool(a, "recent_posts") === true), audit: v.audit };
    },
  },
  {
    name: "refresh_accounts",
    title: "Re-read account numbers",
    description: "Re-read followers and recent posts from YouTube, TikTok and Instagram now (it also happens every 12 hours by itself). Costs a few API calls per account.",
    inputSchema: schema({ account_ids: ids("Only these accounts (ids from audit_accounts); all by default.") }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: async (a, d) => {
      const r = await d.act({ action: "accounts.refresh", ids: optIds(a, "account_ids") });
      return { ...(r as object), accounts: accountsOut(d.snapshot(), false) };
    },
  },
  {
    name: "list_campaigns",
    title: "Campaigns, ranked",
    description: "The campaigns on file ranked for the accounts you have (rate 40%, budget left 20%, platforms you can post 25%, niche workspace 15%), with pay terms, rules, creators, whether you've applied or joined, and which platforms you're missing.",
    inputSchema: schema(),
    annotations: READ,
    run: async (_a, d) => ({ campaigns: campaignsOut(d.snapshot()) }),
  },
  {
    name: "read_campaign_brief",
    title: "Read a campaign brief",
    description: "Save a campaign from its brief: the text of its page on Vyro, Whop Content Rewards or elsewhere, which the user copies (those sites have no API). Reads the pay rate, budget, caps and rules, and starts tracking the channels it says to clip. Saved as not joined: nothing is clipped for it until it's joined.",
    inputSchema: schema({ text: str("The campaign page's text, as pasted by the user (20–30,000 characters)."), url: str("The campaign page's address, if known.") }, ["text"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: async (a, d) => {
      const r = (await d.act({ action: "campaign.import", text: need(a, "text"), url: optStr(a, "url") })) as { id: string };
      return { ...r, campaign: campaignsOut(d.snapshot()).find((k) => k.id === r.id) };
    },
  },
  {
    name: "update_campaign",
    title: "Record applied / joined",
    description: "Record what the user did on the campaign's own site: applied (with the pitch or proof they sent), or joined once accepted. Joining lets the autopilot clip the campaign's creators; set joined false to undo.",
    inputSchema: schema({ campaign_id: str("From list_campaigns."), applied: bool("They applied on the campaign's site (false to undo)."), joined: bool("They were accepted (false: back to a candidate)."), note: str("What they sent with the application.") }, ["campaign_id"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, d) => {
      const id = need(a, "campaign_id");
      const applied = optBool(a, "applied");
      const joined = optBool(a, "joined");
      if (applied === undefined && joined === undefined) throw new ArgError("Say applied or joined.");
      if (applied !== undefined) await d.act({ action: "campaign.applied", id, reason: optStr(a, "note"), undo: !applied });
      if (joined !== undefined) await d.act({ action: "campaign.join", id, joined });
      return { campaign: campaignsOut(d.snapshot()).find((k) => k.id === id) };
    },
  },
  {
    name: "who_to_clip",
    title: "Who to clip",
    description: "Tracked creators ranked by what a short of theirs is likely worth to you (pay, demand, freshness, momentum, your track record), with their newest unclipped VOD and why any are blocked; plus creators found by discovery and the full tracked list with permissions.",
    inputSchema: schema({ limit: numb("How many ranked creators (default 15).", 1, 100) }),
    annotations: READ,
    run: async (a, d) => {
      const v = d.snapshot();
      const ws = (id: string) => v.workspaces.find((w) => w.creatorIds.includes(id))?.name;
      return {
        ranked: v.opportunities.slice(0, Math.round(optNum(a, "limit") ?? 15)).map((o) => ({ creatorId: o.creatorId, name: o.creatorName, platform: o.platform, url: o.url, score: o.score, permission: o.permission, campaign: o.campaign?.name, newestVod: o.vod ? { title: o.vod.title, url: o.vod.url, startedAt: o.vod.startedAt } : undefined, usdPerShort: o.usdPerShort, reasons: o.reasons, blocked: o.blocked })),
        discovered: v.suggestions.slice(0, 15).map((s) => ({ id: s.id, name: s.name, platform: s.platform, url: s.url, category: s.category, reasons: s.reasons })),
        tracked: v.creators.map((c) => ({ id: c.id, name: c.name, platform: c.platform, url: c.url, permission: c.permission, permissionNote: c.permissionNote, autopilot: c.autopilot, workspace: ws(c.id) })),
      };
    },
  },
  {
    name: "add_creator",
    title: "Track a creator",
    description: "Start tracking a creator from their channel link (twitch.tv/…, kick.com/…, youtube.com/@…). Only say they allow clips (permission 'allowed', with a note of where) when they really do; 'campaign' means a joined campaign pays for them.",
    inputSchema: schema({ link: str("Their channel link."), permission: str("Whether you may clip them.", { enum: ["campaign", "allowed", "unknown", "denied"] }), permission_note: str("Where the permission comes from (e.g. 'clips welcome, pinned in their Discord').") }, ["link"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: async (a, d) => d.act({ action: "creator.add", input: need(a, "link"), permission: optStr(a, "permission"), permissionNote: optStr(a, "permission_note") }),
  },
  {
    name: "update_creator",
    title: "Change a creator",
    description: "Change a tracked creator: permission (with a note), whether the autopilot clips them, the fast lane for viewer-made Twitch clips, or the names and slang captions must spell right.",
    inputSchema: schema({ creator_id: str("From who_to_clip."), permission: str("Whether you may clip them.", { enum: ["campaign", "allowed", "unknown", "denied"] }), permission_note: str("Where the permission comes from."), autopilot: bool("Let the autopilot clip their new VODs."), clip_lane: bool("Turn viewers' Twitch clips into shorts within the hour."), vocabulary: ids("Names and slang the captions must spell right.") }, ["creator_id"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, d) => {
      const patch = { permission: optStr(a, "permission"), permissionNote: optStr(a, "permission_note"), autopilot: optBool(a, "autopilot"), clipLane: optBool(a, "clip_lane"), vocabulary: optIds(a, "vocabulary") };
      await d.act({ action: "creator.update", id: need(a, "creator_id"), patch });
      const c = d.snapshot().creators.find((x) => x.id === a.creator_id);
      return c && { id: c.id, name: c.name, permission: c.permission, permissionNote: c.permissionNote, autopilot: c.autopilot, clipLane: c.clipLane, vocabulary: c.vocabulary };
    },
  },
  {
    name: "clip_now",
    title: "Clip a creator now",
    description: "Start cutting shorts from a creator's newest unclipped VOD right away (needs permission). The shorts are scheduled on their workspace's accounts when the job finishes.",
    inputSchema: schema({ creator_id: str("From who_to_clip.") }, ["creator_id"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: async (a, d) => d.act({ action: "creator.clip", id: need(a, "creator_id") }),
  },
  {
    name: "list_workspaces",
    title: "Workspaces",
    description: "Niche workspaces (creators, accounts and campaigns that belong together), each with its researched style guide and what the tuner has learned; plus suggested workspaces for campaigns no workspace covers.",
    inputSchema: schema(),
    annotations: READ,
    run: async (_a, d) => workspacesOut(d.snapshot()),
  },
  {
    name: "save_workspace",
    title: "Make or change a workspace",
    description: "Make a workspace for one niche, or change one (give workspace_id; fields left out stay as they are). A creator or account belongs to one workspace, so adding one here takes it out of any other.",
    inputSchema: schema(
      {
        workspace_id: str("To change an existing workspace."),
        name: str("e.g. 'MrBeast', 'Comedy podcasts'."),
        niche: str("What it posts, e.g. 'MrBeast challenges'."),
        creator_ids: ids("Creators it clips."),
        account_ids: ids("Accounts it posts to."),
        campaign_ids: ids("Campaigns it serves."),
        min_score: numb("Only post shorts scoring at least this (0–100, default 60).", 0, 100),
        style_query: str("What to search for when researching the niche's top clips."),
        explore: numb("Share of jobs that try a variant so the tuner keeps learning (0–0.5).", 0, 0.5),
      },
      [],
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async (a, d) => {
      const v = d.snapshot();
      const id = optStr(a, "workspace_id");
      const cur = id ? v.workspaces.find((w) => w.id === id) : undefined;
      if (id && !cur) throw new ArgError("No such workspace.");
      const name = optStr(a, "name") ?? cur?.name;
      if (!name) throw new ArgError("name is required for a new workspace.");
      const r = (await d.act({
        action: "workspace.save",
        workspace: {
          id,
          name,
          niche: optStr(a, "niche") ?? cur?.niche,
          creatorIds: optIds(a, "creator_ids") ?? cur?.creatorIds ?? [],
          accountIds: optIds(a, "account_ids") ?? cur?.accountIds ?? [],
          campaignIds: optIds(a, "campaign_ids") ?? cur?.campaignIds ?? [],
          minScore: optNum(a, "min_score") ?? cur?.minScore,
          styleQuery: optStr(a, "style_query") ?? cur?.styleQuery,
          explore: optNum(a, "explore") ?? cur?.explore,
        },
      })) as { id: string };
      return workspacesOut(d.snapshot()).workspaces.find((w) => w.id === r.id);
    },
  },
  {
    name: "research_style",
    title: "Research a niche's style",
    description: "Study the most-viewed recent Shorts in a workspace's niche and write its style guide: hooks, title formulas, length, pacing, caption style, cold open. New shorts for the workspace follow it. Uses about 100 units of the YouTube API's daily quota.",
    inputSchema: schema({ workspace_id: str("From list_workspaces.") }, ["workspace_id"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: async (a, d) => {
      const id = need(a, "workspace_id");
      const r = await d.act({ action: "workspace.research", id });
      return { ...(r as object), workspace: workspacesOut(d.snapshot()).workspaces.find((w) => w.id === id) };
    },
  },
  {
    name: "check_feeds",
    title: "Check for new uploads",
    description: "Read the tracked creators' upload feeds now and start clipping any new upload from creators the autopilot may clip (it does this every few minutes by itself when on).",
    inputSchema: schema(),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: async (_a, d) => d.act({ action: "feeds.check" }),
  },
  {
    name: "scan_now",
    title: "Scan for new VODs",
    description: "Start a scan for new VODs from clippable creators in the background; new ones are turned into shorts. See get_activity_log for what it found.",
    inputSchema: schema(),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: async (_a, d) => {
      await d.act({ action: "autopilot.scan" });
      return "Scanning in the background. Call get_activity_log in a minute or two for what it found.";
    },
  },
  {
    name: "set_autopilot",
    title: "Autopilot settings",
    description: "Turn the autopilot on or off and change how it works. With it on, the app clips and posts on its own; with ask_before_posting, each post waits for approve_post. Confirm with the user before turning it on.",
    inputSchema: schema({
      enabled: bool("On or off."),
      ask_before_posting: bool("Hold every post until it's approved."),
      min_score: numb("Only post shorts scoring at least this (0–100).", 0, 100),
      max_jobs_per_day: numb("VODs turned into shorts per day, at most.", 0, 100),
      shorts_per_vod: numb("Shorts cut from each VOD.", 1, 50),
      post_hours: { type: "array", items: { type: "number", minimum: 0, maximum: 24 }, minItems: 2, maxItems: 2, description: "Local hours to post between, e.g. [10, 23]." },
      spacing_min: numb("Minutes between posts on one account.", 10, 1440),
      youtube_privacy: str("YouTube privacy for autopilot posts.", { enum: ["public", "unlisted", "private"] }),
      feeds_every_min: numb("Read creators' upload feeds this often (0 = off).", 0, 1440),
      scan_every_min: numb("Scan for new VODs this often.", 5, 1440),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, d) => {
      const patch = { enabled: optBool(a, "enabled"), approvePosts: optBool(a, "ask_before_posting"), minScore: optNum(a, "min_score"), maxJobsPerDay: optNum(a, "max_jobs_per_day"), shortsPerVod: optNum(a, "shorts_per_vod"), postHours: Array.isArray(a.post_hours) ? a.post_hours : undefined, spacingMin: optNum(a, "spacing_min"), privacy: optStr(a, "youtube_privacy"), rssEveryMin: optNum(a, "feeds_every_min"), scanEveryMin: optNum(a, "scan_every_min") };
      await d.act({ action: "autopilot.update", patch });
      const ap = d.snapshot().autopilot;
      return { on: ap.enabled, askBeforePosting: ap.approvePosts, minScore: ap.minScore, maxJobsPerDay: ap.maxJobsPerDay, shortsPerVod: ap.shortsPerVod, postHours: ap.postHours, spacingMin: ap.spacingMin, youtubePrivacy: ap.privacy, feedsEveryMin: ap.rssEveryMin, scanEveryMin: ap.scanEveryMin };
    },
  },
  {
    name: "list_posts",
    title: "Posts",
    description: "Scheduled, uploading, posted and failed posts, newest first: account, time, link, views, what each earned under its campaign, whether it's submitted, and any waiting for approval.",
    inputSchema: schema({ status: str("Only this status.", { enum: ["scheduled", "uploading", "posted", "failed"] }), limit: numb("How many (default 30).", 1, 200) }),
    annotations: READ,
    run: async (a, d) => {
      const v = d.snapshot();
      const status = optStr(a, "status");
      return { posts: v.posts.filter((p) => !status || p.status === status).slice(0, Math.round(optNum(a, "limit") ?? 30)).map((p) => postOut(v, p)) };
    },
  },
  {
    name: "approve_post",
    title: "Post now",
    description: "Publish a scheduled post right away (in ask-before-posting mode this is the approval). It goes out publicly on the account's platform; confirm with the user first.",
    inputSchema: schema({ post_id: str("From list_posts.") }, ["post_id"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    run: async (a, d) => {
      const id = need(a, "post_id");
      await d.act({ action: "post.approve", id });
      const v = d.snapshot();
      const p = v.posts.find((x) => x.id === id);
      return p ? postOut(v, p) : { ok: true };
    },
  },
  {
    name: "update_post",
    title: "Record submitted / paid, or fix a post",
    description: "Record that a post's link was submitted on the campaign's site, or what the campaign paid; retry a failed post; or change a scheduled post's caption or time.",
    inputSchema: schema({ post_id: str("From list_posts."), submitted: bool("The user submitted its link to the campaign (false to undo)."), paid_usd: numb("What the campaign paid for it.", 0, 10_000_000), retry: bool("Try a failed post again."), caption: str("New caption (scheduled posts)."), at: str("New time, ISO 8601 (scheduled posts).") }, ["post_id"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, d) => {
      const id = need(a, "post_id");
      await d.act({ action: "post.update", id, patch: { submitted: optBool(a, "submitted"), paid: optNum(a, "paid_usd"), retry: optBool(a, "retry"), caption: optStr(a, "caption"), at: optStr(a, "at") } });
      const v = d.snapshot();
      const p = v.posts.find((x) => x.id === id);
      if (!p) throw new ArgError("No such post.");
      return postOut(v, p);
    },
  },
  {
    name: "check_post",
    title: "Will it pass?",
    description: "Check a post against its campaign's rules the way the campaign's reviewer would: campaign open and paying, platform paid, length, required caption text, tags and hashtags, on-screen disclosure and watermark, the creator, duplicates, the account and the file. Campaign posts that would be rejected are held back automatically; post_anyway overrides that.",
    inputSchema: schema({ post_id: str("From list_posts."), post_anyway: bool("Post it even though it would be rejected (confirm with the user first); false undoes that.") }, ["post_id"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, d) => {
      const id = need(a, "post_id");
      const anyway = optBool(a, "post_anyway");
      if (anyway !== undefined) await d.act({ action: "post.update", id, patch: { override: anyway } });
      return d.act({ action: "post.check", id });
    },
  },
  {
    name: "cancel_post",
    title: "Cancel a post",
    description: "Delete a scheduled or failed post from the queue (posted ones stay).",
    inputSchema: schema({ post_id: str("From list_posts.") }, ["post_id"]),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: async (a, d) => d.act({ action: "post.remove", id: need(a, "post_id") }),
  },
  {
    name: "get_earnings",
    title: "Earnings",
    description: "Views and money per campaign, creator and platform under each campaign's terms; the posts to submit now (soonest deadline first, with their campaign pages); and the last 14 days.",
    inputSchema: schema(),
    annotations: READ,
    run: async (_a, d) => {
      const e = d.snapshot().earnings;
      return {
        total: e.total,
        byCampaign: e.byCampaign,
        byCreator: e.byCreator,
        byPlatform: e.byPlatform,
        toSubmit: e.submit.map((x) => ({ postId: x.post.id, title: x.post.title, url: x.post.url, campaign: x.campaign.name, campaignPage: x.campaign.url, usd: x.usd, deadline: iso(x.deadline), missed: x.missed })),
        last14Days: e.daily,
      };
    },
  },
  {
    name: "tune_workspaces",
    title: "Tune from results",
    description: "Let each workspace's tuner look at the latest views and retention now and switch length, caption style or cold open where something else does better (it also runs after every stats refresh).",
    inputSchema: schema(),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async (_a, d) => d.act({ action: "workspace.tune" }),
  },
  {
    name: "list_jobs",
    title: "Jobs",
    description: "Recent jobs (one per VOD cut into shorts), newest first, with how many shorts each has. Use a job_id with list_shorts, search_transcript and make_short.",
    inputSchema: schema({ limit: numb("How many (default 20).", 1, 100) }),
    annotations: READ,
    run: async (a, d) => d.act({ action: "jobs.list", limit: optNum(a, "limit") }),
  },
  {
    name: "list_shorts",
    title: "A job's shorts",
    description: "A job's shorts: id, title, hook, where it starts and ends in the VOD (seconds), viral score, render status, and whether you picked it (origin 'you') or someone in the stream said 'clip that' (origin 'call').",
    inputSchema: schema({ job_id: str("From list_jobs.") }, ["job_id"]),
    annotations: READ,
    run: async (a, d) => d.act({ action: "job.shorts", jobId: need(a, "job_id") }),
  },
  {
    name: "search_transcript",
    title: "Find a moment",
    description: "Search what was said in a job's VOD (names, phrases, a joke you remember). Each hit has its time in seconds, the words around it, how hot the moment was (0–1, from chat and loudness), and the short that already covers it, if any. Close spellings count, marked loose.",
    inputSchema: schema({ job_id: str("From list_jobs."), query: str("Words that were said."), limit: numb("Most hits (default 20).", 1, 100) }, ["job_id", "query"]),
    annotations: READ,
    run: async (a, d) => d.act({ action: "short.search", jobId: need(a, "job_id"), query: need(a, "query"), limit: optNum(a, "limit") }),
  },
  {
    name: "make_short",
    title: "Make a short from any moment",
    description: "Cut a short from any part of a finished job's VOD, in the job's look: give start_sec and end_sec (3–180 s), or ranges as text ('12:30-13:05 the clutch; 1:02:00+40'). The edges move a second or two to whole sentences unless snap is false. Only the new shorts are rendered; the VOD isn't processed again.",
    inputSchema: schema({ job_id: str("From list_jobs."), start_sec: numb("Start, seconds into the VOD.", 0, 1e6), end_sec: numb("End, seconds into the VOD.", 0, 1e6), ranges: str("Instead of start/end: one or more ranges as text."), title: str("Title (else one is written from what's said)."), hook: str("On-screen hook, a few words."), snap: bool("Move the edges to whole sentences (default true).") }, ["job_id"]),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    run: async (a, d) => {
      const jobId = need(a, "job_id");
      const ranges = optStr(a, "ranges");
      if (ranges) return d.act({ action: "short.add", jobId, text: ranges });
      const start = optNum(a, "start_sec");
      const end = optNum(a, "end_sec");
      if (start === undefined || end === undefined) throw new ArgError("Give start_sec and end_sec, or ranges.");
      return d.act({ action: "short.add", jobId, start, end, title: optStr(a, "title"), hook: optStr(a, "hook"), snap: optBool(a, "snap") });
    },
  },
  {
    name: "edit_short",
    title: "Trim or retitle a short",
    description: "Change a short: new start/end (trim or extend), title, on-screen hook, title-bar headline, description or hashtags. Changes that show in the video render that short again; its posts that haven't gone out get the new text.",
    inputSchema: schema(
      {
        job_id: str("From list_jobs."),
        short_id: str("From list_shorts."),
        start_sec: numb("New start, seconds into the VOD.", 0, 1e6),
        end_sec: numb("New end, seconds into the VOD.", 0, 1e6),
        snap: bool("Move the new edges to whole sentences (default false: exactly what you give)."),
        title: str("New title."),
        hook: str("New on-screen hook."),
        headline: str("New title-bar headline (empty to use the title)."),
        description: str("New description."),
        hashtags: ids("New hashtags, without #."),
      },
      ["job_id", "short_id"],
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, d) =>
      d.act({
        action: "short.edit",
        jobId: need(a, "job_id"),
        shortId: need(a, "short_id"),
        patch: { start: optNum(a, "start_sec"), end: optNum(a, "end_sec"), snap: optBool(a, "snap"), title: optStr(a, "title"), hook: optStr(a, "hook"), headline: optStr(a, "headline"), description: optStr(a, "description"), hashtags: optIds(a, "hashtags") },
      }),
  },
  {
    name: "rerender_short",
    title: "Render shorts again",
    description: "Render shorts again as they are (after a failed render).",
    inputSchema: schema({ job_id: str("From list_jobs."), short_ids: ids("From list_shorts.") }, ["job_id", "short_ids"]),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, d) => d.act({ action: "short.render", jobId: need(a, "job_id"), shortIds: optIds(a, "short_ids") }),
  },
  {
    name: "delete_short",
    title: "Delete a short",
    description: "Delete a short and its files; its posts that haven't gone out are dropped (posted ones stay up). Confirm with the user first.",
    inputSchema: schema({ job_id: str("From list_jobs."), short_id: str("From list_shorts.") }, ["job_id", "short_id"]),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    run: async (a, d) => d.act({ action: "short.delete", jobId: need(a, "job_id"), shortId: need(a, "short_id") }),
  },
  {
    name: "fix_words",
    title: "Fix misheard words",
    description: "Fix a word or name the transcript got wrong (e.g. 'kai sennat' → 'Kai Cenat') everywhere in a job: captions, titles, hooks and descriptions. Shorts that show it render again. With remember (default true), every later VOD is fixed the same way and the creator's vocabulary learns the spelling.",
    inputSchema: schema(
      {
        job_id: str("From list_jobs."),
        fixes: { type: "array", items: { type: "object", properties: { from: str("As it was heard."), to: str("As it should read (empty to cut the words).") }, required: ["from", "to"], additionalProperties: false }, description: "What to fix." },
        remember: bool("Fix it in every later transcript too (default true)."),
      },
      ["job_id", "fixes"],
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async (a, d) => d.act({ action: "words.fix", jobId: need(a, "job_id"), fixes: Array.isArray(a.fixes) ? a.fixes : [], remember: optBool(a, "remember") }),
  },
  {
    name: "get_activity_log",
    title: "Activity log",
    description: "What the app did lately (scans, jobs, posts, failures), newest last.",
    inputSchema: schema({ limit: numb("How many lines (default 40).", 1, 60) }),
    annotations: READ,
    run: async (a, d) => {
      const s = d.snapshot().status;
      return { lastError: s.lastError, log: s.log.slice(-Math.round(optNum(a, "limit") ?? 40)).map((l) => `${new Date(l.t).toISOString()} ${l.level === "warn" ? "⚠ " : ""}${l.msg}`) };
    },
  },
];

// ── JSON-RPC ───────────────────────────────────────────────────────────

type Id = string | number | null;
const result = (id: Id, r: unknown) => ({ jsonrpc: "2.0", id, result: r });
const failure = (id: Id, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

export function createMcp(deps: McpDeps) {
  async function one(msg: unknown): Promise<object | null> {
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) return failure(null, -32600, "Invalid request");
    const m = msg as { id?: Id; method?: unknown; params?: unknown };
    // A reply to something we never ask, or a notification (initialized, cancelled): nothing to send back.
    if (typeof m.method !== "string") return "id" in m ? null : failure(null, -32600, "Invalid request");
    if (m.id === undefined) return null;
    const id = m.id;
    const params = (m.params && typeof m.params === "object" ? m.params : {}) as Record<string, unknown>;
    switch (m.method) {
      case "initialize": {
        const want = String(params.protocolVersion ?? "");
        return result(id, { protocolVersion: PROTOCOL_VERSIONS.includes(want) ? want : PROTOCOL_VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS });
      }
      case "ping":
        return result(id, {});
      case "tools/list":
        return result(id, { tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations: { title, ...annotations } })) });
      case "tools/call": {
        const tool = TOOLS.find((t) => t.name === params.name);
        if (!tool) return failure(id, -32602, `Unknown tool: ${String(params.name)}`);
        const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments) ? (params.arguments as Args) : {};
        try {
          const out = await tool.run(args, deps);
          return result(id, { content: [{ type: "text", text: typeof out === "string" ? out : JSON.stringify(out ?? { ok: true }) }] });
        } catch (err) {
          // The app's own messages say what's wrong and what to do; the model reads them and can fix the call.
          return result(id, { content: [{ type: "text", text: (err as Error).message || "That didn't work." }], isError: true });
        }
      }
      default:
        return failure(id, -32601, `Method not found: ${m.method}`);
    }
  }

  return {
    tools: TOOLS.map((t) => t.name),
    /** One JSON-RPC message or a batch; null when nothing needs a reply. */
    async handle(body: unknown): Promise<object | object[] | null> {
      if (!Array.isArray(body)) return one(body);
      if (!body.length) return failure(null, -32600, "Invalid request");
      const out = (await Promise.all(body.map(one))).filter((x): x is object => x !== null);
      return out.length ? out : null;
    },
  };
}

// ── HTTP ──────────────────────────────────────────────────────────────

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const MAX_BODY = 1_000_000;

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * POST /api/mcp. The same checks as the dashboard's own calls (this host,
 * no cross-site browser requests), and from anywhere but this computer, or
 * whenever CF_MCP_TOKEN is set, the token as a Bearer.
 */
export async function mcpHttp(req: Request, server: ReturnType<typeof createMcp>): Promise<Response> {
  const blocked = guard(req, "write");
  if (blocked) return blocked;
  const token = process.env.CF_MCP_TOKEN?.trim();
  const host = (req.headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  if (token || !LOOPBACK.has(host)) {
    if (!token) return Response.json({ error: "To use the MCP server from another address, set CF_MCP_TOKEN (a long random string) and send it as a Bearer token." }, { status: 403 });
    if (!sameSecret(req.headers.get("authorization") ?? "", `Bearer ${token}`)) return Response.json({ error: "Missing or wrong MCP token." }, { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="clip-factory"' } });
  }
  const version = req.headers.get("mcp-protocol-version");
  if (version && !PROTOCOL_VERSIONS.includes(version)) return Response.json(failure(null, -32600, `Unsupported MCP protocol version ${version}; this server speaks ${PROTOCOL_VERSIONS.join(", ")}.`), { status: 400 });
  const text = await req.text();
  if (text.length > MAX_BODY) return Response.json(failure(null, -32600, "Request too large."), { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json(failure(null, -32700, "Parse error"), { status: 400 });
  }
  const out = await server.handle(body);
  return out === null ? new Response(null, { status: 202 }) : Response.json(out);
}
