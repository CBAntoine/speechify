// The paper bot's decisions, with nothing in them that talks to the broker:
// what to order for tomorrow's open from tonight's prices, how big, under
// which safety limits, and what counts as the account matching. bot.ts does
// what this file decides. Every signal comes from signals.ts, the file the
// backtest reads, so what was tested is what runs.
// No server imports, so it's unit tested.

import { randomWalk } from "./checks.ts";
import type { NyClock } from "./clock.ts";
import { EVENING_FROM_MIN, MISSED_FROM_MIN, MORNING_FROM_MIN, MORNING_UNTIL_MIN } from "./clock.ts";
import type { CoreSpec, Fill, SimResult, SleeveSpec } from "./engine.ts";
import { fingerprint } from "./fingerprint.ts";
import { exitNow, highVol, ruleName, sleeveSignals, SLOT_HALF_PCT, SLOT_PCT, trendSeries, trendWords } from "./signals.ts";
import { BITCOIN, bookUpTo, CASH, firstIndexFrom, lastIndexTo, type Bars, type PriceBook } from "./types.ts";

// ── What the bot holds ────────────────────────────────────────

/** The stop order the broker holds under one idea's shares. */
export interface StopOrder {
  price: number;
  /** Its name at the broker. A stop that was cancelled is placed again under the next name. */
  clientId: string;
  n: number;
  orderId?: string;
}

/** One holding, as the bot believes it stands. */
export interface BotLeg {
  /** "core", or the idea's key. */
  key: string;
  symbol: string;
  shares: number;
  /** The market day it was bought. */
  entryDay: string;
  entryPrice: number;
  /** Percent under the buy price for its stop order (ideas only). */
  stopPct?: number;
  stop?: StopOrder;
}

export interface BotBook {
  /** null: the Core is in cash. */
  core: BotLeg | null;
  sleeves: Record<string, BotLeg>;
}

export const emptyBook = (): BotBook => ({ core: null, sleeves: {} });

/** The broker's opening auction takes whole shares only, so every size is rounded down. */
export function wholeShares(x: number): number {
  return Number.isFinite(x) && x > 0 ? Math.floor(x + 1e-9) : 0;
}

/**
 * A Core fund that should have been sold when the Core switched and wasn't
 * (its sale never filled). It stays on the books under this name, and the
 * next evening sells it.
 */
export const strayKey = (symbol: string) => `core-old:${symbol}`;
export const isStray = (key: string) => key.startsWith("core-old:");

/** What gets traded, as the bot needs it. */
export interface BotLineup {
  core: CoreSpec;
  sleeves: SleeveSpec[];
  /** Half-size positions on jumpy days. */
  volHalf: boolean;
  /** Share of the account one idea gets, in percent. */
  slotPct: number;
}

/** Shares the bot should have at the broker, by ticker. */
export function expectedShares(book: BotBook): Record<string, number> {
  const out: Record<string, number> = {};
  if (book.core && book.core.shares > 0) out[book.core.symbol] = book.core.shares;
  for (const leg of Object.values(book.sleeves)) if (leg.shares > 0) out[leg.symbol] = (out[leg.symbol] ?? 0) + leg.shares;
  return out;
}

export interface Mismatch {
  symbol: string;
  bot: number;
  broker: number;
}

/** Where the broker's positions differ from what the bot believes it holds. Empty: they match. */
export function reconcile(book: BotBook, positions: { symbol: string; qty: number }[]): Mismatch[] {
  const want = expectedShares(book);
  const have: Record<string, number> = {};
  for (const p of positions) if (p.qty !== 0) have[p.symbol] = (have[p.symbol] ?? 0) + p.qty;
  return [...new Set([...Object.keys(want), ...Object.keys(have)])]
    .sort()
    .filter((s) => (want[s] ?? 0) !== (have[s] ?? 0))
    .map((s) => ({ symbol: s, bot: want[s] ?? 0, broker: have[s] ?? 0 }));
}

// ── Orders ────────────────────────────────────────────────────

export type OrderReason = "switch" | "entry" | "signal" | "time" | "dropped" | "trim" | "topup";

export interface PlannedOrder {
  /** Its name at the broker: the same evening always gives the same names, so nothing is ordered twice. */
  clientId: string;
  /** "core", or the idea's key. */
  leg: string;
  symbol: string;
  side: "buy" | "sell";
  /** Whole shares. */
  qty: number;
  /** open: queued tonight for the opening auction. after: placed by the morning check once the sells before it have filled. */
  when: "open" | "after";
  reason: OrderReason;
  /** For an idea's buy: the stop to place under the price it fills at, in percent. */
  stopPct?: number;
  /** The close it was sized on. */
  ref: number;
  /** What it is, in plain words. */
  words: string;
}

