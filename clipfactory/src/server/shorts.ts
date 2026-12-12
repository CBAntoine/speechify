import fs from "node:fs";
import path from "node:path";
import { applyFixes, cleanFixes, fixText, formatTimecode, MOMENT_MAX, MOMENT_MIN, parseMoments, searchWords } from "../lib/transcript.ts";
import type { JobState, Short, Transcript, TranscriptHit, WordFix } from "../lib/types.ts";
import { busyWithAll, enqueueShorts, getJob, log, saveNow, update } from "./jobs.ts";
import { insideJob, jobDir } from "./paths.ts";
import { momentAt, snapEdges, type MomentInput } from "./pipeline/heuristics.ts";
import { coldOpen } from "./pipeline/moment.ts";
import { audienceScore, type Signals } from "./pipeline/signals.ts";
import { exportedFiles, writeProjectFiles } from "./pipeline/ship.ts";
import { addJobFixes, learnFixes } from "./words.ts";

// Your hand on the shorts after a job ran: find any moment in what was said,
// make a short from any range, trim or retitle one, fix misheard words, or
// drop one. Only the shorts you touch are rendered again; the VOD isn't.

export class EditError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function jobFor(id: string): JobState {
  const s = getJob(id);
  if (!s) throw new EditError("No such job", 404);
  return s;
}

function readJson<T>(id: string, name: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(path.join(jobDir(id), name), "utf8")) as T;
  } catch {
    return fallback;
  }
}

export function transcriptOf(id: string): Transcript {
  return readJson<Transcript>(id, "transcript.json", { engine: "none", words: [], segments: [] });
}

const fmt = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
};

/** A job can take new or changed shorts once its VOD is in and its moments were found, and it isn't mid-run. */
function ready(s: JobState) {
  if (busyWithAll(s)) throw new EditError("The job is still running. Add or change shorts once it's done.", 409);
  if (!s.source?.media || !s.source.duration) throw new EditError("This job has no VOD yet. Run it first.", 409);
  if (!fs.existsSync(path.join(jobDir(s.id), "levels.json"))) throw new EditError("This job hasn't found its moments yet. Run it first.", 409);
}

function idle(sh: Short) {
  if (sh.status === "queued" || sh.status === "rendering") throw new EditError(`${sh.id} is rendering. Change it once it's done.`, 409);
}

function momentInputOf(s: JobState): MomentInput {
  const t = transcriptOf(s.id);
  const levels = readJson<{ seconds?: number[] }>(s.id, "levels.json", {});
  const signals = s.options.audience ? readJson<Signals | null>(s.id, "signals.json", null) : null;
  return {
    duration: s.source!.duration,
    loudness: levels.seconds ?? [],
    words: t.words,
    cuts: s.analysis.cuts,
    count: 1,
    minSec: s.options.minSec,
    maxSec: s.options.maxSec,
    sourceTitle: s.source!.title,
    audience: signals ? audienceScore(signals, s.source!.duration) : undefined,
  };
}

function checkRange(s: JobState, start: number, end: number) {
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new EditError("Give a start and an end in seconds");
  const dur = s.source!.duration;
  if (start < 0 || start >= dur) throw new EditError(`The start has to be inside the VOD (0–${fmt(dur)})`);
  if (end <= start) throw new EditError("The end has to come after the start");
  const len = Math.min(end, dur) - start;
  if (len < MOMENT_MIN || len > MOMENT_MAX) throw new EditError(`A short has to be ${MOMENT_MIN}–${MOMENT_MAX} s long (this is ${len.toFixed(1)} s)`);
}

// ── Find ─────────────────────────────────────────────────────────────

/** Where something is said in the VOD, with how hot that moment was and whether a short covers it. */
export function searchJob(id: string, query: string, limit = 60): { hits: TranscriptHit[]; words: number; engine: string } {
  const s = jobFor(id);
  const t = transcriptOf(id);
  const dur = s.source?.duration || 0;
  const heat = s.analysis.audience?.length ? s.analysis.audience : s.analysis.peaks;
  const hits = searchWords(t.words, query.slice(0, 120), { limit }).map((h) => {
    const at = dur && heat.length ? heat[Math.min(heat.length - 1, Math.floor((((h.s + h.e) / 2) / dur) * heat.length))] : undefined;
    const inShort = s.shorts.find((x) => x.start <= h.s + 0.05 && x.end >= h.e - 0.05)?.id;
    return { ...h, ...(at !== undefined ? { heat: Math.round(at * 100) / 100 } : {}), ...(inShort ? { inShort } : {}) };
  });
  return { hits, words: t.words.length, engine: t.engine };
}

