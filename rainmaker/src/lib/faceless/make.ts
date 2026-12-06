import "server-only";
import { deleteAssets, getAsset, putAsset } from "@/lib/assets";
import { rewordCopied, studyFormat, suggestTopics, writeFacelessScript } from "@/lib/claude/faceless";
import { generateArt } from "@/lib/elevenlabs/art";
import { DEFAULT_VOICEOVER_VOICE } from "@/lib/elevenlabs/client";
import { synthesizeTimed } from "@/lib/elevenlabs/tts";
import { HttpError } from "@/lib/http";
import { newId, readDb, update } from "@/lib/store";
import type { AnimationStyle, Db, FacelessFormat, FacelessLength, FacelessScene, FacelessVideo, FacelessVisuals } from "@/lib/types";
import { budgetOverride, clipRateNow, clipStatus, downloadClip, startClip, type ClipStatus } from "@/lib/xai/video";
import { fitPicture } from "./fit";
import { cleanTags, cleanTranscript, clipBudget, clipLength, clipNeed, clipsEstimate, copiedPhrases, estimateSeconds, fingerprint, isStyle, SIZES, STYLES, targetWords, transcriptStats, usd, wordsFromAlignment } from "./plan";
import { stockPhoto } from "./stock";

// Faceless videos, server side: study a video that works (keeping its
// pattern and a fingerprint of its words, never the transcript), write
// original scripts in that format and check them for copied phrases, then
// voice and picture each scene (or animate it, with Grok). Bulky parts
// (fingerprints, word timings, audio, pictures, clips) are stored as files
// so the main data stays small.

export const MAX_FORMATS = 30;
export const MAX_VIDEOS = 100;
const MAX_SCENES = 120;

const now = () => new Date().toISOString();
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const r2 = (n: number) => Math.round(n * 100) / 100;
const positive = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined);
const oneLine = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function store(db: Db) {
  return (db.faceless ??= { formats: [], videos: [] });
}

function cleanUrl(u: unknown): string | undefined {
  if (typeof u !== "string" || !u.trim()) return undefined;
  try {
    const x = new URL(u.trim());
    return x.protocol === "https:" || x.protocol === "http:" ? x.toString().slice(0, 500) : undefined;
  } catch {
    return undefined;
  }
}

/** ElevenLabs voice ids are short letters-and-digits codes. */
function cleanVoice(v: unknown): string | undefined {
  return typeof v === "string" && /^[A-Za-z0-9]{8,40}$/.test(v) ? v : undefined;
}

function findFormat(db: Db, id: string | undefined): FacelessFormat | undefined {
  if (!id) return undefined;
  const f = db.faceless?.formats.find((x) => x.id === id);
  if (!f) throw new HttpError(404, "That format was deleted. Pick another one.");
  return f;
}

function findVideo(db: Db, id: string): FacelessVideo {
  const v = db.faceless?.videos.find((x) => x.id === id);
  if (!v) throw new HttpError(404, "That video was deleted.");
  return v;
}

function findScene(v: FacelessVideo, id: string): FacelessScene {
  const s = v.scenes.find((x) => x.id === id);
  if (!s) throw new HttpError(404, "That scene was deleted.");
  return s;
}

const mediaOf = (scenes: FacelessScene[]) => scenes.flatMap((s) => [s.image?.assetId, s.clip?.assetId, s.voice?.assetId, s.voice?.timingId]).filter((x): x is string => Boolean(x));