/**
 * An order's name at the broker. Made from the day it's for, what it's for
 * and which way it goes, so the same decision always has the same name.
 * `tag` is the bot's own (it changes when the bot is started afresh), so a
 * new start never mistakes an old order for one of its own.
 */
export function orderName(tag: string, forDay: string, leg: string, symbol: string, side: "buy" | "sell" | "stop", n = 0): string {
  const code = leg === "core" ? "core" : fingerprint(leg).slice(0, 8);
  return `rm${tag}-${forDay.replace(/-/g, "")}-${code}-${symbol.replace(/[^A-Za-z0-9.]/g, "")}-${side}${side === "stop" ? `-${n}` : ""}`;
}

/** A stop order's price: so many percent under the buy price, to the cent. */
export function stopPrice(entryPrice: number, pct: number): number {
  return Math.round(entryPrice * (1 - pct / 100) * 100) / 100;
}

/** The book after a fill. Returns a new book; the one passed in is left alone. */
export function applyFill(book: BotBook, o: Pick<PlannedOrder, "leg" | "symbol" | "side" | "stopPct">, qty: number, price: number, day: string): BotBook {
  const next: BotBook = { core: book.core ? { ...book.core } : null, sleeves: Object.fromEntries(Object.entries(book.sleeves).map(([k, v]) => [k, { ...v }])) };
  if (!(qty > 0)) return next;
  const add = (leg: BotLeg | null | undefined): BotLeg => {
    if (leg && leg.symbol === o.symbol) {
      const shares = leg.shares + qty;
      return { ...leg, shares, entryPrice: (leg.entryPrice * leg.shares + price * qty) / shares };
    }
    return { key: o.leg, symbol: o.symbol, shares: qty, entryDay: day, entryPrice: price, ...(o.stopPct ? { stopPct: o.stopPct } : {}) };
  };
  const take = (key: string) => {
    const leg = next.sleeves[key];
    if (!leg) return;
    const left = leg.shares - qty;
    if (left > 0) next.sleeves[key] = { ...leg, shares: left };
    else delete next.sleeves[key];
  };
  if (o.leg === "core") {
    if (o.side === "buy") {
      // The old fund's sale hasn't filled: it stays on the books until it's sold.
      if (next.core && next.core.symbol !== o.symbol) next.sleeves[strayKey(next.core.symbol)] = { ...next.core, key: strayKey(next.core.symbol) };
      next.core = add(next.core);
    } else if (next.core && next.core.symbol === o.symbol) {
      const left = next.core.shares - qty;
      next.core = left > 0 ? { ...next.core, shares: left } : null;
    } else take(strayKey(o.symbol));
    return next;
  }
  if (o.side === "buy") next.sleeves[o.leg] = add(next.sleeves[o.leg]);
  else take(o.leg);
  return next;
}

// ── The evening: tomorrow's orders ────────────────────────────

/** A buy is only queued for the open when the broker's buying power covers it with this much to spare, in percent. */
export const BUY_CUSHION_PCT = 2;
/** The Core is only trimmed or topped up when it's off by at least this much of the account, in percent. */
export const REBALANCE_MIN_PCT = 2;
/** The most the account may hold after tonight's orders, as a multiple of what it's worth: the Core, three ideas, and room for prices to move. */
export const MAX_EXPOSURE = 1.7;

export interface EveningInput {
  /** The market day whose close this is decided on. */
  day: string;
  /** The market day the orders are for. */
  nextDay: string;
  /** Prices up to `day`. */
  book: PriceBook;
  lineup: BotLineup;
  held: BotBook;
  /** What the account is worth at tonight's close. */
  equity: number;
  /** What the broker will let it buy right now. */
  buyingPower: number;
  /** New short-term trades are off tonight, and why, in plain words. Exits and the Core carry on. */
  noEntries?: string;
  /** No borrowing: ideas are paid for out of the Core. */
  noBorrow?: boolean;
  /** No more borrowing than there is now (the bot is paused): the Core may switch, but not into more borrowed money. */
  noNewBorrow?: boolean;
  /** The Core was trimmed to stop borrowing, and hasn't been topped back up yet. */
  coreTrimmed?: boolean;
  /** Ideas that may not trade any more. */
  disabled?: string[];
  /** The bot's own tag, for its orders' names. */
  tag?: string;
}

