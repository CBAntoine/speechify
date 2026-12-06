// Faceless videos: the maths and checks, kept pure so they're unit tested
// and shared by the server and the browser. Cleaning a pasted YouTube
// transcript, its pacing, a fingerprint that lets a new script be checked
// for copied phrases without keeping the original's words, word timings
// from the narration, caption chunks and scene timing.

import type { AnimationStyle, FacelessLength, FacelessScene, FacelessVideo, FacelessVisuals } from "../types.ts";

export const SIZES: Record<FacelessLength, { w: number; h: number; label: string; art: "story" | "landscape"; minutes: number }> = {
  short: { w: 1080, h: 1920, label: "Short: vertical, about a minute", art: "story", minutes: 55 / 60 },
  long: { w: 1920, h: 1080, label: "Long: horizontal, about 8 minutes", art: "landscape", minutes: 8 },
};

export const VISUALS: Record<FacelessVisuals, { label: string; hint: string }> = {
  animated: { label: "Animated", hint: "A moving clip for every scene, made by Grok in the style you pick. Paid by the second from your xAI account." },
  ai: { label: "AI images", hint: "A new picture for every scene, made by ElevenLabs. Needs its Pro plan or above, and uses credits." },
  stock: { label: "Stock photos", hint: "Free photos from Pexels, credited in the description." },
  text: { label: "Bold text", hint: "Big words on a moving background. Free and instant." },
};

/** Art styles for animated videos: what's shown on screen, and what Grok is told. */
export const STYLES: Record<AnimationStyle, { label: string; prompt: string }> = {
  cartoon: { label: "Cartoon", prompt: "Bright 2D cartoon animation with bold clean outlines, flat vivid colours and simple, expressive characters" },
  anime: { label: "Anime", prompt: "Anime-style animation with cel-shaded characters, hand-painted backgrounds and dramatic light" },
  "3d": { label: "3D animation", prompt: "Polished 3D animated-film look with soft lighting, rounded stylised characters, rich colour and gentle depth of field" },
  clay: { label: "Claymation", prompt: "Stop-motion claymation with handmade plasticine characters and sets, visible texture and slightly stepped movement" },
  storybook: { label: "Storybook", prompt: "Hand-painted watercolour storybook animation with soft washes of colour, paper texture and gentle movement" },
  comic: { label: "Comic book", prompt: "Animated comic-book style with bold ink lines, halftone shading, strong shadows and punchy colour" },
  lifelike: { label: "Lifelike", prompt: "Cinematic live-action look with realistic light and textures, shallow depth of field and steady, professional camera work" },
};
export const STYLE_IDS = Object.keys(STYLES) as AnimationStyle[];

export const isStyle = (s: unknown): s is AnimationStyle => typeof s === "string" && Object.hasOwn(STYLES, s);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** A timestamp like 1:05 or 1:02:03, as seconds. */
function seconds(stamp: string): number {
  return stamp.split(":").reduce((a, p) => a * 60 + Number(p), 0);
}
const STAMP = /\b(\d{1,2}:)?\d{1,2}:\d{2}\b/g;

/**
 * A transcript copied from YouTube's "Show transcript" panel, made plain:
 * timestamps, "[Music]"-style tags and line breaks removed. The last
 * timestamp gives the video's length when the owner didn't type it.
 */
