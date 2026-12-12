import type { ChosenMoment, TranscriptHit, Word, WordFix } from "./types.ts";

// Transcript tools shared by the server, the CLI and the dashboard:
// timecodes you type, searching what was said, and fixing misheard words.
// Nothing in here may import Node modules.

/** "1:02:03.5" → 3723.5, "12:30" → 750, "95" → 95, "1h2m3s" → 3723. NaN when it isn't a time. */
export function parseTimecode(text: string): number {
  const t = text.trim().toLowerCase();
  if (!t) return NaN;
  const hms = /^(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(t.replace(/\s+/g, ""));
  if (hms && (hms[1] || hms[2] || hms[3])) return Number(hms[1] ?? 0) * 3600 + Number(hms[2] ?? 0) * 60 + Number(hms[3] ?? 0);
  if (!/^\d+(?::\d{1,2}){0,2}(?:[.,]\d+)?$/.test(t)) return NaN;
  const [main, frac] = t.split(/[.,]/);
  const parts = main.split(":").map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return NaN;
  return parts.reduce((acc, p) => acc * 60 + p, 0) + (frac ? Number(`0.${frac}`) : 0);
}

/** 750 → "12:30", 3723.5 → "1:02:03.5". */
export function formatTimecode(sec: number): string {
  const s = Math.max(0, Math.round((sec || 0) * 10) / 10);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s - h * 3600 - m * 60;
  const whole = Math.floor(rest);
  const tenth = Math.round((rest - whole) * 10);
  const ss = `${String(whole).padStart(2, "0")}${tenth ? `.${tenth}` : ""}`;
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

export const MOMENT_MIN = 3;
export const MOMENT_MAX = 180;

/**
 * Moments you type: "12:30-13:05", "1:02:00 to 1:02:40 the heist", "12:30+35"
 * (a start and a length), several separated by new lines, semicolons or commas.
 * Anything after a range is its title. Bad parts come back as errors.
 */
export function parseMoments(text: string): { moments: ChosenMoment[]; errors: string[] } {
  const moments: ChosenMoment[] = [];
  const errors: string[] = [];
  const T = "[0-9hms:.]+";
  for (const raw of text.split(/[\n;]+|,(?=\s*\d)/)) {
    const part = raw.trim();
    if (!part) continue;
    const range = new RegExp(`^(${T})\\s*(?:-|–|—|to)\\s*(${T})\\s*(.*)$`, "i").exec(part);
    const plus = new RegExp(`^(${T})\\s*\\+\\s*(\\d+(?:\\.\\d+)?)\\s*s?\\b\\s*(.*)$`, "i").exec(part);
    let start = NaN;
    let end = NaN;
    let rest = "";
    if (range) {
      start = parseTimecode(range[1]);
      end = parseTimecode(range[2]);
      rest = range[3];
    } else if (plus) {
      start = parseTimecode(plus[1]);
      end = start + Number(plus[2]);
      rest = plus[3];
    }
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      errors.push(`"${part}": write it as start-end, e.g. 12:30-13:05`);
      continue;
    }
    if (end <= start) {
      errors.push(`"${part}": the end is before the start`);
      continue;
    }
    if (end - start < MOMENT_MIN || end - start > MOMENT_MAX) {
      errors.push(`"${part}": a short has to be ${MOMENT_MIN}–${MOMENT_MAX} s long (this is ${Math.round(end - start)} s)`);
      continue;
    }
    const title = rest.replace(/^[\s:–—-]+/, "").replace(/^["'“”]+|["'“”]+$/g, "").trim();
    moments.push({ start, end, ...(title ? { title: title.slice(0, 100) } : {}) });
  }
  return { moments, errors };
}

/** Moments back to text, one per line. */
export function formatMoments(moments: ChosenMoment[]): string {
  return moments.map((m) => `${formatTimecode(m.start)}-${formatTimecode(m.end)}${m.title ? ` ${m.title}` : ""}`).join("\n");
}

// ── Search ───────────────────────────────────────────────────────────

/** "Don't!" → "dont", "Café" → "cafe". */
export function normWord(w: string): string {
  return w
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

export function tokens(text: string): string[] {
  return text.split(/\s+/).map(normWord).filter(Boolean);
}

/** Edit distance, capped: anything over `max` comes back as max + 1. */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** 2: the same word. 1: close enough (a longer form, or one letter off, which is how names get misheard). 0: no. */
function wordMatch(q: string, w: string): 0 | 1 | 2 {
  if (!w) return 0;
  if (q === w) return 2;
  if (q.length >= 4 && w.startsWith(q)) return 1;
  if (q.length >= 5 && distance(q, w, 1) <= 1) return 1;
  return 0;
}

function joinWords(ws: Word[]): string {
  return ws
    .map((w) => w.w)
    .join(" ")
    .replace(/\s+([,.!?…])/g, "$1")
    .trim();
}

const LOOSE_SPAN = 8;

/**
 * Where something is said. A phrase matches word for word (a longer form or
 * one letter off counts, since names get misheard); when it isn't said as a
 * phrase, all its words within 8 s of each other count as a loose hit.
 * Hits come back in VOD order.
 */
export function searchWords(words: Word[], query: string, opts: { context?: number; limit?: number } = {}): TranscriptHit[] {
  const q = tokens(query);
  if (!q.length || !words.length) return [];
  const ctx = opts.context ?? 8;
  const limit = opts.limit ?? 100;
  const norm = words.map((w) => normWord(w.w));
  const hits: TranscriptHit[] = [];
  const hit = (i: number, j: number, loose: boolean): TranscriptHit => ({
    s: words[i].s,
    e: words[j].e,
    before: joinWords(words.slice(Math.max(0, i - ctx), i)),
    match: joinWords(words.slice(i, j + 1)),
    after: joinWords(words.slice(j + 1, j + 1 + ctx)),
    ...(loose ? { loose: true } : {}),
  });
  for (let i = 0; i + q.length <= words.length; i++) {
    let exact = true;
    let ok = true;
    for (let k = 0; k < q.length; k++) {
      const m = wordMatch(q[k], norm[i + k]);
      if (!m) {
        ok = false;
        break;
      }
      if (m === 1) exact = false;
    }
    if (ok) {
      hits.push(hit(i, i + q.length - 1, !exact));
      i += q.length - 1;
    }
  }
  if (!hits.length && q.length > 1) {
    // Not said as a phrase: every word within a few seconds of each other.
    let lastEnd = -Infinity;
    for (let i = 0; i < words.length; i++) {
      if (words[i].s < lastEnd || !q.some((t) => wordMatch(t, norm[i]))) continue;
      const seen = new Set<number>();
      let j = i;
      for (; j < words.length && words[j].s - words[i].s <= LOOSE_SPAN; j++) {
        q.forEach((t, k) => wordMatch(t, norm[j]) && seen.add(k));
        if (seen.size === q.length) break;
      }
      if (seen.size === q.length && j < words.length) {
        hits.push(hit(i, j, true));
        lastEnd = words[j].e;
      }
    }
  }
  return hits.slice(0, limit);
}

// ── Fixing words ─────────────────────────────────────────────────────

const TAIL = /[,.!?…"')\]]+$/;
const bare = (w: string) => w.replace(TAIL, "").replace(/^["'(\[]+/, "");

/**
 * Put right a misheard word or phrase everywhere it's said: "kai sennat" →
 * "Kai Cenat". Matching ignores case and punctuation; the fix keeps the
 * original's timing, speaker, stress and trailing punctuation, and a
 * lowercase fix follows the original's capitals. Running it twice changes
 * nothing ("Cenat" → "Kai Cenat" won't become "Kai Kai Cenat").
 */
export function applyFixes(words: Word[], fixes: WordFix[]): { words: Word[]; changed: number } {
  let out = words;
  let changed = 0;
  for (const fix of fixes) {
    const from = tokens(fix.from);
    const toWords = fix.to.trim().split(/\s+/).filter(Boolean);
    const to = toWords.map(normWord).filter(Boolean);
    const sameWords = from.length === to.length && from.every((t, k) => t === to[k]);
    if (!from.length || (sameWords && fix.from.trim() === fix.to.trim())) continue;
    const typedCase = /\p{Lu}/u.test(fix.to);
    // Where the misheard words sit inside the fix ("cenat" inside "kai cenat"), to spot places already fixed.
    let inner = -1;
    for (let k = 0; !sameWords && k + from.length <= to.length; k++) if (from.every((t, m) => t === to[k + m])) inner = k;
    const norm = out.map((w) => normWord(w.w));
    const next: Word[] = [];
    let i = 0;
    while (i < out.length) {
      const match = i + from.length <= out.length && from.every((t, k) => t === norm[i + k]);
      const done =
        match &&
        (sameWords
          ? toWords.every((w, k) => bare(out[i + k].w) === bare(w))
          : inner >= 0 && i - inner >= 0 && i - inner + to.length <= out.length && to.every((t, k) => t === norm[i - inner + k]));
      if (!match || done) {
        next.push(out[i]);
        i++;
        continue;
      }
      const span = out.slice(i, i + from.length);
      const s = span[0].s;
      const e = span[span.length - 1].e;
      const tail = TAIL.exec(span[span.length - 1].w)?.[0] ?? "";
      const em = span.some((w) => w.em);
      const sp = span[0].sp;
      const letters = span.map((w) => w.w).join("").replace(/[^\p{L}]/gu, "");
      const shout = letters.length > 1 && letters === letters.toUpperCase();
      const capital = /^\p{Lu}/u.test(bare(span[0].w));
      const cased = (w: string, k: number) => (typedCase ? w : shout ? w.toUpperCase() : k === 0 && capital ? w.charAt(0).toUpperCase() + w.slice(1) : w);
      const total = toWords.reduce((n, w) => n + w.length, 0) || 1;
      let at = s;
      toWords.forEach((w, k) => {
        const last = k === toWords.length - 1;
        const len = ((e - s) * w.length) / total;
        const word: Word = { w: cased(w, k) + (last && !/[,.!?…]$/.test(w) ? tail : ""), s: Math.round(at * 1000) / 1000, e: Math.round((last ? e : at + len) * 1000) / 1000 };
        if (sp !== undefined) word.sp = sp;
        if (em) word.em = true;
        next.push(word);
        at += len;
      });
      changed++;
      i += from.length;
    }
    out = next;
  }
  return { words: out, changed };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The same fixes in a title, hook or description: whole words only, keeping a capital where the original had one. */
export function fixText(text: string, fixes: WordFix[]): string {
  let out = text;
  for (const fix of fixes) {
    const parts = fix.from.trim().split(/\s+/).map((p) => p.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean);
    if (!parts.length) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${parts.map(escapeRe).join("[^\\p{L}\\p{N}]+")}(?![\\p{L}\\p{N}])`, "giu");
    const to = fix.to.trim();
    out = out.replace(re, (m) => {
      if (/\p{Lu}/u.test(to)) return to;
      const letters = m.replace(/[^\p{L}]/gu, "");
      if (letters.length > 1 && letters === letters.toUpperCase()) return to.toUpperCase();
      return /^\p{Lu}/u.test(m) ? to.charAt(0).toUpperCase() + to.slice(1) : to;
    });
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

/** A window of `len` seconds around something said: most of it before (the setup), the rest after. */
export function windowAround(s: number, e: number, len: number, duration: number): { start: number; end: number } {
  const span = Math.max(len, e - s + 2);
  let start = s - (span - (e - s)) * 0.6;
  let end = start + span;
  if (start < 0) {
    end -= start;
    start = 0;
  }
  if (end > duration) {
    start = Math.max(0, start - (end - duration));
    end = duration;
  }
  return { start: Math.round(start * 10) / 10, end: Math.round(end * 10) / 10 };
}

/** Fixes from you: trimmed, no empty "from", no duplicates (the last one wins). */
export function cleanFixes(raw: unknown): WordFix[] {
  if (!Array.isArray(raw)) return [];
  const map = new Map<string, WordFix>();
  for (const f of raw) {
    if (!f || typeof f !== "object") continue;
    const from = String((f as WordFix).from ?? "").trim().slice(0, 60);
    const to = String((f as WordFix).to ?? "").trim().slice(0, 60);
    if (!tokens(from).length) continue;
    map.set(tokens(from).join(" "), { from, to });
  }
  return [...map.values()].slice(0, 50);
}