export interface EveningPlan {
  day: string;
  nextDay: string;
  /** Which side of its line the growth fund closed on. null: not enough history to say. */
  above: boolean | null;
  /** What the Core should hold: a ticker, or CASH. */
  coreWant: string;
  orders: PlannedOrder[];
  /** Ideas whose stop order comes off before they're sold. */
  cancelStops: string[];
  /** What was decided and why, a line each. */
  notes: string[];
  /** Trades that were wanted and left out, and why. */
  skipped: { leg: string; why: string }[];
  /** Why no order may go out at all tonight. Empty: the plan stands. */
  problems: string[];
  /** The Core is below its full share because borrowing is off. */
  coreTrimmed: boolean;
}

const pctWords = (x: number) => `${Math.round(x * 10) / 10}%`;
const fundWords = (s: string) => (s === CASH ? "cash" : s);
const sharesWords = (n: number) => `${n} share${n === 1 ? "" : "s"}`;

/** "Dip Buy on XLK" */
export function sleeveWords(s: Pick<SleeveSpec, "symbol" | "rule">): string {
  return `${ruleName(s.rule)} on ${s.symbol}`;
}

const EXIT_WORDS: Record<string, string> = {
  signal: "its sell signal came at today's close",
  time: "it has been held as long as its rule allows",
  dropped: "it's no longer in the lineup",
  stray: "its sale didn't fill when the Core switched",
};

/** The bar of `day`, or -1 when the prices don't have that day. */
function barOf(bars: Bars | undefined, day: string): number {
  if (!bars) return -1;
  const i = lastIndexTo(bars, day);
  return i >= 0 && bars.d[i] === day ? i : -1;
}

/**
 * Tonight's decisions, made the way the backtest makes them (engine.ts):
 * the Core from which side of its line the growth fund closed on, each idea
 * from its own signals, sizes from what the account is worth at the close.
 * The differences are the broker's: whole shares, rounded down, and a buy
 * the buying power doesn't cover waits for the morning.
 */
