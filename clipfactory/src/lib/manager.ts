// The clipping manager: niche workspaces, which campaigns to prioritise with
// the accounts you have, what's missing, the style that's winning in each
// niche, and a tuner that learns from your own posts' retention.

import type { Account, Campaign, Creator, Platform, PostRecord } from "./biz.ts";
import { compactNum, median, PLATFORM_NAME, PLATFORMS } from "./biz.ts";
import { nicheMatch } from "./profiles.ts";
import type { CaptionStyle, JobOptions } from "./types.ts";

export interface StyleSample {
  id: string;
  title: string;
  channel: string;
  views: number;
  durationSec: number;
  publishedAt: string;
  url: string;
}

/** What the top-performing clips in a niche have in common, and how to make ours like them. */
export interface StyleGuide {
  researchedAt: number;
  query: string;
  engine: "claude" | "stats";
  sample: StyleSample[];
  hookPatterns: string[];
  titleFormulas: string[];
  lengthSec: [number, number];
  pacing: string;
  captionStyle: CaptionStyle;
  coldOpen: boolean;
  notes: string;
}

export type Knob = "length" | "coldOpen" | "captionStyle";

export interface TuningDecision {
  t: number;
  knob: Knob;
  value: string;
  why: string;
}

/** What the tuner has settled on from your own numbers (overrides the style guide). */
export interface Tuning {
  lengthSec?: [number, number];
  coldOpen?: boolean;
  captionStyle?: CaptionStyle;
  decisions: TuningDecision[];
  tunedAt?: number;
}

export interface Workspace {
  id: string;
  name: string;
  /** e.g. "MrBeast", "comedy podcasts", "sports", "tech UGC". */
  niche: string;
  creatorIds: string[];
  accountIds: string[];
  campaignIds: string[];
  /** Only post shorts with at least this viral score. */
  minScore: number;
  /** What to search for when researching the niche's top clips (default: niche + creator names). */
  styleQuery?: string;
  style?: StyleGuide;
  tuning?: Tuning;
  /** Share of jobs that try a different variant so the tuner keeps learning (0–0.5). */
  explore: number;
  addedAt: number;
}

export const DEFAULT_MIN_SCORE = 60;

export function workspaceOf(workspaces: Workspace[], creatorId?: string): Workspace | undefined {
  return creatorId ? workspaces.find((w) => w.creatorIds.includes(creatorId)) : undefined;
}

// ── Which campaigns to prioritise ─────────────────────────────────────────

export interface CampaignPick {
  campaignId: string;
  name: string;
  source?: string;
  niche?: string;
  priority: "prioritize" | "good" | "skip";
  score: number;
  ratePer1k: number;
  budget?: number;
  budgetLeft?: number;
  maxPerPost?: number;
  /** Platforms it pays for where you have a ready account. */
  covered: Platform[];
  /** Platforms it pays for where you have none. */
  missing: Platform[];
  workspaceId?: string;
  joined: boolean;
  /** Live and funded, but skipped only because none of your accounts can post it yet. */
  needsAccount: boolean;
  reasons: string[];
}

