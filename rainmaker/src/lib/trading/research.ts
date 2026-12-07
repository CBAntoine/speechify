// Choosing what to trade, the way the guide lays it out: the Core (one
// growth fund, one safe one, one trend line), the short-term ideas that get
// through every gate, and the portfolio built from them. Everything here is
// decided on the training days. The locked test days are only ever touched
// by lockedRun(), and the server keeps a ledger so each strategy sees them
// once (lib/trading/lab.ts).
// No server imports, so it's unit tested.

import { dailyReturns, simulate, stats, type CoreSpec, type SimResult, type SleeveSpec, type Stats } from "./engine.ts";
import { changes, correlation, mean } from "./indicators.ts";
import { BREAKOUT, coreKey, DIP_BUY, MAX_SLEEVES, sleeveKey, TREND_200, trendSeries, trendWords, type BreakoutRule, type DipRule, type TrendRule } from "./signals.ts";
import { correlationOf, type Study } from "./study.ts";
import { CASH, BITCOIN, firstIndexFrom, lastIndexTo, type PriceBook, type Settings } from "./types.ts";

/** The Core's safe fund has to move this differently from its growth fund. */
export const SAFE_MAX_CORR = 0.5;
/** Two short-term ideas whose daily results move together more than this don't both get a place. */
export const SLEEVE_MAX_CORR = 0.6;
/** Winners have to outweigh losers by this much. */
export const MIN_PROFIT_FACTOR = 1.3;
export const MIN_TRADES = { dip: 15, breakout: 6 } as const;
export const MIN_TRADES_REPICK = { dip: 10, breakout: 4 } as const;

export interface Tested {
  name: string;
  stats: Stats;
  pass: boolean;
}

export interface CorePick {
  key: string;
  spec: CoreSpec;
  /** Every growth fund considered, best first. */
  engines: { symbol: string; gap: number | null; up: number | null; down: number | null }[];
  /** Every safe fund considered, with why it was or wasn't usable. */
  safes: { symbol: string; downYear: number | null; corr: number | null; ok: boolean }[];
  train: Stats;
  neighbors: Tested[];
  doubleCost: Tested;
  /** Profitable after costs on the training days, with every neighbour and at double the cost. */
  trainPass: boolean;
}

type Windowed = Pick<Settings, "capital" | "costPct" | "marginRatePct">;

function runCore(book: PriceBook, s: Windowed, spec: CoreSpec, from: string, to: string, costPct = s.costPct): { sim: SimResult; stats: Stats } {
  const sim = simulate({ book, from, to, capital: s.capital, costPct, marginRatePct: s.marginRatePct, core: spec });
  return { sim, stats: stats(sim, s.capital, sim.trades.filter((t) => t.key === "core")) };
}

/** The rule's close relatives. A rule that only works at exactly 200 days was luck. */
export const TREND_NEIGHBORS: TrendRule[] = [
  { kind: "sma", n: 100 },
  { kind: "sma", n: 150 },
  { kind: "sma", n: 250 },
  { kind: "ema", n: 200 },
  { kind: "cross", fast: 50, slow: 200 },
];

/**
 * The Core, picked on the training days: the growth fund whose good days
 * most clearly come above its 200-day average, and the safe fund that did
 * best on that growth fund's bad days while moving differently from it
 * (cash when none beat doing nothing).
 */
export function pickCore(book: PriceBook, s: Settings, study: Study): CorePick {
  const engines = s.engines
    .map((symbol) => {
      const t = study.tickers.find((x) => x.symbol === symbol)?.trend;
      return { symbol, gap: t?.gap ?? null, up: t?.up ?? null, down: t?.down ?? null };
    })
    .sort((a, b) => (b.gap ?? -Infinity) - (a.gap ?? -Infinity));
  const engine = engines.find((e) => e.gap !== null)?.symbol;
  if (!engine || !book[engine]) throw new Error("None of the growth funds has enough price history to compare. Download prices again, or change the list.");

  const eb = book[engine];
  const above = trendSeries(TREND_200, eb);
  const downDays = new Set<string>();
  for (let i = Math.max(1, firstIndexFrom(eb, s.trainFrom)); i <= lastIndexTo(eb, s.trainTo); i++) if (above[i - 1] === false) downDays.add(eb.d[i]);

  const safes = s.safes.map((symbol) => {
    const b = book[symbol];
    if (!b) return { symbol, downYear: null, corr: null, ok: false };
    const ch = changes(b.c);
    const on: number[] = [];
    for (let i = 1; i < b.d.length; i++) if (downDays.has(b.d[i])) on.push(ch[i]);
    const downYear = on.length ? mean(on) * 252 : null;
    const corr = correlationOf(study, engine, symbol);
    return { symbol, downYear, corr, ok: downYear !== null && downYear > 0 && corr !== null && corr < SAFE_MAX_CORR };
  });
  const safe = [...safes].filter((x) => x.ok).sort((a, b) => (b.downYear ?? 0) - (a.downYear ?? 0))[0]?.symbol ?? CASH;

  const spec: CoreSpec = { engine, safe, rule: TREND_200 };
  const train = runCore(book, s, spec, s.trainFrom, s.trainTo).stats;
  const neighbors = TREND_NEIGHBORS.map((rule) => {
    const st = runCore(book, s, { ...spec, rule }, s.trainFrom, s.trainTo).stats;
    return { name: trendWords(rule), stats: st, pass: st.ret > 0 };
  });
  const dc = runCore(book, s, spec, s.trainFrom, s.trainTo, s.costPct * 2).stats;
  const doubleCost = { name: "At double the cost", stats: dc, pass: dc.ret > 0 };
  return { key: coreKey(engine, safe, TREND_200), spec, engines, safes, train, neighbors, doubleCost, trainPass: train.ret > 0 && neighbors.every((n) => n.pass) && doubleCost.pass };
}

