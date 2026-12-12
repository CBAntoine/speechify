import fs from "node:fs";
import path from "node:path";
import { checkPost, rejection, type Verdict } from "../../lib/approval.ts";
import { campaignOpen, captionFor, directionFrom, lessons, localDay, nextSlot, PLATFORM_NAME, PLATFORMS, type Account, type Campaign, type Creator, type PostRecord, type Vod } from "../../lib/biz.ts";
import { metricsFrom, tune, workspaceOf, workspaceOptions, type TuningDecision, type Variant } from "../../lib/manager.ts";
import { defaultPost } from "../../lib/post-text.ts";
import type { JobOptions, JobState, Short } from "../../lib/types.ts";
import { createJob, enqueue, getJob, update } from "../jobs.ts";
import { insideJob, WORKSPACE } from "../paths.ts";
import { status as ytStatus, isConnected as ytConnected } from "../youtube.ts";
import { ytAnalyticsReady, ytRetention } from "./analytics.ts";
import { refreshProfiles } from "./profiles.ts";
import { AuthError, postTo, publisherReady, statsFor } from "./publishers.ts";
import { pollFeeds } from "./rss.ts";
import { scoutTracked } from "./scout.ts";
import { biz, bizLog, mutate, newId } from "./store.ts";
import { twitchClips, twitchCreds } from "./twitch.ts";

// The autopilot: every few minutes it posts what's due and reads creators'
// upload feeds (a new upload is clipped straight away); every scan it looks
// for new VODs from creators you're allowed to clip, turns them into shorts in
// their workspace's style, schedules them on that workspace's accounts, keeps
// their views and retention fresh, and tunes each workspace from the results.

const TICK_MS = () => Number(process.env.CF_AUTOPILOT_TICK_MS || 60_000);
const STATS_EVERY_MS = 3 * 3600_000;

const g = globalThis as unknown as { __cfAutopilot?: { timer: NodeJS.Timeout | null; busy: boolean; scanning: boolean; tick: (() => Promise<void>) | null } };
const ap = (g.__cfAutopilot ??= { timer: null, busy: false, scanning: false, tick: null });

/** Ticks run whatever tick() is current, so a dev reload doesn't leave old code running. */
export function startAutopilot() {
  if (ap.timer) return;
  ap.timer = setInterval(() => void ap.tick?.(), TICK_MS());
  ap.timer.unref?.();
  setTimeout(() => void ap.tick?.(), 2000).unref?.();
}

// Only one process runs the autopilot (the dashboard's server or `npm run autopilot`).
const lockFile = () => path.join(WORKSPACE, "autopilot.lock");

function holdLock(): boolean {
  const now = Date.now();
  let ours = false;
  try {
    const cur = JSON.parse(fs.readFileSync(lockFile(), "utf8")) as { pid: number; at: number };
    if (cur.pid !== process.pid && now - cur.at < 3 * 60_000) return false;
    ours = cur.pid === process.pid;
  } catch {
    /* no lock yet */
  }
  fs.mkdirSync(WORKSPACE, { recursive: true });
  fs.writeFileSync(lockFile(), JSON.stringify({ pid: process.pid, at: now }));
  // Taking over: an upload the last runner didn't finish goes back in the queue.
  if (!ours && biz().posts.some((p) => p.status === "uploading"))
    mutate((d) => {
      for (const p of d.posts) if (p.status === "uploading") p.status = "scheduled";
    });
  return true;
}

export function releaseLock() {
  try {
    const cur = JSON.parse(fs.readFileSync(lockFile(), "utf8")) as { pid: number };
    if (cur.pid === process.pid) fs.rmSync(lockFile(), { force: true });
  } catch {
    /* not ours */
  }
}

/** Another process holds the autopilot. */
export function runningElsewhere(): boolean {
  try {
    const cur = JSON.parse(fs.readFileSync(lockFile(), "utf8")) as { pid: number; at: number };
    return cur.pid !== process.pid && Date.now() - cur.at < 3 * 60_000;
  } catch {
    return false;
  }
}

ap.tick = tick;

export function stopAutopilot() {
  if (ap.timer) clearInterval(ap.timer);
  ap.timer = null;
}

export function autopilotRunning(): boolean {
  return Boolean(ap.timer);
}

