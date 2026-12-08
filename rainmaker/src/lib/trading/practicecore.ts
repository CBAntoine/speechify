// The practice account: a pretend broker account the app keeps itself, for
// an owner whose country Alpaca doesn't take (Canada among them). It holds
// cash and shares, takes the orders the paper bot would send Alpaca, and
// fills them from real prices: an order for the open at the day's first
// trade, a stop once the price falls to it, a dividend on the day a fund
// pays one, and interest on borrowed money each night, at the same trading
// cost and interest rate the research tests charge. It never sells shares
// it doesn't hold.
//
// No server imports, so it's unit tested. practice.ts fetches the prices
// (needs() says which) and keeps the account in a saved record.

import { BrokerError, type Account, type Closed, type MarketDay, type NewOrder, type Order, type Position } from "./brokertypes.ts";
import { nyClock } from "./clock.ts";
import { hhmm, marketCalendar, nyMs } from "./nyse.ts";

/** One minute of trading: when it started (ms) and its open, high, low and close. */
export interface Minute {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

/** A market day's official figures for one fund, which the price source has from the early evening. */
export interface DayBar {
  o: number;
  h: number;
  l: number;
  c: number;
  /** Cash paid per share, on the first day the shares trade without it. */
  div: number;
  /** New shares for each old one, on the day a split takes effect (1: none). */
  split: number;
}

/** What the price source has for one fund on one market day. A part left out wasn't looked up; an empty list was looked up and had nothing. */
export interface DayFeed {
  /** The regular session's minutes so far, oldest first. */
  minutes?: Minute[];
  eod?: DayBar;
}

export type Feed = (symbol: string, day: string) => DayFeed | undefined;

export interface Ctx {
  now: number;
  feed: Feed;
  /** Each buy and each sell costs this percent of the trade, as in the research tests. */
  costPct: number;
  /** A year's interest on borrowed money, in percent. */
  marginRatePct: number;
}

export interface POrder {
  id: string;
  clientId: string;
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  type: "market" | "stop";
  tif: "opg" | "day" | "gtc";
  stopPrice: number | null;
  /** accepted: waiting for the open. new: working now. */
  status: "accepted" | "new" | "filled" | "canceled" | "expired";
  filledQty: number;
  filledPrice: number | null;
  placedAt: number;
  filledAt?: number;
  /** The market day it's for: an accepted order fills at that day's open, a new market order during it, and either ends with it. */
  forDay?: string;
  /** A new order looks only at minutes from this moment on: a price from before it was placed never fills it. */
  watchFrom?: number;
  endedAt?: number;
  /** Why it ended without filling, in plain words. */
  why?: string;
}

export interface Holding {
  qty: number;
  avgEntry: number;
}

export interface PState {
  v: 1;
  startedAt: number;
  startCash: number;
  cash: number;
  holdings: Record<string, Holding>;
  orders: POrder[];
  nextId: number;
  /** The last market day whose close is done: dividends, splits, interest and the day's value. */
  closedThrough: string;
  /** The account's value at its last few closes. */
  closeValues: { day: string; value: number }[];
  /** Shares held at the close of closedThrough. A dividend goes to the shares held the evening before a fund pays it. */
  heldAtClose: Record<string, number>;
  /** The newest price of each fund it holds or has had an order in, and the moment it's from. */
  marks: Record<string, { px: number; at: number }>;
  /** A fund whose price jumped too far at a day's open to trust (a split, most likely): none of it trades that day. */
  frozen: Record<string, string>;
  /** What it did that the owner should hear about, newest last. */
  notes: { at: number; text: string }[];
}

// ── Time and the calendar ─────────────────────────────────────────

interface Session {
  day: string;
  open: number;
  close: number;
}

const DAY_MS = 86_400_000;
const MIN_MS = 60_000;
/** The close is done this long after the bell, once the day's official figures are out. */
const CLOSE_WAIT_MS = 15 * MIN_MS;
/** Without official figures, the close is done anyway this long before the next open. */
const LATE_MS = 30 * MIN_MS;
/** An open this far from the last price (30%) is taken for a split rather than a trade. */
const JUMP = 0.3;
const MARGIN = 2;

const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const toSession = (d: MarketDay): Session => ({ day: d.date, open: nyMs(d.date, hhmm(d.open)), close: nyMs(d.date, hhmm(d.close)) });
const sessions = (from: string, to: string): Session[] => (from > to ? [] : marketCalendar(from, to).map(toSession));
/** The first market day after a date. */
const sessionAfter = (day: string): Session => sessions(addDays(day, 1), addDays(day, 20))[0];
/** The market day that a moment falls in, or the last one before it. */
function latestSession(now: number): Session | undefined {
  const today = nyClock(now).day;
  const list = sessions(addDays(today, -20), today).filter((s) => s.open <= now);
  return list[list.length - 1];
}
/** The next whole minute from a moment. */
const nextMinute = (t: number): number => Math.ceil(t / MIN_MS) * MIN_MS;
const iso = (t: number): string => new Date(t).toISOString();
const cents = (x: number): number => Math.round(x * 100) / 100;
const px4 = (x: number): number => Math.round(x * 10_000) / 10_000;
const calendarDays = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** Where the market stands at a moment: the market day it's in (open now) or the next one to open. */
export function marketNow(now: number): { open: boolean; day: string; next: Session } {
  const today = nyClock(now).day;
  const list = sessions(addDays(today, -1), addDays(today, 20));
  const inside = list.find((s) => s.open <= now && now < s.close);
  const next = list.find((s) => s.open > now)!;
  return inside ? { open: true, day: inside.day, next } : { open: false, day: next.day, next };
}

// ── The account ───────────────────────────────────────────────────

/** A new practice account with this much pretend cash. */
export function newPractice(cash: number, now: number): PState {
  const last = latestSession(now);
  // The market day whose close has passed: today's once the bell has gone, otherwise the one before.
  const closed = last && last.close <= now ? last.day : last ? sessions(addDays(last.day, -20), addDays(last.day, -1)).at(-1)!.day : nyClock(now).day;
  return { v: 1, startedAt: now, startCash: cash, cash, holdings: {}, orders: [], nextId: 1, closedThrough: closed, closeValues: [{ day: closed, value: cash }], heldAtClose: {}, marks: {}, frozen: {}, notes: [] };
}

const isOpen = (o: POrder): boolean => o.status === "accepted" || o.status === "new";

function note(s: PState, at: number, text: string): void {
  s.notes = [...s.notes, { at, text }].slice(-30);
}

function end(o: POrder, status: "canceled" | "expired", at: number, why: string): void {
  o.status = status;
  o.endedAt = at;
  o.why = why;
}

/** The money side of a fill, with the trading cost taken in the price: a buy pays a little more, a sale gets a little less. */
function fill(s: PState, o: POrder, qty: number, at: number, raw: number, ctx: Ctx): void {
  const cost = ctx.costPct / 100;
  const px = px4(o.side === "buy" ? raw * (1 + cost) : raw * (1 - cost));
  const h = s.holdings[o.symbol] ?? { qty: 0, avgEntry: 0 };
  if (o.side === "buy") {
    const qtyAfter = h.qty + qty;
    s.holdings[o.symbol] = { qty: qtyAfter, avgEntry: px4((h.qty * h.avgEntry + qty * px) / qtyAfter) };
    s.cash = cents(s.cash - qty * px);
  } else {
    const left = h.qty - qty;
    if (left > 0) s.holdings[o.symbol] = { qty: left, avgEntry: h.avgEntry };
    else delete s.holdings[o.symbol];
    s.cash = cents(s.cash + qty * px);
  }
  // Several fills on one order: the average price.
  o.filledPrice = o.filledQty > 0 && o.filledPrice !== null ? px4((o.filledPrice * o.filledQty + px * qty) / (o.filledQty + qty)) : px;
  o.filledQty += qty;
  o.filledAt = at;
  if (o.filledQty >= o.qty) o.status = "filled";
  if (!s.marks[o.symbol] || s.marks[o.symbol].at <= at) s.marks[o.symbol] = { px: raw, at };
}

/** A sale fills only for shares the account holds. The rest of it ends there. */
function fillCapped(s: PState, o: POrder, at: number, raw: number, ctx: Ctx): void {
  const want = o.qty - o.filledQty;
  const qty = o.side === "sell" ? Math.min(want, s.holdings[o.symbol]?.qty ?? 0) : want;
  if (qty > 0) fill(s, o, qty, at, raw, ctx);
  if (isOpen(o)) end(o, "expired", at, `The account held only ${o.filledQty} of the ${o.qty} shares of ${o.symbol} it was to sell.`);
}

/** The day's complete minutes (each is complete a minute after it starts). */
function minutesOf(feed: DayFeed | undefined, S: Session, now: number): Minute[] | undefined {
  if (!feed?.minutes) return undefined;
  return feed.minutes.filter((m) => m.t >= S.open && m.t < S.close && m.t + MIN_MS <= now && m.o > 0 && m.l > 0 && m.c > 0);
}

/**
 * The open of a market day for one fund: its first trade, and whether that's so far from the last price before
 * the open that it's taken for a split. Undefined while the day's first price hasn't come through.
 */
function openOf(s: PState, symbol: string, S: Session, ctx: Ctx): { px: number; at: number } | undefined {
  const feed = ctx.feed(symbol, S.day);
  const first = minutesOf(feed, S, ctx.now)?.[0];
  const px = first ? first.o : ctx.now >= S.close && feed?.eod && feed.eod.o > 0 ? feed.eod.o : undefined;
  if (px === undefined) return undefined;
  const at = first ? first.t : S.open;
  if (s.frozen[symbol] !== S.day) {
    const ref = s.marks[symbol];
    if (ref && ref.at < S.open && ref.px > 0 && Math.abs(px / ref.px - 1) > JUMP) freeze(s, symbol, S, px / ref.px - 1, at);
  }
  return { px, at };
}

/** Takes a fund out of the day: its orders for the day end, and its stop orders come off. */
function freeze(s: PState, symbol: string, S: Session, jump: number, at: number): void {
  s.frozen[symbol] = S.day;
  const why = `${symbol} opened ${Math.round(Math.abs(jump) * 100)}% ${jump < 0 ? "below" : "above"} its last price, which usually means a split, so nothing in it was traded that day.`;
  for (const o of s.orders) {
    if (o.symbol !== symbol || !isOpen(o)) continue;
    if (o.type === "stop") end(o, "canceled", at, why);
    else if (o.forDay === S.day) end(o, "expired", at, why);
  }
  note(s, at, why);
}

/** One market day, from its open to now or to its close: the orders for the open, then what came during the day in the order it came. */
function trade(s: PState, S: Session, ctx: Ctx): void {
  // Orders for the open, at each fund's first trade.
  for (const o of s.orders) {
    if (o.status !== "accepted" || o.forDay !== S.day) continue;
    const open = openOf(s, o.symbol, S, ctx);
    if (!open || !isOpen(o)) continue;
    fillCapped(s, o, open.at, open.px, ctx);
  }
  // Market orders sent during the day and stop orders, at the first minute that sets each off.
  const due: { o: POrder; at: number; px: number }[] = [];
  for (const o of s.orders) {
    if (o.status !== "new") continue;
    if (o.type === "market" && o.forDay !== S.day) continue;
    if (s.frozen[o.symbol] === S.day) continue;
    const feed = ctx.feed(o.symbol, S.day);
    // A split at today's open takes a stop order off before it can go off on the new, lower price.
    if (o.type === "stop" && !openOf(s, o.symbol, S, ctx)) continue;
    if (!isOpen(o)) continue;
    const from = Math.max(S.open, o.watchFrom ?? S.open);
    const minutes = minutesOf(feed, S, ctx.now);
    if (minutes?.length) {
      const seen = minutes.filter((m) => m.t >= from);
      const hit = o.type === "market" ? seen[0] : seen.find((m) => m.l <= o.stopPrice!);
      if (hit) due.push({ o, at: hit.t, px: o.type === "market" ? hit.o : Math.min(hit.o, o.stopPrice!) });
      else if (seen.length) o.watchFrom = seen[seen.length - 1].t + MIN_MS;
    } else if (o.type === "stop" && ctx.now >= S.close && feed?.eod) {
      // No minutes for a day that's over: the day's official low says whether a stop that was on all day went off.
      if (from <= S.open && feed.eod.l > 0 && feed.eod.l <= o.stopPrice!) due.push({ o, at: S.open, px: Math.min(feed.eod.o > 0 ? feed.eod.o : o.stopPrice!, o.stopPrice!) });
      else o.watchFrom = S.close;
    }
  }
  due.sort((a, b) => a.at - b.at || Number(a.o.id.slice(3)) - Number(b.o.id.slice(3)));
  for (const d of due) if (isOpen(d.o)) fillCapped(s, d.o, d.at, d.px, ctx);
  // The newest prices, except where the open looked like a split.
  for (const symbol of watched(s)) {
    if (s.frozen[symbol] === S.day) continue;
    const last = minutesOf(ctx.feed(symbol, S.day), S, ctx.now)?.at(-1);
    if (last && (!s.marks[symbol] || s.marks[symbol].at < last.t + MIN_MS)) s.marks[symbol] = { px: last.c, at: last.t + MIN_MS };
  }
}

/** Funds it holds or has an open order in. */
function watched(s: PState): string[] {
  return [...new Set([...Object.keys(s.holdings), ...s.orders.filter(isOpen).map((o) => o.symbol)])].sort();
}

/** Funds whose figures a day's close needs: what's held now, what was held the evening before (dividends), and what had an order that day. */
function closeFunds(s: PState, S: Session): string[] {
  const traded = s.orders.filter((o) => isOpen(o) && (o.type === "stop" || o.forDay === S.day)).map((o) => o.symbol);
  return [...new Set([...Object.keys(s.holdings), ...Object.keys(s.heldAtClose), ...traded])].sort();
}

/** The close of a market day. False while it waits for the day's official figures. */
function closeDay(s: PState, S: Session, ctx: Ctx): boolean {
  if (ctx.now < S.close + CLOSE_WAIT_MS) return false;
  const next = sessionAfter(S.day);
  const funds = closeFunds(s, S);
  const eod = new Map(funds.map((f) => [f, ctx.feed(f, S.day)?.eod]));
  if (ctx.now < next.open - LATE_MS && funds.some((f) => !eod.get(f))) return false;
  // What the day didn't fill is over.
  for (const o of s.orders) {
    if (!isOpen(o) || o.type === "stop" || o.forDay !== S.day) continue;
    end(o, "expired", S.close, o.status === "accepted" ? `No price came through for ${o.symbol} at the open.` : `No price came through for ${o.symbol} before the close.`);
  }
  for (const f of funds) {
    const e = eod.get(f);
    if (!e) continue;
    // A dividend, on the shares held the evening before.
    const before = s.heldAtClose[f] ?? 0;
    if (e.div > 0 && before > 0) {
      const paid = cents(before * e.div);
      s.cash = cents(s.cash + paid);
      note(s, S.close, `${f} paid a dividend of $${e.div.toFixed(4).replace(/0{1,2}$/, "")} a share: $${paid.toFixed(2)} on ${before} shares.`);
    }
    // A split, on the shares held the evening before that are still held. Part of a share is paid out in cash.
    const h = s.holdings[f];
    if (e.split > 0 && e.split !== 1 && h) {
      const old = Math.min(before, h.qty);
      const exact = old * e.split;
      const whole = Math.floor(exact + 1e-9);
      const qty = whole + (h.qty - old);
      const paid = cents((exact - whole) * e.c);
      if (paid > 0) s.cash = cents(s.cash + paid);
      if (qty > 0) s.holdings[f] = { qty, avgEntry: px4((h.avgEntry * h.qty) / (old * e.split + (h.qty - old))) };
      else delete s.holdings[f];
      for (const o of s.orders) if (o.symbol === f && isOpen(o)) end(o, "canceled", S.close, `${f} split ${e.split} for 1, so its orders came off.`);
      note(s, S.close, `${f} split ${e.split} for 1: ${h.qty} shares became ${qty}${paid > 0 ? `, and $${paid.toFixed(2)} was paid for part of a share` : ""}.`);
    }
    if (e.c > 0) s.marks[f] = { px: e.c, at: S.close };
  }
  // Interest on borrowed money, up to the next market day, as the research tests charge it.
  if (s.cash < 0 && ctx.marginRatePct > 0) s.cash = cents(s.cash - -s.cash * (ctx.marginRatePct / 100 / 360) * calendarDays(S.day, next.day));
  s.heldAtClose = Object.fromEntries(Object.entries(s.holdings).map(([f, h]) => [f, h.qty]));
  s.closeValues = [...s.closeValues.filter((c) => c.day !== S.day), { day: S.day, value: cents(equityOf(s)) }].slice(-10);
  s.closedThrough = S.day;
  for (const [f, d] of Object.entries(s.frozen)) if (d <= S.day) delete s.frozen[f];
  prune(s, ctx.now);
  return true;
}

/** Brings the account up to now: fills, stops, dividends, splits, interest and prices. Changes the state it's given. */
export function advance(s: PState, ctx: Ctx): void {
  const today = nyClock(ctx.now).day;
  for (const S of sessions(addDays(s.closedThrough, 1), today)) {
    if (S.open > ctx.now) break;
    trade(s, S, ctx);
    if (!closeDay(s, S, ctx)) break;
  }
}

/** Finished orders more than 60 days old come off, and never more than 500 orders are kept. */
function prune(s: PState, now: number): void {
  const keep = s.orders.filter((o) => isOpen(o) || (o.endedAt ?? o.filledAt ?? o.placedAt) >= now - 60 * DAY_MS);
  const over = keep.length - 500;
  s.orders = over > 0 ? keep.filter((o, i) => isOpen(o) || i >= over) : keep;
}

// ── What the bot asks ─────────────────────────────────────────────

function equityOf(s: PState): number {
  return s.cash + Object.entries(s.holdings).reduce((sum, [f, h]) => sum + h.qty * (s.marks[f]?.px ?? h.avgEntry), 0);
}

/** Money set aside for buys that haven't filled. */
function reserved(s: PState, costPct: number): number {
  return s.orders.filter((o) => isOpen(o) && o.side === "buy").reduce((sum, o) => sum + (o.qty - o.filledQty) * (s.marks[o.symbol]?.px ?? 0) * (1 + costPct / 100), 0);
}

export function accountOf(s: PState, now: number, costPct: number): Account {
  const equity = cents(equityOf(s));
  const long = Object.entries(s.holdings).reduce((sum, [f, h]) => sum + h.qty * (s.marks[f]?.px ?? h.avgEntry), 0);
  // Like a broker: the value at the close of the market day before the latest one to open.
  const latest = latestSession(now);
  const before = latest ? s.closeValues.filter((c) => c.day < latest.day).at(-1) : s.closeValues.at(-1);
  return {
    equity,
    lastEquity: before?.value ?? s.startCash,
    cash: s.cash,
    buyingPower: cents(Math.max(0, MARGIN * equity - long - reserved(s, costPct))),
    multiplier: MARGIN,
    status: "ACTIVE",
    blocked: false,
  };
}

export function positionsOf(s: PState): Position[] {
  return Object.entries(s.holdings)
    .filter(([, h]) => h.qty > 0)
    .map(([symbol, h]) => {
      const price = s.marks[symbol]?.px ?? h.avgEntry;
      return { symbol, qty: h.qty, avgEntry: h.avgEntry, price, value: cents(h.qty * price) };
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export function toOrder(o: POrder): Order {
  return { id: o.id, clientId: o.clientId, symbol: o.symbol, side: o.side, qty: o.qty, filledQty: o.filledQty, filledPrice: o.filledPrice, status: o.status, type: o.type, tif: o.tif, stopPrice: o.stopPrice, submittedAt: iso(o.placedAt), ...(o.filledAt !== undefined ? { filledAt: iso(o.filledAt) } : {}) };
}

export function openOrdersOf(s: PState): Order[] {
  return s.orders.filter(isOpen).map(toOrder);
}

export function orderByClientId(s: PState, clientId: string): Order | undefined {
  const o = s.orders.find((x) => x.clientId === clientId);
  return o ? toOrder(o) : undefined;
}

/** Shares of a fund not already promised to an open sale or stop order. */
function freeShares(s: PState, symbol: string): number {
  const held = s.holdings[symbol]?.qty ?? 0;
  const promised = s.orders.filter((o) => isOpen(o) && o.side === "sell" && o.symbol === symbol).reduce((sum, o) => sum + o.qty - o.filledQty, 0);
  return held - promised;
}

/**
 * Takes an order, as a broker would: the same name hands back the order it already has. A sale or stop order may
 * only be for shares the account holds and hasn't promised to another sale; a buy must fit in the buying power.
 * Run advance() first, so the prices and holdings are those of now.
 */
export function place(s: PState, req: NewOrder, ctx: Ctx): Order {
  const known = s.orders.find((o) => o.clientId === req.clientId);
  if (known) return toOrder(known);
  const symbol = req.symbol.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(symbol)) throw new BrokerError("invalid", `"${req.symbol}" isn't a fund the practice account knows.`, 422);
  if (!Number.isInteger(req.qty) || req.qty < 1) throw new BrokerError("invalid", "An order has to be for one whole share or more.", 422);
  const stop = req.stopPrice !== undefined;
  if (stop && (req.side !== "sell" || req.tif !== "gtc")) throw new BrokerError("invalid", "The practice account takes stop orders only to sell, and only until cancelled.", 422);
  if (stop && !(Number.isFinite(req.stopPrice) && req.stopPrice! > 0)) throw new BrokerError("invalid", "A stop order needs a price above zero.", 422);
  if (!stop && req.tif === "gtc") throw new BrokerError("invalid", "The practice account keeps only stop orders until cancelled.", 422);
  const market = marketNow(ctx.now);
  if (req.tif === "opg" && market.open) throw new BrokerError("invalid", "An order for the open can only be placed while the market is closed.", 422);
  if (market.open && s.frozen[symbol] === market.day) throw new BrokerError("not_allowed", `${symbol} opened so far from its last price that it's taken for a split, so the practice account isn't trading it today.`, 403);
  const mark = s.marks[symbol];
  if (req.side === "sell") {
    const free = freeShares(s, symbol);
    if (req.qty > free) throw new BrokerError("not_allowed", `insufficient qty available for order (requested: ${req.qty}, available: ${Math.max(0, free)})`, 403);
  } else {
    if (!mark) throw new BrokerError("invalid", `There's no recent price for ${symbol}, so the practice account can't tell what the buy would cost.`, 422);
    const room = accountOf(s, ctx.now, ctx.costPct).buyingPower;
    const cost = req.qty * mark.px * (1 + ctx.costPct / 100);
    if (cost > room) throw new BrokerError("not_allowed", `insufficient buying power (the order would cost about $${Math.round(cost).toLocaleString("en-US")}, and the account can spend $${Math.round(room).toLocaleString("en-US")} more)`, 403);
  }
  if (stop && mark && req.stopPrice! >= mark.px) throw new BrokerError("invalid", `The stop price, $${req.stopPrice!.toFixed(2)}, has to be under ${symbol}'s price now, $${mark.px.toFixed(2)}.`, 422);
  const o: POrder = {
    id: `pa-${s.nextId}`,
    clientId: req.clientId,
    symbol,
    side: req.side,
    qty: req.qty,
    type: stop ? "stop" : "market",
    tif: req.tif,
    stopPrice: stop ? Math.round(req.stopPrice! * 100) / 100 : null,
    status: "new",
    filledQty: 0,
    filledPrice: null,
    placedAt: ctx.now,
  };
  s.nextId += 1;
  if (stop) o.watchFrom = nextMinute(ctx.now);
  // A market order while the market's shut waits for the next open. One sent during the day fills at the next minute.
  else if (!market.open) Object.assign(o, { status: "accepted", forDay: market.next.day });
  else Object.assign(o, { forDay: market.day, watchFrom: nextMinute(ctx.now) });
  s.orders.push(o);
  return toOrder(o);
}

/** Cancels an order: "cancelled", "gone" when there's no such order, "over" when it has already filled or ended. */
export function cancel(s: PState, id: string, now: number): "cancelled" | "gone" | "over" {
  const o = s.orders.find((x) => x.id === id);
  if (!o) return "gone";
  if (!isOpen(o)) return "over";
  end(o, "canceled", now, "Cancelled.");
  return "cancelled";
}

/** Cancels every open order and sells every holding: now if the market's open, at the next open if it isn't. */
export function sellAll(s: PState, ctx: Ctx): Closed[] {
  for (const o of s.orders) if (isOpen(o)) end(o, "canceled", ctx.now, "Cancelled to sell everything.");
  const out: Closed[] = [];
  for (const p of positionsOf(s)) {
    try {
      place(s, { symbol: p.symbol, qty: p.qty, side: "sell", tif: "day", clientId: `close-${p.symbol}-${s.nextId}` }, ctx);
      out.push({ symbol: p.symbol, ok: true });
    } catch (err) {
      out.push({ symbol: p.symbol, ok: false, why: err instanceof Error ? err.message : "The practice account couldn't sell it." });
    }
  }
  return out;
}

/** Records a price for a fund the account has no recent one for, so a buy can be sized. Never moves a newer one back. */
export function setMark(s: PState, symbol: string, px: number, at: number): void {
  if (!(px > 0) || !Number.isFinite(at)) return;
  const cur = s.marks[symbol];
  if (!cur || cur.at < at) s.marks[symbol] = { px, at };
}

// ── What it needs from the price source ───────────────────────────

export interface Need {
  symbol: string;
  day: string;
  /** The day's minutes: for its open, its stop orders, and its newest prices. */
  minutes: boolean;
  /** The day's official figures: for its close. */
  eod: boolean;
}

/**
 * What advance() would read, so the server fetches just that: the minutes of the market day under way (or the
 * last one, until its close is done) for every fund held or with an open order, and the official figures of
 * each day whose close is due. Past days whose close never got done get their official figures only.
 */
export function needs(s: PState, now: number): Need[] {
  const today = nyClock(now).day;
  const out = new Map<string, Need>();
  const want = (symbol: string, day: string, kind: "minutes" | "eod") => {
    const k = `${symbol}|${day}`;
    const n = out.get(k) ?? { symbol, day, minutes: false, eod: false };
    n[kind] = true;
    out.set(k, n);
  };
  const days = sessions(addDays(s.closedThrough, 1), today).filter((S) => S.open <= now);
  const latest = days.at(-1);
  for (const S of days) {
    const funds = watched(s);
    for (const f of funds) if (S === latest) want(f, S.day, "minutes");
    if (now >= S.close + CLOSE_WAIT_MS) for (const f of [...new Set([...funds, ...closeFunds(s, S)])]) want(f, S.day, "eod");
  }
  return [...out.values()];
}
