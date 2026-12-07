// The backtest's honesty checks. A backtest is only worth reading if it
// can't see the future and its sums are right, so before any real rule is
// tested the engine has to: find an edge that was planted on purpose, find
// nothing in pure noise, and catch a signal that cheats by peeking at
// tomorrow's price. The look-ahead check is also run on every real rule.
// No server imports, so it's unit tested.

import { simulate, stats, type SleeveSpec } from "./engine.ts";
import { gaussian, seeded } from "./indicators.ts";
import { firstBars, type Bars } from "./types.ts";
import { dayWords } from "./words.ts";

export type Series = (number | boolean | null)[];

export interface GuardResult {
  pass: boolean;
  /** How many dates were tried. */
  checked: number;
  /** The first date where the past changed once the future was cut off, when one did. */
  failedAt?: string;
  detail?: string;
}

const same = (a: number | boolean | null | undefined, b: number | boolean | null | undefined) => a === b || (typeof a === "number" && typeof b === "number" && Number.isNaN(a) && Number.isNaN(b));

/**
 * The look-ahead check. Works the signals out on all the prices, then again
 * on the prices cut off after each of `dates` random days: every signal up
 * to the cut has to come out the same. One that changes was using prices
 * from after its own day.
 */
export function lookAheadGuard(compute: (bars: Bars) => Series[], bars: Bars, opts: { dates?: number; seed?: number; from?: number } = {}): GuardResult {
  const n = bars.d.length;
  const want = opts.dates ?? 30;
  const lo = Math.min(Math.max(opts.from ?? 0, 1), n - 1);
  const rand = seeded(opts.seed ?? 7);
  let full: Series[];
  try {
    full = compute(bars);
  } catch (err) {
    return { pass: false, checked: 0, detail: err instanceof Error ? err.message : String(err) };
  }
  const cuts = new Set<number>();
  for (let tries = 0; cuts.size < Math.min(want, n - 1 - lo) && tries < want * 50; tries++) cuts.add(lo + Math.floor(rand() * (n - 1 - lo)));
  let checked = 0;
  for (const k of [...cuts].sort((a, b) => a - b)) {
    checked++;
    let part: Series[];
    try {
      part = compute(firstBars(bars, k + 1));
    } catch (err) {
      return { pass: false, checked, failedAt: bars.d[k], detail: `The signal couldn't be worked out without later prices: ${err instanceof Error ? err.message : String(err)}` };
    }
    for (let s = 0; s < full.length; s++) {
      for (let i = 0; i <= k; i++) {
        if (!same(full[s][i], part[s]?.[i])) {
          return { pass: false, checked, failedAt: bars.d[k], detail: `With prices cut off after ${bars.d[k]}, the signal for ${bars.d[i]} changed from ${String(full[s][i])} to ${String(part[s]?.[i])}.` };
        }
      }
    }
  }
  return { pass: true, checked };
}

/** Made-up daily prices: no drift, about 1% moves, with an open between yesterday's close and today's. */
export function randomWalk(days: number, seed: number, bump?: { flags: boolean[]; pct: number }): Bars {
  const rand = seeded(seed);
  const bars: Bars = { d: [], o: [], h: [], l: [], c: [], v: [] };
  let close = 100;
  let t = Date.UTC(2000, 0, 3);
  for (let i = 0; i < days; i++) {
    // Zero average move in the price itself (the log moves carry a small correction).
    const open = close * Math.exp(0.004 * gaussian(rand) - 0.000008);
    const planted = bump && i > 0 && bump.flags[i - 1] ? 1 + bump.pct / 100 : 1;
    close = open * planted * Math.exp(0.009 * gaussian(rand) - 0.0000405);
    bars.d.push(new Date(t).toISOString().slice(0, 10));
    bars.o.push(open);
    bars.c.push(close);
    bars.h.push(Math.max(open, close) * (1 + 0.002 * rand()));
    bars.l.push(Math.min(open, close) * (1 - 0.002 * rand()));
    bars.v.push(1_000_000);
    t += 86_400_000;
  }
  return bars;
}

function randomFlags(days: number, seed: number, every: number): boolean[] {
  const rand = seeded(seed);
  // Never two days running, so one trade is over before the next begins.
  const flags: boolean[] = [];
  for (let i = 0; i < days; i++) flags.push(i > 0 && i < days - 3 && !flags[i - 1] && !flags[i - 2] && rand() < 1 / every);
  return flags;
}

export interface SyntheticCheck {
  id: "planted" | "noise" | "cheat" | "costs";
  name: string;
  /** What it proves, in a sentence. */
  what: string;
  pass: boolean;
  /** What was measured, for the table. */
  measured: string;
  expected: string;
}