export function nextScanAt(): number | undefined {
  const d = biz();
  if (!d.autopilot.enabled) return undefined;
  return (d.status.lastScanAt ?? 0) + d.autopilot.scanEveryMin * 60_000;
}

/** One pass: follow finished jobs, post what's due, refresh stats, scan when it's time. */
export async function tick(): Promise<void> {
  if (ap.busy || !holdLock()) return;
  ap.busy = true;
  try {
    syncAccounts();
    followJobs();
    await postDue();
    const d = biz();
    if (Date.now() - (d.status.lastStatsAt ?? 0) > STATS_EVERY_MS) {
      await refreshStats();
      tuneWorkspaces();
    }
    // Accounts' own numbers: new ones right away, the rest every 12 hours.
    await refreshProfiles();
    if (d.autopilot.enabled && d.autopilot.rssEveryMin > 0 && Date.now() - (d.status.lastRssAt ?? 0) >= d.autopilot.rssEveryMin * 60_000) await checkFeeds();
    const next = nextScanAt();
    if (next !== undefined && Date.now() >= next) await scan();
  } catch (err) {
    bizLog(`Autopilot: ${(err as Error).message}`, "warn");
  } finally {
    ap.busy = false;
  }
}

/** Your connected YouTube channel shows up as an account by itself. */
export function syncAccounts() {
  if (!ytConnected()) return;
  const ch = ytStatus("").channel;
  if (!ch) return;
  const id = `youtube:${ch.id}`;
  if (biz().accounts.some((a) => a.id === id)) return;
  mutate((d) => {
    d.accounts.push({ id, platform: "youtube", name: ch.title, handle: ch.handle, avatar: ch.thumbnail, creatorIds: [], dailyLimit: 4, addedAt: Date.now() });
  });
}

const jobsToday = () => Object.values(biz().jobs).filter((j) => localDay(j.startedAt) === localDay(Date.now())).length;

/** The best active campaign for a creator. */
export function campaignFor(creatorId: string): Campaign | undefined {
  return biz()
    .campaigns.filter((k) => campaignOpen(k) && k.creatorIds.includes(creatorId))
    .sort((a, b) => b.ratePer1k - a.ratePer1k)[0];
}

/** Look for new VODs and start jobs for the best ones the autopilot may take. */
export async function scan(opts: { manual?: boolean } = {}): Promise<{ started: number; looked: number }> {
  if (ap.scanning) return { started: 0, looked: 0 };
  ap.scanning = true;
  try {
    mutate((d) => {
      d.status.lastScanAt = Date.now();
      d.status.lastError = undefined;
    });
    const d = biz();
    const opps = await scoutTracked();
    let room = d.autopilot.maxJobsPerDay - jobsToday();
    let started = 0;
    for (const o of opps) {
      if (room <= 0) break;
      const c = d.creators.find((x) => x.id === o.creatorId);
      if (!c?.autopilot || o.blocked || !o.vod) continue;
      startVodJob(c, o.vod, o.campaign?.id);
      started++;
      room--;
    }
    // Fast lane: clips viewers made in the last few hours become shorts right away.
    if (room > 0) started += await clipLane(room);
    if (opts.manual || started) bizLog(`Scan: ${opps.length} creators checked, ${started} new job${started === 1 ? "" : "s"}${room <= 0 ? " (daily limit reached)" : ""}`);
    return { started, looked: opps.length };
  } catch (err) {
    mutate((d) => {
      d.status.lastError = (err as Error).message;
    });
    throw err;
  } finally {
    ap.scanning = false;
  }
}

export interface JobPlan {
  options: Partial<JobOptions>;
  workspaceId?: string;
  /** A setting tried on purpose this time, so the tuner can compare. */
  variant?: Variant;
}

/**
 * Job options for a creator: the autopilot's defaults, then their workspace's
 * style (the researched guide, or what the tuner settled on), then the
 * campaign's rules, which are hard limits (a length window inside them).
 */