async function loadFingerprint(format: FacelessFormat | undefined): Promise<Set<string>> {
  if (!format?.fingerprintId) return new Set();
  const a = await getAsset(format.fingerprintId).catch(() => undefined);
  if (!a) return new Set();
  try {
    const list: unknown = JSON.parse(a.bytes.toString("utf8"));
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

const copiedIn = (scenes: { narration: string }[], print: Set<string>) => copiedPhrases(scenes.map((s) => s.narration).join(" "), print);

// ── Formats ────────────────────────────────────────────────────────────

export interface StudyRequest {
  url?: string;
  title?: string;
  transcript?: string;
  views?: number;
  durationSec?: number;
  notes?: string;
}

export async function addFormat(r: StudyRequest): Promise<FacelessFormat> {
  const title = oneLine(r.title, 200);
  if (!title) throw new HttpError(400, "Add the video's title.");
  const url = cleanUrl(r.url);
  const { text, lastStamp } = cleanTranscript(String(r.transcript ?? "").slice(0, 150_000));
  const transcript = text.slice(0, 80_000);
  const notes = String(r.notes ?? "").trim().slice(0, 2000) || undefined;
  if (transcript.length < 200 && !notes) throw new HttpError(400, "Paste the video's transcript, or describe the video in the notes.");
  // The last timestamp is when the last line starts; the video runs a moment longer.
  const durationSec = positive(r.durationSec) ?? (lastStamp ? lastStamp + 2 : undefined);
  const views = positive(r.views);
  const stats = transcriptStats(transcript, durationSec);
  const db = await readDb();
  if ((db.faceless?.formats.length ?? 0) >= MAX_FORMATS) throw new HttpError(409, `You have ${MAX_FORMATS} formats saved. Delete one you don't use, then add this one.`);
  const { name, analysis } = await studyFormat({ title, url, views, durationSec, notes, transcript: transcript || undefined, stats });
  const print = transcript ? fingerprint(transcript) : [];
  const fingerprintId = print.length ? await putAsset(Buffer.from(JSON.stringify(print)), "application/json") : undefined;
  const format: FacelessFormat = {
    id: newId("fmt"),
    name,
    source: { url, title, views, durationSec: durationSec ? Math.round(durationSec) : undefined, words: stats.words },
    stats,
    analysis,
    fingerprintId,
    createdAt: now(),
  };
  await update((db) => {
    store(db).formats.unshift(format);
  });
  return format;
}

export async function deleteFormat(id: string): Promise<void> {
  const gone = await update((db) => {
    const f = store(db);
    const i = f.formats.findIndex((x) => x.id === id);
    return i < 0 ? undefined : f.formats.splice(i, 1)[0];
  });
  if (!gone) throw new HttpError(404, "That format is already gone.");
  if (gone.fingerprintId) await deleteAssets([gone.fingerprintId]).catch(() => undefined);
}

/** A YouTube video's title and channel from YouTube's public oEmbed, to fill in the form. */
export async function youtubeInfo(raw: string): Promise<{ title?: string; channel?: string }> {
  const url = cleanUrl(raw);
  if (!url) return {};
  const u = new URL(url);
  if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/i.test(u.hostname)) return {};
  // oEmbed knows watch pages best: turn a Shorts link into one.
  const short = u.pathname.match(/^\/shorts\/([\w-]{6,20})/);
  const watch = short ? `https://www.youtube.com/watch?v=${short[1]}` : url;
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, { signal: AbortSignal.timeout(8000) }).catch(() => undefined);
  if (!res?.ok) return {};
  const j = (await res.json().catch(() => ({}))) as { title?: unknown; author_name?: unknown };
  return {
    title: typeof j.title === "string" ? j.title.slice(0, 200) : undefined,
    channel: typeof j.author_name === "string" ? j.author_name.slice(0, 100) : undefined,
  };
}

// ── Subjects and scripts ───────────────────────────────────────────────

/** `about`: what the channel is about, in the owner's words (the daily video's subjects are picked to fit it). */
export async function topicIdeas(formatId: string | undefined, count = 6, about?: string, also: string[] = []): Promise<{ topic: string; angle: string }[]> {
  const db = await readDb();
  const format = findFormat(db, formatId);
  // Nothing already made is suggested again, whatever format it was made in: a channel that repeats its
  // subjects is what YouTube calls repetitive. `also`: subjects made before whose videos have left the list.
  const made = [...new Set([...(db.faceless?.videos ?? []).map((v) => v.topic), ...also].map((t) => t.trim()).filter(Boolean))].slice(0, 250);
  return suggestTopics(format, made, clamp(Math.round(count) || 6, 1, 10), about?.trim().slice(0, 600) || undefined);
}

export interface NewVideo {
  formatId?: string;
  topic?: string;
  angle?: string;
  notes?: string;
  length?: FacelessLength;
  visuals?: FacelessVisuals;
  style?: AnimationStyle;
  voiceId?: string;
  music?: "pad" | "none";
}

const VISUAL_KINDS: FacelessVisuals[] = ["animated", "ai", "stock", "text"];

