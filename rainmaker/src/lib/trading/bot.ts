import "server-only";
import { randomBytes } from "node:crypto";
import { checkStatus, type BgState, type CheckStatus } from "@/lib/background/plan";
import { HttpError } from "@/lib/http";
import { deleteRec, getRec, listRecs, patchRec, pruneRecs, putRec } from "@/lib/records";
import { alpacaLiveKey, alpacaReady, AlpacaError, cancelOrder, closeEverything, getAccount, getCalendar, getOpenOrders, getOrderByClientId, getPositions, ORDER_DEAD, placeOrder, stockBars, type Account, type Feed, type Position } from "./alpaca";
import {
  applyFill,
  bookFromFills,
  borrowLimit,
  BUY_CUSHION_PCT,
  dayLimit,
  DAY_BLOCK_PCT,
  DAY_PAUSE_PCT,
  dueNow,
  emptyBook,
  eveningPlan,
  expectedShares,
  isStray,
  limitsDrill,
  orderName,
  parity,
  reconcile,
  sleeveWords,
  stopPrice,
  wholeShares,
  type BotBook,
  type BotLeg,
  type BotLineup,
  type DrillLine,
  type EveningPlan,
  type Mismatch,
  type ParityDay,
  type PlannedOrder,
  type RunFacts,
} from "./botplan";
import { clockWords, EVENING_FROM_MIN, MISSED_FROM_MIN, MORNING_FROM_MIN, nextEveningWords, nextNyTime, nowMs, nyClock, nyDay } from "./clock";
import { simulate } from "./engine";
import { fingerprint } from "./fingerprint";
import { getLineup, getSettings, labView, researchBook, type Lineup } from "./lab";
import { coreWords } from "./signals";
import { sendAlert, telegramStatus, type TelegramStatus } from "./telegram";
import { addDays, BITCOIN, bookUpTo, CASH, lastIndexTo, validDay, type Bars, type PriceBook } from "./types";
import { dayWords, pct, price, signedPct, usd } from "./words";

// The paper bot: the lineup from the Proof steps, traded with pretend money
// at Alpaca. It works in two visits a day, both on New York time:
//  - The evening run (7:00 PM to midnight): check the account against the
//    books, download fresh prices, decide tomorrow's orders from the same
//    signals the backtest reads (botplan.ts), run the safety limits, and
//    queue the orders for the next opening auction.
//  - The morning check (from 9:35 AM): see what filled, place the stop
//    orders under new positions, and put back any stop that's missing.
// Everything it decides is written to a log, and it would rather stop and
// say so than guess: prices that haven't updated, an account that doesn't
// match its books or a broker that's unreachable all end the run with an
// alert and no orders.

const KIND = "trade";
const LIVE = "tradeLive";
const LOG = "tradeLog";
const FILL = "tradeFill";

const PAUSED_WORDS = "The bot is paused, so no new short-term trades.";
const BLOCK_WORDS = `The account fell more than ${DAY_BLOCK_PCT}% today, so no new short-term trades tonight.`;

// ── What's saved ──────────────────────────────────────────────

export interface PendingOrder extends PlannedOrder {
  /** queued: at the broker. waiting: goes in just after the open. filled or dead: over. */
  status: "queued" | "waiting" | "filled" | "dead";
  orderId?: string;
  /** Shares filled and already on the books. */
  filledQty: number;
  filledPrice?: number;
  filledAt?: string;
  /** What became of it, when that isn't simply "filled". */
  note?: string;
  /** A sale that didn't fill at the open and was sent a second time. */
  retried?: boolean;
  /** This is that second try. */
  second?: boolean;
}

interface Pending {
  decidedOn: string;
  forDay: string;
  orders: PendingOrder[];
  settledAt?: string;
}

interface RunNote {
  day: string;
  at: string;
  ok: boolean;
  why?: string;
  lines?: string[];
}

export interface BotState {
  on: boolean;
  startedAt?: string;
  stoppedAt?: string;
  /** When Sell everything was last pressed. Gone once the bot is started again. */
  soldAll?: string;
  /** Goes into every order's name; new with each fresh start. */
  tag: string;
  lineupFp?: string;
  held: BotBook;
  pending?: Pending;
  lastEvening?: RunNote;
  /** did: what has happened this morning so far (fills, stops), across every look. */
  lastMorning?: RunNote & { settled: boolean; did?: string[] };
  /** What the account was worth at each evening run's close. */
  equity: { day: string; value: number }[];
  startEquity?: number;
  /** The most it has been worth. */
  hwm: number;
  borrowStopped: boolean;
  coreTrimmed: boolean;
  /** The New York day new short-term trades are blocked for (a fall of more than 3%). */
  blockDay?: string;
  /** Ideas switched off by their kill line. */
  disabled: string[];
  halted?: { at: string; why: string; mismatches: Mismatch[] };
  missedDay?: string;
  account?: { at: string; equity: number; cash: number; buyingPower: number; multiplier: number; positions: number };
}

interface Pause {
  at: string;
  by: "you" | "limit";
  why: string;
}

export interface LogLine {
  id: string;
  at: string;
  kind: "start" | "stop" | "evening" | "morning" | "alert" | "pause" | "note";
  text: string;
  lines?: string[];
}

/** A fill, kept for comparing paper trading with the backtest later. */
export interface FillRec {
  id: string;
  at: string;
  day: string;
  leg: string;
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  price: number;
  reason: string;
  /** How it went in: at the open, just after it, by its stop, or as a second try. */
  how: "open" | "after" | "stop" | "retry";
  /** The close it was sized on, and the evening it was decided. */
  ref?: number;
  decidedOn?: string;
  forDay?: string;
  clientId: string;
}

export interface BotChecks {
  at: string;
  basis: string;
  fp: string;
  pass: boolean;
  /** Evenings compared with the backtest, and how many came out the same. */
  days: number;
  same: number;
  orders: number;
  /** The newest evenings that had orders, and the first that differed. */
  rows: ParityDay[];
  off?: ParityDay;
  names: { count: number; unique: boolean; repeat: boolean };
  whole: boolean;
  paper: boolean;
  /** The paper account answered: what it's worth, and whether it may borrow and trade. */
  account?: { equity: number; canBorrow: boolean; blocked: boolean };
  /** The money the comparison was sized on: the paper account's, when it answered. */
  sizedOn: number;
  from: string;
  to: string;
}

export interface Drill {
  at: string;
  basis: string;
  fp: string;
  pass: boolean;
  lines: DrillLine[];
}

const fresh = (): BotState => ({ on: false, tag: "", held: emptyBook(), equity: [], hwm: 0, borrowStopped: false, coreTrimmed: false, disabled: [] });

async function load(): Promise<BotState> {
  const saved = await getRec<Partial<BotState>>(KIND, "bot");
  return { ...fresh(), ...(saved ?? {}) };
}

const save = (st: BotState) => putRec(KIND, "bot", st);
const stamp = () => new Date(nowMs()).toISOString();

async function log(kind: LogLine["kind"], text: string, lines: string[] = []): Promise<void> {
  const at = stamp();
  const id = `${at}-${randomBytes(3).toString("hex")}`;
  await putRec<LogLine>(LOG, id, { id, at, kind, text, ...(lines.length ? { lines } : {}) }, at).catch(() => undefined);
}

/**
 * Says it in the log and on Telegram. The same words go out once a day.
 * `todo` says where to go to deal with it. Telegram gets it; the log, which is read inside the Trading lab, doesn't.
 */
async function alert(text: string, lines: string[] = [], todo = ""): Promise<void> {
  const day = nyClock(nowMs()).day;
  const code = fingerprint([text, lines]);
  let isNew = false;
  await patchRec<{ day: string; sent: string[] }>(KIND, "alerts", (cur) => {
    const sent = cur?.day === day ? cur.sent : [];
    isNew = !sent.includes(code);
    return isNew ? { day, sent: [...sent, code].slice(-60) } : undefined;
  }).catch(() => undefined);
  if (!isNew) return;
  await log("alert", text.charAt(0).toUpperCase() + text.slice(1), lines);
  await sendAlert([`Rainmaker paper bot: ${text}${todo}`, ...lines].join("\n"));
}

// ── One run at a time ─────────────────────────────────────────

interface Lock {
  by: string;
  until: number;
}

/** Runs `fn` when no other run is going. Undefined: one is. */
async function locked<T>(fn: () => Promise<T>): Promise<T | undefined> {
  const me = randomBytes(6).toString("hex");
  let mine = false;
  await patchRec<Lock>(KIND, "lock", (cur) => {
    mine = !cur || cur.until < Date.now();
    return mine ? { by: me, until: Date.now() + 4 * 60_000 } : undefined;
  });
  if (!mine) return undefined;
  try {
    return await fn();
  } finally {
    await patchRec<Lock>(KIND, "lock", (cur) => (cur?.by === me ? { by: "", until: 0 } : undefined)).catch(() => undefined);
  }
}