export function planJob(c: Creator, campaign: Campaign | undefined, extra: Partial<JobOptions> = {}, explore = true): JobPlan {
  const d = biz();
  const o = d.autopilot.options;
  const rules = campaign?.rules ?? {};
  const ws = workspaceOf(d.workspaces, c.id);
  const wp = ws ? workspaceOptions(ws, explore ? Math.random : () => 1) : undefined;
  const wo = wp?.options ?? {};
  const learned = directionFrom(lessons(d.posts, c.id), c.name);
  const direction = [rules.notes, wo.instructions, learned].filter(Boolean).join(" ").slice(0, 900);
  let minSec = wo.minSec ?? o.minSec;
  let maxSec = wo.maxSec ?? o.maxSec;
  if (rules.minSec !== undefined) minSec = Math.max(minSec ?? rules.minSec, rules.minSec);
  if (rules.maxSec !== undefined) maxSec = Math.min(maxSec ?? rules.maxSec, rules.maxSec);
  if (minSec !== undefined && maxSec !== undefined && maxSec < minSec + 3) {
    // The style's window doesn't fit the campaign's: the campaign wins.
    minSec = rules.minSec ?? o.minSec;
    maxSec = rules.maxSec ?? o.maxSec;
  }
  return {
    options: {
      ...o,
      ...(wo.captionStyle ? { captionStyle: wo.captionStyle } : {}),
      ...(wo.teaser !== undefined ? { teaser: wo.teaser } : {}),
      name: c.handle.replace(/[^\w-]+/g, "").slice(0, 40) || undefined,
      count: d.autopilot.shortsPerVod,
      minSec,
      maxSec,
      instructions: direction || o.instructions,
      watermark: rules.watermark ?? o.watermark,
      disclosure: rules.disclosure,
      vocabulary: [c.name, ...(c.vocabulary ?? [])].filter(Boolean),
      publish: undefined,
      ...extra,
    },
    workspaceId: ws?.id,
    variant: wp?.variant,
  };
}

export function startVodJob(c: Creator, vod: Vod, campaignId?: string, via?: string): JobState {
  const campaign = campaignId ? biz().campaigns.find((k) => k.id === campaignId) : campaignFor(c.id);
  const plan = planJob(c, campaign);
  const job = createJob({ ...plan.options, url: vod.url });
  enqueue(job.id);
  mutate((d) => {
    d.jobs[job.id] = { creatorId: c.id, campaignId: campaign?.id, workspaceId: plan.workspaceId, variant: plan.variant, vodId: vod.id, startedAt: Date.now() };
    const x = d.creators.find((y) => y.id === c.id);
    if (x) x.seenVods = [vod.id, ...(x.seenVods ?? []).filter((v) => v !== vod.id)].slice(0, 100);
  });
  const trying = plan.variant ? `; trying ${plan.variant.knob === "length" ? `${plan.variant.value} s clips` : plan.variant.knob === "coldOpen" ? (plan.variant.value === "true" ? "a cold open" : "no cold open") : `${plan.variant.value} captions`} to compare` : "";
  bizLog(`Clipping ${c.name}${via ? ` (${via})` : ""}: "${vod.title.slice(0, 80)}"${campaign ? ` for ${campaign.name}` : ""}${trying}`);
  return job;
}

/** Read creators' upload feeds and clip what's new (within the daily limit). */
export async function checkFeeds(manual = false): Promise<{ checked: number; started: number; waiting: string[] }> {
  mutate((d) => (d.status.lastRssAt = Date.now()));
  const d = biz();
  const room = Math.max(0, d.autopilot.maxJobsPerDay - jobsToday());
  const r = await pollFeeds({ room, maxAgeHours: d.autopilot.maxVodAgeHours, start: (c, vod) => startVodJob(c, vod, undefined, "new upload") });
  if (manual || r.started) bizLog(`Feeds: ${r.checked} read, ${r.started} new upload${r.started === 1 ? "" : "s"} clipped${r.waiting.length ? `; waiting: ${r.waiting.slice(0, 3).join("; ")}` : ""}`);
  return r;
}