export function cleanTranscript(raw: string): { text: string; lastStamp?: number } {
  const stamps = [...raw.matchAll(STAMP)].map((m) => seconds(m[0]));
  const text = raw
    .replace(STAMP, " ")
    .replace(/\[[^\]]{1,30}\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { text, lastStamp: stamps.length ? Math.max(...stamps) : undefined };
}

/** Lower-case words, for counting and fingerprints. */
export function words(text: string): string[] {
  return (text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) ?? []).map((w) => w.replace(/['’]/g, ""));
}

/** How the model video talks: word count, words a minute and, when it's punctuated, sentence length. */
export function transcriptStats(text: string, durationSec?: number): { words: number; avgSentenceWords?: number; wpm?: number } {
  const n = words(text).length;
  const ends = (text.match(/[.!?]+(\s|$)/g) ?? []).length;
  // Auto-generated captions have almost no punctuation: then sentence length is unknown.
  const avgSentenceWords = ends >= Math.max(2, n / 60) ? Math.round((n / ends) * 10) / 10 : undefined;
  const wpm = durationSec && durationSec >= 10 ? Math.round(n / (durationSec / 60)) : undefined;
  return { words: n, avgSentenceWords, wpm };
}

/** How many words a script should have for this length at the model's pace. */
export function targetWords(length: FacelessLength, wpm?: number): number {
  const rate = clamp(wpm ?? 155, 110, 210);
  return Math.round(rate * SIZES[length].minutes);
}

// ── Copied-phrase check ─────────────────────────────────────────────────

/** Six words in a row: long enough that a match is copying, not chance. */
export const RUN = 6;
const MAX_FINGERPRINT = 8000;

/** FNV-1a, 32-bit: short, stable hashes of word runs. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Hashes of every run of 6 words in a text: enough to spot copying, not enough to rebuild the text. */
export function fingerprint(text: string): string[] {
  const w = words(text);
  const out = new Set<string>();
  for (let i = 0; i + RUN <= w.length && out.size < MAX_FINGERPRINT; i++) out.add(hash(w.slice(i, i + RUN).join(" ")));
  return [...out];
}

/** The phrases in a script that match the fingerprinted video, merged into whole runs. */
export function copiedPhrases(script: string, print: Iterable<string>): string[] {
  const set = print instanceof Set ? (print as Set<string>) : new Set(print);
  if (!set.size) return [];
  const w = words(script);
  const hit = new Array<boolean>(w.length).fill(false);
  for (let i = 0; i + RUN <= w.length; i++) {
    if (set.has(hash(w.slice(i, i + RUN).join(" ")))) for (let k = i; k < i + RUN; k++) hit[k] = true;
  }
  const out: string[] = [];
  for (let i = 0; i < w.length; ) {
    if (!hit[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < w.length && hit[j]) j++;
    out.push(w.slice(i, j).join(" "));
    i = j;
  }
  return out;
}

// ── Timing ──────────────────────────────────────────────────────────────

export interface Word {
  w: string;
  s: number;
  e: number;
}

/** Words and when they're said, from ElevenLabs' per-character timing. */
export function wordsFromAlignment(a: { characters: string[]; character_start_times_seconds: number[]; character_end_times_seconds: number[] }): Word[] {
  const out: Word[] = [];
  let cur = "";
  let s = 0;
  let e = 0;
  a.characters.forEach((c, i) => {
    if (/\s/.test(c)) {
      if (cur) out.push({ w: cur, s, e });
      cur = "";
      return;
    }
    if (!cur) s = a.character_start_times_seconds[i] ?? e;
    cur += c;
    e = a.character_end_times_seconds[i] ?? s;
  });
  if (cur) out.push({ w: cur, s, e });
  return out;
}

export interface Chunk {
  text: string;
  s: number;
  e: number;
  words: Word[];
}

/** Captions a few words at a time, breaking after punctuation, the way short-form captions read. */
export function captionChunks(list: Word[], maxWords = 3, maxChars = 20): Chunk[] {
  const out: Chunk[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (!cur.length) return;
    out.push({ text: cur.map((x) => x.w).join(" "), s: cur[0].s, e: cur[cur.length - 1].e, words: cur });
    cur = [];
  };
  for (const w of list) {
    const len = cur.reduce((a, x) => a + x.w.length + 1, 0) + w.w.length;
    if (cur.length && (cur.length >= maxWords || len > maxChars)) flush();
    cur.push(w);
    if (/[.!?,;:—]$/.test(w.w)) flush();
  }
  flush();
  return out;
}

/** The pause between one scene's narration and the next. */
export const SCENE_GAP = 0.25;
/** A little air after the last word, so the video doesn't end mid-breath. */
export const TAIL = 0.8;
/** How long one scene fades into the next. */
export const FADE = 0.35;

/** When each scene starts, from how long each scene's narration runs. */
export function sceneStarts(lengths: number[], gap = SCENE_GAP): { starts: number[]; total: number } {
  const starts: number[] = [];
  let t = 0;
  for (const l of lengths) {
    starts.push(t);
    t += Math.max(0.5, l) + gap;
  }
  return { starts, total: Math.max(1, t - gap + TAIL) };
}

/** Seconds a scene lasts without a voiceover yet: about 2.6 words a second. */
export function estimateSeconds(narration: string): number {
  return Math.max(1.5, words(narration).length / 2.6);
}

/** The scene playing at time t. */
export function sceneAt(starts: number[], t: number): number {
  let i = 0;
  while (i + 1 < starts.length && starts[i + 1] <= t) i++;
  return i;
}

// ── Animated clips ──────────────────────────────────────────────────────

/** Grok makes clips of 1 to 15 whole seconds. */
export const MAX_CLIP = 15;

/** How long a scene is on screen: its narration and the pause after it, or the air at the end of the video. */
export function clipNeed(seconds: number, last: boolean): number {
  return Math.max(0.5, seconds) + (last ? TAIL : SCENE_GAP);
}

/** The clip to ask for: the scene's time on screen, to the nearest whole second (the clip is slowed a little to fill the rest). */
export function clipLength(need: number): number {
  return clamp(Math.round(need), 1, MAX_CLIP);
}

/** How fast a clip plays to fill its scene: normal speed, or slower when the scene runs longer (never below half speed). */
export function clipRate(need: number, clipSeconds: number): number {
  return clamp(clipSeconds / Math.max(0.1, need), 0.5, 1);
}

/** Where to be in a scene's clip, `local` seconds into the scene. After its end (a long scene, or the fade into the next), the last frame holds. */
export function clipTime(local: number, need: number, clipSeconds: number): number {
  return Math.min(Math.max(0, local) * clipRate(need, clipSeconds), Math.max(0, clipSeconds - 0.04));
}

export type ClipResolution = "480p" | "720p" | "1080p";

/** Grok Imagine's video prices, US dollars a second of clip (xAI's price list, December 2026). */
export const CLIP_PRICES: Record<string, Record<ClipResolution, number>> = {
  "grok-imagine-video-1.5-lite": { "480p": 0.02, "720p": 0.03, "1080p": 0.14 },
  "grok-imagine-video-1.5": { "480p": 0.08, "720p": 0.14, "1080p": 0.25 },
};

/** What a second of clip costs with this model and size, if the price is known. */
export function clipPrice(model: string, resolution: ClipResolution): number | undefined {
  return CLIP_PRICES[model]?.[resolution];
}

/** The clips a video needs, from how long each scene's narration runs: their total length and what they'd cost. */
export function clipsEstimate(seconds: number[], perSecond: number): { seconds: number; dollars: number } {
  const total = seconds.reduce((a, s, i) => a + clipLength(clipNeed(s, i === seconds.length - 1)), 0);
  return { seconds: total, dollars: Math.round(total * perSecond * 100) / 100 };
}

/** A rough price before there's a script: the length's usual running time, in clips. */
export function clipsGuess(length: FacelessLength, perSecond: number): number {
  return Math.round((SIZES[length].minutes * 60 + TAIL) * perSecond * 100) / 100;
}

/** The most one video's clips may cost (US dollars) before Rainmaker stops and asks, so clips can't be paid for over and over: room to remake about half of them. */
export function clipBudget(length: FacelessLength, estimate: number, override?: number): number {
  if (override && Number.isFinite(override) && override > 0) return override;
  return Math.max(length === "short" ? 5 : 30, Math.ceil(estimate * 1.5));
}

/** US dollars (what xAI bills in), to the cent: "US$1.80". */
export function usd(n: number): string {
  return `US$${(Math.round(Math.max(0, n) * 100) / 100).toFixed(2)}`;
}

// ── What's made, what's left ────────────────────────────────────────────

/** The voice that reads a video, as the server picks it. */
export const voiceOf = (v: Pick<FacelessVideo, "voiceId">, fallback: string) => v.voiceId || fallback;

/** What's still to make for each scene, and whether the video is ready to save. */
export function mediaStatus(v: Pick<FacelessVideo, "voiceId" | "visuals" | "scenes">, defaultVoice: string) {
  const voice = voiceOf(v, defaultVoice);
  const needsVoice = v.scenes.filter((s) => !s.voice || s.voice.voiceId !== voice);
  // For an animated video, a scene's "picture" is its clip.
  const needsPicture = v.visuals === "text" ? [] : v.scenes.filter((s) => (v.visuals === "animated" ? !s.clip || s.clip.from !== s.visual : !s.image || s.image.from !== s.visual));
  return {
    needsVoice,
    needsPicture,
    voiced: v.scenes.length - needsVoice.length,
    pictured: v.visuals === "text" ? v.scenes.length : v.scenes.length - needsPicture.length,
    ready: needsVoice.length === 0 && needsPicture.length === 0,
  };
}

// ── Publishing ──────────────────────────────────────────────────────────

/** The description, with the stock photographers credited (Pexels asks for it). */
export function descriptionWithCredits(description: string, scenes: Pick<FacelessScene, "image">[]): string {
  const names = [...new Set(scenes.map((s) => s.image?.credit?.name).filter((n): n is string => Boolean(n)))];
  if (!names.length) return description.trim();
  return `${description.trim()}\n\nPhotos: ${names.join(", ")} on Pexels.`;
}

/** New subjects only: none already made, none twice, at most `count`. */
export function freshTopics(list: { topic: string; angle: string }[], made: string[], count: number): { topic: string; angle: string }[] {
  const key = (t: string) =>
    t
      .toLowerCase()
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const seen = new Set(made.map(key));
  const out: { topic: string; angle: string }[] = [];
  for (const t of list) {
    const topic = t.topic.replace(/\s+/g, " ").trim();
    const k = key(topic);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push({ topic, angle: t.angle.replace(/\s+/g, " ").trim() });
    if (out.length >= count) break;
  }
  return out;
}

/** Tags as YouTube wants them: no #, no duplicates, and under its 500-character limit. */
export function cleanTags(tags: string[]): string[] {
  const out: string[] = [];
  let len = 0;
  for (const raw of tags) {
    const t = raw.replace(/^#/, "").replace(/[<>,]/g, " ").replace(/\s+/g, " ").trim();
    if (!t || out.some((x) => x.toLowerCase() === t.toLowerCase())) continue;
    if (len + t.length + 1 > 480) break;
    out.push(t);
    len += t.length + 1;
  }
  return out;
}