/** The Core on its own over any days. */
export function coreRun(book: PriceBook, s: Windowed, spec: CoreSpec, from: string, to: string) {
  return runCore(book, s, spec, from, to);
}

// ── Short-term ideas ──────────────────────────────────────────

export type IdeaKind = "dip" | "breakout";
export type IdeaRule = DipRule | BreakoutRule;
export type Gate = "label" | "profit" | "trades" | "factor" | "neighbors" | "locked";
export const GATES: Gate[] = ["label", "profit", "trades", "factor", "neighbors", "locked"];

export interface Idea {
  key: string;
  symbol: string;
  kind: IdeaKind;
  rule: IdeaRule;
  /** The first gate it failed. Missing: it's through every gate tried so far. */
  failed?: Gate;
  train?: Stats;
  neighbors?: Tested[];
  /** Its single run on the locked test days. */
  locked?: Stats;
}

/** One idea by itself, with the whole account: how the idea behaves, before it's given a share. */
export function ideaRun(book: PriceBook, s: Windowed, symbol: string, rule: IdeaRule, from: string, to: string): { sim: SimResult; stats: Stats } {
  const spec: SleeveSpec = { key: sleeveKey(symbol, rule), symbol, rule };
  const sim = simulate({ book, from, to, capital: s.capital, costPct: s.costPct, marginRatePct: s.marginRatePct, sleeves: [spec], slotPct: 100 });
  return { sim, stats: stats(sim, s.capital, sim.trades) };
}

export function ideaNeighbors(rule: IdeaRule): { name: string; rule: IdeaRule }[] {
  if (rule.type === "dip") {
    return [
      { name: "RSI under 5", rule: { ...rule, rsiBelow: 5 } },
      { name: "RSI under 15", rule: { ...rule, rsiBelow: 15 } },
      { name: "3-day average exit", rule: { ...rule, exitMa: 3 } },
      { name: "10-day average exit", rule: { ...rule, exitMa: 10 } },
    ];
  }
  return [
    { name: "20-day high", rule: { ...rule, high: 20 } },
    { name: "100-day high", rule: { ...rule, high: 100 } },
  ];
}

/** Every fund the bot could trade, paired with both ideas. */
export function allIdeas(symbols: string[]): Idea[] {
  const out: Idea[] = [];
  for (const symbol of symbols) {
    if (symbol === BITCOIN) continue;
    out.push({ key: sleeveKey(symbol, DIP_BUY), symbol, kind: "dip", rule: DIP_BUY });
    out.push({ key: sleeveKey(symbol, BREAKOUT), symbol, kind: "breakout", rule: BREAKOUT });
  }
  return out;
}

/**
 * Gates one to five, on the days given (the training days, or a repick's
 * pick window): the idea suits the fund's label, it made money after costs,
 * it traded often enough to mean something, winners outweighed losers, and
 * its close relatives made money too.
 */
export function funnel(book: PriceBook, s: Windowed, study: Study, symbols: string[], from: string, to: string, minTrades: { dip: number; breakout: number } = MIN_TRADES): Idea[] {
  return allIdeas(symbols).map((idea) => {
    const t = study.tickers.find((x) => x.symbol === idea.symbol);
    if (!book[idea.symbol] || !(idea.kind === "dip" ? t?.snapsBack.label : t?.keepsGoing.label)) return { ...idea, failed: "label" as Gate };
    const train = ideaRun(book, s, idea.symbol, idea.rule, from, to).stats;
    const base = { ...idea, train };
    if (!(train.ret > 0)) return { ...base, failed: "profit" as Gate };
    if (train.trades < minTrades[idea.kind]) return { ...base, failed: "trades" as Gate };
    if (train.profitFactor !== null && train.profitFactor < MIN_PROFIT_FACTOR) return { ...base, failed: "factor" as Gate };
    const neighbors = ideaNeighbors(idea.rule).map((n) => {
      const st = ideaRun(book, s, idea.symbol, n.rule, from, to).stats;
      return { name: n.name, stats: st, pass: st.ret > 0 };
    });
    return neighbors.every((n) => n.pass) ? { ...base, neighbors } : { ...base, neighbors, failed: "neighbors" as Gate };
  });
}

