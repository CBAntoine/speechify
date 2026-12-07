// The quarterly repick: which short-term ideas deserve the three places for
// the next quarter, decided from prices up to one date and nothing after.
// Ideas are found on two years of days (the pick window), then have to have
// made money in the year after that (the recent check); the best of those by
// return-for-drawdown in that recent year get the places. walkForward()
// replays this at each of the last quarter-ends to see whether repicking
// would have beaten leaving the Core alone.
// No server imports, so it's unit tested.

import type { SleeveSpec, Stats } from "./engine.ts";
import { coreRun, funnel, ideaCorrelation, ideaRun, MIN_TRADES_REPICK, portfolioRun, SLEEVE_MAX_CORR, type Gate, type IdeaKind, type IdeaRule } from "./research.ts";
import { MAX_SLEEVES } from "./signals.ts";
import { runStudy } from "./study.ts";
import { addDays, BITCOIN, bookUpTo, lastIndexTo, type PriceBook, type Settings } from "./types.ts";
import type { CoreSpec } from "./engine.ts";

/** Labels need fewer signals on two years of days than on three. */
const REPICK_LABEL_MIN = { keeps: 4, snaps: 8 };

export interface RepickIdea {
  key: string;
  symbol: string;
  kind: IdeaKind;
  rule: IdeaRule;
  failed?: Gate | "recent";
  pick?: Stats;
  recent?: Stats;
  chosen: boolean;
  /** Why it was passed over although it got through. */
  skipped?: string;
}

export interface Repick {
  date: string;
  pickFrom: string;
  pickTo: string;
  checkFrom: string;
  checkTo: string;
  ideas: RepickIdea[];
  /** The keys that get a place, best first. */
  picks: string[];
}

/** The same day of the year, `n` years away. */
export function shiftYears(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y + n, m - 1, d));
  // 29 February in a year without one becomes the 28th.
  if (t.getUTCMonth() !== m - 1) t.setUTCDate(0);
  return t.toISOString().slice(0, 10);
}

type RepickSettings = Pick<Settings, "tickers" | "capital" | "costPct" | "marginRatePct">;

export function repick(book: PriceBook, s: RepickSettings, date: string, max = MAX_SLEEVES): Repick {
  const pickTo = shiftYears(date, -1);
  const pickFrom = addDays(shiftYears(date, -3), 1);
  const checkFrom = addDays(pickTo, 1);
  const symbols = s.tickers.filter((t) => t !== BITCOIN && book[t]?.d.length);
  const study = runStudy(book, symbols, pickFrom, pickTo, REPICK_LABEL_MIN);
  const ideas: RepickIdea[] = funnel(book, s, study, symbols, pickFrom, pickTo, MIN_TRADES_REPICK).map((i) => ({ key: i.key, symbol: i.symbol, kind: i.kind, rule: i.rule, failed: i.failed, pick: i.train, chosen: false }));

  for (const idea of ideas) {
    if (idea.failed) continue;
    idea.recent = ideaRun(book, s, idea.symbol, idea.rule, checkFrom, date).stats;
    if (!(idea.recent.ret > 0) || idea.recent.trades < 1) idea.failed = "recent";
  }
  const ranked = ideas.filter((i) => !i.failed).sort((a, b) => b.recent!.rd - a.recent!.rd || a.key.localeCompare(b.key));
  const whole = new Map(ranked.map((i) => [i.key, ideaRun(book, s, i.symbol, i.rule, pickFrom, date).sim]));
  const chosen: RepickIdea[] = [];
  for (const idea of ranked) {
    if (chosen.length >= max) {
      idea.skipped = "the places were taken by better ones";
      continue;
    }
    if (chosen.some((c) => c.symbol === idea.symbol)) {
      idea.skipped = `${idea.symbol} already has an idea`;
      continue;
    }
    const twin = chosen.find((c) => (ideaCorrelation(whole.get(c.key)!, whole.get(idea.key)!, s.capital) ?? 0) > SLEEVE_MAX_CORR);
    if (twin) {
      idea.skipped = `moves too much like ${twin.symbol}`;
      continue;
    }
    idea.chosen = true;
    chosen.push(idea);
  }
  return { date, pickFrom, pickTo, checkFrom, checkTo: date, ideas, picks: chosen.map((c) => c.key) };
}