/** `mark.daily`: this is a daily video, made for that day (the owner's date). */
export async function makeVideo(r: NewVideo, mark?: { daily: string }): Promise<FacelessVideo> {
  const topic = oneLine(r.topic, 200);
  if (!topic) throw new HttpError(400, "Add a subject for the video, or tap Suggest subjects.");
  const length: FacelessLength = r.length === "long" ? "long" : "short";
  const visuals: FacelessVisuals = VISUAL_KINDS.find((k) => k === r.visuals) ?? "ai";
  const style: AnimationStyle | undefined = visuals === "animated" ? (isStyle(r.style) ? r.style : "cartoon") : undefined;
  const db = await readDb();
  const videos = db.faceless?.videos ?? [];
  if (videos.length >= MAX_VIDEOS) throw new HttpError(409, `You have ${MAX_VIDEOS} videos saved. Delete ones you've posted to make room.`);
  const format = findFormat(db, r.formatId);
  const made = videos
    .filter((v) => v.formatId === format?.id)
    .slice(0, 30)
    .map((v) => (v.angle ? `${v.topic} (${v.angle})` : v.topic));
  const pace = format?.analysis.pacing.sceneSeconds;
  const sceneSeconds = length === "short" ? clamp(pace ?? 3, 2, 5) : clamp(pace ?? 8, 6, 12);
  const hook = format?.analysis.hook.seconds;
  const hookSeconds = length === "short" ? clamp(hook ?? 3, 1, 5) : clamp(hook ?? 15, 5, 30);
  const angle = oneLine(r.angle, 300) || undefined;
  const script = await writeFacelessScript({
    format,
    topic,
    angle,
    notes: String(r.notes ?? "").trim().slice(0, 1000) || undefined,
    length,
    visuals,
    style,
    targetWords: targetWords(length, format?.stats.wpm),
    sceneSeconds,
    hookSeconds,
    made,
  });
  let scenes: FacelessScene[] = script.scenes.slice(0, MAX_SCENES).map((s) => ({ id: newId("scn"), narration: s.narration.slice(0, 1500), visual: s.visual.slice(0, 600) }));
  // Never keep the model video's wording: reword once if anything matches.
  const print = await loadFingerprint(format);
  let copied = copiedIn(scenes, print);
  if (copied.length) {
    const fixes = await rewordCopied(scenes, copied).catch(() => new Map<number, string>());
    scenes = scenes.map((s, k) => (fixes.has(k) ? { ...s, narration: fixes.get(k)!.slice(0, 1500) } : s));
    copied = copiedIn(scenes, print);
  }
  const t = now();
  const video: FacelessVideo = {
    id: newId("fv"),
    formatId: format?.id,
    topic,
    angle: script.angle || angle || "",
    length,
    visuals,
    ...(style ? { style, look: script.look || undefined, clipSpend: 0 } : {}),
    voiceId: cleanVoice(r.voiceId),
    music: r.music === "none" ? "none" : "pad",
    title: oneLine(script.titleOptions[0] ?? topic, 100),
    titleOptions: script.titleOptions.map((x) => oneLine(x, 100)),
    description: script.description.slice(0, 4500),
    tags: cleanTags(script.tags),
    scenes,
    copied,
    ...(mark?.daily ? { daily: mark.daily } : {}),
    createdAt: t,
    updatedAt: t,
  };
  await update((db) => {
    store(db).videos.unshift(video);
  });
  return video;
}

export interface VideoPatch {
  title?: string;
  description?: string;
  tags?: string[];
  music?: "pad" | "none";
  voiceId?: string | null;
  /** Animated videos: the characters and world the clips share (used for clips made from now on). */
  look?: string;
  /** The whole list, in order: edited, added (no id), removed (left out) or moved scenes. */
  scenes?: { id?: string; narration?: string; visual?: string }[];
}