/** Twitch clips viewers made in the last 6 hours, most viewed first, each turned into one short. */
async function clipLane(room: number): Promise<number> {
  if (!twitchCreds()) return 0;
  const d = biz();
  const min = Number(process.env.CF_CLIP_LANE_MIN_VIEWS || 2000);
  let started = 0;
  for (const c of d.creators.filter((x) => x.platform === "twitch" && x.autopilot && x.platformId)) {
    if (started >= room) break;
    const campaign = campaignFor(c.id);
    if (!campaign && c.permission !== "allowed") continue;
    if (!c.clipLane) continue;
    const since = new Date(Date.now() - 6 * 3600_000).toISOString();
    const clips = await twitchClips(c.platformId!, since, new Date().toISOString(), 100).catch(() => []);
    for (const clip of clips.filter((x) => x.view_count >= min && !(c.seenVods ?? []).includes(`clip:${x.id}`)).slice(0, room - started)) {
      const plan = planJob(c, campaign, { count: 1, minSec: Math.min(10, Math.max(3, clip.duration - 1)), maxSec: Math.ceil(clip.duration) + 1, teaser: false, slowmo: false }, false);
      const job = createJob({ ...plan.options, url: clip.url });
      enqueue(job.id);
      mutate((dd) => {
        dd.jobs[job.id] = { creatorId: c.id, campaignId: campaign?.id, workspaceId: plan.workspaceId, vodId: `clip:${clip.id}`, startedAt: Date.now() };
        const x = dd.creators.find((y) => y.id === c.id);
        if (x) x.seenVods = [`clip:${clip.id}`, ...(x.seenVods ?? [])].slice(0, 100);
      });
      bizLog(`Fast lane: ${c.name} clip "${clip.title.slice(0, 60)}" (${clip.view_count.toLocaleString()} views on Twitch)`);
      started++;
    }
  }
  return started;
}

/** Jobs the autopilot started that have finished get their posts scheduled. */
export function followJobs() {
  const d = biz();
  for (const [jobId, meta] of Object.entries(d.jobs)) {
    if (meta.posted) continue;
    const job = getJob(jobId);
    if (!job || job.status === "failed" || job.status === "canceled") {
      mutate((dd) => (dd.jobs[jobId].posted = true));
      if (job) bizLog(`Job ${job.name} ${job.status}: ${job.error ?? "nothing to post"}`, "warn");
      continue;
    }
    if (job.status !== "done") continue;
    const n = schedulePosts(job, meta.creatorId, meta.campaignId);
    mutate((dd) => (dd.jobs[jobId].posted = true));
    bizLog(n ? `Scheduled ${n} post${n === 1 ? "" : "s"} from ${job.name}` : `Nothing from ${job.name} cleared the bar (score ≥ ${minScoreFor(meta.creatorId)}) or no account can take it`, n ? "info" : "warn");
  }
}

/** The viral score a short needs: its workspace's bar, else the autopilot's. */
export function minScoreFor(creatorId?: string): number {
  const d = biz();
  return workspaceOf(d.workspaces, creatorId)?.minScore ?? d.autopilot.minScore;
}

/**
 * The accounts a short goes to: one per platform (the same file on two
 * accounts of one platform gets them linked as duplicates). Per platform: the
 * creator's theme page, else an account of their workspace, else a general
 * account that isn't in any workspace (a workspace's accounts only post its
 * niche).
 */
export function accountsFor(creatorId: string | undefined, campaign?: Campaign): Account[] {
  const d = biz();
  const allowed = campaign?.rules.platforms?.length ? campaign.rules.platforms : PLATFORMS;
  const ws = workspaceOf(d.workspaces, creatorId);
  const grouped = new Set(d.workspaces.flatMap((w) => w.accountIds));
  const out: Account[] = [];
  for (const p of allowed) {
    const ready = d.accounts.filter((a) => a.platform === p && !a.error && publisherReady(a));
    const free = ready.filter((a) => !grouped.has(a.id));
    const mine = ws ? ready.filter((a) => ws.accountIds.includes(a.id)) : [];
    const theme = creatorId ? (mine.find((a) => a.creatorIds.includes(creatorId)) ?? free.find((a) => a.creatorIds.includes(creatorId))) : undefined;
    const pick = theme ?? mine.find((a) => !a.creatorIds.length) ?? free.find((a) => !a.creatorIds.length) ?? (creatorId ? undefined : (free[0] ?? ready[0]));
    if (pick) out.push(pick);
  }
  return out;
}

