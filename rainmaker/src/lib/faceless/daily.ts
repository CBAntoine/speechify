import "server-only";
import { randomUUID } from "node:crypto";
import { deleteAssets } from "@/lib/assets";
import { localClock } from "@/lib/background/plan";
import { brainFactsOf, statusOf } from "@/lib/brain-words";
import { describeError } from "@/lib/claude/client";
import { integrations } from "@/lib/config";
import { DEFAULT_VOICEOVER_VOICE, ElevenError } from "@/lib/elevenlabs/client";
import { HttpError } from "@/lib/http";
import { getRec, patchRec } from "@/lib/records";
import { pushActivity } from "@/lib/repo";
import { readDb, update } from "@/lib/store";
import type { DailyVideos, Db, FacelessScene, FacelessVideo } from "@/lib/types";
import { clipRateNow, xaiEnabled } from "@/lib/xai/video";
import {
  DAILY_FROM,
  DAILY_RETRY_MIN,
  DAILY_TRIES,
  DAILY_WAITING,
  dailyChange,
  dailyConfig,
  dailyCost,
  dailyDue,
  dailyNeed,
  dailyNeeds,
  DAILY_KEEP_DAYS,
  dailyToRemove,
  dailyToTidy,
  dailyWaiting,
  madeCount,
  makingText,
  rememberSubject,
  retryWait,
  startFailed,
  waitingNote,
  type DailyConfig,
  type DailyReady,
  type DailyView,
} from "./daily-plan";
import { clipScene, deleteVideo, makeVideo, MAX_VIDEOS, pictureScene, rewordVideo, topicIdeas, voiceScene } from "./make";
import { mediaStatus } from "./plan";
import { pexelsEnabled } from "./stock";

// The daily video. Once a day, from 5 in the morning (the owner's time),
// Rainmaker picks a subject, writes an original script, and makes its voice
// and its clips or pictures. The finished video then waits for the owner's
// OK: nothing is posted from here.
//
// It's made a step at a time. The background check (lib/background/check.ts)
// runs a step every half hour while the app is closed, and the app runs one
// every minute or two while it's open; a step does what fits in its time and
// the next one carries on, so a clip Grok is still drawing is collected
// later and never paid for twice. Only one step runs at a time.
//
// What keeps it from running up a bill or filling the database: one video a
// day, none while three wait unposted, each video's own clip budget
// (lib/faceless/plan.ts), and the voice and clips of a posted daily video
// are removed two days after it went up.

const KIND = "daily";
const LEASE = "lease";
/** A step holds the lease this long past its last sign of life. */
const LEASE_MS = 4 * 60_000;
/** A video is only started when there's this long left: picking a subject and writing the script take a minute or so. */
const BEGIN_MIN_MS = 150_000;
/** A clip is only ordered when there's this long left to collect it in. */
const START_MIN_MS = 60_000;
/** How long between asking Grok how the clips are coming along. */
const ROUND_MS = 7_000;
const VOICE = DEFAULT_VOICEOVER_VOICE;

interface Lease {
  by: string;
  until: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const iso = () => new Date().toISOString();
const dot = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const words = (err: unknown) => dot(err instanceof HttpError || err instanceof ElevenError ? err.message : describeError(err));

async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    })
  );
}

async function takeLease(by: string): Promise<boolean> {
  let mine = false;
  await patchRec<Lease>(KIND, LEASE, (cur) => {
    mine = !cur || cur.by === by || cur.until < Date.now();
    return mine ? { by, until: Date.now() + LEASE_MS } : undefined;
  });
  return mine;
}

async function dropLease(by: string): Promise<void> {
  await patchRec<Lease>(KIND, LEASE, (cur) => (cur?.by === by ? { by, until: 0 } : undefined)).catch(() => undefined);
}

/** A step is running right now. */
export async function dailyBusy(): Promise<boolean> {
  const l = await getRec<Lease>(KIND, LEASE).catch(() => undefined);
  return Boolean(l && l.until > Date.now());
}