const BUSY = "The bot is in the middle of a run. Try again in a minute.";

async function lockedOrBusy<T>(fn: () => Promise<T>): Promise<T> {
  const out = await locked(async () => ({ value: await fn() }));
  if (!out) throw new HttpError(409, BUSY);
  return out.value;
}

// ── The pieces a run is made of ───────────────────────────────

const botLineup = (l: Lineup): BotLineup => ({ core: l.core, sleeves: l.sleeves.map((s) => ({ key: s.key, symbol: s.symbol, rule: s.rule })), volHalf: l.volHalf, slotPct: l.slotPct });

function symbolsOf(l: BotLineup, held: BotBook): string[] {
  const all = new Set<string>([l.core.engine, ...l.sleeves.map((s) => s.symbol), ...Object.keys(expectedShares(held))]);
  if (l.core.safe !== CASH) all.add(l.core.safe);
  all.delete(BITCOIN);
  return [...all].sort();
}

const brokerWords = (err: unknown): string => (err instanceof AlpacaError || err instanceof HttpError ? err.message : "Something went wrong on our side.");

/** After a run stops: the next check tries again by itself, unless it's the keys, which only the owner can change. */
const tryAgain = (err: unknown): string => (err instanceof AlpacaError && ["no_keys", "live_key"].includes(err.code) ? "" : " The bot will try again at its next check.");

async function needLineup(): Promise<Lineup> {
  const lineup = await getLineup();
  if (!lineup) throw new HttpError(409, "There's no lineup yet. Run the Proof steps through to the portfolio first.");
  return lineup;
}

interface MarketDay {
  open: boolean;
  next?: string;
  openMin: number;
  closeMin: number;
}

async function marketDay(day: string): Promise<MarketDay> {
  const cal = await getCalendar(day, addDays(day, 10));
  const today = cal.find((d) => d.date === day);
  const mins = (hhmm: string, fallback: number) => {
    const [h, m] = hhmm.split(":").map(Number);
    return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : fallback;
  };
  return { open: Boolean(today), next: cal.find((d) => d.date > day)?.date, openMin: today ? mins(today.open, 570) : 570, closeMin: today ? mins(today.close, 960) : 960 };
}

const liveId = (symbol: string) => symbol.replace(/[^A-Z0-9.]/g, "_");

/** The bot's own prices, kept apart from the ones research was done on. */
async function saveLive(book: PriceBook, feed: Feed): Promise<void> {
  const at = stamp();
  const entries = Object.entries(book);
  for (let i = 0; i < entries.length; i += 6) await Promise.all(entries.slice(i, i + 6).map(([symbol, bars]) => putRec(LIVE, liveId(symbol), { symbol, at, feed, ...bars }, at)));
}

const closeOn = (bars: Bars | undefined, day: string): number | undefined => {
  if (!bars) return undefined;
  const i = lastIndexTo(bars, day);
  return i >= 0 && bars.d[i] === day ? bars.c[i] : undefined;
};

/** What the account was worth at a day's close: its cash, and what it holds at that day's closing prices. */
function equityAt(account: Account, positions: Position[], book: PriceBook, day: string): number {
  return positions.reduce((sum, p) => sum + p.qty * (closeOn(book[p.symbol], day) ?? p.price), account.cash);
}

async function recordFill(f: Omit<FillRec, "id">): Promise<void> {
  const id = `${f.at}-${f.clientId}-${f.qty}`;
  await putRec<FillRec>(FILL, id, { id, ...f }, f.at).catch(() => undefined);
}

const legName = (lineup: BotLineup | undefined, key: string, symbol: string): string => {
  if (key === "core") return `Core (${symbol})`;
  if (isStray(key)) return `The Core's old ${symbol}`;
  const spec = lineup?.sleeves.find((s) => s.key === key);
  return spec ? sleeveWords(spec) : `The idea on ${symbol}`;
};

/** An order with the same ticker that isn't over yet: a sale of this holding, or anyone's buy. */
function busy(p: Pending | undefined, leg: BotLeg): boolean {
  if (!p || p.settledAt) return false;
  return p.orders.some((o) => (o.status === "queued" || o.status === "waiting") && o.symbol === leg.symbol && (o.side === "buy" || o.leg === leg.key));
}

interface Settled {
  /** What happened, a line each. */
  lines: string[];
  /** What went wrong. */
  trouble: string[];
  /** Something is still waiting to fill. */
  unsettled: boolean;
  /** A short-term holding has no stop order, and couldn't be given one. */
  noStop: boolean;
}

/**
 * Brings the books up to date with the broker: fills of the orders that
 * were queued, the buys that were waiting for the sells, stops that went
 * off, and stops that are missing. Safe to run any number of times.
 */