export async function editVideo(id: string, p: VideoPatch): Promise<FacelessVideo> {
  const before = await readDb();
  const v0 = findVideo(before, id);
  const print = Array.isArray(p.scenes) ? await loadFingerprint(before.faceless?.formats.find((f) => f.id === v0.formatId)) : undefined;
  const freed: string[] = [];
  const video = await update((db) => {
    freed.length = 0;
    const v = findVideo(db, id);
    if (typeof p.title === "string") v.title = oneLine(p.title, 100) || v.title;
    if (typeof p.description === "string") v.description = p.description.trim().slice(0, 4500);
    if (Array.isArray(p.tags)) v.tags = cleanTags(p.tags.filter((t): t is string => typeof t === "string"));
    if (p.music === "pad" || p.music === "none") v.music = p.music;
    if (p.voiceId !== undefined) v.voiceId = cleanVoice(p.voiceId);
    if (typeof p.look === "string" && v.visuals === "animated") v.look = oneLine(p.look, 800) || undefined;
    if (Array.isArray(p.scenes)) {
      const old = new Map(v.scenes.map((s) => [s.id, s]));
      const next: FacelessScene[] = [];
      for (const e of p.scenes.slice(0, MAX_SCENES)) {
        const narration = oneLine(e?.narration, 1500);
        if (!narration) continue;
        const prev = typeof e.id === "string" ? old.get(e.id) : undefined;
        if (prev) old.delete(prev.id);
        const scene: FacelessScene = { id: prev?.id ?? newId("scn"), narration, visual: oneLine(e.visual, 600) };
        // New words need a new voice (the old one says something else); a
        // picture stays until it's remade, shown as out of date.
        if (prev?.voice) {
          if (prev.narration === narration) scene.voice = prev.voice;
          else freed.push(prev.voice.assetId, prev.voice.timingId);
        }
        if (prev?.image) scene.image = prev.image;
        // Same for a clip, and one Grok is still making (it's paid for either way).
        if (prev?.clip) scene.clip = prev.clip;
        if (prev?.clipJob) scene.clipJob = prev.clipJob;
        next.push(scene);
      }
      if (!next.length) throw new HttpError(400, "A video needs at least one scene.");
      freed.push(...mediaOf([...old.values()]));
      v.scenes = next;
      if (print) v.copied = copiedIn(next, print);
    }
    v.updatedAt = now();
    return v;
  });
  if (freed.length) await deleteAssets(freed).catch(() => undefined);
  return video;
}

/** Reword whatever still matches the model video. */
export async function rewordVideo(id: string): Promise<FacelessVideo> {
  const db = await readDb();
  const v = findVideo(db, id);
  const print = await loadFingerprint(db.faceless?.formats.find((f) => f.id === v.formatId));
  const copied = copiedIn(v.scenes, print);
  if (!copied.length) return editVideo(id, { scenes: v.scenes });
  const fixes = await rewordCopied(v.scenes, copied);
  return editVideo(id, { scenes: v.scenes.map((s, k) => ({ id: s.id, narration: fixes.get(k) ?? s.narration, visual: s.visual })) });
}

export async function deleteVideo(id: string): Promise<void> {
  const gone = await update((db) => {
    const f = store(db);
    const i = f.videos.findIndex((x) => x.id === id);
    return i < 0 ? undefined : f.videos.splice(i, 1)[0];
  });
  if (!gone) throw new HttpError(404, "That video is already gone.");
  await deleteAssets(mediaOf(gone.scenes)).catch(() => undefined);
}

// ── Voice and pictures, one scene at a time ───────────────────────────

/**
 * Save what was just made into the scene, unless the scene changed while it
 * was being made (then the new files are thrown away). Replaced files are
 * deleted.
 */
async function attach(
  videoId: string,
  sceneId: string,
  fresh: string[],
  still: (s: FacelessScene, v: FacelessVideo) => boolean,
  apply: (s: FacelessScene, v: FacelessVideo) => string[]
): Promise<FacelessScene> {
  let replaced: string[] = [];
  const saved = await update((db) => {
    replaced = [];
    const v = db.faceless?.videos.find((x) => x.id === videoId);
    const s = v?.scenes.find((x) => x.id === sceneId);
    if (!v || !s || !still(s, v)) return undefined;
    replaced = apply(s, v);
    v.updatedAt = now();
    return structuredClone(s);
  });
  if (!saved) {
    await deleteAssets(fresh).catch(() => undefined);
    throw new HttpError(409, "This scene was changed or deleted while it was being made. Make it again.");
  }
  if (replaced.length) await deleteAssets(replaced).catch(() => undefined);
  return saved;
}

export function voiceFor(v: Pick<FacelessVideo, "voiceId">): string {
  return v.voiceId || DEFAULT_VOICEOVER_VOICE;
}