/** "TikTok", "TikTok or X", "TikTok, Instagram Reels or YouTube Shorts". */
function orList(xs: string[]): string {
  return xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} or ${xs[xs.length - 1]}`;
}

/** "a TikTok account", "an Instagram Reels account". */
const aOrAn = (word = "") => (/^[aeiou]/i.test(word) ? "an" : "a");

/**
 * Rank campaigns for the accounts you actually have: pay rate (40%), budget
 * left (20%), how many of its paying platforms you can post to (25%), and
 * whether a workspace already covers its niche (15%).
 */
export function rankCampaigns(campaigns: Campaign[], accounts: Account[], ready: Record<string, boolean>, workspaces: Workspace[]): CampaignPick[] {
  const picks = campaigns.map((k): CampaignPick => {
    const pays = k.rules.platforms?.length ? k.rules.platforms : PLATFORMS;
    const ws = workspaces.find((w) => w.campaignIds.includes(k.id) || k.creatorIds.some((c) => w.creatorIds.includes(c)));
    const pool = ws ? accounts.filter((a) => ws.accountIds.includes(a.id)) : accounts;
    const covered = pays.filter((p) => pool.some((a) => a.platform === p && ready[a.id] && !a.error));
    const missing = pays.filter((p) => !covered.includes(p));
    const reasons: string[] = [];
    const rate = Math.min(1, k.ratePer1k / 2);
    reasons.push(`$${k.ratePer1k.toFixed(2)} per 1K views${k.maxPerPost ? `, up to $${k.maxPerPost.toLocaleString()} a clip` : ""}${k.minViews ? `, paid after ${compactNum(k.minViews)} views` : ""}`);
    const budget = k.budgetLeft === undefined ? 0.5 : Math.min(1, k.budgetLeft / 5000);
    if (k.budgetLeft !== undefined) reasons.push(`$${Math.round(k.budgetLeft).toLocaleString()} of ${k.budget ? `$${Math.round(k.budget).toLocaleString()}` : "the budget"} left`);
    const coverage = covered.length / pays.length;
    reasons.push(covered.length ? `You can post it on ${covered.map((p) => PLATFORM_NAME[p]).join(", ")}` : "None of your connected accounts can post it yet");
    const fit = ws ? 1 : 0;
    reasons.push(ws ? `Fits your ${ws.name} workspace` : "No workspace for this niche yet");
    let score = Math.round(100 * (0.4 * rate + 0.2 * budget + 0.25 * coverage + 0.15 * fit));
    let priority: CampaignPick["priority"] = score >= 65 ? "prioritize" : score >= 40 ? "good" : "skip";
    let needsAccount = false;
    if (k.status !== "active") {
      priority = "skip";
      reasons.unshift(`Campaign is ${k.status}`);
    } else if (k.budgetLeft !== undefined && k.budgetLeft < 100) {
      priority = "skip";
      score = Math.min(score, 20);
      reasons.unshift("Budget almost gone");
    } else if (!covered.length) {
      priority = "skip";
      needsAccount = true;
      reasons.unshift("Connect an account on a platform it pays for first");
    }
    return { campaignId: k.id, name: k.name, source: k.source, niche: k.niche, priority, score, ratePer1k: k.ratePer1k, budget: k.budget, budgetLeft: k.budgetLeft, maxPerPost: k.maxPerPost, covered, missing, workspaceId: ws?.id, joined: k.joined !== false, needsAccount, reasons };
  });
  const order = { prioritize: 0, good: 1, skip: 2 };
  return picks.sort((a, b) => order[a.priority] - order[b.priority] || b.score - a.score);
}

// ── Account audit ─────────────────────────────────────────────────────

export interface AuditFinding {
  level: "ok" | "warn" | "gap";
  text: string;
  fix?: string;
}

/** An account with no post for this long is flagged. */
export const QUIET_DAYS = 14;

/**
 * What's connected, how it's grouped, and what's missing for the campaigns
 * worth doing; with account profiles, also accounts gone quiet and accounts
 * whose recent posts don't match their workspace's niche.
 */
export function auditAccounts(accounts: Account[], ready: Record<string, boolean>, workspaces: Workspace[], picks: CampaignPick[], creators: Creator[], now = Date.now()): AuditFinding[] {
  const out: AuditFinding[] = [];
  if (!accounts.length) out.push({ level: "gap", text: "No posting accounts connected.", fix: "Connect YouTube on the factory page, and TikTok or Instagram under Accounts." });
  for (const a of accounts) {
    if (a.error) out.push({ level: "warn", text: `${a.name} (${PLATFORM_NAME[a.platform]}): ${a.error}`, fix: "Reconnect it." });
    else if (!ready[a.id]) out.push({ level: "warn", text: `${a.name} (${PLATFORM_NAME[a.platform]}) isn't connected any more.`, fix: "Reconnect it." });
    const home = workspaces.filter((w) => w.accountIds.includes(a.id));
    if (!home.length) {
      // What it already posts may say where it belongs.
      const best = workspaces
        .map((w) => ({ w, m: nicheMatch(a.profile, w, creators) }))
        .filter((x) => x.m && x.m.hits / x.m.of >= 0.4)
        .sort((x, y) => y.m!.hits / y.m!.of - x.m!.hits / x.m!.of)[0];
      out.push({ level: "warn", text: `${a.name} isn't in a workspace, so it takes shorts of any creator.`, fix: best ? `Add it to ${best.w.name}: ${best.m!.hits} of its last ${best.m!.of} posts are about ${best.w.niche}.` : "Add it to the workspace whose niche it posts." });
    }
    for (const w of home) {
      const m = nicheMatch(a.profile, w, creators);
      if (m && m.hits / m.of < 0.2) out.push({ level: "warn", text: `Only ${m.hits} of ${a.name}'s last ${m.of} posts ${m.hits === 1 ? "is" : "are"} about ${w.niche}, the niche of its workspace ${w.name}.`, fix: `Post only ${w.niche} clips on it, or move it to the workspace that matches what it posts.` });
    }
    const last = a.profile?.lastPostAt;
    if (last && now - last > QUIET_DAYS * 86400_000) {
      out.push({ level: "warn", text: `${a.name} hasn't posted in ${Math.floor((now - last) / 86400_000)} days.`, fix: home.length ? `The autopilot posts to it from ${home[0].name}'s creators: check they have Autopilot on and new uploads.` : "Put it in a workspace so the autopilot posts to it, or disconnect it." });
    }
  }
  for (const w of workspaces) {
    const plats = new Set(accounts.filter((a) => w.accountIds.includes(a.id)).map((a) => a.platform));
    for (const k of picks.filter((p) => p.workspaceId === w.id && p.priority !== "skip")) {
      for (const p of k.missing) out.push({ level: "gap", text: `${k.name} pays on ${PLATFORM_NAME[p]}, and your ${w.name} workspace has no ${PLATFORM_NAME[p]} account.`, fix: `Connect ${aOrAn(PLATFORM_NAME[p])} ${PLATFORM_NAME[p]} account that posts ${w.niche} clips and add it to ${w.name}.` });
    }
    if (!plats.size) out.push({ level: "gap", text: `Workspace ${w.name} has no accounts.`, fix: `Add the accounts that post ${w.niche} clips.` });
    if (!w.creatorIds.length) out.push({ level: "warn", text: `Workspace ${w.name} has no creators to clip.`, fix: "Add the creators its campaigns pay for." });
    const unknown = w.creatorIds.map((id) => creators.find((c) => c.id === id)).filter((c) => c && c.permission === "unknown");
    for (const c of unknown) out.push({ level: "warn", text: `${c!.name} (in ${w.name}) has no permission on file, so they won't be clipped.`, fix: "Join their campaign or record where they allow clips." });
  }
  for (const k of picks.filter((p) => p.priority === "prioritize" && !p.workspaceId)) {
    out.push({ level: "gap", text: `${k.name} looks worth doing, but no workspace covers it.`, fix: "Make a workspace for its niche with accounts on the platforms it pays for." });
  }
  // Paying well, but nothing you have fits: say what to connect.
  for (const k of picks.filter((p) => !p.covered.length && p.missing.length && p.ratePer1k >= 1 && (p.budgetLeft === undefined || p.budgetLeft >= 100))) {
    const niche = k.niche ? `${k.niche} ` : "";
    const names = k.missing.map((p) => PLATFORM_NAME[p]);
    out.push({ level: "gap", text: `${k.name} pays $${k.ratePer1k.toFixed(2)} per 1K views, but none of your accounts can post it.`, fix: `Connect ${aOrAn(names[0])} ${orList(names)} account that posts ${niche}clips${k.workspaceId ? "" : ", and make a workspace for it"}.` });
  }
  if (!out.some((f) => f.level !== "ok")) out.push({ level: "ok", text: "Every workspace has accounts on the platforms its campaigns pay for." });
  return out;
}