export function eveningPlan(inp: EveningInput): EveningPlan {
  const { day, nextDay, book, lineup, held, equity } = inp;
  const tag = inp.tag ?? "";
  const plan: EveningPlan = { day, nextDay, above: null, coreWant: CASH, orders: [], cancelStops: [], notes: [], skipped: [], problems: [], coreTrimmed: Boolean(inp.coreTrimmed) };
  const core = lineup.core;
  const close = (sym: string): number | undefined => {
    const i = barOf(book[sym], day);
    return i < 0 ? undefined : book[sym].c[i];
  };
  const need = (sym: string): number => {
    const px = close(sym);
    if (px === undefined || !(px > 0)) {
      plan.problems.push(`There's no price for ${sym} on ${day}.`);
      return 0;
    }
    return px;
  };
  if (!(equity > 0) || !Number.isFinite(equity)) plan.problems.push("The account's value didn't come through.");

  // The Core: which side of its line did the growth fund close on?
  const ei = barOf(book[core.engine], day);
  if (ei < 0) plan.problems.push(`There's no price for ${core.engine} on ${day}.`);
  else plan.above = trendSeries(core.rule, book[core.engine])[ei];
  plan.coreWant = plan.above === true ? core.engine : core.safe;

  // The ideas: sell what its rule says to sell, buy what it says to buy.
  const disabled = new Set(inp.disabled ?? []);
  const specs = new Map(lineup.sleeves.map((s) => [s.key, s]));
  const exits: { leg: BotLeg; reason: OrderReason }[] = [];
  const entries: { spec: SleeveSpec; shares: number; pct: number; stopPct: number; ref: number; half: boolean }[] = [];
  for (const leg of Object.values(held.sleeves)) if (!specs.has(leg.key) || disabled.has(leg.key)) exits.push({ leg, reason: "dropped" });
  for (const spec of lineup.sleeves) {
    if (disabled.has(spec.key)) continue;
    const b = book[spec.symbol];
    const i = barOf(b, day);
    const leg = held.sleeves[spec.key];
    if (spec.symbol === BITCOIN) {
      plan.skipped.push({ leg: spec.key, why: "Bitcoin is studied, never traded." });
      continue;
    }
    if (i < 0) {
      plan.problems.push(`There's no price for ${spec.symbol} on ${day}.`);
      continue;
    }
    const sig = sleeveSignals(spec.rule, b);
    if (leg) {
      const at = firstIndexFrom(b, leg.entryDay);
      const why = exitNow(sig, i, i - Math.min(at, i) + 1);
      if (why) exits.push({ leg, reason: why });
    } else if (sig.entry[i]) {
      if (inp.noEntries) {
        plan.skipped.push({ leg: spec.key, why: inp.noEntries });
        continue;
      }
      const half = lineup.volHalf && highVol(b)[i];
      const pct = half ? lineup.slotPct * (SLOT_HALF_PCT / SLOT_PCT) : lineup.slotPct;
      const shares = wholeShares((equity * (pct / 100)) / b.c[i]);
      if (shares < 1) {
        plan.skipped.push({ leg: spec.key, why: `One share of ${spec.symbol} costs more than its ${pctWords(pct)} of the account.` });
        continue;
      }
      entries.push({ spec, shares, pct, stopPct: sig.stopPct, ref: b.c[i], half });
    }
  }

  // The Core's share of the account. Borrowing off: whatever the ideas take comes out of it.
  // Paused: it may not take the account further into borrowed money than it is now.
  const full = core.weightPct ?? 100;
  let weight = full;
  if ((inp.noBorrow || inp.noNewBorrow) && equity > 0) {
    const worth = (leg: BotLeg) => ((leg.shares * (close(leg.symbol) ?? leg.entryPrice)) / equity) * 100;
    const leaving = new Set(exits.map((x) => x.leg.key));
    let taken = entries.reduce((sum, e) => sum + e.pct, 0);
    for (const leg of Object.values(held.sleeves)) if (!leaving.has(leg.key)) taken += worth(leg);
    const now = Object.values(held.sleeves).reduce((sum, leg) => sum + worth(leg), held.core ? worth(held.core) : 0);
    weight = Math.max(0, Math.min(weight, (inp.noBorrow ? 100 : Math.max(100, now)) - taken));
  }

  const sells: PlannedOrder[] = [];
  const buys: PlannedOrder[] = [];
  const have = held.core?.symbol ?? CASH;
  const lineWords = trendWords(core.rule);
  if (plan.above === null && ei >= 0) plan.notes.push(`${core.engine} doesn't have enough history for its trend line yet, so the Core stays on its safe side.`);
  if (plan.coreWant !== have) {
    plan.notes.push(
      plan.above === true
        ? `${core.engine} closed with its ${lineWords}, so the Core moves from ${fundWords(have)} to ${core.engine} at the next open.`
        : `${core.engine} didn't close with its ${lineWords}, so the Core moves from ${fundWords(have)} to ${fundWords(core.safe)} at the next open.`
    );
    if (held.core) sells.push({ clientId: orderName(tag, nextDay, "core", held.core.symbol, "sell"), leg: "core", symbol: held.core.symbol, side: "sell", qty: held.core.shares, when: "open", reason: "switch", ref: close(held.core.symbol) ?? held.core.entryPrice, words: `Core: sell all ${sharesWords(held.core.shares)} of ${held.core.symbol}` });
    if (plan.coreWant !== CASH) {
      const px = need(plan.coreWant);
      const shares = px > 0 ? wholeShares((equity * (weight / 100)) / px) : 0;
      if (shares >= 1) buys.push({ clientId: orderName(tag, nextDay, "core", plan.coreWant, "buy"), leg: "core", symbol: plan.coreWant, side: "buy", qty: shares, when: "open", reason: "switch", ref: px, words: `Core: buy ${sharesWords(shares)} of ${plan.coreWant} (${pctWords(weight)} of the account)` });
      else if (px > 0) plan.skipped.push({ leg: "core", why: `One share of ${plan.coreWant} costs more than the Core's share of the account.` });
      if (weight < full) plan.notes.push(inp.noBorrow ? "Borrowing is off, so the Core takes what the short-term ideas leave." : "The bot is paused, so the Core doesn't take the account further into borrowed money.");
    }
    plan.coreTrimmed = plan.coreWant !== CASH && weight < full;
  } else if (held.core) {
    plan.notes.push(plan.above === true ? `${core.engine} closed with its ${lineWords}, so the Core stays in ${core.engine}.` : `${core.engine} didn't close with its ${lineWords}, so the Core stays in ${fundWords(core.safe)}.`);
    const px = need(held.core.symbol);
    const target = px > 0 ? wholeShares((equity * (weight / 100)) / px) : held.core.shares;
    const diff = target - held.core.shares;
    const big = Math.abs(diff) * px >= equity * (REBALANCE_MIN_PCT / 100);
    if (inp.noBorrow && diff < 0 && big) {
      sells.push({ clientId: orderName(tag, nextDay, "core", held.core.symbol, "sell"), leg: "core", symbol: held.core.symbol, side: "sell", qty: -diff, when: "open", reason: "trim", ref: px, words: `Core: sell ${sharesWords(-diff)} of ${held.core.symbol}, down to ${pctWords(weight)} of the account` });
      plan.notes.push("Borrowing is off, so the short-term ideas are paid for out of the Core.");
      plan.coreTrimmed = true;
    } else if (diff > 0 && big && (inp.noBorrow || inp.coreTrimmed)) {
      buys.push({ clientId: orderName(tag, nextDay, "core", held.core.symbol, "buy"), leg: "core", symbol: held.core.symbol, side: "buy", qty: diff, when: "open", reason: "topup", ref: px, words: `Core: buy ${sharesWords(diff)} of ${held.core.symbol}, back up to ${pctWords(weight)} of the account` });
      plan.coreTrimmed = weight < full;
    } else if (!inp.noBorrow && !inp.noNewBorrow && inp.coreTrimmed && !big) plan.coreTrimmed = false;
  } else {
    plan.notes.push(`${core.engine} didn't close with its ${lineWords}, so the Core stays in cash.`);
    plan.coreTrimmed = false;
  }

  for (const x of exits) {
    const spec = specs.get(x.leg.key);
    const stray = isStray(x.leg.key);
    const name = spec ? sleeveWords(spec) : stray ? `The Core's old ${x.leg.symbol}` : `The idea on ${x.leg.symbol}`;
    plan.notes.push(`${name}: sell at the next open, because ${EXIT_WORDS[stray ? "stray" : x.reason] ?? "its rule says so"}.`);
    if (x.leg.stop) plan.cancelStops.push(x.leg.key);
    sells.push({ clientId: orderName(tag, nextDay, x.leg.key, x.leg.symbol, "sell"), leg: x.leg.key, symbol: x.leg.symbol, side: "sell", qty: x.leg.shares, when: "open", reason: x.reason, ref: close(x.leg.symbol) ?? x.leg.entryPrice, words: `${name}: sell all ${sharesWords(x.leg.shares)}` });
  }
  for (const e of entries) {
    const name = sleeveWords(e.spec);
    plan.notes.push(`${name}: its buy signal came at today's close${e.half ? ", on a jumpy day, so at half size" : ""}.`);
    buys.push({
      clientId: orderName(tag, nextDay, e.spec.key, e.spec.symbol, "buy"),
      leg: e.spec.key,
      symbol: e.spec.symbol,
      side: "buy",
      qty: e.shares,
      when: "open",
      reason: "entry",
      stopPct: e.stopPct > 0 ? e.stopPct : undefined,
      ref: e.ref,
      words: `${name}: buy ${sharesWords(e.shares)} (${pctWords(e.pct)} of the account)${e.stopPct > 0 ? `, then a stop ${pctWords(e.stopPct)} under the price it fills at` : ""}`,
    });
  }
  for (const s of plan.skipped) {
    const spec = specs.get(s.leg);
    if (spec && s.why === inp.noEntries) plan.notes.push(`${sleeveWords(spec)}: its buy signal came, and it's left out tonight. ${s.why}`);
  }

  // Never more in the market than the lineup allows: a new idea that would take the account past that is left out.
  const valueOf = (bk: BotBook) => Object.entries(expectedShares(bk)).reduce((sum, [sym, n]) => sum + n * (close(sym) ?? 0), 0);
  const after = (list: PlannedOrder[]) => list.reduce((bk, o) => applyFill(bk, o, o.qty, o.ref, nextDay), held);
  while (equity > 0 && valueOf(after([...sells, ...buys])) > equity * MAX_EXPOSURE) {
    const at = buys.map((b) => b.reason).lastIndexOf("entry");
    if (at < 0) break;
    const [gone] = buys.splice(at, 1);
    const why = "It would put more of the account in the market than the lineup allows.";
    plan.skipped.push({ leg: gone.leg, why });
    const spec = specs.get(gone.leg);
    if (spec) plan.notes.push(`${sleeveWords(spec)}: left out tonight. ${why}`);
  }

  // Sells go first. A buy the broker's buying power doesn't cover tonight waits until the sells have filled.
  let room = Number.isFinite(inp.buyingPower) ? Math.max(0, inp.buyingPower) : Infinity;
  for (const b of buys) {
    const cost = b.qty * b.ref * (1 + BUY_CUSHION_PCT / 100);
    if (cost <= room) room -= cost;
    else {
      b.when = "after";
      b.words += ", just after the open, once tonight's sells have filled";
    }
  }
  plan.orders = [...sells, ...buys];

  // The broker turns a buy away while a stop order to sell the same ticker is open,
  // so that stop comes off for the night. The morning check puts it back.
  const buying = new Set(buys.map((o) => o.symbol));
  for (const leg of Object.values(held.sleeves)) if (leg.stop && buying.has(leg.symbol) && !plan.cancelStops.includes(leg.key)) plan.cancelStops.push(leg.key);

  // Last checks before anything may go out.
  const allowed = new Set<string>([core.engine, core.safe, ...lineup.sleeves.map((s) => s.symbol)]);
  for (const o of plan.orders) {
    if (!Number.isInteger(o.qty) || o.qty < 1) plan.problems.push(`${o.symbol}: ${o.qty} isn't a whole number of shares.`);
    if (o.symbol === BITCOIN || o.symbol === CASH) plan.problems.push(`${o.symbol} can't be ordered.`);
    if (!(o.ref > 0)) plan.problems.push(`There's no price for ${o.symbol} on ${day}.`);
    if (o.side === "buy" && !allowed.has(o.symbol)) plan.problems.push(`${o.symbol} isn't in the lineup, so it can't be bought.`);
    if (o.side === "sell") {
      const leg = o.leg === "core" ? held.core : held.sleeves[o.leg];
      if (!leg || leg.symbol !== o.symbol || o.qty > leg.shares) plan.problems.push(`${o.symbol}: the plan would sell more than is held.`);
    }
  }
  if (new Set(plan.orders.map((o) => o.clientId)).size !== plan.orders.length) plan.problems.push("Two of tonight's orders came out with the same name.");
  plan.problems = [...new Set(plan.problems)];
  if (!plan.orders.length && !plan.problems.length) plan.notes.push("Nothing to order tonight.");
  return plan;
}