function flagTrades(bars: Bars, flags: boolean[], costPct: number) {
  const spec: SleeveSpec = { key: "test", symbol: "TEST", rule: { type: "flags", flags, holdDays: 1 } };
  const sim = simulate({ book: { TEST: bars }, from: bars.d[0], to: bars.d[bars.d.length - 1], capital: 100_000, costPct, sleeves: [spec], slotPct: 100 });
  const closed = sim.trades.filter((t) => t.reason !== "open");
  return stats(sim, 100_000, closed);
}

const pct = (x: number, digits = 2) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(digits)}%`;

/** How far either side of its centre the planted edge may land. At the guide's cost that makes its own band, +0.60% to +1.20%. */
const PLANTED_BAND = 0.003;

/**
 * Costs are charged, and charged exactly: the same trades are run with the
 * cost and with none, and what each trade lost has to be one buy and one
 * sell's worth to within a two-hundredth of a hundredth of a percent. The
 * two checks above can't tell (their bands are wider than the cost), so
 * this one does. `run` gives a set of trades' average result at a cost.
 */
export function costsCheck(costPct: number, run: (costPct: number) => { avgTrade: number | null; trades: number }): SyntheticCheck {
  const free = run(0);
  const charged = run(costPct);
  const c = costPct / 100;
  // A trade keeps (1 − c) / (1 + c) of what it would have been worth for free.
  const expected = (1 + (free.avgTrade ?? 0)) * (1 - (1 - c) / (1 + c));
  const took = (free.avgTrade ?? 0) - (charged.avgTrade ?? 0);
  const show = (x: number) => `${(x * 100).toFixed(3)}%`;
  return {
    id: "costs",
    name: "Costs are charged",
    what: "The same trades with your cost and with none. What each trade loses has to be exactly one buy and one sell's worth: no more, no less.",
    pass: free.trades >= 500 && charged.trades === free.trades && Math.abs(took - expected) <= 0.00005,
    measured: `${show(took)} off each trade over ${free.trades.toLocaleString("en-US")} trades`,
    expected: `${show(expected)} off each trade`,
  };
}

/**
 * The checks the engine must pass before anything it says is believed: the
 * guide's three, and one more that proves the cost is charged. Each uses
 * made-up prices, so the right answer is known.
 */
export function syntheticChecks(costPct: number, seed = 11): SyntheticCheck[] {
  const days = 6000;
  const flags = randomFlags(days, seed + 1, 4);

  // 1. Planted edge: the day after every flag gains an extra 1% between its open and its close.
  const planted = flagTrades(randomWalk(days, seed, { flags, pct: 1 }), flags, costPct);
  const plantedAvg = planted.avgTrade ?? 0;

  // 2. Pure noise: the same flags on prices with nothing planted. All that's left is the cost.
  const quiet = randomWalk(days, seed + 2);
  const noise = flagTrades(quiet, flags, costPct);
  const noiseAvg = noise.avgTrade ?? 0;
  const costRound = (2 * costPct) / 100;
  // What's planted, less a buy and a sell: the band sits around that, so it holds for any cost.
  const plantedMid = 0.01 - costRound;

  // 3. A signal that cheats: "buy when tomorrow closes higher than today".
  const walk = randomWalk(800, seed + 3);
  const cheat = lookAheadGuard((b) => [b.c.map((c, i) => b.c[i + 1] > c)], walk, { dates: 30, seed });

  return [
    {
      id: "planted",
      name: "Planted edge",
      what: "Made-up prices get an extra 1% the day after each signal. The engine has to find it, less the cost of trading.",
      pass: planted.trades >= 500 && plantedAvg >= plantedMid - PLANTED_BAND - 1e-12 && plantedAvg <= plantedMid + PLANTED_BAND + 1e-12,
      measured: `${pct(plantedAvg)} a trade over ${planted.trades.toLocaleString("en-US")} trades`,
      expected: `${pct(plantedMid - PLANTED_BAND)} to ${pct(plantedMid + PLANTED_BAND)} a trade`,
    },
    {
      id: "noise",
      name: "Pure noise",
      what: "The same signals on prices with nothing planted. The engine has to find nothing: about zero, less the cost of trading.",
      pass: noise.trades >= 500 && Math.abs(noiseAvg + costRound) <= 0.0015,
      measured: `${pct(noiseAvg)} a trade over ${noise.trades.toLocaleString("en-US")} trades`,
      expected: `about ${pct(-costRound)} a trade (the cost alone)`,
    },
    {
      id: "cheat",
      name: "Cheating signal",
      what: "A signal that peeks at tomorrow's price. The look-ahead check has to catch it and stop.",
      pass: !cheat.pass,
      measured: cheat.pass ? "Not caught" : `Caught at ${cheat.failedAt ? dayWords(cheat.failedAt) : "the first date tried"}`,
      expected: "Caught",
    },
    costsCheck(costPct, (c) => flagTrades(quiet, flags, c)),
  ];
}