function setDaily<T>(fn: (d: DailyVideos, db: Db) => T): Promise<T> {
  return update((db) => {
    const f = (db.faceless ??= { formats: [], videos: [] });
    const d = (f.daily ??= { ...dailyConfig(undefined) });
    return fn(d, db);
  });
}

/** Nothing is being made any more. */
function notMaking(x: DailyVideos) {
  x.makingId = x.tries = x.triedAt = x.endNote = undefined;
}

function connected(db: Pick<Db, "brain">): DailyReady {
  const i = integrations();
  return { writer: statusOf(brainFactsOf(db.brain, i)).writes, voice: i.elevenlabs, grok: xaiEnabled(), stock: pexelsEnabled() };
}

export interface DailyResult {
  /**
   * off: not switched on. busy: another step is running. idle: nothing is due.
   * needs: something isn't connected. waiting: too many wait unposted.
   * making: one is part made and carries on with the next step.
   * ready: it's made. stopped: it couldn't be started or finished.
   */
  status: "off" | "busy" | "idle" | "needs" | "waiting" | "making" | "ready" | "stopped";
  videoId?: string;
  note?: string;
}

/**
 * One step: start today's video if it's due (or `force`: make one now), or
 * carry on with the one being made. Takes at most `budgetMs`.
 */
export async function dailyStep(opts: { budgetMs?: number; force?: boolean } = {}): Promise<DailyResult> {
  const started = Date.now();
  const left = () => (opts.budgetMs ?? 240_000) - (Date.now() - started);
  const me = randomUUID();
  if (!(await takeLease(me))) return { status: "busy" };
  const keep = () => takeLease(me).then(() => undefined, () => undefined);
  try {
    const db = await readDb();
    const d = db.faceless?.daily;
    const cfg = dailyConfig(d);
    let videoId = d?.makingId;
    if (videoId && !db.faceless?.videos.some((v) => v.id === videoId)) {
      // Deleted while it was being made.
      const gone = videoId;
      await setDaily((x) => {
        if (x.makingId === gone) notMaking(x);
      });
      videoId = undefined;
    }
    if (videoId) {
      if (!opts.force && retryWait(d?.triedAt, Date.now())) return { status: "making", videoId };
      return await carryOn(videoId, left, keep, d?.endNote);
    }
    const now = Date.now();
    const day = opts.force ? localClock(now, db.profile.timeZone).day : cfg.on ? dailyDue(now, db.profile.timeZone, d?.day) : undefined;
    if (!day) return { status: cfg.on ? "idle" : "off" };
    if (!opts.force && d?.startFails?.day === day && retryWait(d.startFails.at, now)) return { status: "idle" };
    // Not enough of this check left to write a script in: the next one starts it.
    if (left() < BEGIN_MIN_MS) return { status: "idle" };
    // Claimed before anything is made, so a day never gets two by accident, and a day when
    // something is missing costs one look at the whole document, not one with every check.
    await setDaily((x) => {
      x.day = day;
      x.starting = me;
    });
    const begun = await begin(day, cfg, me);
    if ("result" in begun) return begun.result;
    await keep();
    return await carryOn(begun.videoId, left, keep);
  } catch (err) {
    console.error("[rainmaker] daily video", err);
    const note = `The daily video hit a problem: ${words(err)}`;
    await setDaily((x) => {
      x.note = note;
      x.noteAt = iso();
      x.noteFor = x.makingId;
      if (!x.makingId) return;
      // Counted like a step that got nowhere, so a problem that keeps coming back ends it.
      x.tries = (x.tries ?? 0) + 1;
      x.triedAt = x.noteAt;
      if (x.tries >= DAILY_TRIES) notMaking(x);
    }).catch(() => undefined);
    return { status: "stopped", note };
  } finally {
    await dropLease(me);
  }
}