async function settle(st: BotState, lineup: BotLineup | undefined, now: { day: string; open: boolean; closed: boolean }): Promise<Settled> {
  const out: Settled = { lines: [], trouble: [], unsettled: false, noStop: false };
  const p = st.pending;
  // What the account itself holds of each fund. Asked for only when a sale or a stop order is about to be sent:
  // the bot never orders the sale of shares the account hasn't got, which a paper account that can borrow would take as selling short.
  const inAccount = async () => new Map((await getPositions()).map((x) => [x.symbol, x.qty]));
  const shareWords = (n: number) => `${n} ${n === 1 ? "share" : "shares"}`;

  const sync = async (o: PendingOrder) => {
    const b = await getOrderByClientId(o.clientId);
    if (!b) return;
    o.orderId = b.id;
    const got = b.filledQty - o.filledQty;
    if (got > 0 && b.filledPrice) {
      // The price of the part that's new.
      const px = o.filledQty > 0 && o.filledPrice ? (b.filledPrice * b.filledQty - o.filledPrice * o.filledQty) / got : b.filledPrice;
      const at = b.filledAt ?? stamp();
      st.held = applyFill(st.held, o, got, px, nyDay(at));
      await recordFill({ at, day: nyDay(at), leg: o.leg, symbol: o.symbol, side: o.side, qty: got, price: px, reason: o.reason, how: o.retried ? "retry" : o.when, ref: o.ref, decidedOn: p?.decidedOn, forDay: p?.forDay, clientId: o.clientId });
      o.filledQty = b.filledQty;
      o.filledPrice = b.filledPrice;
      o.filledAt = at;
      out.lines.push(`${o.side === "buy" ? "Bought" : "Sold"} ${got} ${o.symbol} at ${price(px)} (${legName(lineup, o.leg, o.symbol)})`);
    }
    if (b.status === "filled") o.status = "filled";
    else if (ORDER_DEAD.has(b.status)) {
      o.status = "dead";
      o.note = b.filledQty > 0 ? `Only ${b.filledQty} of ${o.qty} shares filled.` : b.status === "rejected" ? "The broker turned it away." : o.second ? "The second try didn't fill either." : "It didn't fill at the open.";
    }
  };

  if (p && !p.settledAt) {
    for (const o of p.orders) if (o.status === "queued") await sync(o);

    // Once its open has come, an order the broker has never heard of was never sent: the evening run stopped before it got that far.
    if (now.day >= p.forDay) {
      for (const o of p.orders) {
        if (o.status !== "queued" || o.orderId) continue;
        o.status = "dead";
        o.note = "It was never sent: the evening run stopped before it got that far.";
      }
    }

    // A sale that died is tried once more while the market is open, so nothing is left half-switched.
    if (now.open && now.day === p.forDay) {
      let there: Map<string, number> | undefined;
      for (const o of [...p.orders]) {
        if (o.side !== "sell" || o.status !== "dead" || o.retried || o.qty - o.filledQty < 1) continue;
        there ??= await inAccount();
        o.retried = true;
        // Never sent at all (last night's run stopped partway), sent and not filled at the open, or filled only in part.
        const sent = Boolean(o.orderId);
        const part = o.filledQty > 0;
        const rest = o.qty - o.filledQty;
        const name = legName(lineup, o.leg, o.symbol);
        const again: PendingOrder = {
          ...o,
          clientId: `${o.clientId}-r`,
          qty: rest,
          when: "after",
          status: "queued",
          filledQty: 0,
          filledPrice: undefined,
          filledAt: undefined,
          orderId: undefined,
          words: part ? `${o.words} (the ${rest} that didn't sell at the open)` : o.words,
          note: !sent ? "Sent this morning: last night's run stopped before it got that far." : part ? "A second try, for what the first left unsold." : "A second try: the first didn't go through at the open.",
          retried: true,
          second: true,
        };
        // Shares sold by hand in the meantime aren't sold twice. Tonight's run compares the books with the account.
        const got = there.get(o.symbol) ?? 0;
        if (got < rest) {
          out.trouble.push(`${name}: its sale didn't ${sent ? "go through at the open" : "go out last night"}, and it wasn't sent ${sent ? "again" : "this morning"}: the account holds ${shareWords(got)} of ${o.symbol}, not the ${rest} that were to be sold.`);
          continue;
        }
        try {
          const b = await placeOrder({ symbol: again.symbol, qty: again.qty, side: "sell", tif: "day", clientId: again.clientId });
          again.orderId = b.id;
          p.orders.push(again);
          out.lines.push(!sent ? `${name}: its sale wasn't sent last night, so it was sent this morning.` : part ? `${name}: only ${o.filledQty} of its ${o.qty} shares sold at the open, so the rest was sent again.` : `${name}: its sale didn't go through at the open, so it was sent again.`);
        } catch (err) {
          // The broker not answering isn't the second try: the next look sends it.
          if (err instanceof AlpacaError && ["down", "busy"].includes(err.code)) throw err;
          out.trouble.push(`${name}: its sale didn't ${sent ? "go through at the open" : "go out last night"}, and sending it ${sent ? "again" : "this morning"} failed. ${brokerWords(err)}`);
        }
      }
    }

    // Buys that were waiting for the sells to fill.
    const sellsOver = p.orders.every((o) => o.side !== "sell" || o.status === "filled" || o.status === "dead");
    // Everything a holding meant to sell tonight was sold (counting a second try).
    const soldAll = (leg: string) => {
      const sells = p.orders.filter((x) => x.side === "sell" && x.leg === leg);
      return !sells.length || sells.reduce((sum, x) => sum + x.filledQty, 0) >= sells[0].qty;
    };
    const waiting = p.orders.filter((o) => o.status === "waiting");
    if (waiting.length && now.open && now.day === p.forDay && sellsOver) {
      let room = (await getAccount()).buyingPower;
      const prices = new Map((await getPositions()).map((x) => [x.symbol, x.price]));
      for (const o of waiting) {
        // The other half of a switch: if the old side wasn't sold, buying the new one would hold both at once.
        if (!soldAll(o.leg)) {
          o.status = "dead";
          o.note = "It wasn't sent: the sale it was waiting for didn't go through.";
          continue;
        }
        // What it costs now, not what it cost at last night's close.
        const px = Math.max(o.ref, prices.get(o.symbol) ?? 0) * (1 + BUY_CUSHION_PCT / 100);
        const qty = Math.min(o.qty, wholeShares(room / px));
        if (qty < 1) {
          o.status = "dead";
          o.note = "The account couldn't pay for it once the sells had filled.";
          continue;
        }
        if (qty < o.qty) o.note = `Cut from ${o.qty} to ${qty} shares: that's what the account could pay for.`;
        try {
          const b = await placeOrder({ symbol: o.symbol, qty, side: "buy", tif: "day", clientId: o.clientId });
          o.qty = qty;
          o.orderId = b.id;
          o.status = "queued";
          room -= qty * px;
        } catch (err) {
          if (err instanceof AlpacaError && ["down", "busy"].includes(err.code)) throw err;
          o.status = "dead";
          o.note = brokerWords(err);
        }
      }
      for (const o of p.orders) if (o.status === "queued") await sync(o);
    } else if (waiting.length && (now.day > p.forDay || (now.day === p.forDay && now.closed))) {
      for (const o of waiting) {
        o.status = "dead";
        o.note = "It was never sent: the morning check didn't run while the market was open.";
      }
    }

    // After the close nothing queued for that day can still fill.
    if (now.day > p.forDay || (now.day === p.forDay && now.closed)) {
      for (const o of p.orders) {
        if (o.status !== "queued") continue;
        if (o.orderId) await cancelOrder(o.orderId).catch(() => undefined);
        await sync(o);
        if (o.status === "queued") {
          o.status = "dead";
          o.note = "It didn't fill.";
        }
      }
    }
    // A sale that was sent a second time is told by its second try.
    for (const o of p.orders) if (o.status === "dead" && o.note && (!o.retried || o.second)) out.trouble.push(`${o.words}. ${o.note}`);
    if (p.orders.every((o) => o.status === "filled" || o.status === "dead")) p.settledAt = stamp();
    else out.unsettled = true;
  }

  // Stops: one that filled closes its holding; one that's gone is put back.
  let open: Set<string> | undefined;
  let stopFor: Map<string, number> | undefined;
  for (const key of Object.keys(st.held.sleeves)) {
    let leg = st.held.sleeves[key];
    if (!leg?.stopPct || isStray(key)) continue;
    const stopPct = leg.stopPct;
    if (leg.stop?.orderId) {
      open ??= new Set((await getOpenOrders()).map((o) => o.id));
      if (open.has(leg.stop.orderId)) continue;
      const b = await getOrderByClientId(leg.stop.clientId);
      if (b && b.filledQty > 0 && b.filledPrice) {
        const at = b.filledAt ?? stamp();
        st.held = applyFill(st.held, { leg: key, symbol: leg.symbol, side: "sell" }, Math.min(b.filledQty, leg.shares), b.filledPrice, nyDay(at));
        await recordFill({ at, day: nyDay(at), leg: key, symbol: leg.symbol, side: "sell", qty: Math.min(b.filledQty, leg.shares), price: b.filledPrice, reason: "stop", how: "stop", clientId: leg.stop.clientId });
        out.lines.push(`${legName(lineup, key, leg.symbol)}: its stop went off. Sold ${b.filledQty} at ${price(b.filledPrice)}.`);
        leg = st.held.sleeves[key];
        if (!leg) continue;
      }
      // Gone without selling everything (cancelled, expired or turned away): it needs a new one.
      leg.stop = { ...leg.stop!, orderId: undefined };
    }
    if (busy(p, leg)) {
      out.unsettled = true;
      continue;
    }
    // Some of its shares were sold by hand: a stop order for all of them would be for shares the account hasn't got.
    stopFor ??= await inAccount();
    const got = stopFor.get(leg.symbol) ?? 0;
    if (got < leg.shares) {
      out.unsettled = true;
      out.noStop = true;
      out.trouble.push(`${legName(lineup, key, leg.symbol)} has no stop order: the bot's books say ${shareWords(leg.shares)} of ${leg.symbol}, and the account holds ${got}. A stop order isn't placed until the two agree.`);
      continue;
    }
    const n = leg.stop ? leg.stop.n + 1 : 0;
    const at = stopPrice(leg.entryPrice, stopPct);
    const clientId = orderName(st.tag, leg.entryDay, key, leg.symbol, "stop", n);
    try {
      const b = await placeOrder({ symbol: leg.symbol, qty: leg.shares, side: "sell", tif: "gtc", stopPrice: at, clientId });
      if (ORDER_DEAD.has(b.status)) throw new AlpacaError("invalid", "The broker turned the stop order away.");
      leg.stop = { price: at, clientId, n, orderId: b.id };
      out.lines.push(`${legName(lineup, key, leg.symbol)}: stop placed at ${price(at)}, ${stopPct}% under the ${price(leg.entryPrice)} it was bought at.`);
    } catch (err) {
      if (err instanceof AlpacaError && ["down", "busy"].includes(err.code)) throw err;
      leg.stop = { price: at, clientId, n };
      // The price is already under the stop: sell now, which is what the stop would have done.
      const now2 = (await getPositions().catch(() => [])).find((x) => x.symbol === leg.symbol)?.price;
      if (now2 !== undefined && now2 > 0 && now2 <= at) {
        try {
          const m = await placeOrder({ symbol: leg.symbol, qty: leg.shares, side: "sell", tif: "day", clientId: `${clientId}-m` });
          leg.stop = { price: at, clientId: `${clientId}-m`, n, orderId: m.id };
          out.lines.push(`${legName(lineup, key, leg.symbol)}: the price was already under its stop (${price(at)}), so it's being sold now.`);
          out.unsettled = true;
          continue;
        } catch {
          /* falls through to the trouble line */
        }
      }
      out.trouble.push(`${legName(lineup, key, leg.symbol)} has no stop order: the broker wouldn't take one at ${price(at)}. ${brokerWords(err)} The bot will try again at its next check.`);
      out.unsettled = true;
      out.noStop = true;
    }
  }
  return out;
}

const stopsLine = (st: BotState): string => {
  const stops = Object.values(st.held.sleeves)
    .filter((l) => l.stop?.orderId)
    .map((l) => `${l.symbol} at ${price(l.stop!.price)}`);
  return stops.length ? `Stops in place: ${stops.join(", ")}.` : "No stops needed: no short-term ideas are held.";
};

// ── The evening run ───────────────────────────────────────────

export interface RunReport {
  ok: boolean;
  /** Why it stopped, or why there was nothing to do. */
  why?: string;
  lines: string[];
  day?: string;
  forDay?: string;
  orders?: { words: string; status?: string; note?: string }[];
  /** Nothing was sent: this is what would have been. */
  dry?: boolean;
  /** For a dry run on a past day: what the backtest filled the next morning, and whether the two agree. */
  backtest?: string[];
  same?: boolean;
}