// ── Add ──────────────────────────────────────────────────────────────

export interface NewShort {
  start: number;
  end: number;
  title?: string;
  hook?: string;
  /** Move the edges (a couple of seconds at most) to whole sentences. Default on. */
  snap?: boolean;
}

/** Make a short from any range of the VOD. It's rendered on its own, with the job's look. */
export function addShort(id: string, req: NewShort): { short: Short; overlaps: string[] } {
  const s = jobFor(id);
  ready(s);
  const start = Number(req.start);
  const end = Number(req.end);
  checkRange(s, start, end);
  const pick = momentAt(momentInputOf(s), start, Math.min(end, s.source!.duration), { snap: req.snap !== false, title: req.title?.slice(0, 100), hook: req.hook?.slice(0, 40) });
  const n = Math.max(0, ...s.shorts.map((x) => x.n)) + 1;
  const sid = `short_${String(n).padStart(2, "0")}`;
  const short: Short = {
    id: sid,
    n,
    title: pick.title,
    hook: pick.hook,
    reason: pick.reason,
    score: pick.score,
    description: pick.description,
    hashtags: pick.hashtags,
    start: pick.start,
    end: pick.end,
    keep: [[pick.start, pick.end]],
    deadAir: 0,
    duration: pick.end - pick.start,
    replayAt: pick.replayAt,
    teaser: s.options.teaser ? coldOpen(pick.teaser, pick.start, pick.end) : undefined,
    headline: pick.headline,
    origin: "you",
    edited: Date.now(),
    status: "planned",
    progress: 0,
    dubs: [],
  };
  fs.mkdirSync(path.join(jobDir(id), "shorts", sid), { recursive: true });
  const overlaps = s.shorts.filter((x) => x.start < short.end && x.end > short.start).map((x) => x.id);
  update(id, (st) => {
    st.shorts.push(short);
  });
  log(id, `You added ${sid}: ${fmt(short.start)}–${fmt(short.end)} "${short.title}"`, "info");
  enqueueShorts(id, [sid]);
  return { short: getJob(id)!.shorts.find((x) => x.id === sid)!, overlaps };
}

/** Shorts from typed ranges: "12:30-13:05 the clutch; 1:02:00+40". The ones that work are made; the rest come back as errors. */
export function addMoments(id: string, text: string): { added: Short[]; overlaps: string[]; errors: string[] } {
  const { moments, errors } = parseMoments(text.slice(0, 4000));
  let status = 400;
  const added: Short[] = [];
  const overlaps = new Set<string>();
  for (const m of moments.slice(0, 50)) {
    try {
      const r = addShort(id, { start: m.start, end: m.end, title: m.title, hook: m.hook });
      added.push(r.short);
      for (const o of r.overlaps) overlaps.add(o);
    } catch (err) {
      if (!(err instanceof EditError)) throw err;
      if (!added.length) status = err.status;
      errors.push(`${formatTimecode(m.start)}–${formatTimecode(m.end)}: ${err.message}`);
      if (err.status === 409 || err.status === 404) break; // the job can't take any
    }
  }
  if (!added.length) throw new EditError(errors.join(" · ") || "Give a range like 12:30-13:05", status);
  return { added, overlaps: [...overlaps].filter((o) => !added.some((a) => a.id === o)), errors };
}

// ── Edit ─────────────────────────────────────────────────────────────

export interface ShortPatch {
  start?: number;
  end?: number;
  /** Move new edges to whole sentences and words. Default off: you get exactly what you set. */
  snap?: boolean;
  title?: string;
  hook?: string;
  headline?: string;
  description?: string;
  hashtags?: string[];
}

