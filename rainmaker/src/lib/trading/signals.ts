// The trading rules themselves, in one place. The backtest (engine.ts) and
// the paper bot (bot.ts) both ask this file what to do at a day's close, so
// what was tested is exactly what runs. Every answer for day i uses prices
// up to day i only: orders it leads to are filled at the next day's open.
// No server imports, so it's unit tested.

import { changes, ema, rollMax, rollMedian, rollMin, rollStd, rsi, sma } from "./indicators.ts";
import type { Bars } from "./types.ts";

/** Which side of its trend line a fund is on. */
export type TrendRule = { kind: "sma" | "ema"; n: number } | { kind: "cross"; fast: number; slow: number };

/** Buy a sharp dip in a fund that's in an uptrend; sell the bounce. */
export interface DipRule {
  type: "dip";
  /** Buy when the 2-day RSI closes under this. */
  rsiBelow: number;
  /** Only above this many days' average. */
  trend: number;
  /** Sell after a close above this many days' average… */
  exitMa: number;
  /** …or after this many days in the trade. */
  maxDays: number;
  /** A stop order at the broker this many percent under the buy price. */
  stopPct: number;
}

/** Buy a new high in a fund that's in an uptrend; sell when it gives way. */
export interface BreakoutRule {
  type: "breakout";
  /** Buy when the close is above every close of this many days before. */
  high: number;
  /** Sell after a close below every close of this many days before… */
  exitLow: number;
  /** …or a close under this many days' average. */
  trend: number;
  stopPct: number;
}

/** Made-up signals for the engine's own honesty checks: buy after each flag, sell after `holdDays`. */
export interface FlagsRule {
  type: "flags";
  flags: boolean[];
  holdDays: number;
}

export type SleeveRule = DipRule | BreakoutRule | FlagsRule;

/** The guide's rules, as written. */
export const TREND_200: TrendRule = { kind: "sma", n: 200 };
export const DIP_BUY: DipRule = { type: "dip", rsiBelow: 10, trend: 200, exitMa: 5, maxDays: 10, stopPct: 8 };
export const BREAKOUT: BreakoutRule = { type: "breakout", high: 50, exitLow: 20, trend: 200, stopPct: 10 };

/** The share of the account one short-term idea gets, in percent, and the reduced share on jumpy days. */
export const SLOT_PCT = 20;
export const SLOT_HALF_PCT = 10;
/** How many short-term ideas run beside the Core at most. */
export const MAX_SLEEVES = 3;

const cache = new WeakMap<Bars, Map<string, unknown>>();

function memo<T>(bars: Bars, key: string, make: () => T): T {
  let m = cache.get(bars);
  if (!m) cache.set(bars, (m = new Map()));
  if (!m.has(key)) m.set(key, make());
  return m.get(key) as T;
}

const smaOf = (bars: Bars, n: number) => memo(bars, `sma${n}`, () => sma(bars.c, n));

/**
 * For each day's close: true when the fund is above its trend line, false
 * when it's on or below it, null while there isn't enough history to say.
 */
export function trendSeries(rule: TrendRule, bars: Bars): (boolean | null)[] {
  return memo(bars, `trend:${trendKey(rule)}`, () => {
    const c = bars.c;
    if (rule.kind === "cross") {
      const fast = smaOf(bars, rule.fast);
      const slow = smaOf(bars, rule.slow);
      return c.map((_, i) => (Number.isNaN(fast[i]) || Number.isNaN(slow[i]) ? null : fast[i] > slow[i]));
    }
    const line = rule.kind === "ema" ? memo(bars, `ema${rule.n}`, () => ema(c, rule.n)) : smaOf(bars, rule.n);
    return c.map((v, i) => (Number.isNaN(line[i]) ? null : v > line[i]));
  });
}

export interface SleeveSignals {
  /** The buy condition at each day's close. */
  entry: boolean[];
  /** The price-based sell condition at each day's close. */
  exitBase: boolean[];
  /** Sell once the trade has been open this many days, whatever the price did (0: no limit). */
  maxDays: number;
  /** Percent under the buy price for the broker's stop order (0: none). */
  stopPct: number;
}

export function sleeveSignals(rule: SleeveRule, bars: Bars): SleeveSignals {
  if (rule.type === "flags") {
    return { entry: bars.c.map((_, i) => Boolean(rule.flags[i])), exitBase: bars.c.map(() => false), maxDays: Math.max(1, rule.holdDays), stopPct: 0 };
  }
  return memo(bars, `sleeve:${paramKey(rule)}`, () => {
    const c = bars.c;
    const trend = smaOf(bars, rule.trend);
    if (rule.type === "dip") {
      const r = memo(bars, "rsi2", () => rsi(c, 2));
      const line = smaOf(bars, rule.exitMa);
      return {
        entry: c.map((v, i) => r[i] < rule.rsiBelow && v > trend[i]),
        exitBase: c.map((v, i) => v > line[i]),
        maxDays: rule.maxDays,
        stopPct: rule.stopPct,
      };
    }
    const hi = memo(bars, `max${rule.high}`, () => rollMax(c, rule.high));
    const lo = memo(bars, `min${rule.exitLow}`, () => rollMin(c, rule.exitLow));
    return {
      entry: c.map((v, i) => i > 0 && v > hi[i - 1] && v > trend[i]),
      exitBase: c.map((v, i) => (i > 0 && v < lo[i - 1]) || v < trend[i]),
      maxDays: 0,
      stopPct: rule.stopPct,
    };
  });
}