interface Tonight {
  plan: EveningPlan;
  equity: number;
  change: number;
  limit: "ok" | "block" | "pause";
  borrow: ReturnType<typeof borrowLimit>;
  noEntries?: string;
  lines: string[];
}

/** Tonight's decisions from the account as it stands. Changes nothing: the run applies what it returns. */
function tonight(st: BotState, lineup: Lineup, account: Account, positions: Position[], book: PriceBook, day: string, nextDay: string, paused: Pause | undefined, whatIf?: string): Tonight {
  let equity = equityAt(account, positions, book, day);
  // The last evening before this one: on a second try the same night, tonight's own figure is already saved.
  const prior = [...st.equity].reverse().find((e) => e.day < day);
  let before = prior ? prior.value : account.lastEquity;
  let hwm = st.hwm;
  let isPaused = Boolean(paused);
  // "What if" for a dry run: the same account, with one thing changed.
  if (whatIf === "down3") before = equity / (1 - (DAY_BLOCK_PCT + 0.2) / 100);
  if (whatIf === "down5") before = equity / (1 - (DAY_PAUSE_PCT + 0.2) / 100);
  if (whatIf === "deep") hwm = equity / (1 - (lineup.worstDrop > 0 ? lineup.worstDrop : 0.2) - 0.01);
  if (whatIf === "paused") isPaused = true;
  if (!(equity > 0)) equity = account.equity;

  const dl = dayLimit(equity, before);
  const borrow = borrowLimit({ hwm, stopped: st.borrowStopped }, equity, lineup.worstDrop);
  const noEntries = isPaused || dl.limit === "pause" ? PAUSED_WORDS : dl.limit === "block" || st.blockDay === day ? BLOCK_WORDS : undefined;
  const plan = eveningPlan({
    day,
    nextDay,
    book,
    lineup: botLineup(lineup),
    held: st.held,
    equity,
    buyingPower: account.buyingPower,
    noEntries,
    noBorrow: borrow.stopped || account.multiplier < 2,
    noNewBorrow: isPaused || dl.limit === "pause",
    coreTrimmed: st.coreTrimmed,
    disabled: st.disabled,
    tag: st.tag,
  });
  const lines = [`Account: ${usd(equity)} at the close (${signedPct(dl.change, 2)} on the day).`, ...plan.notes];
  if (dl.limit === "pause") lines.push(`Down more than ${DAY_PAUSE_PCT}% today: the bot is paused until you resume it. The Core, open trades and stops carry on.`);
  else if (dl.limit === "block") lines.push(`Down more than ${DAY_BLOCK_PCT}% today: no new short-term trades tonight. That clears tomorrow.`);
  else if (isPaused) lines.push("The bot is paused: no new short-term trades until you resume it.");
  if (borrow.change === "stopped") lines.push(`The account is ${pct(borrow.dd)} under its high, deeper than the worst fall in testing (${pct(lineup.worstDrop)}): borrowing is off until half of that is recovered.`);
  else if (borrow.change === "resumed") lines.push("Half of the fall has been recovered: borrowing is back on.");
  else if (borrow.stopped) lines.push(`Borrowing is off: the account is ${pct(borrow.dd)} under its high.`);
  if (account.multiplier < 2) lines.push("This paper account can't borrow, so the short-term ideas are paid for out of the Core.");
  return { plan, equity, change: dl.change, limit: dl.limit, borrow, noEntries, lines };
}

const orderLines = (orders: { words: string; status?: string; note?: string }[]) => orders.map((o) => `• ${o.words}${o.note ? ` (${o.note})` : ""}`);

/** Fresh daily prices for what the bot trades, with today's unfinished bar left out before the close. */
async function freshPrices(symbols: string[], from: string): Promise<{ book: PriceBook; feed: Feed; day: string }> {
  const { book, feed } = await stockBars(symbols, from);
  const ny = nyClock(nowMs());
  const final = ny.minutes >= 16 * 60 + 20;
  let day = "";
  for (const s of Object.keys(book)) {
    const b = book[s];
    if (!final && b.d.length && b.d[b.d.length - 1] >= ny.day) book[s] = bookUpTo({ [s]: b }, addDays(ny.day, -1))[s];
    const last = book[s].d[book[s].d.length - 1] ?? "";
    if (last > day) day = last;
  }
  return { book, feed, day };
}

async function eveningBody(manual: boolean): Promise<RunReport> {
  const ny = nyClock(nowMs());
  const st = await load();
  if (!st.on) {
    if (manual) throw new HttpError(409, "The bot is off. Start it first.");
    return { ok: false, why: "The bot is off.", lines: [] };
  }
  if (ny.minutes < EVENING_FROM_MIN) {
    const words = `The evening run works between ${clockWords(EVENING_FROM_MIN)} and midnight, New York time: that's when the broker takes orders for the next open. To see what it would do right now, use the dry run.`;
    if (manual) throw new HttpError(409, words);
    return { ok: false, why: words, lines: [] };
  }
  if (st.lastEvening?.day === ny.day && st.lastEvening.ok) return { ok: true, why: "Tonight's run is already done.", lines: st.lastEvening.lines ?? [], day: ny.day, forDay: st.pending?.forDay, orders: st.pending?.decidedOn === ny.day ? st.pending.orders.map(({ words, status, note }) => ({ words, status, note })) : [] };

  const stop = async (why: string, lines: string[] = [], todo = ""): Promise<RunReport> => {
    st.lastEvening = { day: ny.day, at: stamp(), ok: false, why, lines };
    await save(st);
    await alert(`tonight's run stopped. ${why}`, lines, todo);
    return { ok: false, why, lines, day: ny.day };
  };

  const cal = await marketDay(ny.day);
  if (!cal.open) {
    st.lastEvening = { day: ny.day, at: stamp(), ok: true, why: "The market was closed today, so there's nothing to decide." };
    await save(st);
    return { ok: true, why: st.lastEvening.why, lines: [], day: ny.day };
  }
  if (!cal.next) return stop("The broker's calendar didn't say when the market opens next.");
  const lineup = await getLineup();
  if (!lineup) return stop("There's no lineup to trade.");
  const account = await getAccount();
  if (account.blocked) return stop("Alpaca has blocked trading on this paper account. Check the account in Alpaca's dashboard.");

  // 1. The books against the account.
  const done = await settle(st, botLineup(lineup), { day: ny.day, open: false, closed: true });
  const positions = await getPositions();
  const diff = reconcile(st.held, positions);
  if (diff.length) {
    const lines = diff.map((m) => `${m.symbol}: the bot's books say ${m.bot} shares, the account holds ${m.broker}.`);
    st.halted = { at: stamp(), why: "The account doesn't match the bot's books.", mismatches: diff };
    return stop("The account doesn't match the bot's books, so no orders were placed.", lines, " Open the Trading lab to choose what to do.");
  }
  if (st.halted) {
    st.halted = undefined;
    await log("note", "The account matches the bot's books again.");
  }

  // 2. Fresh prices, kept apart from the ones research used. Old prices stop the run.
  const settings = await getSettings();
  const symbols = symbolsOf(botLineup(lineup), st.held);
  const { book, feed } = await freshPrices(symbols, settings.dataFrom);
  const late = symbols.filter((s) => closeOn(book[s], ny.day) === undefined);
  if (late.length) return stop(`Today's prices for ${late.join(", ")} haven't arrived yet. The bot will try again at its next check.`);
  await saveLive(book, feed);

  // 3. The limits, then tomorrow's orders.
  const paused = await getRec<Pause>(KIND, "pause");
  const t = tonight(st, lineup, account, positions, book, ny.day, cal.next, paused);
  st.hwm = t.borrow.hwm;
  st.borrowStopped = t.borrow.stopped;
  if (t.limit !== "ok") st.blockDay = ny.day;
  if (t.limit === "pause" && !paused) {
    await putRec<Pause>(KIND, "pause", { at: stamp(), by: "limit", why: `The account fell ${pct(-t.change, 1)} in a day.` });
    await log("pause", `Paused by the daily limit: the account fell ${pct(-t.change, 1)} today.`);
  }
  if (t.plan.problems.length) return stop("Tonight's orders didn't pass their checks, so none were placed.", t.plan.problems);

  // 4. Tonight's orders are written down before any is sent. A run that stops partway leaves orders at
  //    the broker, and the next look has to know they're the bot's: it finds each by its name.
  const earlier = st.pending?.decidedOn === ny.day ? st.pending.orders : [];
  const orders: PendingOrder[] = t.plan.orders.map((o) => ({ ...o, status: o.when === "after" ? "waiting" : "queued", filledQty: 0 }));
  st.pending = { decidedOn: ny.day, forDay: cal.next, orders, ...(orders.length ? {} : { settledAt: stamp() }) };
  st.coreTrimmed = t.plan.coreTrimmed;
  st.equity = [...st.equity.filter((e) => e.day !== ny.day), { day: ny.day, value: Math.round(t.equity * 100) / 100 }].slice(-400);
  st.account = { at: stamp(), equity: account.equity, cash: account.cash, buyingPower: account.buyingPower, multiplier: account.multiplier, positions: positions.length };
  await save(st);

  // An earlier try tonight may have sent an order that tonight's plan no longer has (the bot was paused in between, say): it comes off.
  const wanted = new Set(orders.map((o) => o.clientId));
  for (const o of earlier) {
    if (wanted.has(o.clientId)) continue;
    const b = await getOrderByClientId(o.clientId);
    if (b && b.status !== "filled" && !ORDER_DEAD.has(b.status)) await cancelOrder(b.id);
  }

  // Stops that have to come off first, then the orders.
  for (const key of t.plan.cancelStops) {
    const leg = st.held.sleeves[key];
    if (!leg?.stop?.orderId) continue;
    // "over" is also what a stop that has just sold answers: nothing more is sent on books that may be out of date.
    if ((await cancelOrder(leg.stop.orderId)) === "over") return stop(`The stop order on ${leg.symbol} changed at the broker while tonight's orders were being worked out, so none were placed. The bot will look again at its next check.`);
    leg.stop = { ...leg.stop, orderId: undefined };
  }
  for (const p of orders) {
    if (p.when !== "open") continue;
    try {
      const b = await placeOrder({ symbol: p.symbol, qty: p.qty, side: p.side, tif: "opg", clientId: p.clientId });
      p.orderId = b.id;
      if (ORDER_DEAD.has(b.status)) {
        p.status = "dead";
        p.note = "The broker turned it away.";
      }
    } catch (err) {
      // The broker being unreachable ends the run; it will be tried again, and orders already in are found by name.
      if (!(err instanceof AlpacaError) || !["invalid", "not_allowed"].includes(err.code)) throw err;
      if (p.side === "buy" && /buying power|wash trade/i.test(err.message)) {
        p.status = "waiting";
        p.when = "after";
        p.note = "The broker wouldn't queue it tonight, so it goes in just after the open.";
      } else {
        p.status = "dead";
        p.note = err.message;
      }
    }
  }

  // The account's figure, what today did to the books (a stop that went off), then tonight's decisions.
  const lines = [...t.lines.slice(0, 1), ...done.lines, ...t.lines.slice(1), ...(orders.length ? [`Orders for the open on ${dayWords(cal.next)}:`, ...orderLines(orders)] : [])];
  st.lastEvening = { day: ny.day, at: stamp(), ok: true, lines };
  await save(st);
  await log("evening", `Evening run for ${dayWords(ny.day)}: ${orders.length ? `${orders.length} order${orders.length === 1 ? "" : "s"} for the next open` : "nothing to order"}.`, lines);
  await sendAlert([`Rainmaker paper bot: evening run, ${dayWords(ny.day)}`, ...lines].join("\n"));
  const dead = orders.filter((o) => o.status === "dead");
  if (dead.length) await alert("some of tonight's orders weren't accepted.", orderLines(dead));
  if (done.trouble.length) await alert("something from today needs a look.", done.trouble);
  await pruneRecs(LOG, 400).catch(() => undefined);
  return { ok: true, lines, day: ny.day, forDay: cal.next, orders: orders.map(({ words, status, note }) => ({ words, status, note })) };
}