/** Pick a subject and write the script. `me`: this step's mark, saved as `starting` when the day was claimed. */
async function begin(day: string, cfg: DailyConfig, me: string): Promise<{ videoId: string } | { result: DailyResult }> {
  let db = await readDb();
  const needs = dailyNeeds(cfg, connected(db));
  if (needs) return { result: { status: "needs", note: needs } };
  if (await tidyDaily().catch(() => 0)) db = await readDb();
  let videos = db.faceless?.videos ?? [];
  const waiting = dailyWaiting(videos);
  if (waiting.length >= DAILY_WAITING) return { result: { status: "waiting", note: waitingNote(waiting.length) } };
  if (videos.length >= MAX_VIDEOS) {
    // The list is full: the daily video posted longest ago makes room (it stays on YouTube).
    const old = dailyToRemove(videos);
    if (old) await deleteVideo(old.id).catch(() => undefined);
    videos = (await readDb()).faceless?.videos ?? [];
    if (videos.length >= MAX_VIDEOS) {
      const note = `You have ${MAX_VIDEOS} videos saved, so the daily video couldn't be added. Delete ones you've posted to make room.`;
      await setDaily((x) => {
        x.note = note;
        x.noteAt = iso();
        x.noteFor = undefined;
      });
      return { result: { status: "stopped", note } };
    }
  }
  // A format deleted since it was picked: the classic explainer stands in.
  const formatId = cfg.formatId && db.faceless?.formats.some((f) => f.id === cfg.formatId) ? cfg.formatId : undefined;
  let video: FacelessVideo;
  try {
    const idea = (await topicIdeas(formatId, 3, cfg.about, db.faceless?.daily?.subjects))[0];
    if (!idea) throw new HttpError(502, "No new subject came back");
    video = await makeVideo(
      { formatId, topic: idea.topic, angle: idea.angle, notes: cfg.about ? `What the channel is about: ${cfg.about}` : undefined, length: "short", visuals: cfg.visuals, style: cfg.style, voiceId: cfg.voiceId, music: cfg.music },
      { daily: day }
    );
  } catch (err) {
    const why = words(err);
    const note = await setDaily((x, d) => {
      const fails = startFailed(x.startFails, day, iso());
      // Switched off (this one was asked for with Make one now), nothing tries again by itself: the note mustn't promise it.
      const again = dailyConfig(x).on && fails.n < DAILY_TRIES;
      x.startFails = fails;
      if (x.starting === me) x.starting = undefined;
      // Due again: a later check has another go.
      if (again) x.day = undefined;
      // Asked for with Make one now before the morning's start time: the next try by itself is then.
      const early = localClock(Date.now(), d.profile.timeZone).hour < DAILY_FROM;
      x.note = `The daily video couldn't be started: ${why}${again ? (early ? ` Rainmaker tries again from ${DAILY_FROM}:00.` : " Rainmaker tries again in a few minutes.") : ""}`;
      x.noteAt = fails.at;
      x.noteFor = undefined;
      return x.note;
    });
    return { result: { status: "stopped", note } };
  }
  // makeVideo rewords once when a line matches the model video; one more go before the owner is asked.
  if (video.copied.length) await rewordVideo(video.id).catch(() => undefined);
  const going = await setDaily((x) => {
    x.subjects = rememberSubject(x.subjects, video.topic);
    x.startFails = undefined;
    // Switched off while the script was being written: it stops here, with the script, before any voice or clip is paid for.
    if (x.starting !== me) return false;
    notMaking(x);
    x.starting = undefined;
    x.makingId = video.id;
    x.tries = 0;
    x.note = x.noteAt = x.noteFor = undefined;
    return true;
  });
  return going ? { videoId: video.id } : { result: { status: "off", videoId: video.id } };
}

