import { campaignOpen, earnings, lessons, PLATFORMS, scoreCreator, type Account, type BizView, type Campaign, type CampaignRules, type CampaignSource, type Creator, type Permission, type Platform } from "../../lib/biz.ts";
import { auditAccounts, DEFAULT_MIN_SCORE, rankCampaigns, suggestWorkspaces, type Workspace } from "../../lib/manager.ts";
import { claudeEnabled } from "../pipeline/claude.ts";
import type { Short } from "../../lib/types.ts";
import { deleteShortAndPosts, editShortAndPosts, fixWordsAndPosts } from "../edits.ts";
import { getJob, listJobs } from "../jobs.ts";
import { addMoments, addShort, EditError, renderAgain, searchJob } from "../shorts.ts";
import { forgetFix, learnedFixes } from "../words.ts";
import { parseOptions } from "../options.ts";
import { ytAnalyticsReady } from "./analytics.ts";
import { autopilotRunning, campaignFor, checkFeeds, checkFor, nextScanAt, postNow, refreshStats, runningElsewhere, scan, schedulePosts, startVodJob, syncAccounts, tuneWorkspaces } from "./autopilot.ts";
import { readBrief } from "./brief.ts";
import { connectInstagram, forgetInstagram } from "./instagram.ts";
import { kickLivestreams, kickReady, saveKickCreds } from "./kick.ts";
import { refreshProfiles } from "./profiles.ts";
import { publisherReady } from "./publishers.ts";
import { researchStyle } from "./research.ts";
import { discover, lookupCreator, parseCreator, recentVods, scoutTracked } from "./scout.ts";
import { biz, bizLog, mutate, newId } from "./store.ts";
import { forgetTiktok, saveTiktokApp, tiktokApp } from "./tiktok.ts";
import { saveTwitchCreds, twitchCreds, twitchUsers } from "./twitch.ts";
import { saveYtApiKey, ytApiKey, ytDataReady, ytTrending } from "./ytdata.ts";

// What the dashboard reads, and every change it can make.

export class BizError extends Error {}

export type Snapshot = BizView;

export function snapshot(): Snapshot {
  syncAccounts();
  // Twitch's developer terms: keep its data at most 24 hours.
  if (biz().suggestionsAt && Date.now() - biz().suggestionsAt! > 24 * 3600_000)
    mutate((dd) => {
      dd.suggestions = [];
      dd.suggestionsAt = undefined;
    });
  const d = biz();
  const today = new Date().toDateString();
  // Without a scout run yet, rank from what's stored (no VOD info).
  const opportunities = d.opportunities.length ? d.opportunities : d.creators.map((c) => scoreCreator(c, { campaigns: d.campaigns, posts: d.posts })).sort((a, b) => b.score - a.score);
  const app = tiktokApp();
  const accountsReady = Object.fromEntries(d.accounts.map((a) => [a.id, publisherReady(a)]));
  const picks = rankCampaigns(d.campaigns, d.accounts, accountsReady, d.workspaces);
  return {
    creators: d.creators,
    campaigns: d.campaigns,
    accounts: d.accounts,
    workspaces: d.workspaces,
    posts: [...d.posts].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 600),
    autopilot: d.autopilot,
    status: {
      running: autopilotRunning() || runningElsewhere(),
      lastScanAt: d.status.lastScanAt,
      nextScanAt: nextScanAt(),
      lastRssAt: d.status.lastRssAt,
      lastStatsAt: d.status.lastStatsAt,
      lastError: d.status.lastError,
      jobsToday: Object.values(d.jobs).filter((j) => new Date(j.startedAt).toDateString() === today).length,
      log: d.status.log.slice(-60),
    },
    connections: { twitch: Boolean(twitchCreds()), kick: kickReady(), youtubeData: ytDataReady(), tiktok: { configured: Boolean(app) }, instagram: { configured: true } },
    suggestions: d.suggestions,
    suggestionsAt: d.suggestionsAt,
    opportunities,
    opportunitiesAt: d.opportunitiesAt,
    earnings: earnings(d.posts, d.campaigns, d.creators),
    lessons: lessons(d.posts),
    accountsReady,
    picks,
    audit: auditAccounts(d.accounts, accountsReady, d.workspaces, picks, d.creators),
    proposals: suggestWorkspaces(d.campaigns, d.creators, d.accounts, d.workspaces),
    setup: { twitch: Boolean(twitchCreds()), kick: kickReady(), youtubeKey: Boolean(ytApiKey()), claude: claudeEnabled(), youtubeAnalytics: ytAnalyticsReady(), tiktokApp: app ? { clientKey: app.clientKey, redirectUri: app.redirectUri } : undefined },
    checks: Object.fromEntries(d.posts.filter((p) => p.campaignId && (p.status === "scheduled" || p.status === "failed")).map((p) => [p.id, checkFor(p)])),
  };
}

