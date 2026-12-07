// The backtest: pretend money walked through past prices one day at a time.
// The order of a day never changes: yesterday evening's orders fill at
// today's open, stop orders can go off during the day, the account is valued
// at the close, and only then are tomorrow's orders decided, from prices up
// to today (signals.ts). Every buy and every sell pays the cost.
// No server imports, so it's unit tested.

import { exitNow, highVol, sleeveSignals, SLOT_HALF_PCT, SLOT_PCT, trendSeries, type SleeveRule, type TrendRule } from "./signals.ts";
import { CASH, daysBetween, type Bars, type PriceBook } from "./types.ts";

/** The long-term holding: the growth fund while it's above its trend line, the safe one (or cash) while it isn't. */
export interface CoreSpec {
  engine: string;
  /** A ticker, or CASH. */
  safe: string;
  rule: TrendRule;
  /** Share of the account, in percent. 100 unless borrowing has been stopped. */
  weightPct?: number;
}

/** One short-term idea on one ticker. */
export interface SleeveSpec {
  key: string;
  symbol: string;
  rule: SleeveRule;
}

export interface SimInput {
  book: PriceBook;
  /** First and last day, inclusive. Orders decided the evening before `from` fill at its open. */
  from: string;
  to: string;
  capital: number;
  /** Cost of each buy and each sell, in percent. */
  costPct: number;
  /** Yearly interest on money borrowed overnight, in percent. */
  marginRatePct?: number;
  core?: CoreSpec;
  sleeves?: SleeveSpec[];
  /** Which ideas may trade from the close of each date on (a quarterly repick). Without it: all of them, always. */
  schedule?: { from: string; keys: string[] }[];
  /** Share of the account one idea gets, in percent. */
  slotPct?: number;
  /** Half that share on jumpy days. */
  volHalf?: boolean;
}

export interface Fill {
  date: string;
  /** "core", or the idea's key. */
  key: string;
  symbol: string;
  side: "buy" | "sell";
  shares: number;
  price: number;
  reason: string;
}

export interface Trade {
  key: string;
  symbol: string;
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  /** open: still held on the last day, valued at that close. */
  reason: "signal" | "time" | "stop" | "dropped" | "switch" | "open";
  /** After costs, as a fraction: 0.01 is +1%. */
  ret: number;
  pnl: number;
  /** Days in the trade, the buy day included. */
  days: number;
  shares: number;
}

export interface SimResult {
  dates: string[];
  /** The account's value at each close. */
  equity: number[];
  /** What the Core held at each close: a ticker or CASH. */
  coreHolds: string[];
  trades: Trade[];
  fills: Fill[];
  /** The most that was borrowed at any close. */
  borrowedMax: number;
  /** What each evening's orders were sized on: the account's value at that close, less the night's interest on borrowed money. */
  sizedOn: number[];
}

interface Leg {
  key: string;
  symbol: string;
  shares: number;
  entryDate: string;
  entryPrice: number;
  entryIx: number;
  stop?: number;
}

const indexes = new WeakMap<Bars, Map<string, number>>();

function dateIndex(bars: Bars): Map<string, number> {
  let m = indexes.get(bars);
  if (!m) indexes.set(bars, (m = new Map(bars.d.map((d, i) => [d, i]))));
  return m;
}