/** Sell at the next open? `held` counts the days the trade has been open, the buy day included. */
export function exitNow(s: SleeveSignals, i: number, held: number): "signal" | "time" | null {
  if (s.exitBase[i]) return "signal";
  if (s.maxDays > 0 && held >= s.maxDays) return "time";
  return null;
}

/** Days over which "jumpy" is measured, and the look-back it's compared with. */
export const VOL_DAYS = 20;
export const VOL_LOOKBACK = 252;

/**
 * A jumpy day: the fund's daily moves over the last 20 days are bigger than
 * their own middle value over the last year. False while there isn't a year
 * of history to compare with.
 */
export function highVol(bars: Bars): boolean[] {
  return memo(bars, "highvol", () => {
    const vol = rollStd(changes(bars.c), VOL_DAYS);
    const mid = rollMedian(vol, VOL_LOOKBACK);
    return vol.map((v, i) => v > mid[i]);
  });
}

function trendKey(rule: TrendRule): string {
  return rule.kind === "cross" ? `x${rule.fast}-${rule.slow}` : `${rule.kind}${rule.n}`;
}

function paramKey(rule: DipRule | BreakoutRule): string {
  return rule.type === "dip" ? `dip:r${rule.rsiBelow}:m${rule.exitMa}:d${rule.maxDays}:s${rule.stopPct}:t${rule.trend}` : `brk:h${rule.high}:l${rule.exitLow}:s${rule.stopPct}:t${rule.trend}`;
}

/** One name for one idea on one ticker, the same wherever it's saved: "dip:XLK:r10:m5:d10:s8:t200". */
export function sleeveKey(symbol: string, rule: DipRule | BreakoutRule): string {
  const [kind, ...rest] = paramKey(rule).split(":");
  return [kind, symbol, ...rest].join(":");
}

export function coreKey(engine: string, safe: string, rule: TrendRule): string {
  return `core:${engine}>${safe}:${trendKey(rule)}`;
}

export function ruleName(rule: SleeveRule): string {
  return rule.type === "dip" ? "Dip Buy" : rule.type === "breakout" ? "Breakout" : "Test signal";
}

export function trendWords(rule: TrendRule): string {
  if (rule.kind === "cross") return `${rule.fast}-day average above the ${rule.slow}-day average`;
  return `close above its ${rule.n}-day ${rule.kind === "ema" ? "weighted average" : "average"}`;
}

const lineWords = (rule: { kind: "sma" | "ema"; n: number }) => `its ${rule.n}-day ${rule.kind === "ema" ? "weighted average" : "average"}`;

/** Where a fund ended the day against its trend line, as the start of a sentence: "SPY closed above its 200-day average". */
export function trendSentence(symbol: string, rule: TrendRule, above: boolean): string {
  if (rule.kind === "cross") return `${symbol}'s ${rule.fast}-day average ${above ? "is" : "isn't"} above its ${rule.slow}-day average`;
  return above ? `${symbol} closed above ${lineWords(rule)}` : `${symbol} didn't close above ${lineWords(rule)}`;
}

/** The long-term holding in one line: "SPY while it closes above its 200-day average, GLD while it doesn't". */
export function coreWords(engine: string, safe: string, rule: TrendRule): string {
  if (rule.kind === "cross") return `${engine} while its ${rule.fast}-day average is above its ${rule.slow}-day average, ${safe} while it isn't`;
  return `${engine} while it closes above ${lineWords(rule)}, ${safe} while it doesn't`;
}

/** A rule in the guide's seven parts, in plain words. */
export function ruleParts(symbol: string, rule: DipRule | BreakoutRule): { part: string; text: string }[] {
  const dip = rule.type === "dip";
  return [
    { part: "Market", text: `${symbol}, in whole shares.` },
    { part: "Setup", text: dip ? `The 2-day RSI closes under ${rule.rsiBelow}: a sharp drop.` : `The close is higher than every close of the ${rule.high} days before.` },
    { part: "Filter", text: `The close is above its ${rule.trend}-day average, so the fund is in an uptrend.` },
    { part: "Entry", text: "Buy at the next day's open." },
    {
      part: "Exit",
      text: dip
        ? `Sell at the next open after a close above the ${rule.exitMa}-day average, or after ${rule.maxDays} days in the trade.`
        : `Sell at the next open after a close lower than every close of the ${rule.exitLow} days before, or a close under the ${rule.trend}-day average.`,
    },
    { part: "Stop", text: `A stop order held at the broker, ${rule.stopPct}% under the buy price.` },
    { part: "Size", text: `${SLOT_PCT}% of the account.` },
  ];
}