const cleanTags = (tags: unknown): string[] | undefined =>
  Array.isArray(tags)
    ? [...new Set(tags.map((t) => String(t).replace(/^#+/, "").replace(/\s+/g, "").slice(0, 40)).filter(Boolean))].slice(0, 15)
    : undefined;

/** Trim, retitle or rewrite a short. Only what shows in the video makes it render again. */
export function editShort(id: string, shortId: string, patch: ShortPatch): { short: Short; rerender: boolean } {
  const s = jobFor(id);
  if (busyWithAll(s)) throw new EditError("The job is still running. Change its shorts once it's done.", 409);
  const sh = s.shorts.find((x) => x.id === shortId);
  if (!sh) throw new EditError("No such short", 404);
  idle(sh);
  const o = s.options;
  const next: Partial<Short> = {};
  let rerender = false;
  if (patch.start !== undefined || patch.end !== undefined) {
    ready(s);
    let start = patch.start !== undefined ? Number(patch.start) : sh.start;
    let end = patch.end !== undefined ? Number(patch.end) : sh.end;
    checkRange(s, start, end);
    end = Math.min(end, s.source!.duration);
    const input = momentInputOf(s);
    if (patch.snap) ({ start, end } = snapEdges(start, end, input.words, input.duration));
    if (Math.abs(start - sh.start) > 0.01 || Math.abs(end - sh.end) > 0.01) {
      const fresh = momentAt(input, start, end, { snap: false });
      Object.assign(next, {
        start: fresh.start,
        end: fresh.end,
        keep: [[fresh.start, fresh.end]],
        deadAir: 0,
        duration: Math.round((fresh.end - fresh.start) * 100) / 100,
        replayAt: fresh.replayAt,
        teaser: o.teaser ? coldOpen(fresh.teaser, fresh.start, fresh.end) : undefined,
        punches: undefined,
      } satisfies Partial<Short>);
      rerender = true;
    }
  }
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
  const title = text(patch.title, 100);
  const hook = text(patch.hook, 40);
  const headline = text(patch.headline, 60);
  const description = text(patch.description, 4000);
  const hashtags = cleanTags(patch.hashtags);
  if (title && title !== sh.title) {
    next.title = title;
    if (o.titleBar && !sh.headline) rerender = true;
  }
  if (hook && hook.toUpperCase() !== sh.hook) {
    next.hook = hook.toUpperCase();
    rerender = true; // on screen and on the cover
  }
  if (headline !== undefined && headline !== (sh.headline ?? "")) {
    next.headline = headline || undefined;
    if (o.titleBar) rerender = true;
  }
  if (description !== undefined && description !== sh.description) next.description = description;
  else if (description === undefined) {
    // The description the factory wrote ("<title> — from <stream> at 0:52.") follows a new title
    // or a trim. Text you wrote around it stays as it is.
    let d = sh.description;
    if (next.title && d.startsWith(`${sh.title} — from `)) d = next.title + d.slice(sh.title.length);
    const at = ` at ${fmt(sh.start)}.`;
    if (next.start !== undefined && d.endsWith(at)) d = `${d.slice(0, -at.length)} at ${fmt(next.start)}.`;
    if (d !== sh.description) next.description = d;
  }
  if (hashtags && hashtags.join(" ") !== sh.hashtags.join(" ")) next.hashtags = hashtags;
  if (!Object.keys(next).length) return { short: sh, rerender: false };
  update(id, (st) => {
    const x = st.shorts.find((y) => y.id === shortId)!;
    Object.assign(x, next, { edited: Date.now() });
  });
  writeProjectFiles(getJob(id)!);
  const what = [next.start !== undefined && `trimmed to ${fmt(next.start)}–${fmt(next.end!)}`, next.title && "new title", next.hook && "new hook", next.headline !== undefined && "new headline", description !== undefined && next.description !== undefined && "new description", next.hashtags && "new hashtags"].filter(Boolean).join(", ");
  log(id, `You changed ${shortId}: ${what}${rerender ? "; rendering it again" : ""}`, "info");
  if (rerender) enqueueShorts(id, [shortId]);
  return { short: getJob(id)!.shorts.find((x) => x.id === shortId)!, rerender };
}

/** Render one or more shorts again as they are (after a failure, or after you fixed words). */
export function renderAgain(id: string, shortIds: string[]): string[] {
  const s = jobFor(id);
  if (busyWithAll(s)) throw new EditError("The job is still running.", 409);
  ready(s);
  const ids = shortIds.filter((sid) => s.shorts.some((x) => x.id === sid && x.status !== "queued" && x.status !== "rendering"));
  if (!ids.length) throw new EditError("Nothing to render: those shorts are missing or already rendering", 404);
  enqueueShorts(id, ids);
  return ids;
}

// ── Delete ───────────────────────────────────────────────────────────

/** Drop a short and its files. The others keep their names. */
export function deleteShort(id: string, shortId: string): { removed: string[] } {
  const s = jobFor(id);
  if (busyWithAll(s)) throw new EditError("The job is still running. Delete shorts once it's done.", 409);
  const sh = s.shorts.find((x) => x.id === shortId);
  if (!sh) throw new EditError("No such short", 404);
  idle(sh);
  const removed: string[] = [];
  for (const f of exportedFiles(sh)) {
    try {
      fs.rmSync(insideJob(id, f), { force: true });
      removed.push(f);
    } catch {
      /* already gone */
    }
  }
  fs.rmSync(path.join(jobDir(id), "shorts", sh.id), { recursive: true, force: true });
  update(id, (st) => {
    st.shorts = st.shorts.filter((x) => x.id !== shortId);
    st.shipped = st.shorts.filter((x) => x.status === "done").length;
    if (st.live.shortId === shortId) st.live = { ...st.live, shortId: undefined };
  });
  writeProjectFiles(getJob(id)!);
  saveNow(id);
  log(id, `You deleted ${shortId} ("${sh.title}")`, "info");
  return { removed };
}

// ── Fix words ────────────────────────────────────────────────────────

export interface FixResult {
  /** Places in the transcript that changed. */
  changed: number;
  /** Shorts that show the fixed words, now rendering again. */
  shorts: string[];
  /** Remembered for every VOD from now on. */
  learned: boolean;
}

/**
 * Put right a misheard word or name everywhere in this job: the transcript,
 * titles, hooks and descriptions. Shorts that show it render again. With
 * `remember`, every future transcript gets the same fix.
 */
export function fixWords(id: string, fixes: WordFix[], opts: { remember?: boolean; render?: boolean } = {}): FixResult {
  const s = jobFor(id);
  if (busyWithAll(s)) throw new EditError("The job is still running. Fix words once it's done.", 409);
  if (s.shorts.some((x) => x.status === "queued" || x.status === "rendering")) throw new EditError("Some shorts are rendering. Fix words once they're done.", 409);
  const clean = cleanFixes(fixes);
  if (!clean.length) throw new EditError('Say what to fix, e.g. {"from": "kai sennat", "to": "Kai Cenat"}');
  const t = transcriptOf(id);
  const { words, changed } = applyFixes(t.words, clean);
  if (changed) {
    fs.writeFileSync(path.join(jobDir(id), "transcript.json"), JSON.stringify({ ...t, words }));
  }
  const near = (sh: Short) => t.words.filter((w) => w.e > sh.start - 0.5 && w.s < sh.end + 0.5);
  const affected: string[] = [];
  update(id, (st) => {
    if (st.analysis.transcript && changed) st.analysis.transcript.fixed = (st.analysis.transcript.fixed ?? 0) + changed;
    // The fixed spelling primes Whisper if this job is ever run again.
    const terms = clean.map((f) => f.to).filter((v) => /[\p{Lu}\d]/u.test(v) && v.length <= 40);
    if (terms.length) st.options.vocabulary = [...new Set([...(st.options.vocabulary ?? []), ...terms])].slice(0, 40);
    // What's in the picture: the hook always, the title bar (headline, else title) only when it's on.
    const onScreen = (x: Pick<Short, "title" | "hook" | "headline">) => `${x.hook}\n${st.options.titleBar ? (x.headline ?? x.title) : ""}`;
    for (const sh of st.shorts) {
      const before = onScreen(sh);
      sh.title = fixText(sh.title, clean);
      sh.hook = fixText(sh.hook, clean).toUpperCase();
      if (sh.headline) sh.headline = fixText(sh.headline, clean);
      sh.description = fixText(sh.description, clean);
      if (before !== onScreen(sh) || applyFixes(near(sh), clean).changed) affected.push(sh.id);
    }
  });
  addJobFixes(id, clean);
  const learned = opts.remember !== false;
  if (learned) learnFixes(clean);
  writeProjectFiles(getJob(id)!);
  log(id, `Fixed ${clean.map((f) => `"${f.from}" → "${f.to}"`).join(", ")}: ${changed} place${changed === 1 ? "" : "s"}${learned ? ", remembered for next time" : ""}`, "info");
  let canRender = opts.render !== false && affected.length > 0;
  try {
    if (canRender) ready(getJob(id)!);
  } catch {
    canRender = false;
  }
  const render = canRender ? affected : [];
  if (render.length) enqueueShorts(id, render);
  return { changed, shorts: render, learned };
}