/** How many ideas are still standing after each gate. */
export function funnelCounts(ideas: Idea[]): { gate: Gate | "start"; left: number }[] {
  const out: { gate: Gate | "start"; left: number }[] = [{ gate: "start", left: ideas.length }];
  GATES.forEach((gate, g) => {
    const reached = ideas.filter((i) => !i.failed || GATES.indexOf(i.failed) > g);
    // The locked gate only counts ideas that have had their run.
    out.push({ gate, left: gate === "locked" ? reached.filter((i) => i.locked).length : reached.length });
  });
  return out;
}

// ── The portfolio ─────────────────────────────────────────────

export interface PortfolioInput extends Windowed {
  book: PriceBook;
  core: CoreSpec;
}

export function portfolioRun(p: PortfolioInput, sleeves: SleeveSpec[], from: string, to: string, opts: { volHalf?: boolean; schedule?: { from: string; keys: string[] }[] } = {}): { sim: SimResult; stats: Stats } {
  const sim = simulate({ book: p.book, from, to, capital: p.capital, costPct: p.costPct, marginRatePct: p.marginRatePct, core: p.core, sleeves, volHalf: opts.volHalf, schedule: opts.schedule });
  return { sim, stats: stats(sim, p.capital, sim.trades.filter((t) => t.key !== "core")) };
}

/** How closely two ideas' own daily results go together, over days when at least one of them was in a trade. */
export function ideaCorrelation(a: SimResult, b: SimResult, capital: number): number | null {
  const ra = dailyReturns(a, capital);
  const rb = dailyReturns(b, capital);
  const x: number[] = [];
  const y: number[] = [];
  for (const [d, v] of ra) {
    const w = rb.get(d);
    if (w === undefined || (v === 0 && w === 0)) continue;
    x.push(v);
    y.push(w);
  }
  const c = correlation(x, y);
  return Number.isNaN(c) ? null : c;
}

export interface AssemblyStep {
  /** The idea added at this step. Missing on the first: the Core alone. */
  added?: string;
  stats: Stats;
  /** What else was tried at this step and what it would have scored, or why it was left out. */
  tried: { key: string; rd?: number; skipped?: string }[];
}

export interface Assembly {
  steps: AssemblyStep[];
  chosen: string[];
  /** Half-size positions on jumpy days: whether it helped, and both results. */
  volHalf: boolean;
  volTest?: { full: Stats; half: Stats };
  final: Stats;
}

/**
 * Builds the portfolio on the days given: the Core first, then one idea at
 * a time, each time the one that lifts return-for-drawdown the most, until
 * nothing helps or three are in. Never two ideas on one fund, never two
 * whose results move together.
 */
export function assemble(p: PortfolioInput, candidates: SleeveSpec[], from: string, to: string, max = MAX_SLEEVES): Assembly {
  const alone = new Map(candidates.map((c) => [c.key, simulate({ book: p.book, from, to, capital: p.capital, costPct: p.costPct, marginRatePct: p.marginRatePct, sleeves: [c], slotPct: 100 })]));
  const chosen: SleeveSpec[] = [];
  let best = portfolioRun(p, [], from, to).stats;
  const steps: AssemblyStep[] = [{ stats: best, tried: [] }];
  while (chosen.length < max) {
    const tried: AssemblyStep["tried"] = [];
    let pick: { spec: SleeveSpec; stats: Stats } | undefined;
    for (const c of candidates) {
      if (chosen.includes(c)) continue;
      if (chosen.some((x) => x.symbol === c.symbol)) {
        tried.push({ key: c.key, skipped: `${c.symbol} already has an idea` });
        continue;
      }
      const twin = chosen.find((x) => (ideaCorrelation(alone.get(x.key)!, alone.get(c.key)!, p.capital) ?? 0) > SLEEVE_MAX_CORR);
      if (twin) {
        tried.push({ key: c.key, skipped: `moves too much like ${twin.symbol}` });
        continue;
      }
      const st = portfolioRun(p, [...chosen, c], from, to).stats;
      tried.push({ key: c.key, rd: st.rd });
      if (st.rd > best.rd && (!pick || st.rd > pick.stats.rd)) pick = { spec: c, stats: st };
    }
    if (!pick) {
      if (tried.length) steps.push({ stats: best, tried });
      break;
    }
    chosen.push(pick.spec);
    best = pick.stats;
    steps.push({ added: pick.spec.key, stats: best, tried });
  }
  let volHalf = false;
  let volTest: Assembly["volTest"];
  if (chosen.length) {
    const half = portfolioRun(p, chosen, from, to, { volHalf: true }).stats;
    volTest = { full: best, half };
    volHalf = half.rd > best.rd;
  }
  return { steps, chosen: chosen.map((c) => c.key), volHalf, volTest, final: volHalf && volTest ? volTest.half : best };
}