// ── Safety limits ─────────────────────────────────────────────

/** A day's fall that blocks new short-term trades for the night, and the fall that pauses the bot until it's resumed by hand. In percent. */
export const DAY_BLOCK_PCT = 3;
export const DAY_PAUSE_PCT = 5;

export type DayLimit = "ok" | "block" | "pause";

/** Today's change in the account's value against the close before, and what it sets off. */
export function dayLimit(equity: number, before: number): { change: number; limit: DayLimit } {
  const change = before > 0 && Number.isFinite(equity) ? equity / before - 1 : 0;
  return { change, limit: change <= -DAY_PAUSE_PCT / 100 ? "pause" : change <= -DAY_BLOCK_PCT / 100 ? "block" : "ok" };
}

export interface BorrowState {
  /** The most the account has been worth. */
  hwm: number;
  /** Borrowing is off until the fall has shrunk to half its limit. */
  stopped: boolean;
}

/**
 * The borrowing stop. When the account has fallen further from its high
 * than the whole portfolio ever fell in testing, borrowing goes off, and it
 * stays off until the fall has shrunk to half that.
 */
export function borrowLimit(prev: BorrowState, equity: number, worstDrop: number): BorrowState & { dd: number; change: "stopped" | "resumed" | null } {
  const hwm = Math.max(prev.hwm || 0, equity);
  const dd = hwm > 0 ? Math.max(0, 1 - equity / hwm) : 0;
  if (!prev.stopped && worstDrop > 0 && dd > worstDrop) return { hwm, stopped: true, dd, change: "stopped" };
  if (prev.stopped && dd <= worstDrop / 2) return { hwm, stopped: false, dd, change: "resumed" };
  return { hwm, stopped: prev.stopped, dd, change: null };
}