/** A post's title and caption, from its short and the campaign's rules. */
export function postText(job: Pick<JobState, "source">, short: Pick<Short, "title" | "description" | "hashtags">, platform: PostRecord["platform"], campaign?: Campaign): { title: string; caption: string } {
  const base = defaultPost(job, short);
  const description = platform === "youtube" ? base.description.replace(/\n\n#[^\n]*$/, "") : short.description;
  return { title: short.title, caption: captionFor(platform, { title: short.title, description, hashtags: short.hashtags }, campaign?.rules) };
}

/**
 * You changed a short's title, description or hashtags: its posts that haven't
 * gone out say the same, unless you'd rewritten a post by hand.
 */
export function refreshPosts(job: JobState, before: Pick<Short, "title" | "description" | "hashtags">, shortId: string): number {
  const now = job.shorts.find((s) => s.id === shortId);
  if (!now) return 0;
  const d = biz();
  return mutate((dd) => {
    let n = 0;
    for (const p of dd.posts) {
      if (p.jobId !== job.id || p.shortId !== shortId || p.status !== "scheduled") continue;
      const campaign = p.campaignId ? d.campaigns.find((k) => k.id === p.campaignId) : undefined;
      const was = postText(job, before, p.platform, campaign);
      const next = postText(job, now, p.platform, campaign);
      let changed = false;
      if (p.title === was.title && p.title !== next.title) {
        p.title = next.title;
        changed = true;
      }
      if (p.caption === was.caption && p.caption !== next.caption) {
        p.caption = next.caption;
        changed = true;
      }
      if (changed) {
        p.hook = now.hook;
        n++;
      }
    }
    return n;
  });
}

/** You deleted a short: its posts that haven't gone out go too. Returns how many. */
export function dropPosts(jobId: string, shortId: string): number {
  return mutate((d) => {
    const before = d.posts.length;
    d.posts = d.posts.filter((p) => !(p.jobId === jobId && p.shortId === shortId && (p.status === "scheduled" || p.status === "failed")));
    return before - d.posts.length;
  });
}

/** Words you fixed in a creator's VOD get spelled right in their next VODs too. Returns the creator's name. */
export function teachCreator(jobId: string, terms: string[]): string | undefined {
  const link = biz().jobs[jobId];
  const clean = terms.map((t) => t.trim()).filter((t) => t && t.length <= 40);
  if (!link || !clean.length) return undefined;
  return mutate((d) => {
    const c = d.creators.find((x) => x.id === link.creatorId);
    if (!c) return undefined;
    const have = new Set((c.vocabulary ?? []).map((v) => v.toLowerCase()));
    const add = clean.filter((t) => !have.has(t.toLowerCase()));
    if (add.length) c.vocabulary = [...(c.vocabulary ?? []), ...add].slice(-60);
    return c.name;
  });
}

/** Put a finished job's best shorts into posting slots on each account. Returns how many posts were scheduled. */
export function schedulePosts(job: JobState, creatorId?: string, campaignId?: string, shortIds?: string[]): number {
  const d = biz();
  const campaign = campaignId ? d.campaigns.find((k) => k.id === campaignId) : undefined;
  const bar = minScoreFor(creatorId);
  const shorts = job.shorts
    .filter((s) => (shortIds ? shortIds.includes(s.id) : s.score >= bar && s.qa?.ok !== false) && s.status === "done" && s.file)
    .sort((a, b) => b.score - a.score);
  const accounts = accountsFor(creatorId, campaign);
  const meta = d.jobs[job.id];
  const workspaceId = meta?.workspaceId ?? workspaceOf(d.workspaces, creatorId)?.id;
  let n = 0;
  for (const short of shorts) {
    for (const a of accounts) {
      if (d.posts.some((p) => p.jobId === job.id && p.shortId === short.id && p.accountId === a.id && p.status !== "failed")) continue;
      const taken = biz()
        .posts.filter((p) => p.accountId === a.id && p.status !== "failed")
        .map((p) => new Date(p.at).getTime());
      const at = nextSlot(taken, { hours: d.autopilot.postHours, spacingMin: d.autopilot.spacingMin, dailyLimit: a.dailyLimit });
      const post: PostRecord = {
        id: newId("pst"),
        platform: a.platform,
        accountId: a.id,
        jobId: job.id,
        shortId: short.id,
        creatorId,
        campaignId: campaign?.id,
        ...postText(job, short, a.platform, campaign),
        status: "scheduled",
        at: new Date(at).toISOString(),
        views: 0,
        category: short.category,
        score: short.score,
        hook: short.hook,
        teaser: Boolean(short.teaser),
        workspaceId,
        durationSec: short.duration,
        captionStyle: job.options.captionStyle,
        variant: meta?.variant,
      };
      mutate((dd) => dd.posts.push(post));
      n++;
    }
  }
  return n;
}

/** "Will it pass?": a post checked against its campaign's rules, with its short and account as they are now. */
export function checkFor(p: PostRecord, now = Date.now()): Verdict {
  const d = biz();
  const job = getJob(p.jobId);
  const a = d.accounts.find((x) => x.id === p.accountId);
  return checkPost({
    post: p,
    campaign: p.campaignId ? d.campaigns.find((k) => k.id === p.campaignId) : undefined,
    short: job?.shorts.find((s) => s.id === p.shortId),
    options: job?.options,
    account: a,
    accountReady: a ? publisherReady(a) : undefined,
    posts: d.posts,
    now,
  });
}

/** Upload what's due. YouTube goes up early and publishes itself at its time; the others post at their time. */
export async function postDue(limit = 3): Promise<number> {
  const d = biz();
  const now = Date.now();
  const due = d.posts
    .filter((p) => p.status === "scheduled" && (!d.autopilot.approvePosts || p.approved))
    .filter((p) => {
      const t = new Date(p.at).getTime();
      if (p.platform === "youtube" && d.autopilot.privacy === "public") return true;
      return t <= now;
    })
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, limit);
  let done = 0;
  for (const p of due) {
    const a = d.accounts.find((x) => x.id === p.accountId);
    const job = getJob(p.jobId);
    const short = job?.shorts.find((s) => s.id === p.shortId);
    const set = (patch: Partial<PostRecord>) =>
      mutate((dd) => {
        const x = dd.posts.find((y) => y.id === p.id);
        if (x) Object.assign(x, patch);
      });
    // Being rendered again after an edit: it goes out on a later tick, with the new cut.
    if (short && (short.status === "queued" || short.status === "rendering")) continue;
    if (!a || !job || !short?.file || short.status === "failed") {
      set({ status: "failed", error: !a ? "The account was removed" : short?.status === "failed" ? `The short didn't render: ${short.error ?? "render it again"}` : "The short is gone" });
      continue;
    }
    if (!publisherReady(a)) {
      set({ status: "failed", error: `${PLATFORM_NAME[a.platform]} isn't connected` });
      continue;
    }
    // A campaign post its reviewer would reject earns nothing and uses up a slot: hold it and say why.
    if (p.campaignId && !p.override) {
      const why = rejection(checkFor(p, now));
      if (why) {
        set({ status: "failed", error: why });
        bizLog(`Held back ${job.name}/${short.id} for ${a.name}: ${why}`, "warn");
        continue;
      }
    }
    set({ status: "uploading", error: undefined });
    const t = new Date(p.at).getTime();
    const publishAt = p.platform === "youtube" && t > now + 2 * 60_000 ? p.at : undefined;
    try {
      const res = await postTo(a, insideJob(job.id, short.file), { title: p.title, caption: p.caption, tags: short.hashtags, privacy: d.autopilot.privacy, publishAt, language: job.analysis.transcript?.language });
      set({ status: "posted", remoteId: res.remoteId, url: res.url, postedAt: publishAt ? t : Date.now(), error: res.note });
      mirrorToJob(job, short, p, res.remoteId, res.url, publishAt);
      bizLog(`Posted ${job.name}/${short.id} to ${a.name} (${PLATFORM_NAME[a.platform]})${publishAt ? `, goes live ${new Date(t).toLocaleString()}` : ""}`);
      const k = p.campaignId ? d.campaigns.find((x) => x.id === p.campaignId) : undefined;
      if (k?.submitWithinMin && !publishAt) bizLog(`Submit to ${k.name} within ${k.submitWithinMin} min: ${res.url ?? res.remoteId}`, "warn");
      done++;
    } catch (err) {
      const msg = (err as Error).message;
      set({ status: "failed", error: msg });
      if (err instanceof AuthError)
        mutate((dd) => {
          const x = dd.accounts.find((y) => y.id === a.id);
          if (x) x.error = msg;
        });
      bizLog(`Posting to ${a.name} failed: ${msg}`, "warn");
    }
  }
  return done;
}