export async function voiceScene(videoId: string, sceneId: string): Promise<FacelessScene> {
  const v = findVideo(await readDb(), videoId);
  const text = findScene(v, sceneId).narration;
  const voiceId = voiceFor(v);
  const out = await synthesizeTimed(text, voiceId);
  const words = wordsFromAlignment(out.alignment);
  const seconds = Math.max(0.5, words.length ? words[words.length - 1].e : estimateSeconds(text));
  const timingId = await putAsset(Buffer.from(JSON.stringify(words.map((w) => [w.w, r2(w.s), r2(w.e)]))), "application/json");
  const voice = { assetId: out.assetId, seconds: r2(seconds), timingId, voiceId };
  return attach(
    videoId,
    sceneId,
    [out.assetId, timingId],
    (s, vid) => s.narration === text && voiceFor(vid) === voiceId,
    (s) => {
      const prev = s.voice;
      s.voice = voice;
      return prev ? [prev.assetId, prev.timingId] : [];
    }
  );
}

function artPrompt(visual: string, style: string | undefined, length: FacelessLength): string {
  return [
    visual,
    `Style: ${style || "cinematic and realistic, with dramatic natural light"}.`,
    length === "short" ? "Vertical 9:16 frame with the subject near the centre, so it can be slowly zoomed." : "Wide 16:9 frame with the subject near the centre, so it can be slowly zoomed.",
    "Absolutely no text, letters, numbers, logos, watermarks or readable signs anywhere. No recognisable real people.",
  ]
    .join(" ")
    .slice(0, 3800);
}

export async function pictureScene(videoId: string, sceneId: string): Promise<FacelessScene> {
  const db = await readDb();
  const v = findVideo(db, videoId);
  const visual = findScene(v, sceneId).visual;
  if (v.visuals === "text") throw new HttpError(400, "This video uses bold text, so its scenes don't need pictures.");
  if (v.visuals === "animated") throw new HttpError(400, "This video uses animated clips, not pictures.");
  if (!visual.trim()) throw new HttpError(400, "Say what this scene should show first.");
  const frame = { w: SIZES[v.length].w, h: SIZES[v.length].h };
  const shrink = (bytes: Buffer, mime: string) => fitPicture(bytes, mime, frame);
  let image: NonNullable<FacelessScene["image"]>;
  if (v.visuals === "stock") {
    const used = new Set(v.scenes.map((x) => x.image?.stockId).filter((n): n is number => typeof n === "number"));
    const photo = await stockPhoto(visual, frame, used);
    const fitted = await shrink(photo.bytes, photo.mime);
    image = { assetId: await putAsset(fitted.bytes, fitted.mime), source: "stock", from: visual, stockId: photo.photoId, credit: photo.credit };
  } else {
    const style = db.faceless?.formats.find((f) => f.id === v.formatId)?.analysis.visualStyle;
    const art = await generateArt(artPrompt(visual, style, v.length), SIZES[v.length].art, 110_000, shrink);
    image = { assetId: art.assetId, source: "ai", from: visual };
  }
  return attach(
    videoId,
    sceneId,
    [image.assetId],
    (s, vid) => s.visual === visual && vid.visuals === v.visuals,
    (s) => {
      const prev = s.image;
      s.image = image;
      return prev ? [prev.assetId] : [];
    }
  );
}

// ── Animated clips, made by Grok ───────────────────────────────────────

/** A clip Grok hasn't finished within 3 hours is given up on (its download link wouldn't last). */
const JOB_STALE_MS = 3 * 60 * 60 * 1000;
/** A clip ordered this long ago is given up on even when Grok can't be asked about it. */
const JOB_DEAD_MS = 48 * 60 * 60 * 1000;
/** Another request is starting this clip; if it doesn't finish starting in this long, it failed. */
const STARTING_MS = 90_000;
/** The most space the clips of all videos may take in the database, in megabytes. */
const CLIP_STORAGE_MB = Number(process.env.CLIP_STORAGE_MB) > 0 ? Number(process.env.CLIP_STORAGE_MB) : 300;

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Job = NonNullable<FacelessScene["clipJob"]>;

/** Bytes of clips kept across all videos. */
export function clipBytes(db: Db): number {
  return (db.faceless?.videos ?? []).reduce((a, v) => a + v.scenes.reduce((b, s) => b + (s.clip?.bytes ?? 0), 0), 0);
}