export function simulate(input: SimInput): SimResult {
  const { book, from, to, capital, core } = input;
  const cost = input.costPct / 100;
  const rate = (input.marginRatePct ?? 0) / 100;
  const sleeves = input.sleeves ?? [];
  const slot = input.slotPct ?? SLOT_PCT;
  const half = slot * (SLOT_HALF_PCT / SLOT_PCT);
  const schedule = input.schedule ? [...input.schedule].sort((a, b) => a.from.localeCompare(b.from)) : undefined;

  const symbols = new Set<string>(sleeves.map((s) => s.symbol));
  if (core) {
    symbols.add(core.engine);
    if (core.safe !== CASH) symbols.add(core.safe);
  }
  const bars = (sym: string): Bars => {
    const b = book[sym];
    if (!b || !b.d.length) throw new Error(`There are no prices for ${sym}.`);
    return b;
  };
  const ixOf = (sym: string, date: string) => dateIndex(bars(sym)).get(date);

  const days = new Set<string>();
  let before = "";
  for (const sym of symbols) {
    for (const d of bars(sym).d) {
      if (d >= from && d <= to) days.add(d);
      else if (d < from && d > before) before = d;
    }
  }
  const dates = [...days].sort();
  const out: SimResult = { dates, equity: [], coreHolds: [], trades: [], fills: [], borrowedMax: 0, sizedOn: [] };
  if (!dates.length) return out;

  let cash = capital;
  let coreLeg: Leg | null = null;
  const legs = new Map<string, Leg>();
  const last: Record<string, number> = {};
  let coreWant: { symbol: string; shares: number } | null = null;
  const enter = new Map<string, number>();
  const exit = new Map<string, Trade["reason"]>();
  const specs = new Map(sleeves.map((s) => [s.key, s]));
  // Each rule's signals, worked out once over the whole price list (every one of them only looks back).
  const signals = new Map(sleeves.map((s) => [s.key, sleeveSignals(s.rule, bars(s.symbol))]));
  const trend = core ? trendSeries(core.rule, bars(core.engine)) : [];

  const value = () => {
    let v = cash;
    if (coreLeg) v += coreLeg.shares * (last[coreLeg.symbol] ?? coreLeg.entryPrice);
    for (const leg of legs.values()) v += leg.shares * (last[leg.symbol] ?? leg.entryPrice);
    return v;
  };

  const buy = (key: string, symbol: string, shares: number, date: string, ix: number, price: number, reason: string): Leg => {
    cash -= shares * price * (1 + cost);
    out.fills.push({ date, key, symbol, side: "buy", shares, price, reason });
    return { key, symbol, shares, entryDate: date, entryPrice: price, entryIx: ix };
  };

  const sell = (leg: Leg, date: string, ix: number, price: number, reason: Trade["reason"]) => {
    cash += leg.shares * price * (1 - cost);
    out.fills.push({ date, key: leg.key, symbol: leg.symbol, side: "sell", shares: leg.shares, price, reason });
    out.trades.push({
      key: leg.key,
      symbol: leg.symbol,
      entryDate: leg.entryDate,
      entryPrice: leg.entryPrice,
      exitDate: date,
      exitPrice: price,
      reason,
      ret: (price * (1 - cost)) / (leg.entryPrice * (1 + cost)) - 1,
      pnl: leg.shares * (price * (1 - cost) - leg.entryPrice * (1 + cost)),
      days: ix - leg.entryIx + 1,
      shares: leg.shares,
    });
  };

  /** The evening of `date`: tomorrow's orders, from prices up to today's close. */
  const decide = (date: string) => {
    coreWant = null;
    enter.clear();
    exit.clear();
    const equity = value();
    if (core) {
      const ix = ixOf(core.engine, date);
      if (ix !== undefined) {
        const want = trend[ix] === true ? core.engine : core.safe;
        if (want !== (coreLeg?.symbol ?? CASH)) {
          if (want === CASH) coreWant = { symbol: CASH, shares: 0 };
          else {
            const wix = ixOf(want, date);
            const px = wix !== undefined ? bars(want).c[wix] : last[want];
            if (px > 0) coreWant = { symbol: want, shares: (equity * ((core.weightPct ?? 100) / 100)) / px };
          }
        }
      }
    }
    let active: Set<string> | undefined;
    if (schedule) {
      active = new Set();
      for (const s of schedule) if (s.from <= date) active = new Set(s.keys);
    }
    for (const key of legs.keys()) if (active && !active.has(key)) exit.set(key, "dropped");
    for (const spec of sleeves) {
      if (active && !active.has(spec.key)) continue;
      const ix = ixOf(spec.symbol, date);
      if (ix === undefined) continue;
      const b = bars(spec.symbol);
      const sig = signals.get(spec.key)!;
      const leg = legs.get(spec.key);
      if (leg) {
        const why = exitNow(sig, ix, ix - leg.entryIx + 1);
        if (why) exit.set(spec.key, why);
      } else if (sig.entry[ix]) {
        const pct = input.volHalf && highVol(b)[ix] ? half : slot;
        const shares = (equity * (pct / 100)) / b.c[ix];
        if (shares > 0) enter.set(spec.key, shares);
      }
    }
  };

  if (before) decide(before);

  for (let g = 0; g < dates.length; g++) {
    const date = dates[g];

    // 1. The open: last evening's orders fill.
    const want = coreWant as { symbol: string; shares: number } | null;
    if (want) {
      const held = coreLeg as Leg | null;
      if (held) {
        const ix = ixOf(held.symbol, date);
        if (ix !== undefined) {
          sell(held, date, ix, bars(held.symbol).o[ix], "switch");
          coreLeg = null;
        }
      }
      if (!coreLeg && want.symbol !== CASH) {
        const ix = ixOf(want.symbol, date);
        if (ix !== undefined) coreLeg = buy("core", want.symbol, want.shares, date, ix, bars(want.symbol).o[ix], "switch");
      }
    }
    for (const [key, why] of exit) {
      const leg = legs.get(key);
      const ix = leg ? ixOf(leg.symbol, date) : undefined;
      if (!leg || ix === undefined) continue;
      sell(leg, date, ix, bars(leg.symbol).o[ix], why);
      legs.delete(key);
    }
    for (const [key, shares] of enter) {
      const spec = specs.get(key);
      const ix = spec ? ixOf(spec.symbol, date) : undefined;
      if (!spec || ix === undefined || legs.has(key)) continue;
      const b = bars(spec.symbol);
      const leg = buy(key, spec.symbol, shares, date, ix, b.o[ix], "signal");
      const stopPct = signals.get(spec.key)!.stopPct;
      if (stopPct > 0) leg.stop = b.o[ix] * (1 - stopPct / 100);
      legs.set(key, leg);
    }

    // 2. During the day: a stop order at the broker sells when the price reaches it,
    //    or at the open when the price has already fallen through it overnight.
    for (const [key, leg] of [...legs]) {
      if (leg.stop === undefined) continue;
      const ix = ixOf(leg.symbol, date);
      if (ix === undefined) continue;
      const b = bars(leg.symbol);
      if (leg.entryIx < ix && b.o[ix] <= leg.stop) sell(leg, date, ix, b.o[ix], "stop");
      else if (b.l[ix] <= leg.stop) sell(leg, date, ix, leg.stop, "stop");
      else continue;
      legs.delete(key);
    }

    // 3. The close: what the account is worth.
    for (const sym of symbols) {
      const ix = ixOf(sym, date);
      if (ix !== undefined) last[sym] = bars(sym).c[ix];
    }
    out.equity.push(value());
    out.coreHolds.push((coreLeg as Leg | null)?.symbol ?? CASH);
    if (cash < 0) {
      out.borrowedMax = Math.max(out.borrowedMax, -cash);
      // Interest on what's borrowed overnight, for every night until the next trading day.
      if (rate > 0) cash -= -cash * (rate / 360) * (g + 1 < dates.length ? daysBetween(date, dates[g + 1]) : 1);
    }
    out.sizedOn.push(value());

    // 4. The evening: tomorrow's orders.
    if (g + 1 < dates.length) decide(date);
  }

  // What's still held on the last day, valued at that close.
  const end = dates[dates.length - 1];
  const held: Leg[] = [...(coreLeg ? [coreLeg as Leg] : []), ...legs.values()];
  for (const leg of held) {
    const px = last[leg.symbol] ?? leg.entryPrice;
    out.trades.push({
      key: leg.key,
      symbol: leg.symbol,
      entryDate: leg.entryDate,
      entryPrice: leg.entryPrice,
      exitDate: end,
      exitPrice: px,
      reason: "open",
      ret: px / (leg.entryPrice * (1 + cost)) - 1,
      pnl: leg.shares * (px - leg.entryPrice * (1 + cost)),
      days: (ixOf(leg.symbol, end) ?? leg.entryIx) - leg.entryIx + 1,
      shares: leg.shares,
    });
  }
  return out;
}

