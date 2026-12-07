// The asset study: how each fund has behaved, measured on the training days
// only. Its labels decide which short-term idea a fund is even allowed to
// try: "keeps going" funds may try the Breakout, "snaps back" funds may try
// the Dip Buy. The course's own cut-offs aren't published, so the ones here
// are ours and the screen says what they are.
// No server imports, so it's unit tested.

import { changes, correlation, mean } from "./indicators.ts";
import { BREAKOUT, DIP_BUY, highVol, sleeveSignals, TREND_200, trendSeries } from "./signals.ts";
import { firstIndexFrom, lastIndexTo, type Bars, type PriceBook } from "./types.ts";

/** How far ahead each label looks, in trading days, and how many signals it needs to count. */
export const KEEPS_DAYS = 20;
export const SNAPS_DAYS = 5;
export const KEEPS_MIN = 6;
export const SNAPS_MIN = 12;
const YEAR = 252;

export interface Behaviour {
  /** How many separate signals there were. */
  signals: number;
  /** Average return after a signal, as a fraction. */
  avg: number | null;
  /** Average return over the same number of days from any day at all. */
  usual: number | null;
  /** Enough signals, a gain, and better than usual. */
  label: boolean;
}

export interface TickerStudy {
  symbol: string;
  days: number;
  /** After a new 50-day high in an uptrend: the next 20 days. */
  keepsGoing: Behaviour;
  /** After a sharp drop in an uptrend: the next 5 days. */
  snapsBack: Behaviour;
  /** Return per year on days that began above the 200-day average, and on days that began below it. */
  trend: { up: number | null; down: number | null; gap: number | null; upDays: number; downDays: number };
  /** The average size of a day's move on calm days and on jumpy ones, as a fraction. */
  moves: { calm: number | null; jumpy: number | null };
}

export interface Study {
  from: string;
  to: string;
  tickers: TickerStudy[];
  /** How closely each pair's daily moves go together, -1 to 1. */
  corr: { symbols: string[]; m: (number | null)[][] };
}

/** Bought at the open after day i, held to the close `n` days after it. */
function ahead(bars: Bars, i: number, n: number): number {
  return bars.c[i + n] / bars.o[i + 1] - 1;
}

function behaviour(bars: Bars, a: number, b: number, signal: boolean[], n: number, min: number): Behaviour {
  const after: number[] = [];
  const any: number[] = [];
  let lastSignal = -Infinity;
  for (let i = a; i + n <= b; i++) {
    any.push(ahead(bars, i, n));
    // Signals closer together than the look-ahead would count the same days twice.
    if (signal[i] && i - lastSignal >= n) {
      after.push(ahead(bars, i, n));
      lastSignal = i;
    }
  }
  const avg = after.length ? mean(after) : null;
  const usual = any.length ? mean(any) : null;
  return { signals: after.length, avg, usual, label: after.length >= min && avg !== null && usual !== null && avg > 0 && avg > usual };
}

export function studyTicker(symbol: string, bars: Bars, from: string, to: string, min: { keeps?: number; snaps?: number } = {}): TickerStudy {
  const a = firstIndexFrom(bars, from);
  const b = lastIndexTo(bars, to);
  const days = Math.max(0, b - a + 1);
  const ch = changes(bars.c);
  const above = trendSeries(TREND_200, bars);
  const jumpy = highVol(bars);
  const up: number[] = [];
  const down: number[] = [];
  const calm: number[] = [];
  const wild: number[] = [];
  // A day is sorted by what was known the evening before it.
  for (let i = Math.max(a, 1); i <= b; i++) {
    if (above[i - 1] === true) up.push(ch[i]);
    else if (above[i - 1] === false) down.push(ch[i]);
    (jumpy[i - 1] ? wild : calm).push(Math.abs(ch[i]));
  }
  const upYear = up.length ? mean(up) * YEAR : null;
  const downYear = down.length ? mean(down) * YEAR : null;
  return {
    symbol,
    days,
    keepsGoing: behaviour(bars, a, b, sleeveSignals(BREAKOUT, bars).entry, KEEPS_DAYS, min.keeps ?? KEEPS_MIN),
    snapsBack: behaviour(bars, a, b, sleeveSignals(DIP_BUY, bars).entry, SNAPS_DAYS, min.snaps ?? SNAPS_MIN),
    trend: { up: upYear, down: downYear, gap: upYear !== null && downYear !== null ? upYear - downYear : null, upDays: up.length, downDays: down.length },
    moves: { calm: calm.length ? mean(calm) : null, jumpy: wild.length ? mean(wild) : null },
  };
}

/** Each day's move by date, inside a window. */
export function movesByDate(bars: Bars, from: string, to: string): Map<string, number> {
  const ch = changes(bars.c);
  const m = new Map<string, number>();
  for (let i = Math.max(1, firstIndexFrom(bars, from)); i <= lastIndexTo(bars, to); i++) m.set(bars.d[i], ch[i]);
  return m;
}

/** How closely two lists of dated moves go together, over the dates they share. */
export function pairCorrelation(a: Map<string, number>, b: Map<string, number>): number | null {
  const x: number[] = [];
  const y: number[] = [];
  for (const [d, v] of a) {
    const w = b.get(d);
    if (w === undefined) continue;
    x.push(v);
    y.push(w);
  }
  const c = correlation(x, y);
  return Number.isNaN(c) ? null : c;
}

export function runStudy(book: PriceBook, symbols: string[], from: string, to: string, min: { keeps?: number; snaps?: number } = {}): Study {
  const have = symbols.filter((s) => book[s]?.d.length);
  const tickers = have.map((s) => studyTicker(s, book[s], from, to, min));
  const moves = have.map((s) => movesByDate(book[s], from, to));
  const m = have.map((_, i) => have.map((__, j) => (i === j ? 1 : j < i ? null : pairCorrelation(moves[i], moves[j]))));
  for (let i = 0; i < have.length; i++) for (let j = 0; j < i; j++) m[i][j] = m[j][i];
  return { from, to, tickers, corr: { symbols: have, m } };
}

export function correlationOf(study: Study, a: string, b: string): number | null {
  const i = study.corr.symbols.indexOf(a);
  const j = study.corr.symbols.indexOf(b);
  return i < 0 || j < 0 ? null : study.corr.m[i][j];
}