/** The last `n` calendar quarter-ends on or before a date, oldest first. */
export function quarterEnds(upTo: string, n: number): string[] {
  const [y, m] = upTo.split("-").map(Number);
  const ends = ["03-31", "06-30", "09-30", "12-31"];
  const out: string[] = [];
  let year = y;
  let q = Math.floor((m - 1) / 3);
  while (out.length < n) {
    const day = `${year}-${ends[q]}`;
    if (day <= upTo) out.push(day);
    q--;
    if (q < 0) {
      q = 3;
      year--;
    }
  }
  return out.reverse();
}

export interface WalkForward {
  quarters: { quarter: string; decided: string; picks: string[] }[];
  from: string;
  to: string;
  withRepicks: Stats;
  coreOnly: Stats;
  dates: string[];
  equity: number[];
  /** The Core alone, on its own days (the same market days in practice). */
  coreDates: string[];
  coreEquity: number[];
  /** The same repick run twice, once on all the prices and once with everything after its date cut off. */
  proof: { date: string; same: boolean };
  /** Quarter-ends that were left out because the prices don't go back far enough. */
  skipped: number;
}

/** What a repick decided, without anything that could differ for a harmless reason. */
function essence(r: Repick): string {
  return JSON.stringify({ picks: r.picks, ideas: r.ideas.map((i) => [i.key, i.failed ?? "", i.pick?.ret ?? null, i.pick?.trades ?? null, i.recent?.ret ?? null, i.recent?.rd ?? null, i.chosen]) });
}

/** One repick, run with the future present and with it cut off: the two must agree. */
export function repickProof(book: PriceBook, s: RepickSettings, date: string): { date: string; same: boolean } {
  return { date, same: essence(repick(book, s, date)) === essence(repick(bookUpTo(book, date), s, date)) };
}

/**
 * Quarterly repicks replayed over the last `n` quarter-ends: at each one
 * the ideas are picked from what was known that day, ideas that lost their
 * place are sold at the next open, and new ones wait for their next signal.
 */
export function walkForward(book: PriceBook, s: RepickSettings, core: CoreSpec, n = 11): WalkForward {
  const eb = book[core.engine];
  if (!eb?.d.length) throw new Error(`There are no prices for ${core.engine}.`);
  const to = eb.d[eb.d.length - 1];
  const ends = quarterEnds(to, n);
  // A repick looks back three years, and the 200-day average needs about ten months before that.
  const usable = ends.filter((q) => addDays(shiftYears(q, -3), -300) >= eb.d[0]);
  if (!usable.length) throw new Error("The prices don't go back far enough for a quarterly repick: it looks back three years, plus ten months for the long averages.");

  const specs = new Map<string, SleeveSpec>();
  const quarters = usable.map((quarter) => {
    const decided = eb.d[lastIndexTo(eb, quarter)];
    const r = repick(book, s, decided);
    for (const i of r.ideas) if (i.chosen) specs.set(i.key, { key: i.key, symbol: i.symbol, rule: i.rule });
    return { quarter, decided, picks: r.picks };
  });
  const from = addDays(quarters[0].decided, 1);
  const p = { book, core, capital: s.capital, costPct: s.costPct, marginRatePct: s.marginRatePct };
  const run = portfolioRun(p, [...specs.values()], from, to, { schedule: quarters.map((q) => ({ from: q.decided, keys: q.picks })) });
  const alone = coreRun(book, s, core, from, to);
  return {
    quarters,
    from,
    to,
    withRepicks: run.stats,
    coreOnly: alone.stats,
    dates: run.sim.dates,
    equity: run.sim.equity,
    coreDates: alone.sim.dates,
    coreEquity: alone.sim.equity,
    proof: repickProof(book, s, quarters[Math.floor(quarters.length / 2)].decided),
    skipped: ends.length - usable.length,
  };
}