/** What a problem means for the video: stop here, this scene needs the owner, try again later, or nothing. */
function judge(err: unknown): "stop" | "scene" | "later" | "skip" {
  if (err instanceof HttpError) {
    if (err.status === 409) return "skip";
    // The video's clip budget, the xAI account's credits, clip storage, Grok not connected.
    if (err.status === 402 || err.status === 507 || err.status === 503) return "stop";
    // The safety filter, no photo for the search words, nothing to show.
    if (err.status === 422 || err.status === 404 || err.status === 400) return "scene";
    return "later";
  }
  // ElevenLabs: out of credits, a refused key, a plan without this.
  if (err instanceof ElevenError && (err.status === 400 || err.status === 401 || err.status === 402 || err.status === 403)) return "stop";
  return "later";
}

/**
 * Make what's still missing of a video, as far as the time allows. `closing`:
 * an earlier step found that it needs the owner (this is what they'll be
 * told) while clips were still being drawn. Nothing more is made then; the
 * clips already ordered are collected, because they're paid for either way.
 */
async function carryOn(videoId: string, left: () => number, keep: () => Promise<void>, closing?: string): Promise<DailyResult> {
  /** The video as saved now, unless it was deleted or the owner switched daily videos off meanwhile. */
  const load = async (): Promise<FacelessVideo | undefined> => {
    const db = await readDb();
    return db.faceless?.daily?.makingId === videoId ? db.faceless.videos.find((v) => v.id === videoId) : undefined;
  };
  const v0 = await load();
  if (!v0) return { status: "idle" };
  const roomy = left() > 90_000;
  const before = madeCount(v0, VOICE);
  // The clips being drawn as this step begins: one ordered during it isn't a step that got nowhere.
  const jobsBefore = new Set(v0.scenes.flatMap((s) => (s.clipJob ? [s.clipJob.startedAt] : [])));
  let stop = "";
  let scene = "";
  let later = "";
  const skip = new Set<string>();
  const problem = (s: FacelessScene, err: unknown) => {
    const kind = judge(err);
    if (kind === "skip") return;
    skip.add(s.id);
    if (kind === "stop") stop ||= words(err);
    else if (kind === "scene") scene ||= words(err);
    else later ||= words(err);
  };

  // 1. The voice, a few scenes at a time. It comes first: each clip is made as long as its scene's narration.
  const st0 = mediaStatus(v0, VOICE);
  if (!closing && st0.needsVoice.length) {
    await pool(st0.needsVoice, 3, async (s) => {
      if (stop || later || left() < 25_000) return;
      try {
        await voiceScene(videoId, s.id);
      } catch (err) {
        problem(s, err);
      }
    });
    await keep();
  }

  // 2. The clips or pictures, once every scene has its voice.
  let v = await load();
  if (v && !stop && (closing || !mediaStatus(v, VOICE).needsVoice.length)) {
    if (v.visuals === "animated") {
      for (;;) {
        v = await load();
        if (!v) break;
        const todo = mediaStatus(v, VOICE).needsPicture.filter((s) => !skip.has(s.id));
        // Order clips only while there's time to collect them; after a stop, only collect what's being made (it's paid for).
        const order = !closing && !stop && left() > START_MIN_MS;
        const round = todo.filter((s) => (s.clipJob ? s.clipJob.from === s.visual || order : order));
        if (!round.length) break;
        await pool(round, 4, async (s) => {
          // Once something says stop (out of credits, the budget), nothing more is ordered this round either.
          if (stop && !s.clipJob) return;
          try {
            await clipScene(videoId, s.id, { wait: 0, resume: !order });
          } catch (err) {
            problem(s, err);
          }
        });
        await keep();
        if (left() < 20_000) break;
        await sleep(ROUND_MS);
      }
    } else if (!closing && v.visuals !== "text") {
      const ai = v.visuals === "ai";
      // An AI picture can take most of two minutes; a stock photo, seconds.
      await pool(mediaStatus(v, VOICE).needsPicture, ai ? 2 : 3, async (s) => {
        if (stop || later || left() < (ai ? 125_000 : 30_000)) return;
        try {
          await pictureScene(videoId, s.id);
          await keep();
        } catch (err) {
          problem(s, err);
        }
      });
    }
  }

  const v1 = await load();
  if (!v1) return { status: "idle" };
  const title = v1.title;
  if (mediaStatus(v1, VOICE).ready) {
    await setDaily((x, db) => {
      if (x.makingId !== videoId) return;
      notMaking(x);
      x.note = x.noteAt = x.noteFor = undefined;
      pushActivity(db, { kind: "system", text: `The daily video is ready to post: “${title}”` });
    });
    return { status: "ready", videoId };
  }
  const end = async (note: string): Promise<DailyResult> => {
    await setDaily((x, db) => {
      if (x.makingId !== videoId) return;
      notMaking(x);
      x.note = note;
      x.noteAt = iso();
      x.noteFor = videoId;
      pushActivity(db, { kind: "system", text: `The daily video “${title}” needs you to finish it` });
    });
    return { status: "stopped", videoId, note };
  };
  const progressed = madeCount(v1, VOICE) > before;
  const note =
    closing ||
    (stop
      ? `The daily video “${title}” is part made: ${stop} Once that's sorted, open it and tap Make the rest.`
      : scene
        ? `The daily video “${title}” is nearly made, but one scene needs you: ${scene} Then tap Make the rest.`
        : "");
  if (note) {
    if (!v1.scenes.some((s) => s.clipJob)) return end(note);
    // Clips already ordered are paid for: the next checks collect them, and then it ends with this note.
    const tries = await setDaily((x) => {
      if (x.makingId !== videoId) return DAILY_TRIES;
      x.endNote = note;
      if (progressed) x.tries = x.triedAt = undefined;
      else if (roomy) {
        x.tries = (x.tries ?? 0) + 1;
        x.triedAt = iso();
      }
      return x.tries ?? 0;
    });
    return tries >= DAILY_TRIES ? end(note) : { status: "making", videoId };
  }
  // Clips ordered in this step and still being drawn: nothing to show for it yet, but it didn't get nowhere either.
  const ordered = v1.scenes.some((s) => s.clipJob?.requestId && !jobsBefore.has(s.clipJob.startedAt));
  if (progressed || !roomy || ordered) {
    if (progressed) {
      await setDaily((x) => {
        if (x.makingId === videoId) x.tries = x.triedAt = undefined;
      });
    }
    return { status: "making", videoId };
  }
  const tries = await setDaily((x) => {
    if (x.makingId !== videoId) return 0;
    x.tries = (x.tries ?? 0) + 1;
    x.triedAt = iso();
    return x.tries;
  });
  if (tries >= DAILY_TRIES) return end(`The daily video “${title}” couldn't be finished: ${later || "its clips didn't arrive."} Open it and tap Make the rest, or delete it.`);
  return { status: "making", videoId };
}