// ── When things run ───────────────────────────────────────────

export interface RunFacts {
  /** The New York day the evening run last finished for, and whether it finished properly. */
  eveningDay?: string;
  eveningOk?: boolean;
  /** The day the morning check last ran. */
  morningDay?: string;
  /** Orders from the evening before are still waiting to be looked at. */
  unsettled?: boolean;
  /** The day a missed-run alert went out for. */
  missedDay?: string;
}

/** What's due at this moment in New York. The market's holidays are checked by the run itself. */
export function dueNow(ny: NyClock, f: RunFacts): { evening: boolean; morning: boolean; missed: boolean } {
  const weekday = ny.weekday >= 1 && ny.weekday <= 5;
  const eveningDone = f.eveningDay === ny.day && f.eveningOk === true;
  return {
    evening: weekday && ny.minutes >= EVENING_FROM_MIN && !eveningDone,
    morning: weekday && ny.minutes >= MORNING_FROM_MIN && ny.minutes < MORNING_UNTIL_MIN && (f.morningDay !== ny.day || f.unsettled === true),
    missed: weekday && ny.minutes >= MISSED_FROM_MIN && !eveningDone && f.missedDay !== ny.day,
  };
}

// ── The same account, as the backtest sees it ─────────────────

/** What a backtest held at the close of a day, in whole shares: the bot's view of the same account. */
export function bookFromFills(fills: Fill[], day: string): BotBook {
  let book = emptyBook();
  for (const f of fills) {
    if (f.date > day) break;
    const qty = wholeShares(f.shares);
    if (f.side === "buy") {
      if (qty >= 1) book = applyFill(book, { leg: f.key, symbol: f.symbol, side: "buy" }, qty, f.price, f.date);
    } else if (f.key === "core") book.core = null;
    else delete book.sleeves[f.key];
  }
  return book;
}