/** The evening run. `manual`: started from the screen, so problems come back as messages. */
export async function eveningRun(manual = false): Promise<RunReport | undefined> {
  const run = async () => {
    try {
      return await eveningBody(manual);
    } catch (err) {
      if (err instanceof HttpError && manual) throw err;
      const why = brokerWords(err);
      const ny = nyClock(nowMs());
      await patchRec<BotState>(KIND, "bot", (cur) => (cur ? { ...cur, lastEvening: { day: ny.day, at: stamp(), ok: false, why } } : undefined)).catch(() => undefined);
      await alert(`tonight's run stopped. ${why}${tryAgain(err)}`);
      if (manual) throw err instanceof AlpacaError ? new HttpError(502, why) : err;
      return { ok: false, why, lines: [], day: ny.day };
    }
  };
  return manual ? lockedOrBusy(run) : locked(run);
}

// ── The morning check ─────────────────────────────────────────

async function morningBody(manual: boolean): Promise<RunReport> {
  const ny = nyClock(nowMs());
  const st = await load();
  if (!st.on) {
    if (manual) throw new HttpError(409, "The bot is off. Start it first.");
    return { ok: false, why: "The bot is off.", lines: [] };
  }
  const cal = await marketDay(ny.day);
  const isOpen = cal.open && ny.minutes >= cal.openMin + 5 && ny.minutes < cal.closeMin;
  if (!isOpen) {
    const words = cal.open ? `The morning check works while the market is open, from ${clockWords(MORNING_FROM_MIN)} New York time.` : "The market's closed today.";
    if (manual) throw new HttpError(409, words);
    return { ok: false, why: words, lines: [] };
  }
  const lineup = await getLineup();
  const wasSettled = st.lastMorning?.day === ny.day && st.lastMorning.settled;
  const due = st.pending?.forDay === ny.day ? st.pending.orders.length : 0;
  const missed = st.pending?.forDay !== ny.day;
  // Started since the last close: there hasn't been an evening to decide anything yet.
  const first = !st.pending && !st.lastEvening;
  const done = await settle(st, lineup ? botLineup(lineup) : undefined, { day: ny.day, open: true, closed: false });
  // The screen's look at the account moves on with this morning's fills. It's for the screen only, so a look that fails isn't the check's trouble.
  try {
    const [account, positions] = await Promise.all([getAccount(), getPositions()]);
    st.account = { at: stamp(), equity: account.equity, cash: account.cash, buyingPower: account.buyingPower, multiplier: account.multiplier, positions: positions.length };
  } catch {
    // What the last look saw stays on screen, with its time.
  }
  const opening = first ? ["The bot's first evening run is tonight, so nothing was queued for this morning's open."] : missed ? ["Last night's run didn't happen, so nothing was queued for this morning's open."] : due ? [] : ["No orders were due at this morning's open."];
  // An order can take more than one look to fill: what the earlier looks this morning saw is kept.
  const did = [...(st.lastMorning?.day === ny.day ? (st.lastMorning.did ?? []) : []), ...done.lines];
  const lines = [...opening, ...did, stopsLine(st)];
  st.lastMorning = { day: ny.day, at: stamp(), ok: true, settled: !done.unsettled, lines, did };
  await save(st);
  if (!done.unsettled && !wasSettled) {
    await log("morning", `Morning check for ${dayWords(ny.day)}: ${did.length ? "the open's orders are in" : "nothing to do"}.`, lines);
    await sendAlert([`Rainmaker paper bot: morning check, ${dayWords(ny.day)}`, ...lines].join("\n"));
  }
  if (done.trouble.length) await alert("something from this morning needs a look.", done.trouble);
  const notYet = done.noStop ? "A short-term trade has no stop order yet. The bot will try again at its next check." : "Some orders haven't filled yet. The bot will look again at its next check.";
  return { ok: true, why: done.unsettled ? notYet : undefined, lines, day: ny.day, orders: st.pending?.forDay === ny.day ? st.pending.orders.map(({ words, status, note }) => ({ words, status, note })) : [] };
}

export async function morningCheck(manual = false): Promise<RunReport | undefined> {
  const run = async () => {
    try {
      return await morningBody(manual);
    } catch (err) {
      if (err instanceof HttpError && manual) throw err;
      const why = brokerWords(err);
      await alert(`this morning's check stopped. ${why}${tryAgain(err)}`);
      if (manual) throw err instanceof AlpacaError ? new HttpError(502, why) : err;
      return { ok: false, why, lines: [] };
    }
  };
  return manual ? lockedOrBusy(run) : locked(run);
}

// ── The tick: whatever is due right now ───────────────────────

const factsOf = (st: BotState): RunFacts => ({
  eveningDay: st.lastEvening?.day,
  eveningOk: st.lastEvening?.ok,
  morningDay: st.lastMorning?.day,
  unsettled: st.lastMorning ? !st.lastMorning.settled : false,
  missedDay: st.missedDay,
});

