import "server-only";
import { deleteAssets, getAsset, putAsset } from "@/lib/assets";
import { rewordCopied, studyFormat, suggestTopics, writeFacelessScript } from "@/lib/claude/faceless";
import { generateArt } from "@/lib/elevenlabs/art";
import { DEFAULT_VOICEOVER_VOICE } from "@/lib/elevenlabs/client";
import { synthesizeTimed } from "@/lib/elevenlabs/tts";
import { HttpError } from "@/lib/http";
import { newId, readDb, update } from "@/lib/store";
import type { Db, FacelessFormat, FacelessLength, FacelessScene, FacelessVideo, FacelessVisuals } from "@/lib/types";
import { fitPicture } from "./fit";
import { cleanTags, cleanTranscript, copiedPhrases, estimateSeconds, fingerprint, SIZES, targetWords, transcriptStats, wordsFromAlignment } from "./plan";
import { stockPhoto } from "./stock";

// Faceless videos, server side: study a video that works (keeping its
// pattern and a fingerprint of its words, never the transcript), write
// original scripts in that format and check them for copied phrases, then
// voice and picture each scene. Bulky parts (fingerprints, word timings,
// audio, pictures) are stored as files so the main data stays small.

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

const mediaOf = (scenes: FacelessScene[]) => scenes.flatMap((s) => [s.image?.assetId, s.voice?.assetId, s.voice?.timingId]).filter((x): x is string => Boolean(x));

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

export async function topicIdeas(formatId: string | undefined, count = 6): Promise<{ topic: string; angle: string }[]> {
  const db = await readDb();
  const format = findFormat(db, formatId);
  const made = (db.faceless?.videos ?? [])
    .filter((v) => !format || v.formatId === format.id)
    .slice(0, 40)
    .map((v) => v.topic);
  return suggestTopics(format, made, clamp(Math.round(count) || 6, 1, 10));
}

export interface NewVideo {
  formatId?: string;
  topic?: string;
  angle?: string;
  notes?: string;
  length?: FacelessLength;
  visuals?: FacelessVisuals;
  voiceId?: string;
  music?: "pad" | "none";
}

export async function makeVideo(r: NewVideo): Promise<FacelessVideo> {
  const topic = oneLine(r.topic, 200);
  if (!topic) throw new HttpError(400, "Add a subject for the video, or tap Suggest subjects.");
  const length: FacelessLength = r.length === "long" ? "long" : "short";
  const visuals: FacelessVisuals = r.visuals === "stock" || r.visuals === "text" ? r.visuals : "ai";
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
    voiceId: cleanVoice(r.voiceId),
    music: r.music === "none" ? "none" : "pad",
    title: oneLine(script.titleOptions[0] ?? topic, 100),
    titleOptions: script.titleOptions.map((x) => oneLine(x, 100)),
    description: script.description.slice(0, 4500),
    tags: cleanTags(script.tags),
    scenes,
    copied,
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
  apply: (s: FacelessScene) => string[]
): Promise<FacelessScene> {
  let replaced: string[] = [];
  const saved = await update((db) => {
    replaced = [];
    const v = db.faceless?.videos.find((x) => x.id === videoId);
    const s = v?.scenes.find((x) => x.id === sceneId);
    if (!v || !s || !still(s, v)) return undefined;
    replaced = apply(s);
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