export interface ParityDay {
  day: string;
  same: boolean;
  /** What the bot would have ordered that evening, and what the backtest filled the next morning. */
  bot: string[];
  backtest: string[];
  /** What the bot wanted and couldn't do, when the two differ. */
  why?: string;
}

/**
 * The 60-day parity check: for each evening, the bot's plan from prices up
 * to that day next to what the backtest did at the next open. They have to
 * agree on every order, down to the whole share.
 */
export function parity(book: PriceBook, lineup: BotLineup, sim: SimResult, days: string[]): ParityDay[] {
  const at = new Map(sim.dates.map((d, i) => [d, i]));
  const symbols = new Set<string>([lineup.core.engine, ...lineup.sleeves.map((s) => s.symbol)]);
  if (lineup.core.safe !== CASH) symbols.add(lineup.core.safe);
  const mine: PriceBook = {};
  for (const s of symbols) if (book[s]) mine[s] = book[s];
  const out: ParityDay[] = [];
  for (const day of days) {
    const g = at.get(day);
    if (g === undefined || g + 1 >= sim.dates.length) continue;
    const next = sim.dates[g + 1];
    const plan = eveningPlan({ day, nextDay: next, book: bookUpTo(mine, day), lineup, held: bookFromFills(sim.fills, day), equity: sim.sizedOn[g], buyingPower: Infinity });
    const bot = plan.orders.map((o) => `${o.side} ${o.qty} ${o.symbol} (${o.leg})`).sort();
    const backtest = sim.fills
      .filter((f) => f.date === next && f.reason !== "stop" && wholeShares(f.shares) >= 1)
      .map((f) => `${f.side} ${wholeShares(f.shares)} ${f.symbol} (${f.key})`)
      .sort();
    const same = plan.problems.length === 0 && bot.join("|") === backtest.join("|");
    const why = same ? undefined : [...plan.problems, ...plan.skipped.map((s) => s.why)][0];
    out.push({ day, same, bot, backtest, ...(why ? { why } : {}) });
  }
  return out;
}

// ── The limits, tried one at a time ───────────────────────────

export interface DrillLine {
  name: string;
  pass: boolean;
  /** What happened, in plain words. */
  saw: string;
}

/**
 * Each safety limit tried by itself on a made-up evening where the Core
 * wants to switch, one idea wants to buy and another wants to sell. Nothing
 * is sent anywhere: it's the bot's real decisions run on pretend numbers.
 */