/**
 * Remove the voice, pictures and clips of daily videos posted more than two
 * days ago. Their scripts and YouTube links stay. Returns how many videos
 * were cleared.
 */
export async function tidyDaily(): Promise<number> {
  const now = Date.now();
  if (!dailyToTidy((await readDb()).faceless?.videos ?? [], now).length) return 0;
  const freed: string[] = [];
  const n = await update((db) => {
    freed.length = 0;
    const list = dailyToTidy(db.faceless?.videos ?? [], now);
    for (const v of list) {
      // Once only: if the owner makes them again, they stay.
      v.cleared = new Date(now).toISOString();
      for (const s of v.scenes) {
        for (const id of [s.voice?.assetId, s.voice?.timingId, s.image?.assetId, s.clip?.assetId]) if (id) freed.push(id);
        delete s.voice;
        delete s.image;
        delete s.clip;
      }
    }
    return list.length;
  });
  if (freed.length) await deleteAssets(freed).catch(() => undefined);
  return n;
}

// ── For the screens ───────────────────────────────────────────

export type { DailyView };

export async function dailyView(given?: Db): Promise<DailyView> {
  const [db, busy] = await Promise.all([given ?? readDb(), dailyBusy()]);
  const d = db.faceless?.daily;
  const cfg = dailyConfig(d);
  const videos = db.faceless?.videos ?? [];
  const makingV = d?.makingId ? videos.find((v) => v.id === d.makingId) : undefined;
  const waiting = dailyWaiting(videos).filter((v) => v.id !== makingV?.id);
  // A note about a video goes once that video is finished, posted or deleted, and isn't shown while
  // Rainmaker is still working on that video (a later try may well get past the problem).
  const about = d?.noteFor ? videos.find((v) => v.id === d.noteFor) : undefined;
  const stale = Boolean(d?.noteFor) && (!about || Boolean(about.posted) || mediaStatus(about, VOICE).ready || d?.noteFor === d?.makingId);
  const clock = localClock(Date.now(), db.profile.timeZone);
  const today = clock.day;
  const have = connected(db);
  return {
    cfg,
    needs: dailyNeeds(cfg, have),
    needsWhat: dailyNeed(cfg, have),
    busy,
    making: makingV ? { id: makingV.id, title: makingV.title, text: makingText(makingV, VOICE, Boolean(d?.endNote)), retryAt: retryWait(d?.triedAt, Date.now()) ? new Date(Date.parse(d!.triedAt!) + DAILY_RETRY_MIN * 60_000).toISOString() : undefined } : undefined,
    waiting: waiting.map((v) => ({ id: v.id, title: v.title, day: v.daily ?? "", ready: mediaStatus(v, VOICE).ready, copied: v.copied.length > 0 })),
    full: waiting.length + (makingV ? 1 : 0) >= DAILY_WAITING,
    max: DAILY_WAITING,
    note: d?.note && !stale ? d.note : undefined,
    noteAt: d?.note && !stale ? d.noteAt : undefined,
    noteFor: d?.note && !stale ? d.noteFor : undefined,
    cost: dailyCost(cfg.visuals, clipRateNow()),
    today,
    startedToday: d?.day === today,
    pastStart: clock.hour >= DAILY_FROM,
    // Before the morning's start time nothing tries again by itself, so the card says when it's made, not "in a few minutes".
    startAgain: !makingV && clock.hour >= DAILY_FROM && d?.day !== today && d?.startFails?.day === today && retryWait(d.startFails.at, Date.now()),
    from: DAILY_FROM,
    keepDays: DAILY_KEEP_DAYS,
  };
}