/** Post one scheduled post right away (after you approved it). */
export async function postNow(id: string): Promise<void> {
  for (let i = 0; i < 20 && ap.busy; i++) await new Promise((r) => setTimeout(r, 500));
  const p = biz().posts.find((x) => x.id === id);
  if (!p || p.status !== "scheduled") return;
  const others = biz().posts.filter((x) => x.status === "scheduled" && x.id !== id && new Date(x.at).getTime() <= Date.now());
  // Post only this one: push the others back a moment.
  mutate((d) => d.posts.forEach((x) => others.some((o) => o.id === x.id) && (x.at = new Date(Date.now() + 60_000).toISOString())));
  ap.busy = true;
  try {
    await postDue(1);
  } finally {
    ap.busy = false;
  }
}

/** YouTube posts also show on the short in the job's dashboard. */
function mirrorToJob(job: JobState, short: Short, p: PostRecord, videoId: string, url: string | undefined, publishAt?: string) {
  if (p.platform !== "youtube") return;
  update(job.id, (s) => {
    const sh = s.shorts.find((x) => x.id === short.id);
    if (sh) sh.youtube = { status: publishAt ? "scheduled" : "posted", progress: 1, privacy: biz().autopilot.privacy, publishAt, title: p.title, videoId, url, postedAt: Date.now(), note: "Posted by the autopilot" };
  });
}