export function limitsDrill(worstDrop: number): DrillLine[] {
  const days = 320;
  const mk = (seed: number) => randomWalk(days, seed);
  const book: PriceBook = { AAA: mk(21), BBB: mk(22), CCC: mk(23), DDD: mk(24) };
  const day = book.AAA.d[days - 1];
  const next = "2099-01-01";
  const flags = (at: number) => book.CCC.d.map((_, i) => i === at);
  const lineup: BotLineup = {
    core: { engine: "AAA", safe: "BBB", rule: { kind: "sma", n: 5 } },
    sleeves: [
      { key: "buy-me", symbol: "CCC", rule: { type: "flags", flags: flags(days - 1), holdDays: 5 } },
      { key: "sell-me", symbol: "DDD", rule: { type: "flags", flags: flags(days - 4), holdDays: 3 } },
    ],
    volHalf: false,
    slotPct: SLOT_PCT,
  };
  const above = trendSeries(lineup.core.rule, book.AAA)[days - 1] === true;
  const equity = 100_000;
  const px = (s: string) => book[s].c[days - 1];
  // The Core holds the side it's about to leave, and one idea is on its last allowed day.
  const coreNow = above ? "BBB" : "AAA";
  const held: BotBook = {
    core: { key: "core", symbol: coreNow, shares: Math.floor(equity / px(coreNow)), entryDay: book.AAA.d[days - 40], entryPrice: px(coreNow) },
    sleeves: { "sell-me": { key: "sell-me", symbol: "DDD", shares: Math.floor((equity * 0.2) / px("DDD")), entryDay: book.DDD.d[days - 3], entryPrice: px("DDD"), stopPct: 8 } },
  };
  const base: EveningInput = { day, nextDay: next, book, lineup, held, equity, buyingPower: equity * 2 };
  const has = (p: EveningPlan, leg: string, side: "buy" | "sell") => p.orders.some((o) => o.leg === leg && o.side === side);
  const lines: DrillLine[] = [];

  const normal = eveningPlan(base);
  lines.push({
    name: "An ordinary evening",
    pass: !normal.problems.length && has(normal, "buy-me", "buy") && has(normal, "sell-me", "sell") && has(normal, "core", "sell") && has(normal, "core", "buy"),
    saw: `The Core switched, one idea bought and one sold: ${normal.orders.length} orders.`,
  });

  const fall3 = dayLimit(equity * 0.968, equity);
  const blocked = eveningPlan({ ...base, noEntries: "The account fell more than 3% today, so no new short-term trades tonight." });
  const nextDay = dayLimit(equity * 0.968, equity * 0.968);
  lines.push({
    name: `A day down more than ${DAY_BLOCK_PCT}%`,
    pass: fall3.limit === "block" && !has(blocked, "buy-me", "buy") && has(blocked, "sell-me", "sell") && has(blocked, "core", "buy") && nextDay.limit === "ok",
    saw: `Down ${pctWords(-fall3.change * 100)}: the new short-term buy was left out, the sale and the Core's switch still went ahead, and the block was gone the next day.`,
  });

  const fall5 = dayLimit(equity * 0.946, equity);
  lines.push({
    name: `A day down more than ${DAY_PAUSE_PCT}%`,
    pass: fall5.limit === "pause",
    saw: `Down ${pctWords(-fall5.change * 100)}: the bot pauses itself and stays paused until it's resumed by hand.`,
  });

  const paused = eveningPlan({ ...base, noEntries: "The bot is paused, so no new short-term trades." });
  lines.push({
    name: "Paused",
    pass: !has(paused, "buy-me", "buy") && has(paused, "sell-me", "sell") && has(paused, "core", "sell") && has(paused, "core", "buy") && paused.cancelStops.length === 0,
    saw: "No new short-term buy. The Core still switched and the open trade was still sold.",
  });

  const line = worstDrop > 0 ? worstDrop : 0.2;
  const deep = borrowLimit({ hwm: equity, stopped: false }, equity * (1 - line - 0.01), line);
  const shallow = borrowLimit({ hwm: equity, stopped: false }, equity * (1 - line + 0.01), line);
  const low = equity * (1 - line - 0.01);
  const noBorrow = eveningPlan({ ...base, equity: low, noBorrow: true, held: { core: { ...held.core!, shares: Math.floor(low / px(coreNow)) }, sleeves: held.sleeves } });
  const heldAfter = expectedShares(noBorrow.orders.reduce((bk, o) => applyFill(bk, o, o.qty, o.ref, next), { core: { ...held.core!, shares: Math.floor(low / px(coreNow)) }, sleeves: held.sleeves } as BotBook));
  const exposure = Object.entries(heldAfter).reduce((sum, [s, n]) => sum + n * px(s), 0);
  lines.push({
    name: "A fall deeper than the worst in testing",
    pass: deep.change === "stopped" && shallow.change === null && !noBorrow.problems.length && has(noBorrow, "buy-me", "buy") && exposure <= low * 1.001,
    saw: `${pctWords((line + 0.01) * 100)} under the high (the line is ${pctWords(line * 100)}): borrowing went off, and the new idea was paid for out of the Core, leaving ${pctWords((exposure / low) * 100)} of the account invested.`,
  });

  const half = borrowLimit({ hwm: equity, stopped: true }, equity * (1 - line / 2 + 0.001), line);
  const notYet = borrowLimit({ hwm: equity, stopped: true }, equity * (1 - line * 0.75), line);
  lines.push({
    name: "Recovered halfway",
    pass: half.change === "resumed" && notYet.stopped && notYet.change === null,
    saw: `Borrowing stayed off at ${pctWords(line * 75)} under the high and came back on at ${pctWords((line / 2) * 100)}.`,
  });
  return lines;
}