/**
 * Save the owner's choices. Switching on never makes one on the spot: when
 * today's start time has passed, the first is tomorrow's (Make one now is a
 * tap away). Switching off also stops the one being made, where it is.
 */
export async function setDailyConfig(p: Record<string, unknown>): Promise<DailyView> {
  await update((db) => {
    const f = (db.faceless ??= { formats: [], videos: [] });
    const cur = dailyConfig(f.daily);
    const next = dailyChange(cur, p);
    if (next.formatId && !f.formats.some((x) => x.id === next.formatId)) next.formatId = undefined;
    const d: DailyVideos = { ...(f.daily ?? {}), ...next };
    if (next.on && !cur.on) {
      const due = dailyDue(Date.now(), db.profile.timeZone, d.day);
      if (due) d.day = due;
      pushActivity(db, { kind: "system", text: "Switched daily videos on" });
    }
    if (!next.on && cur.on) {
      // Also a check that's still writing the script: it stops there, before any voice or clip is made.
      notMaking(d);
      d.starting = undefined;
      pushActivity(db, { kind: "system", text: "Switched daily videos off" });
    }
    f.daily = d;
  });
  return dailyView();
}

/** One video, as saved now (the screen asks before opening one the daily maker has been working on). */
export async function dailyVideo(id: string): Promise<FacelessVideo> {
  const v = (await readDb()).faceless?.videos.find((x) => x.id === id);
  if (!v) throw new HttpError(404, "That video was deleted.");
  return v;
}
