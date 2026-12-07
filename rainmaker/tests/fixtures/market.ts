// A made-up market for the Trading lab's tests: the same tickers the lab
// studies by default, with daily prices that have the features the rules
// look for (long falls the 200-day average can step aside from, funds that
// bounce after a sharp drop, funds that keep running after a new high) and
// plenty that have none. Seeded, so it's the same market every time.

import { gaussian, seeded } from "../../src/lib/trading/indicators.ts";
import type { Bars, PriceBook } from "../../src/lib/trading/types.ts";

/** Weekdays from one date to another, inclusive. */
export function weekdays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** Stretches when the whole market falls. */
const BEARS: [string, string][] = [
  ["2020-02-20", "2020-04-03"],
  ["2022-01-10", "2022-10-14"],
  ["2023-08-01", "2023-10-27"],
  ["2025-02-20", "2025-04-25"],
  ["2026-06-01", "2026-07-17"],
];

interface Asset {
  symbol: string;
  start: number;
  beta: number;
  /** Its own daily wobble, as a fraction. */
  idio: number;
  /** Its own daily drift. */
  drift?: number;
  /** Extra daily drift while the market is falling. */
  bearDrift?: number;
  /** Bounces after sharp drops. */
  snap?: number;
  /** Runs: its own drift wanders slowly instead of resetting each day. */
  run?: number;
}

const ASSETS: Asset[] = [
  { symbol: "SPY", start: 320, beta: 1, idio: 0.0015, snap: 0.45 },
  { symbol: "QQQ", start: 215, beta: 1.3, idio: 0.003, run: 0.00012 },
  { symbol: "IWM", start: 165, beta: 1.1, idio: 0.005 },
  { symbol: "DIA", start: 285, beta: 0.85, idio: 0.002, snap: 0.45 },
  { symbol: "SHY", start: 84, beta: 0, idio: 0.0004, drift: 0.00008 },
  { symbol: "IEF", start: 110, beta: -0.12, idio: 0.0035, drift: 0.00002 },
  { symbol: "TLT", start: 137, beta: -0.25, idio: 0.008, drift: -0.00005 },
  { symbol: "GLD", start: 143, beta: 0.02, idio: 0.0075, drift: 0.0003, bearDrift: 0.0006, run: 0.0001 },
  { symbol: "XLK", start: 92, beta: 1.25, idio: 0.004, run: 0.00015 },
  { symbol: "XLF", start: 30, beta: 1.05, idio: 0.005 },
  { symbol: "XLE", start: 60, beta: 0.8, idio: 0.012, run: 0.0002 },
  { symbol: "XLV", start: 101, beta: 0.7, idio: 0.004, snap: 0.6 },
  { symbol: "XLI", start: 81, beta: 1, idio: 0.004 },
  { symbol: "XLY", start: 125, beta: 1.1, idio: 0.005 },
  { symbol: "XLP", start: 62, beta: 0.55, idio: 0.004, snap: 0.7 },
  { symbol: "XLU", start: 64, beta: 0.45, idio: 0.006, snap: 0.7 },
  { symbol: "XLB", start: 60, beta: 0.95, idio: 0.006 },
  { symbol: "EFA", start: 69, beta: 0.85, idio: 0.005 },
  { symbol: "EEM", start: 44, beta: 0.9, idio: 0.008 },
  { symbol: "VNQ", start: 92, beta: 0.9, idio: 0.007 },
  { symbol: "SLV", start: 16, beta: 0.2, idio: 0.015 },
  { symbol: "HYG", start: 87, beta: 0.4, idio: 0.0025, snap: 0.7 },
  { symbol: "SMH", start: 71, beta: 1.5, idio: 0.01, run: 0.0002 },
  { symbol: "BTC/USD", start: 29000, beta: 1, idio: 0.035, drift: 0.0008 },
];

export function makeMarket(opts: { from?: string; to?: string; seed?: number } = {}): PriceBook {
  const days = weekdays(opts.from ?? "2020-01-02", opts.to ?? "2026-12-04");
  const rand = seeded(opts.seed ?? 20260101);
  const bear = days.map((d) => BEARS.some(([a, b]) => d >= a && d <= b));
  const market = days.map((_, i) => (bear[i] ? -0.0012 + 0.015 * gaussian(rand) : 0.00085 + 0.008 * gaussian(rand)));
  const book: PriceBook = {};
  for (const a of ASSETS) {
    const bars: Bars = { d: [], o: [], h: [], l: [], c: [], v: [] };
    let close = a.start;
    let wander = 0;
    let r1 = 0;
    let r2 = 0;
    for (let i = 0; i < days.length; i++) {
      // Bitcoin's history at the broker starts in 2021.
      if (a.symbol === "BTC/USD" && days[i] < "2021-01-01") continue;
      if (a.run) wander = 0.985 * wander + a.run * gaussian(rand);
      let r = a.beta * market[i] + a.idio * gaussian(rand) + (a.drift ?? 0) + (bear[i] ? (a.bearDrift ?? 0) : 0) + wander;
      // A bounce after a sharp two-day drop, while the market as a whole is rising.
      if (a.snap && !bear[i]) r -= a.snap * Math.min(0, r1 + r2 + 0.006);
      const overnight = 0.15 * r + 0.001 * gaussian(rand);
      const open = close * (1 + overnight);
      const next = close * (1 + r);
      const spread = Math.abs(r) * 0.3 + a.idio * 0.5 + 0.001;
      bars.d.push(days[i]);
      bars.o.push(round(open));
      bars.c.push(round(next));
      bars.h.push(round(Math.max(open, next) * (1 + spread * rand())));
      bars.l.push(round(Math.min(open, next) * (1 - spread * rand())));
      bars.v.push(Math.round(1_000_000 * (0.6 + rand())));
      close = next;
      r2 = r1;
      r1 = r;
    }
    book[a.symbol] = bars;
  }
  return book;
}

const round = (x: number) => Math.round(x * 10000) / 10000;