// ── Validation ───────────────────────────────────────────────────────

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined);
const list = (v: unknown, max = 30, len = 60) =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim().slice(0, len))
        .filter(Boolean)
        .slice(0, max)
    : typeof v === "string"
      ? v
          .split(/[,\n]/)
          .map((x) => x.trim().slice(0, len))
          .filter(Boolean)
          .slice(0, max)
      : undefined;
const PERMS: Permission[] = ["campaign", "allowed", "unknown", "denied"];
const SOURCES: CampaignSource[] = ["vyro", "contentrewards", "whop", "other"];

/** An http(s) feed link, or nothing (clears it). */
function feedUrl(v: unknown): string | undefined {
  const u = str(v, 500);
  if (!u) return undefined;
  if (!/^https?:\/\/[^\s]+$/i.test(u)) throw new BizError("The feed link should be a full https:// address.");
  return u;
}

/** A joined campaign for a creator is their permission to be clipped. */
function grantPermission(k: Campaign) {
  if (!campaignOpen(k)) return;
  mutate((dd) => {
    for (const c of dd.creators)
      if (k.creatorIds.includes(c.id) && c.permission === "unknown") {
        c.permission = "campaign";
        c.permissionNote = `Campaign: ${k.name}`;
        c.autopilot = true;
      }
  });
}

