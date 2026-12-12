import type { Word } from "../../lib/types.ts";

// Picks moments without an LLM: loudness spikes, hype words, laughter and
// fast talking, shaped into windows that end just after the payoff.

export interface MomentPick {
  start: number;
  end: number;
  score: number;
  title: string;
  hook: string;
  reason: string;
  description: string;
  hashtags: string[];
  /** Source second to replay in slow motion. */
  replayAt?: number;
  /** Cold open: the payoff span to show first. */
  teaser?: [number, number];
  emphasis?: string[];
  headline?: string;
  category?: string;
  /** Score after Claude watched it. */
  watched?: number;
}

export interface MomentInput {
  duration: number;
  /** Loudness per second, dBFS (−90 for silence). */
  loudness: number[];
  words: Word[];
  cuts: number[];
  count: number;
  minSec: number;
  maxSec: number;
  sourceTitle: string;
  /** Audience interest per second (z-scores) from chat, replays and comments. */
  audience?: number[];
}

const HYPE: [RegExp, number][] = [
  [/\bno+ way\b/, 3],
  [/\boh my (god|gosh)\b|\bomg\b/, 3],
  [/\blet'?s go+\b/, 3],
  [/\bholy\b/, 2.5],
  [/\bwhat the\b|\bwtf\b/, 2.5],
  [/\bgot (him|her|them)\b/, 3],
  [/\b(run|go)( \1)+\b/, 3],
  [/\b(insane|crazy|unreal|clutch|cracked)\b/, 2],
  [/\b(bro|dude|yo)\b/, 0.8],
  [/\bwatch (this|out)\b|\blook at (this|that)\b/, 2],
  [/\b(dead|died|killed|kill)\b/, 1.5],
  [/\b(help|oh no+)\b/, 2],
  [/\b(ha){2,}\b|\blo+l\b|\blmao\b|\[laugh/, 2.5],
  [/\b(yes+|yeah+)!/, 1.5],
  [/\b(cops?|police|crash(ed)?|explod\w*|boom)\b/, 1.2],
  [/\bwait\b/, 1],
  [/\b(money|million|thousand|grand)\b/, 1],
];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function zscores(xs: number[]): number[] {
  if (!xs.length) return [];
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length) || 1;
  return xs.map((x) => (x - mean) / sd);
}

function smooth(xs: number[], radius: number): number[] {
  return xs.map((_, i) => {
    let sum = 0;
    let n = 0;
    for (let k = i - radius; k <= i + radius; k++) {
      if (k < 0 || k >= xs.length) continue;
      sum += xs[k];
      n++;
    }
    return n ? sum / n : 0;
  });
}

export function hypeScore(text: string): number {
  const t = ` ${text.toLowerCase()} `;
  let s = 0;
  for (const [re, w] of HYPE) if (re.test(t)) s += w;
  if (/!/.test(text)) s += 0.6;
  if (/\b[A-Z]{3,}\b/.test(text)) s += 0.6;
  if (/(\w)\1{3,}/i.test(text)) s += 0.8; // "nooooo"
  return s;
}

function wordsIn(words: Word[], a: number, b: number): Word[] {
  return words.filter((w) => w.s >= a && w.e <= b);
}

/** The punchiest 1–3 word phrase near the payoff, as a hook: "NO WAY." */
export function hookFrom(words: Word[], peak: number): string | null {
  let best: { text: string; score: number } | null = null;
  for (let i = 0; i < words.length; i++) {
    for (let len = 1; len <= 3 && i + len <= words.length; len++) {
      const chunk = words.slice(i, i + len);
      if (chunk[chunk.length - 1].s - chunk[0].s > 1.8) continue;
      const text = chunk.map((w) => w.w).join(" ");
      const plain = text.replace(/[^\p{L}\p{N}' ]/gu, "").trim();
      if (!plain || plain.length > 16) continue;
      const near = 1 - clamp(Math.abs(chunk[0].s - peak) / 12, 0, 0.8);
      const score = hypeScore(text) * near - (len === 3 ? 0.3 : 0);
      if (score > 1.5 && (!best || score > best.score)) best = { text: plain, score };
    }
  }
  return best ? `${best.text.toUpperCase()}.` : null;
}

/** The most exciting full sentence in the moment (at least 4 words), as a title. */
export function sentenceTitle(words: Word[]): string {
  const text = words.map((w) => w.w).join(" ").replace(/\s+([,.!?])/g, "$1").trim();
  if (!text) return "";
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const full = sentences.filter((s) => s.split(/\s+/).length >= 4);
  const pool = full.length ? full : sentences;
  const best = pool.reduce((a, b) => (hypeScore(b) > hypeScore(a) ? b : a), pool[0]);
  const t = best.length > 70 ? `${best.slice(0, 67).replace(/\s+\S*$/, "")}…` : best;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function tagsFor(title: string): string[] {
  const tags = ["shorts", "gaming", "clips"];
  const lower = title.toLowerCase();
  for (const [re, tag] of [
    [/\bgta|grand theft/, "gta"],
    [/\bfortnite/, "fortnite"],
    [/\bminecraft/, "minecraft"],
    [/\bvalorant/, "valorant"],
    [/\bwarzone|call of duty|\bcod\b/, "warzone"],
    [/\brp\b|roleplay/, "gtarp"],
  ] as [RegExp, string][]) {
    if (re.test(lower)) tags.push(tag);
  }
  return tags;
}

/** Sentence spans: a word ending in . ! ? or a pause over 0.7 s closes one. */
export function splitSentences(words: Word[]): { s: number; e: number }[] {
  const out: { s: number; e: number }[] = [];
  let first: Word | null = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    first ??= w;
    const next = words[i + 1];
    if (/[.!?…]["')\]]*$/.test(w.w) || !next || next.s - w.e > 0.7) {
      out.push({ s: first.s, e: w.e });
      first = null;
    }
  }
  return out;
}

export interface BoundsContext {
  words: Word[];
  sentences?: { s: number; e: number }[];
  cuts: number[];
  duration: number;
  minSec: number;
  maxSec: number;
}

/**
 * Snap a moment to clean edges: start at the beginning of a sentence (or a
 * scene cut when nobody is talking), end just after a sentence finishes,
 * never mid-word, within the length limits.
 */
export function refineBounds(start0: number, end0: number, ctx: BoundsContext): { start: number; end: number } {
  const { words, cuts, duration, minSec, maxSec } = ctx;
  const sentences = ctx.sentences ?? splitSentences(words);
  let start = clamp(start0, 0, duration);
  let end = clamp(end0, 0, duration);
  const sIn = sentences.find((x) => x.s < start && x.e > start);
  if (sIn) start = end - sIn.s <= maxSec ? sIn.s - 0.15 : (sentences.find((x) => x.s >= start)?.s ?? start) - 0.15;
  else {
    const cutNear = cuts.find((t) => Math.abs(t - start) < 1.2);
    if (cutNear !== undefined) start = cutNear + 0.05;
    // Otherwise start just before the next word, so there's no silent lead-in.
    const next = words.find((w) => w.s >= start);
    if (next && next.s - start > 0.6 && next.s - start < 2.5) start = next.s - 0.25;
  }
  const eIn = sentences.find((x) => x.s < end && x.e > end);
  if (eIn) {
    if (eIn.e + 0.35 - start <= maxSec) end = eIn.e + 0.35;
    else {
      const prev = [...sentences].reverse().find((x) => x.e <= end);
      if (prev && prev.e - start >= minSec) end = prev.e + 0.35;
    }
  }
  // Never cut a word in half.
  const cutWord = words.find((w) => w.s < end && w.e > end);
  if (cutWord) end = cutWord.e + 0.1;
  start = Math.max(0, start);
  end = Math.min(duration, end);
  if (end - start < minSec) end = Math.min(duration, start + minSec);
  if (end - start > maxSec) start = end - maxSec;
  return { start: round(start), end: round(end) };
}

/** How exciting every second of the VOD is, and the signals behind it. */
export interface Excitement {
  secs: number;
  loud: number[];
  hype: number[];
  zl: number[];
  zh: number[];
  zs: number[];
  excite: number[];
}

export function excitementOf(input: Pick<MomentInput, "duration" | "loudness" | "words" | "audience">): Excitement {
  const { duration, words } = input;
  const secs = Math.max(1, Math.ceil(duration));
  const loud = Array.from({ length: secs }, (_, i) => input.loudness[i] ?? -90);
  const speech = new Array<number>(secs).fill(0);
  const hype = new Array<number>(secs).fill(0);
  for (const w of words) {
    const i = Math.min(secs - 1, Math.max(0, Math.floor(w.s)));
    speech[i] += 1;
  }
  // Hype over a rolling 3-word context, so "no way" scores on both words.
  for (let i = 0; i < words.length; i++) {
    const ctx = words.slice(Math.max(0, i - 1), i + 2).map((w) => w.w).join(" ");
    const s = hypeScore(ctx) / 3;
    hype[Math.min(secs - 1, Math.max(0, Math.floor(words[i].s)))] += s;
  }
  const zl = zscores(loud.map((d) => clamp(d, -60, 0)));
  const zh = zscores(smooth(hype, 2));
  const zs = zscores(smooth(speech, 2));
  const hasWords = words.length > 20;
  const aud = input.audience?.some((v) => v !== 0) ? input.audience : null;
  // What viewers did outweighs anything we can infer from the audio.
  const excite = smooth(
    zl.map((l, i) => {
      const base = hasWords ? 0.5 * l + 0.35 * (zh[i] ?? 0) + 0.15 * (zs[i] ?? 0) : l;
      return aud ? 0.55 * base + 0.45 * (aud[i] ?? 0) : base;
    }),
    1,
  );
  return { secs, loud, hype, zl, zh, zs, excite };
}

/** Title, hook, score, replay and cold open for a window, the same way for every pick. */
function describe(input: MomentInput, ex: Excitement, start: number, end: number, peak: number): MomentPick {
  const { words } = input;
  const inside = wordsIn(words, start, end);
  // The loudest second inside the window is the replay.
  let replayAt = peak;
  let maxL = -Infinity;
  for (let k = Math.max(0, Math.floor(start)); k < Math.min(ex.secs, Math.ceil(end)); k++) {
    if (ex.loud[k] > maxL) {
      maxL = ex.loud[k];
      replayAt = k + 0.5;
    }
  }
  const hook = hookFrom(inside, peak) ?? "WAIT FOR IT.";
  // A loud payoff after a build-up makes a good cold open.
  const climaxZ = ex.zl[Math.floor(replayAt)] ?? 0;
  const teaser: [number, number] | undefined =
    climaxZ >= 1.5 && replayAt - start > (end - start) * 0.45 ? [round(Math.max(start, replayAt - 1.0)), round(Math.min(end, replayAt + 1.1))] : undefined;
  const title = sentenceTitle(inside) || `${input.sourceTitle || "Stream"} highlight`;
  const v = ex.excite[Math.min(ex.secs - 1, Math.max(0, Math.floor(peak)))] ?? 0;
  const peakHype = Math.max(0, ...ex.hype.slice(Math.max(0, Math.floor(start)), Math.ceil(end)));
  const score = Math.round(clamp(55 + 18 * v + 4 * peakHype, 35, 97));
  const i = Math.floor(peak);
  const reasons: string[] = [];
  if ((ex.zl[i] ?? 0) > 1) reasons.push("audio spike");
  if ((ex.zh[i] ?? 0) > 1) reasons.push("hype words");
  if ((ex.zs[i] ?? 0) > 1) reasons.push("fast talking");
  return {
    start: round(start),
    end: round(end),
    score,
    title,
    hook,
    reason: reasons.length ? `Peak at ${fmt(i)}: ${reasons.join(", ")}.` : `Loudest stretch around ${fmt(i)}.`,
    description: `${title} — from ${input.sourceTitle || "the stream"} at ${fmt(start)}.`,
    hashtags: tagsFor(`${input.sourceTitle} ${title}`),
    replayAt: round(clamp(replayAt, start + 0.8, Math.max(start + 0.8, end - 0.8))),
    teaser,
    headline: title.length <= 48 ? title.replace(/[.!?]+$/, "") : undefined,
  };
}

export function pickMoments(input: MomentInput, ex = excitementOf(input)): MomentPick[] {
  const { duration, words } = input;
  const { excite } = ex;
  const target = clamp(Math.round((input.minSec + input.maxSec) / 2), input.minSec, input.maxSec);
  const len = Math.min(target, Math.max(input.minSec, duration * 0.9));
  // Peaks, strongest first.
  const peaks = excite
    .map((v, i) => ({ i, v }))
    .filter(({ i, v }) => v >= (excite[i - 1] ?? -Infinity) && v >= (excite[i + 1] ?? -Infinity))
    .sort((a, b) => b.v - a.v);

  const sentences = splitSentences(words);
  const picks: MomentPick[] = [];
  const taken: [number, number][] = [];
  for (const { i } of peaks) {
    if (picks.length >= input.count) break;
    // End ~3 s after the payoff; most of the window is the build-up.
    let end = clamp(i + 3.5, len, duration);
    let start = Math.max(0, end - len);
    ({ start, end } = refineBounds(start, end, { words, sentences, cuts: input.cuts, duration, minSec: input.minSec, maxSec: input.maxSec }));
    if (taken.some(([a, b]) => start < b + 2 && end > a - 2)) continue;
    taken.push([start, end]);
    picks.push(describe(input, ex, start, end, i));
  }
  return picks.sort((a, b) => b.score - a.score);
}

/** The most exciting second in a window. */
function peakIn(ex: Excitement, start: number, end: number): number {
  let best = Math.floor((start + end) / 2);
  for (let k = Math.max(0, Math.floor(start)); k < Math.min(ex.secs, Math.ceil(end)); k++) if ((ex.excite[k] ?? -Infinity) > (ex.excite[best] ?? -Infinity)) best = k;
  return best;
}

/**
 * A moment you chose. With `snap`, its edges move (by at most a couple of
 * seconds) to where a sentence starts and ends, so it doesn't open
 * mid-thought or cut a word. Your length wins over the job's limits.
 * Gets the same title, hook, score, replay and cold open as the scorer's picks.
 */
export function momentAt(input: MomentInput, start0: number, end0: number, opts: { snap?: boolean; title?: string; hook?: string; reason?: string; ex?: Excitement } = {}): MomentPick {
  const { words, duration } = input;
  const ex = opts.ex ?? excitementOf(input);
  let start = clamp(Math.min(start0, end0), 0, duration);
  let end = clamp(Math.max(start0, end0), 0, duration);
  if (opts.snap !== false) ({ start, end } = snapEdges(start, end, words, duration));
  const pick = describe(input, ex, start, end, peakIn(ex, start, end));
  const title = opts.title?.trim();
  return {
    ...pick,
    // Your title leads the description too, as the factory's own titles do.
    ...(title
      ? {
          title,
          headline: title.length <= 48 ? title.replace(/[.!?]+$/, "") : undefined,
          description: pick.description.startsWith(`${pick.title} — `) ? title + pick.description.slice(pick.title.length) : pick.description,
        }
      : {}),
    ...(opts.hook?.trim() ? { hook: opts.hook.trim().toUpperCase() } : {}),
    reason: opts.reason ?? `You picked ${fmt(start)}–${fmt(end)}.`,
  };
}

/** How far a chosen moment's edges may move to land on whole sentences, seconds. */
export const MOMENT_SLACK = 2.5;

/**
 * Edges for a moment you chose: back to the start of the sentence it cuts
 * into, on to the end of the sentence it cuts off, and never through a word,
 * but never more than MOMENT_SLACK from where you put them.
 */
export function snapEdges(start0: number, end0: number, words: Word[], duration: number): { start: number; end: number } {
  let start = start0;
  let end = end0;
  if (words.length) {
    const sentences = splitSentences(words);
    const sIn = sentences.find((x) => x.s < start && x.e > start);
    const wIn = words.find((w) => w.s < start && w.e > start);
    if (sIn && start - sIn.s <= MOMENT_SLACK) start = sIn.s - 0.15;
    else if (wIn) start = wIn.s - 0.1;
    const eIn = sentences.find((x) => x.s < end && x.e > end);
    const wEnd = words.find((w) => w.s < end && w.e > end);
    if (eIn && eIn.e - end <= MOMENT_SLACK) end = eIn.e + 0.35;
    else if (wEnd) end = wEnd.e + 0.1;
  }
  start = clamp(start, Math.max(0, start0 - MOMENT_SLACK), start0);
  end = clamp(end, end0, Math.min(duration, end0 + MOMENT_SLACK));
  return { start: round(start), end: round(end) };
}

const CALL = /^(clip (that|it|this)|(somebody|someone|chat|yo|bro) clip|clip clip|clipping (that|it|this)|clipped (that|it))\b/;

/**
 * Where someone on stream says "clip that" (or "clip it", "somebody clip
 * that"): the moment worth clipping is just before. Calls within 20 s of each
 * other count once.
 */
export function clipCalls(words: Word[]): { s: number; e: number; text: string }[] {
  const out: { s: number; e: number; text: string }[] = [];
  for (let i = 0; i < words.length; i++) {
    const text = words
      .slice(i, i + 3)
      .map((w) => w.w.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, ""))
      .join(" ");
    const m = CALL.exec(text);
    if (!m) continue;
    const n = m[0].split(" ").length;
    if (!out.length || words[i].s - out[out.length - 1].s >= 20) out.push({ s: words[i].s, e: words[Math.min(words.length - 1, i + n - 1)].e, text: m[0] });
    i += n - 1;
  }
  return out;
}

/** A short for each "clip that": the stretch just before the call, cut before anyone says it. */
export function callMoments(input: MomentInput, ex = excitementOf(input)): MomentPick[] {
  const { words, duration } = input;
  const target = clamp(Math.round((input.minSec + input.maxSec) / 2), input.minSec, input.maxSec);
  const out: MomentPick[] = [];
  for (const call of clipCalls(words)) {
    const stop = call.s - 0.08;
    if (stop < input.minSec) continue;
    let { start, end } = refineBounds(Math.max(0, stop - target), stop, { words, cuts: input.cuts, duration, minSec: input.minSec, maxSec: input.maxSec });
    // Snapping may have pulled the call back in; it never goes in the short.
    // Word times are a little loose, so stop a third of a second early when
    // there's room, but never in the last word before it, and never earlier:
    // the quiet before a call is often the moment itself (a play, a fall).
    const before = [...words].reverse().find((w) => w.e <= stop);
    end = Math.min(end, stop, Math.max(call.s - 0.35, (before?.e ?? 0) + 0.3));
    if (end - start < input.minSec) start = Math.max(0, end - input.minSec);
    if (end - start < MOMENT_MIN_CALL) continue;
    const pick = describe(input, ex, start, end, peakIn(ex, start, end));
    out.push({ ...pick, score: Math.max(pick.score, 88), reason: `Someone said "${call.text}" at ${fmt(call.s)}. ${pick.reason}` });
  }
  return out;
}

const MOMENT_MIN_CALL = 5;

const round = (v: number) => Math.round(v * 100) / 100;

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