/** What Grok is told for one scene: the art style, the shared characters and world, then the scene. */
export function clipPrompt(v: Pick<FacelessVideo, "style" | "look">, visual: string): string {
  return [
    `${STYLES[v.style ?? "cartoon"].prompt}.`,
    v.look ? `Recurring characters and world: ${v.look}` : "",
    `Scene: ${visual}`,
    "Smooth, continuous motion. No on-screen text, captions, subtitles, letters, numbers, logos or watermarks. Nobody speaks or talks to the camera. No real or recognisable people.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** How long a scene's clip should be: its narration (or a guess, before there's a voice) and the pause after it. */
function clipSecondsFor(v: FacelessVideo, s: FacelessScene): number {
  const last = v.scenes[v.scenes.length - 1]?.id === s.id;
  return clipLength(clipNeed(s.voice?.seconds ?? estimateSeconds(s.narration), last));
}

export interface ClipProgress {
  scene: FacelessScene;
  /** Grok is still making it: ask again. */
  pending: boolean;
  progress?: number;
  /** Why it's waiting, when it isn't simply being made. */
  note?: string;
  /** What this video's clips have cost so far, in US dollars. */
  spent: number;
}

/** Note what a clip cost on the video, once, as its job is cleared. */
function charge(v: FacelessVideo, cost: number) {
  v.clipSpend = r4((v.clipSpend ?? 0) + Math.max(0, cost));
}

const sameJob = (a: Job | undefined, b: Job) => Boolean(a && a.startedAt === b.startedAt && a.requestId === b.requestId);

/** Give up on a clip: clear it from the scene and count what it costs (Grok can't cancel one, so a started clip is paid for). */
async function dropJob(videoId: string, sceneId: string, job: Job, cost: number): Promise<void> {
  await update((db) => {
    const v = db.faceless?.videos.find((x) => x.id === videoId);
    const s = v?.scenes.find((x) => x.id === sceneId);
    if (!v || !s || !sameJob(s.clipJob, job)) return;
    delete s.clipJob;
    if (job.requestId) charge(v, cost);
    v.updatedAt = now();
  });
}

/** Start a scene's clip, unless one is already being made. "busy" when Grok has too many going. */
async function startJob(videoId: string, sceneId: string, visual: string): Promise<Job | "busy"> {
  const db = await readDb();
  const v = findVideo(db, videoId);
  const s = findScene(v, sceneId);
  const seconds = clipSecondsFor(v, s);
  const rate = clipRateNow();
  const estimate = clipsEstimate(
    v.scenes.map((x) => x.voice?.seconds ?? estimateSeconds(x.narration)),
    rate
  ).dollars;
  const budget = clipBudget(v.length, estimate, budgetOverride());
  const spent = v.clipSpend ?? 0;
  // Clips still being made are paid for too.
  const coming = v.scenes.reduce((a, x) => a + (x.clipJob ? x.clipJob.seconds * rate : 0), 0);
  if (spent + coming + seconds * rate > budget + 1e-9) {
    throw new HttpError(
      402,
      `This video's clips have cost ${usd(spent)} so far${coming > 0 ? `, more are being made,` : ""} and ${usd(budget)} is the most Rainmaker spends on one video's clips, so a mistake can't run up a bill. Ask Rainmaker how to raise the limit if you need more.`
    );
  }
  const used = clipBytes(db);
  if (used > CLIP_STORAGE_MB * 1e6) {
    throw new HttpError(
      507,
      `Your clips take up ${Math.round(used / 1e6)} MB, the most Rainmaker keeps (${CLIP_STORAGE_MB} MB). Delete the clips of videos you've already posted (in each video, under Delete), then try again.`
    );
  }
  // Hold the scene first, so two requests can't both pay for its clip.
  const stamp = now();
  const held = await update((db) => {
    const vv = findVideo(db, videoId);
    const ss = findScene(vv, sceneId);
    if (ss.visual !== visual) throw new HttpError(409, "This scene changed while its clip was starting. Make it again.");
    if (ss.clipJob) return structuredClone(ss.clipJob);
    ss.clipJob = { requestId: "", from: visual, seconds, startedAt: stamp };
    return structuredClone(ss.clipJob);
  });
  if (held.startedAt !== stamp) return held;
  let requestId: string;
  try {
    requestId = await startClip({ prompt: clipPrompt(v, visual), seconds, aspect: v.length === "short" ? "9:16" : "16:9" });
  } catch (err) {
    await dropJob(videoId, sceneId, held, 0);
    if (err instanceof HttpError && err.status === 429) return "busy";
    throw err;
  }
  const job: Job = { ...held, requestId };
  await update((db) => {
    const ss = db.faceless?.videos.find((x) => x.id === videoId)?.scenes.find((x) => x.id === sceneId);
    if (ss && sameJob(ss.clipJob, held)) ss.clipJob = job;
  });
  return job;
}

/** Keep a finished clip: download it, store it, and put it on the scene. */
async function collect(videoId: string, sceneId: string, job: Job, done: Extract<ClipStatus, { state: "done" }>): Promise<FacelessScene> {
  const bytes = await downloadClip(done.url);
  const assetId = await putAsset(bytes, "video/mp4");
  const cost = done.cost ?? job.seconds * clipRateNow();
  const clip = { assetId, from: job.from, seconds: r2(done.seconds ?? job.seconds), bytes: bytes.length, cost: r4(cost) };
  try {
    return await attach(
      videoId,
      sceneId,
      [assetId],
      (s) => sameJob(s.clipJob, job),
      (s, v) => {
        const prev = s.clip;
        s.clip = clip;
        delete s.clipJob;
        charge(v, cost);
        return prev ? [prev.assetId] : [];
      }
    );
  } catch (err) {
    // Another request collected the same clip a moment earlier.
    const s = (await readDb()).faceless?.videos.find((x) => x.id === videoId)?.scenes.find((x) => x.id === sceneId);
    if (s?.clip && s.clip.from === job.from && !s.clipJob) return s;
    throw err;
  }
}

const BLOCKED = "Grok's safety filter stopped this clip. Change what the scene shows, then make it again.";

/**
 * A clip ordered hours ago and never collected (the app was closed, say). It
 * was paid for when it was ordered, so it's kept if Grok still has it. If
 * not, it's cleared from the scene and counted, and nothing comes back: the
 * caller may then order it again. When Grok can't be asked right now the
 * problem is thrown and the clip stays as it is, so a later call asks again.
 */
async function collectLate(videoId: string, sceneId: string, job: Job): Promise<FacelessScene | undefined> {
  const full = job.seconds * clipRateNow();
  // It never got as far as Grok.
  if (!job.requestId) {
    await dropJob(videoId, sceneId, job, 0);
    return undefined;
  }
  const dead = Date.now() - Date.parse(job.startedAt) > JOB_DEAD_MS;
  let st: ClipStatus;
  try {
    st = await clipStatus(job.requestId);
  } catch (err) {
    if (!dead) throw err;
    await dropJob(videoId, sceneId, job, full);
    return undefined;
  }
  if (st.state === "done") {
    try {
      return await collect(videoId, sceneId, job, st);
    } catch (err) {
      // 410: the link to the file has run out. Anything else may pass, so it's tried again later.
      if (!dead && !(err instanceof HttpError && err.status === 410)) throw err;
    }
    await dropJob(videoId, sceneId, job, st.cost ?? full);
    return undefined;
  }
  if (st.state === "blocked") {
    await dropJob(videoId, sceneId, job, st.cost ?? 0);
    throw new HttpError(422, BLOCKED);
  }
  // It failed, Grok let it run out or has forgotten it, or it still isn't made after all this time.
  await dropJob(videoId, sceneId, job, st.state === "failed" ? (st.cost ?? 0) : (st.state === "expired" ? st.cost : undefined) ?? full);
  return undefined;
}

/**
 * Make a scene's clip, or carry on with one being made. Starts it at Grok
 * (unless the scene already has an up-to-date clip, or `again` asks for a
 * new one), then waits up to `wait` seconds for it. The screen asks again
 * while it's pending, so each call stays short, and a clip started before
 * the screen was closed is picked up, not paid for twice. With `resume`, it
 * only carries on with a clip being made and never orders one.
 */
export async function clipScene(videoId: string, sceneId: string, opts: { wait?: number; again?: boolean; resume?: boolean } = {}): Promise<ClipProgress> {
  const deadline = Date.now() + clamp(Number(opts.wait) || 0, 0, 45) * 1000;
  const fresh = async () => {
    const v = findVideo(await readDb(), videoId);
    return { scene: findScene(v, sceneId), spent: r2(v.clipSpend ?? 0) };
  };
  const v0 = findVideo(await readDb(), videoId);
  if (v0.visuals !== "animated") throw new HttpError(400, "This video doesn't use animated clips.");
  const s0 = findScene(v0, sceneId);
  const visual = s0.visual;
  if (!visual.trim()) throw new HttpError(400, "Say what this scene should show first.");
  let job = s0.clipJob;
  // A clip for words since changed is given up on (Grok can't cancel one, so it's still paid for).
  if (job && job.from !== visual) {
    await dropJob(videoId, sceneId, job, job.seconds * clipRateNow());
    job = undefined;
  }
  // One ordered hours ago is paid for too: Grok is asked for it before it's given up on.
  if (job && Date.now() - Date.parse(job.startedAt) > JOB_STALE_MS) {
    const late = await collectLate(videoId, sceneId, job);
    if (late) return { scene: late, pending: false, spent: (await fresh()).spent };
    job = undefined;
  }
  if (!job) {
    if (opts.resume || (s0.clip && s0.clip.from === visual && !opts.again)) return { ...(await fresh()), pending: false };
    const started = await startJob(videoId, sceneId, visual);
    if (started === "busy") return { ...(await fresh()), pending: true, note: "Grok is busy. Waiting for a free moment…" };
    job = started;
  }
  for (;;) {
    if (!job.requestId) {
      // Another request is starting this clip: wait for it to say Grok's id.
      if (Date.now() - Date.parse(job.startedAt) > STARTING_MS) {
        await dropJob(videoId, sceneId, job, 0);
        throw new HttpError(502, "Starting this clip didn't finish. Try again.");
      }
      if (Date.now() + 1500 > deadline) return { ...(await fresh()), pending: true };
      await sleep(1500);
      const now = await fresh();
      const held = job;
      if (!now.scene.clipJob || !sameJob({ ...now.scene.clipJob, requestId: "" }, held)) return { ...now, pending: Boolean(now.scene.clipJob) };
      job = now.scene.clipJob;
      continue;
    }
    const st = await clipStatus(job.requestId);
    if (st.state === "done") {
      let scene: FacelessScene;
      try {
        scene = await collect(videoId, sceneId, job, st);
      } catch (err) {
        if (!(err instanceof HttpError && err.status === 410)) throw err;
        // Made and paid for, but the file is no longer there to fetch.
        await dropJob(videoId, sceneId, job, st.cost ?? job.seconds * clipRateNow());
        throw new HttpError(502, "Grok no longer has this clip's file. Make it again.");
      }
      return { scene, pending: false, spent: (await fresh()).spent };
    }
    if (st.state === "blocked" || st.state === "failed") {
      await dropJob(videoId, sceneId, job, st.cost ?? 0);
      throw new HttpError(st.state === "blocked" ? 422 : 502, st.state === "blocked" ? BLOCKED : `${st.why} Make it again.`);
    }
    if (st.state === "expired") {
      await dropJob(videoId, sceneId, job, st.cost ?? job.seconds * clipRateNow());
      throw new HttpError(502, "Grok's clip ran out before it was collected. Make it again.");
    }
    // A clip just ordered that Grok can't find yet: it stays, and is asked about again. (One ordered hours ago is given up on above.)
    if (st.state === "unknown") throw new HttpError(502, "Grok couldn't find this clip just now. Try again in a minute.");
    if (Date.now() + 3000 > deadline) return { ...(await fresh()), pending: true, progress: st.progress };
    await sleep(Math.min(3000, deadline - Date.now()));
  }
}

/** Delete a video's clips to free space (the script, voice and what was spent stay). Not while clips are being made. */
export async function dropClips(videoId: string): Promise<FacelessVideo> {
  let freed: string[] = [];
  const video = await update((db) => {
    const v = findVideo(db, videoId);
    if (v.scenes.some((s) => s.clipJob)) throw new HttpError(409, "Clips are still being made for this video. Wait for them to finish first.");
    freed = v.scenes.flatMap((s) => (s.clip ? [s.clip.assetId] : []));
    for (const s of v.scenes) delete s.clip;
    v.updatedAt = now();
    return v;
  });
  if (freed.length) await deleteAssets(freed).catch(() => undefined);
  return video;
}