/** Fresh view counts for everything posted in the last 30 days. */
export async function refreshStats(): Promise<number> {
  mutate((d) => (d.status.lastStatsAt = Date.now()));
  const d = biz();
  const recent = d.posts.filter((p) => p.status === "posted" && p.remoteId && Date.now() - (p.postedAt ?? 0) < 30 * 86400_000 && (p.postedAt ?? 0) <= Date.now());
  const groups = new Map<string, PostRecord[]>();
  for (const p of recent) {
    const k = `${p.platform}|${p.accountId}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(p);
  }
  let n = 0;
  for (const [k, ps] of groups) {
    const [platform, accountId] = k.split("|") as [PostRecord["platform"], string];
    try {
      const stats = await statsFor(platform, accountId, ps.map((p) => p.remoteId!));
      mutate((dd) => {
        for (const p of dd.posts) {
          const s = p.remoteId ? stats.get(p.remoteId) : undefined;
          if (!s || p.accountId !== accountId) continue;
          p.views = s.views;
          p.likes = s.likes;
          p.comments = s.comments;
          p.statsAt = Date.now();
          p.metrics = { ...p.metrics, ...metricsFrom({ ...s, durationSec: p.durationSec ?? s.durationSec }) };
          n++;
        }
      });
    } catch (err) {
      bizLog(`Couldn't read ${PLATFORM_NAME[platform]} views: ${(err as Error).message}`, "warn");
    }
  }
  // YouTube's retention (how much people watch, how many swipe away) comes from its Analytics API, a day or two late.
  const yt = recent.filter((p) => p.platform === "youtube" && Date.now() - (p.postedAt ?? 0) > 36 * 3600_000);
  if (yt.length && ytAnalyticsReady()) {
    try {
      const since = Math.min(...yt.map((p) => p.postedAt ?? Date.now()));
      const ret = await ytRetention(yt.map((p) => p.remoteId!), since);
      mutate((dd) => {
        for (const p of dd.posts) {
          const r = p.platform === "youtube" && p.remoteId ? ret.get(p.remoteId) : undefined;
          if (!r) continue;
          p.metrics = { ...p.metrics, ...metricsFrom({ ...r, avgViewPct: r.avgViewPct !== undefined ? r.avgViewPct / 100 : undefined, durationSec: p.durationSec }) };
        }
      });
    } catch (err) {
      bizLog(`Couldn't read YouTube retention: ${(err as Error).message}`, "warn");
    }
  }
  return n;
}

/** Let each workspace's tuner look at the latest numbers; returns what it changed. */
export function tuneWorkspaces(now = Date.now()): TuningDecision[] {
  const d = biz();
  const all: TuningDecision[] = [];
  for (const w of d.workspaces) {
    const { tuning, changed } = tune(w, d.posts, now);
    if (!tuning.tunedAt) continue;
    mutate((dd) => {
      const x = dd.workspaces.find((y) => y.id === w.id);
      if (x) x.tuning = tuning;
    });
    for (const c of changed) bizLog(`Tuner, ${w.name}: switching to ${c.value}. ${c.why}`);
    all.push(...changed);
  }
  return all;
}