export interface Stats {
  /** Whole-period return after costs, as a fraction. */
  ret: number;
  /** The same, per year. */
  perYear: number;
  /** The worst fall from a high, as a fraction. */
  maxDd: number;
  /** Return per year divided by the worst fall: the higher the better. */
  rd: number;
  years: number;
  trades: number;
  wins: number;
  /** Average trade after costs, as a fraction. */
  avgTrade: number | null;
  /** What winning trades made divided by what losing trades lost. null: there were no losing trades. */
  profitFactor: number | null;
}

/** Biggest value the return-to-drawdown figure may take, so a period with no fall at all doesn't read as infinity. */
const RD_CAP = 99;

/**
 * The figures everything is judged on. `trades` are the ones to count:
 * for one idea tested by itself that's all of them, for a whole portfolio
 * pass the ideas' trades and leave the Core's switches out.
 */
export function stats(sim: Pick<SimResult, "dates" | "equity">, capital: number, trades: Trade[] = []): Stats {
  const n = sim.equity.length;
  const endValue = n ? sim.equity[n - 1] : capital;
  const ret = endValue / capital - 1;
  const years = n ? Math.max(1, daysBetween(sim.dates[0], sim.dates[n - 1]) + 1) / 365.25 : 0;
  const perYear = years >= 0.5 ? (1 + ret <= 0 ? -1 : (1 + ret) ** (1 / years) - 1) : ret;
  let peak = capital;
  let maxDd = 0;
  for (const e of sim.equity) {
    if (e > peak) peak = e;
    else maxDd = Math.max(maxDd, 1 - e / peak);
  }
  const rd = maxDd < 1e-9 ? (perYear > 0 ? RD_CAP : 0) : Math.max(-RD_CAP, Math.min(RD_CAP, perYear / maxDd));
  let won = 0;
  let lost = 0;
  let wins = 0;
  let sum = 0;
  for (const t of trades) {
    sum += t.ret;
    if (t.ret > 0) {
      wins++;
      won += t.ret;
    } else lost -= t.ret;
  }
  return {
    ret,
    perYear,
    maxDd,
    rd,
    years,
    trades: trades.length,
    wins,
    avgTrade: trades.length ? sum / trades.length : null,
    profitFactor: !trades.length ? 0 : lost > 0 ? won / lost : null,
  };
}

/** Each day's change in the account's value, as a fraction, by date. */
export function dailyReturns(sim: Pick<SimResult, "dates" | "equity">, capital: number): Map<string, number> {
  const m = new Map<string, number>();
  let prev = capital;
  sim.equity.forEach((e, i) => {
    m.set(sim.dates[i], e / prev - 1);
    prev = e;
  });
  return m;
}

/** A value curve cut down to at most `max` points for drawing, always keeping the first and the last. */
export function thin(dates: string[], values: number[], max = 260): { d: string[]; v: number[] } {
  const n = values.length;
  if (n <= max) return { d: [...dates], v: values.map(round2) };
  const d: string[] = [];
  const v: number[] = [];
  for (let k = 0; k < max; k++) {
    const i = Math.round((k * (n - 1)) / (max - 1));
    d.push(dates[i]);
    v.push(round2(values[i]));
  }
  return { d, v };
}

const round2 = (x: number) => Math.round(x * 100) / 100;