function cleanRules(r: Record<string, unknown> | undefined): CampaignRules {
  const o = r ?? {};
  const platforms = (list(o.platforms, 3) ?? []).filter((p): p is Platform => (PLATFORMS as string[]).includes(p));
  const minSec = num(o.minSec, 5, 170);
  const maxSec = num(o.maxSec, 8, 180);
  return {
    requiredText: str(o.requiredText, 300) || undefined,
    hashtags: list(o.hashtags, 15, 40)?.map((h) => h.replace(/^#/, "")),
    mentions: list(o.mentions, 10, 40)?.map((m) => (m.startsWith("@") ? m : `@${m}`)),
    minSec,
    maxSec: maxSec && minSec && maxSec < minSec + 3 ? minSec + 3 : maxSec,
    platforms: platforms.length ? platforms : undefined,
    watermark: str(o.watermark, 40) || undefined,
    disclosure: str(o.disclosure, 30) || undefined,
    notes: str(o.notes, 500) || undefined,
  };
}

// ── Actions ──────────────────────────────────────────────────────────

type Body = Record<string, unknown> & { action?: string };

export async function act(body: Body): Promise<unknown> {
  const d = biz();
  switch (body.action) {
    case "creator.add": {
      const input = str(body.input, 300) ?? "";
      const parsed = parseCreator(input);
      if (!parsed) throw new BizError('Paste a channel link: twitch.tv/name, kick.com/name or youtube.com/@name.');
      const c = await lookupCreator(parsed.platform, parsed.handle).catch((err) => {
        throw new BizError((err as Error).message);
      });
      if (d.creators.some((x) => x.id === c.id)) throw new BizError(`${c.name} is already on your list.`);
      const perm = PERMS.includes(body.permission as Permission) ? (body.permission as Permission) : "unknown";
      mutate((dd) => dd.creators.push({ ...c, permission: perm, permissionNote: str(body.permissionNote, 200), autopilot: perm === "campaign" || perm === "allowed" }));
      bizLog(`Tracking ${c.name} (${c.platform})`);
      void scoutTracked({ only: [c.id] }).catch(() => {});
      return { id: c.id };
    }
    case "creator.update": {
      const id = str(body.id);
      const p = (body.patch ?? {}) as Record<string, unknown>;
      const c = d.creators.find((x) => x.id === id);
      if (!c) throw new BizError("No such creator.");
      mutate(() => {
        if (PERMS.includes(p.permission as Permission)) c.permission = p.permission as Permission;
        if (p.permissionNote !== undefined) c.permissionNote = str(p.permissionNote, 200);
        if (typeof p.autopilot === "boolean") c.autopilot = p.autopilot;
        if (typeof p.clipLane === "boolean") c.clipLane = p.clipLane;
        if (p.vocabulary !== undefined) c.vocabulary = list(p.vocabulary, 40, 40);
        if (p.tags !== undefined) c.tags = list(p.tags, 10, 30);
        if (p.rssUrl !== undefined) c.rssUrl = feedUrl(p.rssUrl);
        if (c.permission === "denied") c.autopilot = false;
      });
      return { ok: true };
    }
    case "creator.remove": {
      const id = str(body.id);
      mutate((dd) => {
        dd.creators = dd.creators.filter((x) => x.id !== id);
        dd.opportunities = dd.opportunities.filter((x) => x.creatorId !== id);
        for (const k of dd.campaigns) k.creatorIds = k.creatorIds.filter((x) => x !== id);
        for (const a of dd.accounts) a.creatorIds = a.creatorIds.filter((x) => x !== id);
        for (const w of dd.workspaces) w.creatorIds = w.creatorIds.filter((x) => x !== id);
      });
      return { ok: true };
    }
    case "creator.track": {
      // From a discovery suggestion.
      const s = d.suggestions.find((x) => x.id === str(body.id));
      if (!s) throw new BizError("That suggestion is gone; refresh discovery.");
      if (d.creators.some((x) => x.id === s.id)) throw new BizError(`${s.name} is already on your list.`);
      const c = await lookupCreator(s.platform, s.handle).catch(() => null);
      const campaign = s.campaignId ? d.campaigns.find((k) => k.id === s.campaignId) : undefined;
      const creator: Creator = { ...(c ?? { id: s.id, platform: s.platform, handle: s.handle, name: s.name, url: s.url, avatar: s.avatar, addedAt: Date.now(), permission: "unknown", autopilot: false }), stats: s.stats, permission: campaign ? "campaign" : "unknown", autopilot: Boolean(campaign), language: s.language, tags: s.category ? [s.category] : undefined };
      mutate((dd) => {
        dd.creators.push(creator);
        dd.suggestions = dd.suggestions.filter((x) => x.id !== s.id);
      });
      return { id: creator.id };
    }
    case "creator.clip": {
      // Start a job on the creator's newest unclipped VOD now.
      const c = d.creators.find((x) => x.id === str(body.id));
      if (!c) throw new BizError("No such creator.");
      if (c.permission === "denied") throw new BizError(`${c.name} doesn't want clips.`);
      const vods = await recentVods(c).catch((err) => {
        throw new BizError((err as Error).message);
      });
      const seen = new Set(c.seenVods ?? []);
      const vod = vods.find((v) => !seen.has(v.id) && !v.live) ?? vods.find((v) => !v.live);
      if (!vod) throw new BizError(c.platform === "kick" ? "Kick doesn't list VODs to apps: paste the VOD link into New VOD." : `No finished VOD from ${c.name} found.`);
      const job = startVodJob(c, vod);
      return { jobId: job.id };
    }
    case "campaign.save": {
      const raw = (body.campaign ?? {}) as Record<string, unknown>;
      const rate = num(raw.ratePer1k, 0, 1000);
      const name = str(raw.name, 100);
      if (!name) throw new BizError("Give the campaign a name.");
      if (rate === undefined) throw new BizError("Enter what it pays per 1,000 views.");
      const url = str(raw.url, 500);
      if (url && !/^https?:\/\//i.test(url)) throw new BizError("The campaign link should start with https://");
      const creatorIds = (list(raw.creatorIds, 20, 120) ?? []).filter((id) => d.creators.some((c) => c.id === id));
      const fields: Omit<Campaign, "id" | "addedAt"> = {
        name,
        url,
        creatorIds,
        ratePer1k: rate,
        minViews: num(raw.minViews, 0, 1e9),
        maxPerPost: num(raw.maxPerPost, 0, 1e7),
        budget: num(raw.budget, 0, 1e9),
        budgetLeft: num(raw.budgetLeft, 0, 1e9),
        endsAt: str(raw.endsAt, 40),
        status: raw.status === "paused" || raw.status === "ended" ? raw.status : "active",
        rules: cleanRules(raw.rules as Record<string, unknown>),
        submitWithinMin: num(raw.submitWithinMin, 1, 7 * 24 * 60),
        feePct: num(raw.feePct, 0, 50),
        source: SOURCES.includes(raw.source as CampaignSource) ? (raw.source as CampaignSource) : undefined,
        niche: str(raw.niche, 60) || undefined,
        sourceLinks: list(raw.sourceLinks, 20, 300)?.filter((u) => /^https?:\/\//.test(u)),
      };
      const id = str(raw.id);
      const existing = id ? d.campaigns.find((k) => k.id === id) : undefined;
      if (typeof raw.joined === "boolean") fields.joined = raw.joined;
      else if (existing) fields.joined = existing.joined;
      const saved = mutate((dd) => {
        if (existing) {
          Object.assign(existing, fields);
          return existing;
        }
        const k: Campaign = { id: newId("cmp"), addedAt: Date.now(), ...fields };
        dd.campaigns.push(k);
        return k;
      });
      grantPermission(saved);
      bizLog(`${existing ? "Updated" : "Added"} campaign ${saved.name} ($${saved.ratePer1k}/1K views)${saved.joined === false ? ", not joined yet" : ""}`);
      return { id: saved.id };
    }
    case "campaign.remove": {
      const id = str(body.id);
      mutate((dd) => {
        dd.campaigns = dd.campaigns.filter((k) => k.id !== id);
        for (const w of dd.workspaces) w.campaignIds = w.campaignIds.filter((x) => x !== id);
      });
      return { ok: true };
    }
    case "campaign.import": {
      // A campaign from its pasted brief: saved as not joined yet, its source channels tracked.
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (text.length < 20) throw new BizError("Paste the campaign's brief: its name, pay rate, budget and rules as the campaign page shows them.");
      if (text.length > 30000) throw new BizError("That's longer than a campaign brief (30,000 characters at most). Paste just the campaign's own page.");
      const url = str(body.url, 500);
      if (url && !/^https?:\/\//i.test(url)) throw new BizError("The campaign link should start with https://");
      const { draft, engine, note } = await readBrief(text, url);
      const tracked: string[] = [];
      const failed: string[] = [];
      const creatorIds: string[] = [];
      for (const link of draft.sourceLinks) {
        const parsed = parseCreator(link);
        if (!parsed) continue;
        const known = biz().creators.find((c) => c.platform === parsed.platform && c.handle.toLowerCase() === parsed.handle.replace(/^@/, "").toLowerCase());
        if (known) {
          if (!creatorIds.includes(known.id)) creatorIds.push(known.id);
          continue;
        }
        try {
          const c = await lookupCreator(parsed.platform, parsed.handle);
          if (!biz().creators.some((x) => x.id === c.id)) mutate((dd) => dd.creators.push({ ...c, permission: "unknown", autopilot: false, tags: draft.niche ? [draft.niche] : undefined }));
          if (!creatorIds.includes(c.id)) creatorIds.push(c.id);
          tracked.push(c.name);
        } catch (err) {
          failed.push(`${link}: ${(err as Error).message}`);
        }
      }
      const k: Campaign = {
        id: newId("cmp"),
        addedAt: Date.now(),
        name: draft.name,
        url,
        source: draft.source,
        joined: false,
        niche: draft.niche,
        sourceLinks: draft.sourceLinks.length ? draft.sourceLinks : undefined,
        creatorIds,
        ratePer1k: draft.ratePer1k ?? 0,
        minViews: draft.minViews,
        maxPerPost: draft.maxPerPost,
        budget: draft.budget,
        budgetLeft: draft.budgetLeft,
        endsAt: draft.endsAt,
        status: "active",
        rules: cleanRules(draft.rules as unknown as Record<string, unknown>),
        submitWithinMin: draft.submitWithinMin,
        feePct: draft.feePct,
      };
      mutate((dd) => dd.campaigns.push(k));
      bizLog(`Read the brief for ${k.name}${k.ratePer1k ? ` ($${k.ratePer1k.toFixed(2)}/1K views)` : ""} with ${engine === "claude" ? "Claude" : "patterns"}; not joined yet`);
      const missing = [k.ratePer1k ? "" : "pay rate", k.budget === undefined && k.budgetLeft === undefined ? "budget" : ""].filter(Boolean);
      return { id: k.id, engine, note, tracked, failed, missing, otherPlatforms: draft.otherPlatforms };
    }
    case "campaign.applied": {
      const k = d.campaigns.find((x) => x.id === str(body.id));
      if (!k) throw new BizError("No such campaign.");
      const why = str(body.reason, 600);
      mutate(() => (k.appliedAt = body.undo ? undefined : Date.now()));
      if (!body.undo) bizLog(`Applied to ${k.name}${why ? `: ${why}` : ""}`);
      return { ok: true };
    }
    case "campaign.join": {
      // You were accepted: its creators may be clipped from now on.
      const k = d.campaigns.find((x) => x.id === str(body.id));
      if (!k) throw new BizError("No such campaign.");
      const joined = body.joined !== false;
      mutate(() => {
        k.joined = joined;
        if (joined) k.appliedAt ??= Date.now();
      });
      if (joined) grantPermission(k);
      else
        mutate((dd) => {
          // Back to a candidate: creators who were only allowed through it go back to unknown.
          for (const c of dd.creators) {
            if (!k.creatorIds.includes(c.id) || c.permission !== "campaign") continue;
            if (dd.campaigns.some((o) => o.id !== k.id && campaignOpen(o) && o.creatorIds.includes(c.id))) continue;
            c.permission = "unknown";
            c.permissionNote = undefined;
            c.autopilot = false;
          }
        });
      bizLog(joined ? `Joined ${k.name}: clipping its creators from now on` : `${k.name} marked not joined`);
      return { ok: true };
    }
    case "workspace.save": {
      const raw = (body.workspace ?? {}) as Record<string, unknown>;
      const name = str(raw.name, 60);
      const niche = str(raw.niche, 60);
      if (!name) throw new BizError("Name the workspace (e.g. MrBeast, Comedy podcasts, Sports).");
      const creatorIds = (list(raw.creatorIds, 50, 120) ?? []).filter((id) => d.creators.some((c) => c.id === id));
      const accountIds = (list(raw.accountIds, 30, 120) ?? []).filter((id) => d.accounts.some((a) => a.id === id));
      const campaignIds = (list(raw.campaignIds, 30, 60) ?? []).filter((id) => d.campaigns.some((k) => k.id === id));
      const id = str(raw.id);
      const existing = id ? d.workspaces.find((w) => w.id === id) : undefined;
      const fields = {
        name,
        niche: niche || name,
        creatorIds,
        accountIds,
        campaignIds,
        minScore: Math.round(num(raw.minScore, 0, 100) ?? existing?.minScore ?? DEFAULT_MIN_SCORE),
        styleQuery: str(raw.styleQuery, 120) || undefined,
        explore: num(raw.explore, 0, 0.5) ?? existing?.explore ?? 0.2,
      };
      const saved = mutate((dd) => {
        // A creator or an account belongs to one workspace.
        for (const w of dd.workspaces) {
          if (w.id === existing?.id) continue;
          w.creatorIds = w.creatorIds.filter((x) => !creatorIds.includes(x));
          w.accountIds = w.accountIds.filter((x) => !accountIds.includes(x));
        }
        if (existing) {
          // A new niche or search means the old research is about something else.
          if (existing.niche !== fields.niche || existing.styleQuery !== fields.styleQuery) existing.style = undefined;
          Object.assign(existing, fields);
          return existing;
        }
        const w: Workspace = { id: newId("wsp"), addedAt: Date.now(), ...fields };
        dd.workspaces.push(w);
        return w;
      });
      bizLog(`${existing ? "Updated" : "Made"} workspace ${saved.name}: ${saved.creatorIds.length} creators, ${saved.accountIds.length} accounts, ${saved.campaignIds.length} campaigns`);
      return { id: saved.id };
    }
    case "workspace.remove": {
      const id = str(body.id);
      mutate((dd) => {
        dd.workspaces = dd.workspaces.filter((w) => w.id !== id);
      });
      return { ok: true };
    }
    case "workspace.research": {
      const w = d.workspaces.find((x) => x.id === str(body.id));
      if (!w) throw new BizError("No such workspace.");
      const { style, note } = await researchStyle(w, d.creators).catch((err) => {
        throw new BizError((err as Error).message);
      });
      mutate((dd) => {
        const x = dd.workspaces.find((y) => y.id === w.id);
        if (x) x.style = style;
      });
      bizLog(`Researched ${w.name}: ${style.sample.length} top clips for "${style.query}"; ${style.lengthSec[0]}–${style.lengthSec[1]} s, ${style.captionStyle} captions${style.coldOpen ? ", cold open" : ""}`);
      return { ok: true, engine: style.engine, clips: style.sample.length, note };
    }
    case "workspace.tune": {
      const changed = tuneWorkspaces();
      return { changed };
    }
    case "workspace.resetTuning": {
      const w = d.workspaces.find((x) => x.id === str(body.id));
      if (!w) throw new BizError("No such workspace.");
      mutate(() => (w.tuning = undefined));
      bizLog(`Tuning for ${w.name} reset to its style guide`);
      return { ok: true };
    }
    case "feeds.check": {
      const r = await checkFeeds(true);
      return r;
    }
    case "account.update": {
      const a = d.accounts.find((x) => x.id === str(body.id));
      if (!a) throw new BizError("No such account.");
      const p = (body.patch ?? {}) as Record<string, unknown>;
      mutate(() => {
        if (p.creatorIds !== undefined) a.creatorIds = (list(p.creatorIds, 50, 120) ?? []).filter((id) => d.creators.some((c) => c.id === id));
        const lim = num(p.dailyLimit, 0, 50);
        if (lim !== undefined) a.dailyLimit = Math.round(lim);
        if (p.clearError) a.error = undefined;
      });
      return { ok: true };
    }
    case "accounts.refresh": {
      // Re-read followers and recent posts now (all ready accounts, or the ones named).
      const ids = list(body.ids, 50, 120);
      const start = Date.now();
      const refreshed = await refreshProfiles(ids?.length ? { ids } : { force: true });
      // Only this refresh's failures, not an old error on an account it couldn't try.
      const failed = biz()
        .accounts.filter((a) => (!ids?.length || ids.includes(a.id)) && a.profile?.error && a.profile.fetchedAt >= start)
        .map((a) => `${a.name}: ${a.profile!.error}`);
      return { refreshed, failed };
    }
    case "account.remove": {
      const a = d.accounts.find((x) => x.id === str(body.id));
      if (!a) return { ok: true };
      if (a.platform === "tiktok") forgetTiktok(a.id);
      if (a.platform === "instagram") forgetInstagram(a.id);
      mutate((dd) => {
        dd.accounts = dd.accounts.filter((x) => x.id !== a.id);
        for (const p of dd.posts) if (p.accountId === a.id && p.status === "scheduled") {
          p.status = "failed";
          p.error = "Account removed";
        }
      });
      return { ok: true };
    }
    case "instagram.connect": {
      const token = str(body.token, 2000);
      if (!token || token.length < 20) throw new BizError("Paste a long-lived access token from your Meta app.");
      const got = await connectInstagram(token).catch((err) => {
        throw new BizError((err as Error).message);
      });
      mutate((dd) => {
        for (const g of got) {
          const existing = dd.accounts.find((a) => a.id === g.accountId);
          if (existing) {
            existing.error = undefined;
            continue;
          }
          dd.accounts.push({ id: g.accountId, platform: "instagram", name: `@${g.login.username}`, handle: g.login.username, avatar: g.login.avatar, creatorIds: [], dailyLimit: 4, addedAt: Date.now() });
        }
      });
      bizLog(`Connected Instagram: ${got.map((g) => `@${g.login.username}`).join(", ")}`);
      return { accounts: got.map((g) => g.accountId) };
    }
    case "tiktok.app": {
      const clientKey = str(body.clientKey, 200);
      const clientSecret = str(body.clientSecret, 200);
      const redirectUri = str(body.redirectUri, 500);
      if (!clientKey || !clientSecret || !redirectUri) throw new BizError("Enter the client key, the client secret and the redirect URI you registered.");
      if (!/^https?:\/\//.test(redirectUri)) throw new BizError("The redirect URI should be a full URL.");
      saveTiktokApp({ clientKey, clientSecret, redirectUri });
      return { ok: true };
    }
    case "creds.twitch": {
      const clientId = str(body.clientId, 200);
      const clientSecret = str(body.clientSecret, 200);
      if (!clientId || !clientSecret) throw new BizError("Enter both the client ID and the client secret.");
      saveTwitchCreds({ clientId, clientSecret });
      await twitchUsers(["twitch"]).catch((err) => {
        throw new BizError(`Saved, but Twitch said: ${(err as Error).message}`);
      });
      return { ok: true };
    }
    case "creds.kick": {
      const clientId = str(body.clientId, 200);
      const clientSecret = str(body.clientSecret, 200);
      if (!clientId || !clientSecret) throw new BizError("Enter both the client ID and the client secret.");
      saveKickCreds({ clientId, clientSecret });
      await kickLivestreams({ limit: 1 }).catch((err) => {
        throw new BizError(`Saved, but Kick said: ${(err as Error).message}`);
      });
      return { ok: true };
    }
    case "creds.youtubeKey": {
      const key = str(body.key, 200);
      if (!key) throw new BizError("Paste an API key.");
      saveYtApiKey(key);
      await ytTrending("20", "US", 1).catch((err) => {
        throw new BizError(`Saved, but YouTube said: ${(err as Error).message}`);
      });
      return { ok: true };
    }
    case "autopilot.update": {
      const p = (body.patch ?? {}) as Record<string, unknown>;
      mutate((dd) => {
        const a = dd.autopilot;
        if (typeof p.enabled === "boolean") a.enabled = p.enabled;
        a.scanEveryMin = num(p.scanEveryMin, 5, 24 * 60) ?? a.scanEveryMin;
        a.maxJobsPerDay = Math.round(num(p.maxJobsPerDay, 0, 100) ?? a.maxJobsPerDay);
        a.shortsPerVod = Math.round(num(p.shortsPerVod, 1, 50) ?? a.shortsPerVod);
        a.minScore = Math.round(num(p.minScore, 0, 100) ?? a.minScore);
        a.spacingMin = Math.round(num(p.spacingMin, 10, 24 * 60) ?? a.spacingMin);
        a.maxVodAgeHours = num(p.maxVodAgeHours, 1, 24 * 30) ?? a.maxVodAgeHours;
        if (Array.isArray(p.postHours) && p.postHours.length === 2) {
          const h0 = num(p.postHours[0], 0, 23);
          const h1 = num(p.postHours[1], 1, 24);
          if (h0 !== undefined && h1 !== undefined && h1 > h0) a.postHours = [Math.round(h0), Math.round(h1)];
        }
        if (p.privacy === "public" || p.privacy === "unlisted" || p.privacy === "private") a.privacy = p.privacy;
        if (typeof p.approvePosts === "boolean") a.approvePosts = p.approvePosts;
        a.rssEveryMin = Math.round(num(p.rssEveryMin, 0, 24 * 60) ?? a.rssEveryMin);
        if (p.options && typeof p.options === "object") a.options = parseOptions({ ...a.options, ...(p.options as object) });
      });
      if (typeof p.enabled === "boolean") bizLog(p.enabled ? "Autopilot on" : "Autopilot off");
      return { ok: true };
    }
    case "autopilot.scan": {
      void scan({ manual: true }).catch((err) => bizLog(`Scan failed: ${(err as Error).message}`, "warn"));
      return { ok: true };
    }
    case "scout.refresh": {
      void scoutTracked().catch((err) => bizLog(`Scout failed: ${(err as Error).message}`, "warn"));
      void discover({ language: str(body.language, 5) || undefined }).catch((err) => bizLog(`Discovery failed: ${(err as Error).message}`, "warn"));
      return { ok: true };
    }
    case "stats.refresh": {
      void refreshStats().catch((err) => bizLog(`Stats failed: ${(err as Error).message}`, "warn"));
      return { ok: true };
    }
    case "post.schedule": {
      const job = getJob(str(body.jobId) ?? "");
      if (!job || job.status !== "done") throw new BizError("That job hasn't finished.");
      const creatorId = str(body.creatorId) || biz().jobs[job.id]?.creatorId;
      const campaignId = str(body.campaignId) || biz().jobs[job.id]?.campaignId || (creatorId ? campaignFor(creatorId)?.id : undefined);
      const n = schedulePosts(job, creatorId, campaignId, list(body.shortIds, 50, 40));
      if (!n) throw new BizError("No connected account can take these (or they're already scheduled).");
      bizLog(`Scheduled ${n} post${n === 1 ? "" : "s"} from ${job.name}`);
      return { scheduled: n };
    }
    case "post.update": {
      const p = d.posts.find((x) => x.id === str(body.id));
      if (!p) throw new BizError("No such post.");
      const patch = (body.patch ?? {}) as Record<string, unknown>;
      mutate(() => {
        if (patch.submitted === true) {
          p.submittedAt = Date.now();
          // Some campaigns only pay for views from here on.
          p.viewsAtSubmit = p.views;
        }
        if (patch.submitted === false) {
          p.submittedAt = undefined;
          p.viewsAtSubmit = undefined;
        }
        const paid = num(patch.paid, 0, 1e7);
        if (paid !== undefined) p.paid = paid;
        // "Post anyway": past the campaign check, at your word.
        if (patch.override === true) p.override = true;
        if (patch.override === false) p.override = undefined;
        if ((patch.retry || patch.override === true) && (p.status === "failed" || p.status === "scheduled")) {
          p.status = "scheduled";
          p.error = undefined;
          if (new Date(p.at).getTime() < Date.now()) p.at = new Date(Date.now() + 60_000).toISOString();
        }
        if (typeof patch.at === "string" && Number.isFinite(Date.parse(patch.at)) && p.status === "scheduled") p.at = new Date(patch.at).toISOString();
        if (typeof patch.caption === "string" && p.status === "scheduled") p.caption = patch.caption.slice(0, 5000);
      });
      return { ok: true };
    }
    case "post.approve": {
      // "Ask me first" mode: go now.
      const p = d.posts.find((x) => x.id === str(body.id));
      if (!p || p.status !== "scheduled") throw new BizError("That post isn't waiting.");
      mutate(() => {
        p.approved = true;
        p.at = new Date(Date.now() - 1000).toISOString();
      });
      void postNow(p.id);
      return { ok: true };
    }
    case "post.remove": {
      const p = d.posts.find((x) => x.id === str(body.id));
      if (p && (p.status === "scheduled" || p.status === "failed")) mutate((dd) => (dd.posts = dd.posts.filter((x) => x.id !== p.id)));
      return { ok: true };
    }
    case "post.check": {
      const p = d.posts.find((x) => x.id === str(body.id));
      if (!p) throw new BizError("No such post.");
      return { id: p.id, campaign: p.campaignId ? d.campaigns.find((k) => k.id === p.campaignId)?.name : undefined, override: p.override, ...checkFor(p) };
    }
    case "jobs.list":
      return { jobs: listJobs().slice(0, num(body.limit, 1, 100) ?? 20) };
    case "job.shorts": {
      const job = getJob(str(body.jobId) ?? "");
      if (!job) throw new BizError("No such job.");
      return { id: job.id, name: job.name, status: job.status, vod: job.source && { title: job.source.title, url: job.source.url, seconds: Math.round(job.source.duration) }, shorts: job.shorts.map(shortOut) };
    }
    case "short.search":
      return edit(() => searchJob(str(body.jobId) ?? "", str(body.query, 120) ?? "", num(body.limit, 1, 100) ?? 20));
    case "short.add":
      return edit(() => {
        const jobId = str(body.jobId) ?? "";
        if (typeof body.text === "string") {
          const r = addMoments(jobId, body.text);
          return { ...r, added: r.added.map(shortOut) };
        }
        const r = addShort(jobId, { start: Number(body.start), end: Number(body.end), title: str(body.title, 100), hook: str(body.hook, 40), snap: body.snap === false ? false : undefined });
        return { added: [shortOut(r.short)], overlaps: r.overlaps, errors: [] };
      });
    case "short.edit":
      return edit(() => {
        const patch = (body.patch ?? {}) as Record<string, unknown>;
        const r = editShortAndPosts(str(body.jobId) ?? "", str(body.shortId) ?? "", {
          start: num(patch.start, 0, 1e6),
          end: num(patch.end, 0, 1e6),
          snap: patch.snap === true,
          title: str(patch.title, 100),
          hook: str(patch.hook, 40),
          headline: str(patch.headline, 60),
          description: str(patch.description, 4000),
          hashtags: list(patch.hashtags, 15, 40),
        });
        return { ...r, short: shortOut(r.short) };
      });
    case "short.render":
      return edit(() => ({ rendering: renderAgain(str(body.jobId) ?? "", list(body.shortIds, 50, 40) ?? []) }));
    case "short.delete":
      return edit(() => deleteShortAndPosts(str(body.jobId) ?? "", str(body.shortId) ?? ""));
    case "words.fix":
      return edit(() => fixWordsAndPosts(str(body.jobId) ?? "", Array.isArray(body.fixes) ? body.fixes : [], { remember: body.remember !== false, render: body.render !== false }));
    case "words.learned":
      return { fixes: learnedFixes() };
    case "words.forget":
      if (!forgetFix(str(body.from, 200) ?? "")) throw new BizError("No such fix.");
      return { ok: true };
    default:
      throw new BizError("Unknown action.");
  }
}

/** The short editor's errors ("still running", "no such short") as BizErrors, so callers see them. */
function edit<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof EditError) throw new BizError(err.message);
    throw err;
  }
}

/** What a client needs to know about a short. */
function shortOut(s: Short) {
  return { id: s.id, title: s.title, hook: s.hook, start: Math.round(s.start * 10) / 10, end: Math.round(s.end * 10) / 10, seconds: Math.round(s.duration), score: s.score, status: s.status, ...(s.origin ? { origin: s.origin } : {}), reason: s.reason, file: s.file, ...(s.error ? { error: s.error } : {}) };
}

/** Add or refresh a TikTok account after its login. */
export function addTiktokAccount(accountId: string, name: string, handle?: string, avatar?: string, mode: "direct" | "draft" = "draft") {
  mutate((dd) => {
    const existing = dd.accounts.find((a) => a.id === accountId);
    if (existing) {
      existing.error = undefined;
      existing.name = name;
      return;
    }
    const acc: Account = { id: accountId, platform: "tiktok", name, handle, avatar, creatorIds: [], dailyLimit: mode === "draft" ? 5 : 4, addedAt: Date.now() };
    dd.accounts.push(acc);
  });
  bizLog(`Connected TikTok ${name} (${mode === "draft" ? "drafts to your inbox" : "direct post"})`);
}

