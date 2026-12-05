// Faceless videos: the maths and checks, kept pure so they're unit tested
// and shared by the server and the browser. Cleaning a pasted YouTube
// transcript, its pacing, a fingerprint that lets a new script be checked
// for copied phrases without keeping the original's words, word timings
// from the narration, caption chunks and scene timing.

import type { FacelessLength, FacelessScene, FacelessVisuals } from "../types.ts";

export const SIZES: Record<FacelessLength, { w: number; h: number; label: string; art: "story" | "landscape"; minutes: number }> = {
  short: { w: 1080, h: 1920, label: "Short: vertical, about a minute", art: "story", minutes: 55 / 60 },
  long: { w: 1920, h: 1080, label: "Long: horizontal, about 8 minutes", art: "landscape", minutes: 8 },
};

export const VISUALS: Record<FacelessVisuals, { label: string; hint: string }> = {
  ai: { label: "AI images", hint: "A new picture for every scene, made by ElevenLabs. Needs its Pro plan or above, and uses credits." },
  stock: { label: "Stock photos", hint: "Free photos from Pexels, credited in the description." },
  text: { label: "Bold text", hint: "Big words on a moving background. Free and instant." },
};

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