/** Called every half hour by the background check, and every few minutes while the app is open. */
export async function tradingTick(opts: { deadline?: number } = {}): Promise<{ did: string[] }> {
  const did: string[] = [];
  const st = await load();
  if (!st.on) return { did };
  // Keys that have gone, or been swapped for a real-money account's: the bot does nothing, and says so once a day.
  if (!alpacaReady() || alpacaLiveKey()) {
    await alert(alpacaReady() ? "the saved keys are for a real-money Alpaca account, so the bot is doing nothing. It only works with a paper account's keys: replace them in Setup." : "the paper account's keys are no longer saved, so the bot can't run. Put them back in Setup.");
    return { did };
  }
  const ny = nyClock(nowMs());
  const due = dueNow(ny, factsOf(st));
  const time = () => !opts.deadline || Date.now() < opts.deadline;
  if (due.morning && time()) {
    const r = await morningCheck();
    did.push(r ? `morning check: ${r.ok ? (r.why ?? "done") : r.why}` : "morning check: another run was going");
  }
  if (due.evening && time()) {
    const r = await eveningRun();
    did.push(r ? `evening run: ${r.ok ? (r.why ?? "done") : r.why}` : "evening run: another run was going");
  }
  const after = due.evening ? await load() : st;
  if (dueNow(ny, factsOf(after)).missed) {
    await patchRec<BotState>(KIND, "bot", (cur) => (cur ? { ...cur, missedDay: ny.day } : undefined));
    await alert(`tonight's run hasn't finished, and the broker stops taking orders for the open at midnight New York time.${after.lastEvening?.day === ny.day && after.lastEvening.why ? ` ${after.lastEvening.why}` : ""}`, [], " Open the Trading lab to run it by hand.");
    did.push("missed-run alert");
  }
  return { did };
}

// ── Dry runs: what it would do, with nothing sent ─────────────

const legLines = (lineup: BotLineup, held: BotBook): string[] => {
  const legs = [...(held.core ? [held.core] : []), ...Object.values(held.sleeves)];
  return legs.length ? legs.map((l) => `${legName(lineup, l.key, l.symbol)}: ${l.shares} shares, bought ${dayWords(l.entryDay)}`) : [];
};

export async function dryRun(input: { asOf?: unknown; whatIf?: unknown }): Promise<RunReport & { holds: string[]; equity: number }> {
  const lineup = await needLineup();
  const settings = await getSettings();
  const bl = botLineup(lineup);

  if (input.asOf !== undefined && input.asOf !== "") {
    if (!validDay(input.asOf)) throw new HttpError(400, "Dates look like 2024-03-08.");
    const rb = await researchBook();
    const eng = rb?.book[lineup.core.engine];
    if (!rb || !eng) throw new HttpError(409, "Download prices first.");
    const i = lastIndexTo(eng, input.asOf);
    if (i < 1) throw new HttpError(400, "There are no prices that far back.");
    if (i + 1 >= eng.d.length) throw new HttpError(409, `${dayWords(eng.d[i])} is the newest day in the downloaded prices, so the backtest has no next morning to compare with. Pick an earlier day.`);
    const day = eng.d[i];
    const book: PriceBook = {};
    for (const s of symbolsOf(bl, emptyBook())) if (rb.book[s]) book[s] = rb.book[s];
    const sim = simulate({ book, from: eng.d[Math.max(0, i - 250)], to: eng.d[i + 1], capital: settings.capital, costPct: settings.costPct, marginRatePct: settings.marginRatePct, core: bl.core, sleeves: bl.sleeves, volHalf: bl.volHalf, slotPct: bl.slotPct });
    const g = sim.dates.indexOf(day);
    if (g < 0 || g + 1 >= sim.dates.length) throw new HttpError(409, "The backtest has no next morning for that day. Pick an earlier day.");
    const held = bookFromFills(sim.fills, day);
    const plan = eveningPlan({ day, nextDay: sim.dates[g + 1], book: bookUpTo(book, day), lineup: bl, held, equity: sim.sizedOn[g], buyingPower: Infinity, tag: "dry" });
    const [p] = parity(book, bl, sim, [day]);
    return {
      ok: plan.problems.length === 0,
      why: plan.problems[0],
      dry: true,
      day,
      forDay: sim.dates[g + 1],
      equity: sim.sizedOn[g],
      holds: legLines(bl, held),
      lines: plan.notes,
      orders: plan.orders.map((o) => ({ words: o.words })),
      backtest: p?.backtest ?? [],
      same: p?.same ?? false,
    };
  }

  // Tonight, on the account as it stands. Nothing is sent and nothing is saved.
  const st = await load();
  const account = await getAccount();
  const positions = await getPositions();
  const { book, day } = await freshPrices(symbolsOf(bl, st.held), settings.dataFrom);
  if (!day) throw new HttpError(502, "Alpaca sent no prices. Try again in a minute.");
  const next = (await marketDay(day)).next ?? addDays(day, 1);
  const whatIf = typeof input.whatIf === "string" ? input.whatIf : undefined;
  const paused = await getRec<Pause>(KIND, "pause");
  const t = tonight(st, lineup, account, positions, book, day, next, paused, whatIf);
  const diff = reconcile(st.held, positions);
  const problems = [...(diff.length ? ["The account doesn't match the bot's books, so a real run would stop here."] : []), ...t.plan.problems];
  return {
    ok: problems.length === 0,
    why: problems[0],
    dry: true,
    day,
    forDay: next,
    equity: t.equity,
    holds: legLines(bl, st.held),
    lines: t.lines,
    orders: t.plan.orders.map((o) => ({ words: o.words })),
  };
}

// ── The bot's own checks (the step's verification) ────────────

const PARITY_DAYS = 60;

async function checksBasis(lineup: Lineup): Promise<{ basis: string; dataFp?: string }> {
  const rb = await getRec<{ fp?: string }>(KIND, "data");
  const s = await getSettings();
  return { basis: fingerprint(["bot-checks", lineup.fp, rb?.fp ?? "", s.capital, s.costPct, s.marginRatePct]), dataFp: rb?.fp };
}

/** 60 evenings of the bot's decisions beside the backtest's fills, and that asking twice never orders twice. */
export async function runBotChecks(): Promise<BotChecks> {
  const lineup = await needLineup();
  const rb = await researchBook();
  const bl = botLineup(lineup);
  const eng = rb?.book[lineup.core.engine];
  if (!rb || !eng || eng.d.length < PARITY_DAYS + 80) throw new HttpError(409, "Download prices first.");
  const s = await getSettings();
  // The paper account itself: that the keys work there, what it's worth and whether it may borrow.
  const paper = alpacaReady() && !alpacaLiveKey();
  let account: BotChecks["account"];
  if (paper) {
    try {
      const a = await getAccount();
      const positions = await getPositions();
      account = { equity: a.equity, canBorrow: a.multiplier >= 2, blocked: a.blocked };
      await noteAccount(a, positions.length);
    } catch (err) {
      throw new HttpError(502, brokerWords(err));
    }
  }
  // Sized on what the account really holds: whole shares of a small account are a different test from whole shares of a large one.
  const capital = account && account.equity > 0 ? account.equity : s.capital;
  const book: PriceBook = {};
  for (const sym of symbolsOf(bl, emptyBook())) if (rb.book[sym]) book[sym] = rb.book[sym];
  const n = eng.d.length;
  const sim = simulate({ book, from: eng.d[Math.max(0, n - PARITY_DAYS - 190)], to: eng.d[n - 1], capital, costPct: s.costPct, marginRatePct: s.marginRatePct, core: bl.core, sleeves: bl.sleeves, volHalf: bl.volHalf, slotPct: bl.slotPct });
  const days = sim.dates.slice(-(PARITY_DAYS + 1));
  const rows = parity(book, bl, sim, days);

  // The same evening planned twice: the same orders under the same names, each name used once.
  const names: string[] = [];
  let repeat = true;
  let whole = true;
  for (const day of days.slice(0, -1)) {
    const g = sim.dates.indexOf(day);
    const inp = { day, nextDay: sim.dates[g + 1], book: bookUpTo(book, day), lineup: bl, held: bookFromFills(sim.fills, day), equity: sim.sizedOn[g], buyingPower: Infinity, tag: "chk" };
    const a = eveningPlan(inp);
    const b = eveningPlan(inp);
    if (fingerprint(a.orders) !== fingerprint(b.orders)) repeat = false;
    for (const o of a.orders) {
      names.push(o.clientId);
      if (!Number.isInteger(o.qty) || o.qty < 1) whole = false;
    }
  }
  const unique = new Set(names).size === names.length;
  const same = rows.filter((r) => r.same).length;
  const { basis } = await checksBasis(lineup);
  const payload = {
    days: rows.length,
    same,
    orders: rows.reduce((sum, r) => sum + r.bot.length, 0),
    rows: rows.filter((r) => r.bot.length || r.backtest.length).slice(-12),
    off: rows.find((r) => !r.same),
    names: { count: names.length, unique, repeat },
    whole,
    paper,
    account,
    sizedOn: capital,
    from: days[0],
    to: days[days.length - 2] ?? days[0],
  };
  const pass = rows.length >= PARITY_DAYS && same === rows.length && unique && repeat && whole && paper && Boolean(account) && !account?.blocked;
  const out: BotChecks = { ...payload, at: stamp(), basis, pass, fp: fingerprint({ basis, pass, payload }) };
  await putRec(KIND, "botchecks", out);
  return out;
}