// ── Style + tuning → job options ──────────────────────────────────────────

/** The style guide as direction for the moment picker (it reads up to ~900 characters). */
export function styleDirection(s?: StyleGuide): string | undefined {
  if (!s) return undefined;
  const parts = [
    s.hookPatterns.length ? `Hooks that win in this niche: ${s.hookPatterns.slice(0, 4).join("; ")}.` : "",
    s.titleFormulas.length ? `Titles that win: ${s.titleFormulas.slice(0, 3).join("; ")}.` : "",
    s.pacing ? `Pacing: ${s.pacing}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" ").slice(0, 600) : undefined;
}

export interface Variant {
  knob: Knob;
  value: string;
}

/**
 * Job options for a workspace: what the tuner settled on, else the style
 * guide; and now and then (explore) one knob set differently, so the tuner
 * keeps finding out whether something else does better.
 */
export function workspaceOptions(w: Workspace, rand = Math.random): { options: Partial<JobOptions>; variant?: Variant } {
  const len = w.tuning?.lengthSec ?? w.style?.lengthSec;
  const options: Partial<JobOptions> = {};
  if (len) {
    options.minSec = len[0];
    options.maxSec = len[1];
  }
  const style = w.tuning?.captionStyle ?? w.style?.captionStyle;
  if (style) options.captionStyle = style;
  const cold = w.tuning?.coldOpen ?? w.style?.coldOpen;
  if (cold !== undefined) options.teaser = cold;
  const direction = styleDirection(w.style);
  if (direction) options.instructions = direction;
  let variant: Variant | undefined;
  if (rand() < Math.max(0, Math.min(0.5, w.explore))) {
    const knobs: Knob[] = ["captionStyle", "coldOpen", "length"];
    const knob = knobs[Math.floor(rand() * knobs.length) % knobs.length];
    if (knob === "captionStyle") {
      const others = (["pop", "karaoke", "clean"] as CaptionStyle[]).filter((s) => s !== (options.captionStyle ?? "pop"));
      options.captionStyle = others[Math.floor(rand() * others.length) % others.length];
      variant = { knob, value: options.captionStyle };
    } else if (knob === "coldOpen") {
      options.teaser = !(options.teaser ?? true);
      variant = { knob, value: String(options.teaser) };
    } else {
      const b = LENGTH_BUCKETS[Math.floor(rand() * LENGTH_BUCKETS.length) % LENGTH_BUCKETS.length];
      options.minSec = b[0];
      options.maxSec = b[1];
      variant = { knob, value: `${b[0]}-${b[1]}` };
    }
  }
  return { options, variant };
}

// ── The tuner ─────────────────────────────────────────────────────────

export const LENGTH_BUCKETS: [number, number][] = [
  [10, 20],
  [20, 35],
  [35, 50],
  [50, 90],
];

/** How well a post did: views on a log scale, weighted by how much of it people watched. */
export function reward(p: PostRecord): number {
  const m = p.metrics;
  const retention = m?.avgViewPct !== undefined ? Math.min(1.2, m.avgViewPct) : m?.skipRate !== undefined ? 1 - m.skipRate : 0.5;
  const engage = m?.engagementRate !== undefined ? Math.min(1, m.engagementRate * 10) : 0;
  return Math.log10(p.views + 10) * (0.6 + 0.4 * retention) + 0.3 * engage;
}

const pct = (v?: number) => (v === undefined ? "?" : `${Math.round(v * 100)}%`);

function summary(ps: PostRecord[]): string {
  const ret = ps.map((p) => p.metrics?.avgViewPct).filter((v): v is number => v !== undefined);
  return `median ${compactNum(Math.round(median(ps.map((p) => p.views))))} views${ret.length ? `, ${pct(median(ret))} watched` : ""} (n=${ps.length})`;
}

/**
 * Compare what your posts did by clip length, cold open or not, and caption
 * style; adopt a setting when it wins by 5% or more with at least 3 posts on
 * each side. Returns the new tuning and what changed, with the numbers.
 */
export function tune(w: Workspace, posts: PostRecord[], now = Date.now()): { tuning: Tuning; changed: TuningDecision[] } {
  const settled = posts.filter((p) => p.status === "posted" && p.statsAt && p.workspaceId === w.id && (p.postedAt ?? 0) < now - 24 * 3600_000);
  const tuning: Tuning = { ...(w.tuning ?? { decisions: [] }), decisions: [...(w.tuning?.decisions ?? [])] };
  const changed: TuningDecision[] = [];
  if (settled.length < 6) return { tuning, changed };
  const compare = <K extends string>(knob: Knob, armOf: (p: PostRecord) => K | undefined, current: K | undefined, apply: (k: K) => void, label: (k: K) => string) => {
    const arms = new Map<K, PostRecord[]>();
    for (const p of settled) {
      const k = armOf(p);
      if (k === undefined) continue;
      if (!arms.has(k)) arms.set(k, []);
      arms.get(k)!.push(p);
    }
    const scored = [...arms.entries()].filter(([, ps]) => ps.length >= 3).map(([k, ps]) => ({ k, ps, r: ps.reduce((n, p) => n + reward(p), 0) / ps.length }));
    if (scored.length < 2) return;
    scored.sort((a, b) => b.r - a.r);
    const best = scored[0];
    const base = scored.find((s) => s.k === current) ?? scored[1];
    if (best.k === current || best.r < base.r * 1.05) return;
    apply(best.k);
    const d: TuningDecision = { t: now, knob, value: label(best.k), why: `${label(best.k)}: ${summary(best.ps)} vs ${label(base.k)}: ${summary(base.ps)}` };
    changed.push(d);
  };
  const bucketOf = (p: PostRecord) => {
    const d = p.durationSec;
    if (d === undefined) return undefined;
    const b = LENGTH_BUCKETS.find(([a, z]) => d >= a && d < z) ?? (d >= 90 ? LENGTH_BUCKETS[3] : LENGTH_BUCKETS[0]);
    return `${b[0]}-${b[1]}`;
  };
  const curLen = tuning.lengthSec ?? w.style?.lengthSec;
  const curBucket = curLen ? bucketOf({ durationSec: (curLen[0] + curLen[1]) / 2 } as PostRecord) : undefined;
  compare(
    "length",
    bucketOf,
    curBucket,
    (k) => {
      const [a, b] = k.split("-").map(Number);
      tuning.lengthSec = [a, b];
    },
    (k) => `${k.replace("-", "–")} s clips`,
  );
  compare(
    "coldOpen",
    (p) => (p.teaser === undefined ? undefined : p.teaser ? "on" : "off"),
    (tuning.coldOpen ?? w.style?.coldOpen ?? true) ? "on" : "off",
    (k) => (tuning.coldOpen = k === "on"),
    (k) => (k === "on" ? "Cold open" : "No cold open"),
  );
  compare(
    "captionStyle",
    (p) => p.captionStyle,
    tuning.captionStyle ?? w.style?.captionStyle ?? "pop",
    (k) => (tuning.captionStyle = k as CaptionStyle),
    (k) => `${k} captions`,
  );
  tuning.decisions = [...changed, ...tuning.decisions].slice(0, 50);
  tuning.tunedAt = now;
  return { tuning, changed };
}

/** Retention and engagement from raw counts (avgViewPct as a fraction: 0.8 = 80% watched). */
export function metricsFrom(raw: { views: number; likes?: number; comments?: number; shares?: number; saves?: number; engagedViews?: number; avgViewSec?: number; avgViewPct?: number; durationSec?: number }): PostMetrics {
  const m: PostMetrics = {};
  if (raw.avgViewPct !== undefined) m.avgViewPct = raw.avgViewPct;
  else if (raw.avgViewSec !== undefined && raw.durationSec) m.avgViewPct = raw.avgViewSec / raw.durationSec;
  if (raw.avgViewSec !== undefined) m.avgViewSec = raw.avgViewSec;
  if (raw.engagedViews !== undefined && raw.views > 0) m.skipRate = Math.max(0, Math.min(1, 1 - raw.engagedViews / raw.views));
  const interactions = (raw.likes ?? 0) + (raw.comments ?? 0) + (raw.shares ?? 0) + (raw.saves ?? 0);
  if (raw.views > 0 && (raw.likes !== undefined || raw.comments !== undefined)) m.engagementRate = interactions / raw.views;
  if (raw.shares !== undefined) m.shares = raw.shares;
  return m;
}

export interface PostMetrics {
  /** Average share of the video watched (0–1; over 1 when people loop it). */
  avgViewPct?: number;
  avgViewSec?: number;
  /** Share of views that swiped away early (YouTube: 1 − engaged views / views). */
  skipRate?: number;
  /** (likes + comments + shares + saves) / views. */
  engagementRate?: number;
  shares?: number;
}

// ── Suggested workspaces ──────────────────────────────────────────────

export interface WorkspaceProposal {
  name: string;
  niche: string;
  campaignIds: string[];
  creatorIds: string[];
  accountIds: string[];
  why: string;
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * One workspace per niche your campaigns cover that no workspace has yet:
 * the campaigns, their creators, and the theme pages already posting them.
 */
export function suggestWorkspaces(campaigns: Campaign[], creators: Creator[], accounts: Account[], workspaces: Workspace[]): WorkspaceProposal[] {
  const takenCreators = new Set(workspaces.flatMap((w) => w.creatorIds));
  const takenCampaigns = new Set(workspaces.flatMap((w) => w.campaignIds));
  const takenAccounts = new Set(workspaces.flatMap((w) => w.accountIds));
  const byNiche = new Map<string, WorkspaceProposal>();
  for (const k of campaigns.filter((x) => x.status === "active" && !takenCampaigns.has(x.id))) {
    const niche = (k.niche || creators.find((c) => k.creatorIds.includes(c.id))?.tags?.[0] || k.name).trim();
    const key = niche.toLowerCase();
    const p = byNiche.get(key) ?? { name: titleCase(niche).slice(0, 60), niche: niche.slice(0, 60), campaignIds: [], creatorIds: [], accountIds: [], why: "" };
    p.campaignIds.push(k.id);
    for (const c of k.creatorIds) if (!takenCreators.has(c) && !p.creatorIds.includes(c)) p.creatorIds.push(c);
    byNiche.set(key, p);
  }
  for (const p of byNiche.values()) {
    p.accountIds = accounts.filter((a) => !takenAccounts.has(a.id) && a.creatorIds.some((c) => p.creatorIds.includes(c))).map((a) => a.id);
    const ks = p.campaignIds.map((id) => campaigns.find((k) => k.id === id)).filter((k): k is Campaign => Boolean(k));
    const posting = p.accountIds.length ? `${p.accountIds.length} account${p.accountIds.length === 1 ? "" : "s"} already post them` : "no account posts them yet";
    p.why = `${ks.map((k) => `${k.name} ($${k.ratePer1k.toFixed(2)}/1K)`).join(", ")}; ${p.creatorIds.length} creator${p.creatorIds.length === 1 ? "" : "s"}; ${posting}.`;
  }
  return [...byNiche.values()];
}