/** Every safety limit tried by itself on a made-up evening. */
export async function runDrill(): Promise<Drill> {
  const lineup = await needLineup();
  const lines = limitsDrill(lineup.worstDrop);
  const basis = fingerprint(["drill", lineup.fp]);
  const pass = lines.every((l) => l.pass);
  const out: Drill = { at: stamp(), basis, pass, lines, fp: fingerprint({ basis, pass, lines }) };
  await putRec(KIND, "drill", out);
  return out;
}

// ── Starting, stopping, pausing, selling everything ───────────

const setBackground = (on: boolean) => patchRec<BgState & { trading?: boolean }>("bg", "main", (cur) => (Boolean(cur?.trading) === on ? undefined : { ...(cur ?? {}), trading: on })).catch(() => undefined);

async function whyNotStart(st: BotState, lineup: Lineup | undefined): Promise<string | undefined> {
  if (!alpacaReady()) return "Connect your Alpaca paper account first.";
  if (alpacaLiveKey()) return "These are keys for a real-money Alpaca account. The paper bot only works with a paper account's keys.";
  if (!lineup) return "Run the Proof steps through to the portfolio first: that's what the bot trades.";
  if (!st.startedAt) {
    const view = await labView();
    const step = view.steps.find((x) => x.id === "portfolio");
    if (step?.state !== "done" || !step.pass || view.portfolio?.lineup.fp !== lineup.fp) return "The portfolio step has to be up to date and passing before the bot can trade it.";
  }
  const checks = await getRec<BotChecks>(KIND, "botchecks");
  const drill = await getRec<Drill>(KIND, "drill");
  if (!checks?.pass || checks.basis !== (await checksBasis(lineup)).basis) return "Run the bot's checks first, and they have to pass.";
  if (!drill?.pass || drill.basis !== fingerprint(["drill", lineup.fp])) return "Try the safety limits first (step 10), and they have to pass.";
  return undefined;
}

export async function startBot(): Promise<void> {
  await lockedOrBusy(async () => {
    const st = await load();
    if (st.on) return;
    const lineup = await getLineup();
    const why = await whyNotStart(st, lineup);
    if (why) throw new HttpError(409, why);
    const account = await getAccount();
    if (account.blocked) throw new HttpError(409, "Alpaca has blocked trading on this paper account. Check the account in Alpaca's dashboard.");
    const positions = await getPositions();
    const diff = reconcile(st.held, positions);
    if (diff.length) {
      const names = diff.map((m) => m.symbol).join(", ");
      if (!Object.keys(expectedShares(st.held)).length) {
        // Sell everything, pressed while the market was closed: the sales are still waiting for the open.
        const selling = new Map<string, number>();
        for (const o of await getOpenOrders()) if (o.side === "sell" && o.type === "market") selling.set(o.symbol, (selling.get(o.symbol) ?? 0) + o.qty - o.filledQty);
        if (diff.every((m) => (selling.get(m.symbol) ?? 0) >= m.broker)) throw new HttpError(409, `The paper account is still selling ${names}. Outside market hours the sales go through at the next open. Start the bot after that.`);
      }
      if (Object.keys(expectedShares(st.held)).length) {
        // Kept, so the screen shows what differs next to the button that takes the account's numbers as right.
        st.halted = { at: stamp(), why: "The paper account no longer matches what the bot held when it was stopped.", mismatches: diff };
        await save(st);
        throw new HttpError(409, `The paper account no longer matches what the bot held when it was stopped (${names}). Use "Use the account's numbers" above, or sell everything and start fresh.`);
      }
      throw new HttpError(409, `The paper account already holds something the bot didn't buy (${names}). Sell everything first, or reset the paper account in Alpaca's dashboard.`);
    }
    const mine = `rm${st.tag}-`;
    const foreign = (await getOpenOrders()).filter((o) => !st.tag || !o.clientId.startsWith(mine));
    if (foreign.length) throw new HttpError(409, `The paper account has ${foreign.length} open order${foreign.length === 1 ? "" : "s"} the bot didn't place. Cancel ${foreign.length === 1 ? "it" : "them"} in Alpaca's dashboard first.`);
    const first = !st.startedAt;
    if (first) {
      st.startedAt = stamp();
      st.tag = randomBytes(2).toString("hex");
      st.startEquity = account.equity;
      st.hwm = account.equity;
    }
    st.on = true;
    st.stoppedAt = undefined;
    st.soldAll = undefined;
    st.lineupFp = lineup!.fp;
    st.halted = undefined;
    st.account = { at: stamp(), equity: account.equity, cash: account.cash, buyingPower: account.buyingPower, multiplier: account.multiplier, positions: positions.length };
    await save(st);
    await setBackground(true);
    const now = nowMs();
    const doneToday = st.lastEvening?.day === nyClock(now).day && st.lastEvening.ok;
    const words = `the bot is on${first ? "" : " again"}. Its next evening run is ${nextEveningWords(now, doneToday)}.`;
    await log("start", `Started${first ? "" : " again"} with ${usd(account.equity)} of pretend money${account.multiplier < 2 ? ", in an account that can't borrow" : ""}.`);
    await sendAlert(`Rainmaker paper bot: ${words}`);
  });
}

/** Stops deciding and ordering. What it holds, and the stops under it, stay where they are. */
export async function stopBot(): Promise<void> {
  await lockedOrBusy(async () => {
    const st = await load();
    if (!st.on) return;
    st.on = false;
    st.stoppedAt = stamp();
    await save(st);
    await setBackground(false);
    await log("stop", "Stopped. What it holds, and the stop orders under it, are still at the broker.");
    await sendAlert("Rainmaker paper bot: the bot is off. What it holds, and the stop orders under it, are still at the broker.");
  });
}

export async function pauseBot(): Promise<void> {
  const cur = await getRec<Pause>(KIND, "pause");
  if (cur) return;
  await putRec<Pause>(KIND, "pause", { at: stamp(), by: "you", why: "Paused by hand." });
  await log("pause", "Paused by hand: no new short-term trades. The Core, open trades and stops carry on.");
  await sendAlert("Rainmaker paper bot: paused. No new short-term trades until you resume it. The Core, open trades and stops carry on.");
}

export async function resumeBot(): Promise<void> {
  const cur = await getRec<Pause>(KIND, "pause");
  if (!cur) return;
  await deleteRec(KIND, "pause");
  await log("pause", "Resumed: new short-term trades are allowed again.");
  await sendAlert("Rainmaker paper bot: resumed. New short-term trades are allowed again from the next evening run.");
}

/** Cancels every order, sells everything, and turns the bot off. */
export async function liquidate(): Promise<void> {
  await lockedOrBusy(async () => {
    if (!alpacaReady()) throw new HttpError(409, "Connect your Alpaca paper account first.");
    try {
      await closeEverything();
    } catch (err) {
      throw new HttpError(502, brokerWords(err));
    }
    const st = await load();
    const was = Object.keys(expectedShares(st.held));
    st.on = false;
    st.stoppedAt = stamp();
    st.soldAll = st.stoppedAt;
    // The account's numbers from before the sale would sit beside empty books: the screen asks for a fresh look instead.
    st.account = undefined;
    st.held = emptyBook();
    st.pending = undefined;
    st.halted = undefined;
    st.coreTrimmed = false;
    // A clean slate for whenever it's started again: its runs begin over, and its orders get names the broker
    // hasn't seen, so one that was cancelled just now can't be mistaken for one of the next run's.
    st.lastEvening = undefined;
    st.lastMorning = undefined;
    st.tag = randomBytes(2).toString("hex");
    await save(st);
    await setBackground(false);
    const words = `Every order was cancelled and everything is being sold${was.length ? ` (${was.join(", ")})` : ""}. Outside market hours the sales go through at the next open. The bot is off.`;
    await log("stop", words);
    await sendAlert(`Rainmaker paper bot: ${words}`);
  });
}

/** Back to the beginning: the books are cleared, and the lineup is whatever the Proof steps say now. */
export async function resetBot(): Promise<void> {
  await lockedOrBusy(async () => {
    const st = await load();
    if (st.on) throw new HttpError(409, "Stop the bot first.");
    if (alpacaReady() && !alpacaLiveKey()) {
      const positions = await getPositions().catch(() => undefined);
      if (positions === undefined) throw new HttpError(502, "Alpaca couldn't be reached to check the account is empty. Try again in a minute.");
      if (positions.length) throw new HttpError(409, `The paper account still holds ${positions.map((p) => p.symbol).join(", ")}. Sell everything first. Sales made outside market hours go through at the next open.`);
    }
    await save(fresh());
    await deleteRec(KIND, "pause").catch(() => undefined);
    const view = await labView();
    if (view.portfolio?.lineup) await putRec(KIND, "lineup", view.portfolio.lineup);
    await log("note", "Started fresh: the bot's books are empty, and it will trade what the Proof steps say now.");
  });
}

/** When the account and the books disagree: take the account's numbers as right. */
export async function adoptAccount(): Promise<void> {
  await lockedOrBusy(async () => {
    const st = await load();
    const positions = await getPositions();
    const diff = reconcile(st.held, positions);
    if (!diff.length) {
      st.halted = undefined;
      await save(st);
      return;
    }
    const lines: string[] = [];
    for (const m of diff) {
      const legs = [...(st.held.core?.symbol === m.symbol ? [st.held.core] : []), ...Object.values(st.held.sleeves).filter((l) => l.symbol === m.symbol)];
      if (!legs.length) throw new HttpError(409, `The account holds ${m.broker} ${m.symbol}, which isn't something the bot bought. Sell it in Alpaca's paper dashboard, then try again.`);
      if (legs.length > 1) throw new HttpError(409, `The Core and a short-term idea both hold ${m.symbol}, so the bot can't tell whose shares changed. Sell everything and start fresh.`);
      const leg = legs[0];
      if (leg.stop?.orderId) await cancelOrder(leg.stop.orderId).catch(() => undefined);
      if (m.broker <= 0) {
        if (leg.key === "core") st.held.core = null;
        else delete st.held.sleeves[leg.key];
      } else {
        leg.shares = m.broker;
        if (leg.stop) leg.stop = { ...leg.stop, orderId: undefined };
      }
      lines.push(`${m.symbol}: ${m.bot} shares on the books, now ${m.broker} to match the account.`);
    }
    st.halted = undefined;
    await save(st);
    await log("note", "The bot's books were changed to match the account.", lines);
  });
}

/** A look at the paper account: that the keys work, what it's worth and whether it can borrow. */
export async function refreshAccount(): Promise<void> {
  let account: Account;
  let positions: Position[];
  try {
    account = await getAccount();
    positions = await getPositions();
  } catch (err) {
    throw new HttpError(err instanceof AlpacaError && err.code === "no_keys" ? 409 : 502, brokerWords(err));
  }
  await noteAccount(account, positions.length);
}

/** Keeps the newest look at the account, for the screen. */
async function noteAccount(account: Account, positions: number): Promise<void> {
  const snap = { at: stamp(), equity: account.equity, cash: account.cash, buyingPower: account.buyingPower, multiplier: account.multiplier, positions };
  await patchRec<Partial<BotState>>(KIND, "bot", (cur) => ({ ...(cur ?? fresh()), account: snap }));
}

// ── What the screen shows ─────────────────────────────────────

export interface BotView {
  keys: { ready: boolean; live: boolean };
  on: boolean;
  startedAt?: string;
  stoppedAt?: string;
  /** Sell everything was pressed, and the bot hasn't been started since. */
  soldAll?: string;
  /** Why it can't be started, when it can't. */
  blocked?: string;
  lineup?: { core: string; sleeves: string[]; worstDrop: number; fp: string; changed: boolean };
  account?: BotState["account"];
  holds: { name: string; symbol: string; shares: number; entryDay: string; entryPrice: number; stop?: number; stopOn: boolean }[];
  pending?: { decidedOn: string; forDay: string; settled: boolean; orders: { words: string; status: string; note?: string }[] };
  lastEvening?: RunNote;
  lastMorning?: RunNote & { settled: boolean; did?: string[] };
  equity: { day: string; value: number }[];
  startEquity?: number;
  limits: {
    paused?: Pause;
    /** New short-term trades are blocked tonight. */
    blockedToday: boolean;
    /** The last day's change, as a fraction. */
    dayChange?: number;
    hwm: number;
    /** How far under its high the account is, and the line that turns borrowing off. */
    drawdown: number;
    worstDrop: number;
    borrowStopped: boolean;
    canBorrow?: boolean;
    /** The day's fall, in percent, that holds new short-term trades back for the night, and the one that pauses the bot. */
    dayBlockPct: number;
    dayPausePct: number;
  };
  halted?: BotState["halted"];
  checks?: BotChecks & { current: boolean };
  drill?: Drill & { current: boolean };
  /** fp: a fingerprint of the run times, whether background checks arrive, and whether alerts have somewhere to go. */
  /** nextEveningWords: finishes "Its next evening run is …". */
  schedule: { checks: CheckStatus; nextEvening: string; nextMorning: string; nextEveningWords: string; nyTime: string; nyDay: string; fp: string };
  telegram: TelegramStatus;
  log: LogLine[];
}

export async function botView(): Promise<BotView> {
  const [st, lineup, pause, checks, drill, bg, telegram, lines] = await Promise.all([
    load(),
    getLineup(),
    getRec<Pause>(KIND, "pause"),
    getRec<BotChecks>(KIND, "botchecks"),
    getRec<Drill>(KIND, "drill"),
    getRec<BgState>("bg", "main").catch(() => undefined),
    telegramStatus(),
    listRecs<LogLine>(LOG, { limit: 40, order: "desc" }).catch(() => [] as LogLine[]),
  ]);
  const now = nowMs();
  const ny = nyClock(now);
  const bl = lineup ? botLineup(lineup) : undefined;
  const legs = [...(st.held.core ? [st.held.core] : []), ...Object.values(st.held.sleeves)];
  const eq = st.equity;
  const lastEq = eq.length ? eq[eq.length - 1].value : undefined;
  const prevEq = eq.length > 1 ? eq[eq.length - 2].value : st.startEquity;
  const basis = lineup ? (await checksBasis(lineup)).basis : "";
  const safe = lineup ? (lineup.core.safe === CASH ? "cash" : lineup.core.safe) : "";
  const arriving = checkStatus(bg, Date.now());
  return {
    keys: { ready: alpacaReady(), live: alpacaLiveKey() },
    on: st.on,
    startedAt: st.startedAt,
    stoppedAt: st.stoppedAt,
    soldAll: st.soldAll,
    blocked: st.on ? undefined : await whyNotStart(st, lineup),
    lineup: lineup ? { core: coreWords(lineup.core.engine, safe, lineup.core.rule), sleeves: lineup.sleeves.map((s) => s.name), worstDrop: lineup.worstDrop, fp: lineup.fp, changed: Boolean(st.lineupFp && st.lineupFp !== lineup.fp) } : undefined,
    account: st.account,
    holds: legs.map((l) => ({ name: legName(bl, l.key, l.symbol), symbol: l.symbol, shares: l.shares, entryDay: l.entryDay, entryPrice: l.entryPrice, stop: l.stop?.price ?? (l.stopPct ? stopPrice(l.entryPrice, l.stopPct) : undefined), stopOn: Boolean(l.stop?.orderId) })),
    pending: st.pending ? { decidedOn: st.pending.decidedOn, forDay: st.pending.forDay, settled: Boolean(st.pending.settledAt), orders: st.pending.orders.map(({ words, status, note }) => ({ words, status, note })) } : undefined,
    lastEvening: st.lastEvening,
    lastMorning: st.lastMorning,
    equity: eq.slice(-260),
    startEquity: st.startEquity,
    limits: {
      paused: pause,
      blockedToday: st.blockDay === ny.day,
      dayChange: lastEq !== undefined && prevEq ? lastEq / prevEq - 1 : undefined,
      hwm: st.hwm,
      drawdown: st.hwm > 0 && lastEq !== undefined ? Math.max(0, 1 - lastEq / st.hwm) : 0,
      worstDrop: lineup?.worstDrop ?? 0,
      borrowStopped: st.borrowStopped,
      canBorrow: st.account ? st.account.multiplier >= 2 : undefined,
      dayBlockPct: DAY_BLOCK_PCT,
      dayPausePct: DAY_PAUSE_PCT,
    },
    halted: st.halted,
    checks: checks ? { ...checks, current: checks.basis === basis } : undefined,
    drill: drill ? { ...drill, current: Boolean(lineup) && drill.basis === fingerprint(["drill", lineup!.fp]) } : undefined,
    schedule: {
      checks: arriving,
      nextEvening: new Date(nextNyTime(now, EVENING_FROM_MIN)).toISOString(),
      nextMorning: new Date(nextNyTime(now, MORNING_FROM_MIN)).toISOString(),
      nextEveningWords: nextEveningWords(now, st.lastEvening?.day === ny.day && st.lastEvening.ok),
      nyTime: clockWords(ny.minutes),
      nyDay: ny.day,
      fp: fingerprint(["schedule", EVENING_FROM_MIN, MORNING_FROM_MIN, MISSED_FROM_MIN, arriving.state, telegram.token, telegram.chat]),
    },
    telegram,
    log: lines,
  };
}
