import "server-only";
import { randomBytes } from "node:crypto";
import { checkStatus, type BgState, type CheckStatus } from "@/lib/background/plan";
import { HttpError } from "@/lib/http";
import { deleteRec, getRec, listRecs, patchRec, pruneRecs, putRec } from "@/lib/records";
import { accountKind, accountName, accountProblem, accountReady, BrokerError, cancelOrder, closeEverything, getAccount, getCalendar, getOpenOrders, getOrderByClientId, getPositions, ORDER_DEAD, placeOrder, type Account, type AccountKind, type Closed, type Order, type Position } from "./broker";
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
import { practiceReset, practiceView, type PracticeView } from "./practice";
import { stockBars, type Feed } from "./prices";
import { coreWords } from "./signals";
import { sendAlert, telegramStatus, type TelegramStatus } from "./telegram";
import { addDays, BITCOIN, bookUpTo, CASH, lastIndexTo, validDay, type Bars, type PriceBook } from "./types";
import { dayWords, listWords, pct, price, signedPct, usd } from "./words";

// The paper bot: the lineup from the Proof steps, traded with pretend money,
// on Alpaca's paper account or on the practice account the app keeps itself
// (broker.ts picks, practice.ts keeps it). It works in two visits a day,
// both on New York time:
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
  /** The broker turned it away when it was sent. */
  refused?: boolean;
  /** Taken back on purpose (the bot was stopped or paused), so it isn't trouble. */
  taken?: boolean;
  /** The bot asked the broker to cancel it, and why. Once the broker says it's off, that's its note, however late. */
  cancelWhy?: string;
  /** The broker said yes to that cancel. Without its yes, the mark comes off at the first look that finds the order still open. */
  cancelSure?: boolean;
}

interface Pending {
  decidedOn: string;
  forDay: string;
  orders: PendingOrder[];
  settledAt?: string;
  /** Planned while the bot was paused: its buys keep to what a pause allows already. */
  paused?: boolean;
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
  /** Funds Sell everything couldn't sell, and what the broker said. Each is forgotten once the account no longer holds it. */
  unsold?: { symbol: string; why: string }[];
  /** Goes into every order's name; new with each fresh start. */
  tag: string;
  /** The account it was started on. Another one connected since, it does nothing until it's stopped and started again. */
  broker?: AccountKind;
  lineupFp?: string;
  held: BotBook;
  pending?: Pending;
  lastEvening?: RunNote;
  /** What an evening run found out about the day before it had to stop (a stop that went off, say). The run that finishes that night still tells it. */
  found?: { day: string; lines: string[] };
  /** Names of orders the bot cancelled itself. The broker won't take a name twice, so a later try sends under a new one. */
  retired?: string[];
  /**
   * did: what has happened this morning so far (fills, stops), across every look. toldDid: how many of those lines have
   * been sent. The summary goes once the open's orders are over, and the evening run tells what came after it.
   */
  lastMorning?: RunNote & { settled: boolean; did?: string[]; toldDid?: number };
  /** What the account was worth at each evening run's close, and its change since the market day before. */
  equity: { day: string; value: number; change?: number }[];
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
async function alert(text: string, lines: string[] = [], todo = ""): Promise<"failed" | undefined> {
  const day = nyClock(nowMs()).day;
  const code = fingerprint([text, lines]);
  let isNew = false;
  let logIt = false;
  await patchRec<{ day: string; sent: string[]; logged?: string[] }>(KIND, "alerts", (cur) => {
    const was = cur?.day === day ? cur : { day, sent: [], logged: [] };
    isNew = !was.sent.includes(code);
    logIt = isNew && !(was.logged ?? []).includes(code);
    return isNew ? { day, sent: [...was.sent, code].slice(-60), logged: logIt ? [...(was.logged ?? []), code].slice(-60) : was.logged } : undefined;
  }).catch(() => undefined);
  if (!isNew) return undefined;
  if (logIt) await log("alert", text.charAt(0).toUpperCase() + text.slice(1), lines);
  // A message Telegram didn't take is tried again the next time the same thing is said. The log has it once.
  if ((await sendAlert([`Rainmaker paper bot: ${text}${todo}`, ...lines].join("\n"))) === "failed") {
    await patchRec<{ day: string; sent: string[]; logged?: string[] }>(KIND, "alerts", (cur) => (cur?.day === day ? { ...cur, sent: cur.sent.filter((c) => c !== code) } : undefined)).catch(() => undefined);
    return "failed";
  }
  return undefined;
}

/**
 * What needs a look, told once a day a line under whichever heading finds it first: the morning check doesn't say again
 * what Pause or Start said that morning, nor the evening what the morning said. A line Telegram didn't take is said again.
 */
async function alertTrouble(text: string, lines: string[]): Promise<void> {
  const day = nyClock(nowMs()).day;
  const code = (line: string) => fingerprint(["trouble", line]);
  let fresh = lines;
  await patchRec<{ day: string; told: string[] }>(KIND, "told", (cur) => {
    const was = cur?.day === day ? cur.told : [];
    fresh = lines.filter((l) => !was.includes(code(l)));
    return fresh.length ? { day, told: [...was, ...fresh.map(code)].slice(-200) } : undefined;
  }).catch(() => undefined);
  if (!fresh.length) return;
  if ((await alert(text, fresh)) === "failed") {
    const gone = new Set(fresh.map(code));
    await patchRec<{ day: string; told: string[] }>(KIND, "told", (cur) => (cur?.day === day ? { day, told: cur.told.filter((c) => !gone.has(c)) } : undefined)).catch(() => undefined);
  }
}

// ── One run at a time ─────────────────────────────────────────

interface Lock {
  by: string;
  until: number;
}

/** Longer than any request may run (five minutes), so a run can't still be going when its lock runs out. */
const LOCK_MS = 6 * 60_000;

/** Runs `fn` when no other run is going. Undefined: one is. */
async function locked<T>(fn: () => Promise<T>): Promise<T | undefined> {
  const me = randomBytes(6).toString("hex");
  let mine = false;
  await patchRec<Lock>(KIND, "lock", (cur) => {
    mine = !cur || cur.until < Date.now();
    return mine ? { by: me, until: Date.now() + LOCK_MS } : undefined;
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

/** Runs `fn` as soon as no other run is going, waiting up to `ms` for one to finish. Undefined: one was still going. */
async function lockedSoon<T>(fn: () => Promise<T>, ms: number): Promise<{ value: T } | undefined> {
  const until = Date.now() + ms;
  for (;;) {
    const out = await locked(async () => ({ value: await fn() }));
    if (out || Date.now() + 1000 > until) return out;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

// ── The pieces a run is made of ───────────────────────────────

const botLineup = (l: Lineup): BotLineup => ({ core: l.core, sleeves: l.sleeves.map((s) => ({ key: s.key, symbol: s.symbol, rule: s.rule })), volHalf: l.volHalf, slotPct: l.slotPct });

function symbolsOf(l: BotLineup, held: BotBook): string[] {
  const all = new Set<string>([l.core.engine, ...l.sleeves.map((s) => s.symbol), ...Object.keys(expectedShares(held))]);
  if (l.core.safe !== CASH) all.add(l.core.safe);
  all.delete(BITCOIN);
  return [...all].sort();
}

const brokerWords = (err: unknown): string => (err instanceof BrokerError || err instanceof HttpError ? err.message : "Something went wrong on our side.");

/** After a run stops: the next check tries again by itself, unless it's the keys, which only the owner can change. */
const tryAgain = (err: unknown): string => (err instanceof BrokerError && ["no_keys", "live_key", "refused"].includes(err.code) ? "" : " The bot will try again at its next check.");

/** "Alpaca" or "The practice account", to start a sentence. */
const Who = (): string => accountName().charAt(0).toUpperCase() + accountName().slice(1);

/** The bot was started on one account and another is connected now: it does nothing until it's stopped and started again. */
function switched(st: BotState): string | undefined {
  if (!st.on || !st.broker || st.broker === accountKind()) return undefined;
  return st.broker === "alpaca"
    ? "The bot was started on Alpaca's paper account, and its keys are no longer saved, so it's doing nothing. Put them back in Setup, or stop the bot and start it again on the practice account."
    : "The bot was started on the practice account, and Alpaca's paper account has been connected since, so it's doing nothing. Take Alpaca's keys out of Setup, or stop the bot and start it again on Alpaca's account.";
}

async function needLineup(): Promise<Lineup> {
  const lineup = await getLineup();
  if (!lineup) throw new HttpError(409, "There's no lineup yet. Run the Proof steps through to the portfolio first.");
  return lineup;
}

interface MarketDay {
  open: boolean;
  next?: string;
  /** The market day before. */
  prev?: string;
  openMin: number;
  closeMin: number;
}

async function marketDay(day: string): Promise<MarketDay> {
  const cal = await getCalendar(addDays(day, -10), addDays(day, 10));
  const today = cal.find((d) => d.date === day);
  const mins = (hhmm: string, fallback: number) => {
    const [h, m] = hhmm.split(":").map(Number);
    return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : fallback;
  };
  return { open: Boolean(today), next: cal.find((d) => d.date > day)?.date, prev: [...cal].reverse().find((d) => d.date < day)?.date, openMin: today ? mins(today.open, 570) : 570, closeMin: today ? mins(today.close, 960) : 960 };
}

/** Where the market stands, for bringing the books up to date outside a run: nothing is sent, and after today's close what didn't fill is over. */
async function settleNow(): Promise<{ day: string; open: boolean; closed: boolean }> {
  const ny = nyClock(nowMs());
  const cal = await marketDay(ny.day);
  return { day: ny.day, open: false, closed: !cal.open || ny.minutes >= cal.closeMin };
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

/** The bot's newest fills, newest first: for the copilot's read of the lab. */
export async function recentFills(limit = 30): Promise<FillRec[]> {
  return listRecs<FillRec>(FILL, { limit, order: "desc" }).catch(() => [] as FillRec[]);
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
  /** What the open left undone that's left for the morning check to try again, a line each. */
  later: string[];
  /** Something is still waiting to fill. */
  unsettled: boolean;
  /** A short-term holding has no stop order, and couldn't be given one. */
  noStop: boolean;
}

interface SettleOpts {
  /** Only what has already happened goes on the books: nothing is sent, not even a missing stop order. */
  booksOnly?: boolean;
  /** The bot is paused: a buy a pause holds back isn't sent. */
  paused?: boolean;
  /** The bot is being turned off: no morning check comes to try again what the open left undone, so it's told now. */
  off?: boolean;
}

/** A name the bot cancelled itself: the broker won't take it again. */
function retire(st: BotState, clientId: string) {
  st.retired = [...(st.retired ?? []).filter((x) => x !== clientId), clientId].slice(-100);
}

/**
 * The order's name, or the next one after it that the bot hasn't cancelled: the same answer each time it's asked, so a
 * try that stops partway finds its orders again by name.
 */
function freshName(st: BotState, clientId: string): string {
  const retired = new Set(st.retired ?? []);
  let name = clientId;
  for (let k = 2; retired.has(name); k++) name = `${clientId}-${k}`;
  return name;
}

/** What a step outside the runs booked (a stop that went off, say), kept for that evening's summary. */
function keepFound(st: BotState, lines: string[]) {
  if (!lines.length) return;
  const day = nyClock(nowMs()).day;
  st.found = { day, lines: [...(st.found?.day === day ? st.found.lines : []), ...lines] };
}

/**
 * One order brought up to date with the broker: the part of a fill that isn't on the books yet, and whether
 * it's over. Hands back the broker's order, or undefined when the broker has never heard of its name.
 */
async function syncOrder(st: BotState, p: Pending, o: PendingOrder, lineup: BotLineup | undefined, lines: string[]): Promise<Order | undefined> {
  const b = await getOrderByClientId(o.clientId);
  if (!b) return undefined;
  o.orderId = b.id;
  // Still marked as waiting, yet at the broker: a look sent it and stopped before that was written down.
  if (o.status === "waiting") {
    o.status = "queued";
    o.qty = b.qty;
  }
  const got = b.filledQty - o.filledQty;
  if (got > 0 && b.filledPrice) {
    // The price of the part that's new.
    const px = o.filledQty > 0 && o.filledPrice ? (b.filledPrice * b.filledQty - o.filledPrice * o.filledQty) / got : b.filledPrice;
    const at = b.filledAt ?? stamp();
    st.held = applyFill(st.held, o, got, px, nyDay(at));
    await recordFill({ at, day: nyDay(at), leg: o.leg, symbol: o.symbol, side: o.side, qty: got, price: px, reason: o.reason, how: o.retried ? "retry" : o.when, ref: o.ref, decidedOn: p.decidedOn, forDay: p.forDay, clientId: o.clientId });
    o.filledQty = b.filledQty;
    o.filledPrice = b.filledPrice;
    o.filledAt = at;
    lines.push(`${o.side === "buy" ? "Bought" : "Sold"} ${got} ${o.symbol} at ${price(px)} (${legName(lineup, o.leg, o.symbol)})`);
  }
  if (b.status === "filled") o.status = "filled";
  else if (ORDER_DEAD.has(b.status)) {
    o.status = "dead";
    if (o.cancelWhy) {
      // Cancelled on purpose. The broker may say so only at a later look, and it's still not trouble.
      o.note = b.filledQty > 0 ? `Only ${b.filledQty} of ${o.qty} shares filled before it was cancelled.` : o.cancelWhy;
      o.taken = true;
      retire(st, o.clientId);
    } else o.note = b.filledQty > 0 ? `Only ${b.filledQty} of ${o.qty} shares filled.` : b.status === "rejected" ? "The broker turned it away." : o.second ? "The second try didn't fill either." : "It didn't fill at the open.";
  }
  // The bot asked for a cancel the broker never said yes to, and the broker still has the order open: it didn't take.
  else if (o.cancelWhy && !o.cancelSure && b.status !== "pending_cancel") o.cancelWhy = undefined;
  return b;
}

/**
 * Brings the books up to date with the broker: fills of the orders that
 * were queued, the buys that were waiting for the sells, stops that went
 * off, and stops that are missing. Safe to run any number of times: an
 * order is looked up by its name before it's sent, so one that a look sent
 * and stopped before writing down is never sent twice.
 */
async function settle(st: BotState, lineup: BotLineup | undefined, now: { day: string; open: boolean; closed: boolean }, opts: SettleOpts = {}): Promise<Settled> {
  const out: Settled = { lines: [], trouble: [], later: [], unsettled: false, noStop: false };
  const p = st.pending;
  // What the account itself holds of each fund. Asked for only when a sale or a stop order is about to be sent:
  // the bot never orders the sale of shares the account hasn't got, which a paper account that can borrow would take as selling short.
  // What each order sends is taken off the count, so two orders can't both count the same shares.
  const inAccount = async () => new Map((await getPositions()).map((x) => [x.symbol, x.qty]));
  const shareWords = (n: number) => `${n} ${n === 1 ? "share" : "shares"}`;
  // Orders go in only while the market is open, and never when only the books are being brought up to date.
  const send = now.open && !opts.booksOnly;
  // On the day they were for, until the close, what the open left undone is the morning check's to try again: a sale, or the
  // rest of a buy that part filled. A look that can't send (Pause, Start) leaves it to that check. It doesn't close the
  // day's orders over it, call it trouble yet, or put a stop order back under shares that are still to be sold.
  const tryLater = (o: PendingOrder): boolean =>
    !send && !opts.off && !now.closed && now.day === p?.forDay && o.status === "dead" && !o.retried && !o.taken && o.qty - o.filledQty >= 1 && (o.side === "sell" || o.filledQty >= 1);

  if (p && !p.settledAt) {
    const sync = (o: PendingOrder) => syncOrder(st, p, o, lineup, out.lines);
    for (const o of p.orders) if (o.status === "queued") await sync(o);

    // Once its open has come, an order the broker has never heard of was never sent: the evening run stopped before it got that far.
    if (now.day >= p.forDay) {
      for (const o of p.orders) {
        if (o.status !== "queued" || o.orderId) continue;
        o.status = "dead";
        o.note = "It was never sent: the evening run stopped before it got that far.";
      }
    }

    // While the market is open on the day they were for, what the open left undone is tried once more: the rest of a sale,
    // so nothing is left half-switched, and the rest of a buy, which goes in the way a buy that was waiting does.
    if (send && now.day === p.forDay) {
      let there: Map<string, number> | undefined;
      for (const o of [...p.orders]) {
        if (o.status !== "dead" || o.retried || o.taken || o.qty - o.filledQty < 1) continue;
        const rest = o.qty - o.filledQty;
        if (o.side === "buy") {
          if (o.filledQty < 1) continue;
          o.retried = true;
          p.orders.push({ ...o, clientId: `${o.clientId}-r`, qty: rest, when: "after", status: "waiting", filledQty: 0, filledPrice: undefined, filledAt: undefined, orderId: undefined, refused: undefined, words: `${o.words} (the ${rest} that weren't bought at the open)`, note: "A second try, for what the first left unbought.", retried: true, second: true });
          continue;
        }
        o.retried = true;
        // Never sent at all (last night's run stopped partway), turned away when it was sent, or sent and not filled at the open, in whole or in part.
        const how = o.refused ? "refused" : !o.orderId ? "unsent" : o.filledQty > 0 ? "part" : "open";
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
          refused: undefined,
          words: how === "part" ? `${o.words} (the ${rest} that didn't sell at the open)` : o.words,
          note: { unsent: "Sent this morning: last night's run stopped before it got that far.", refused: "Sent again this morning: the broker turned it away last night.", part: "A second try, for what the first left unsold.", open: "A second try: the first didn't go through at the open." }[how],
          retried: true,
          second: true,
        };
        // Sent by a look that stopped before writing it down: it's at the broker already.
        if (await sync(again)) {
          p.orders.push(again);
          continue;
        }
        const missed = { unsent: "didn't go out last night", refused: "was turned away last night", part: "didn't go through at the open", open: "didn't go through at the open" }[how];
        const resend = how === "unsent" ? "this morning" : "again";
        // Shares sold by hand in the meantime aren't sold twice. Tonight's run compares the books with the account.
        there ??= await inAccount();
        const got = there.get(o.symbol) ?? 0;
        if (got < rest) {
          out.trouble.push(`${name}: its sale ${missed}, and it wasn't sent ${resend}: the account holds ${shareWords(got)} of ${o.symbol}, not the ${rest} that were to be sold.`);
          continue;
        }
        try {
          const b = await placeOrder({ symbol: again.symbol, qty: again.qty, side: "sell", tif: "day", clientId: again.clientId });
          again.orderId = b.id;
          p.orders.push(again);
          there.set(o.symbol, got - rest);
          out.lines.push({ unsent: `${name}: its sale wasn't sent last night, so it was sent this morning.`, refused: `${name}: the broker turned its sale away last night, so it was sent again this morning.`, part: `${name}: only ${o.filledQty} of its ${o.qty} shares sold at the open, so the rest was sent again.`, open: `${name}: its sale didn't go through at the open, so it was sent again.` }[how]);
        } catch (err) {
          // The broker not answering isn't the second try: the next look sends it.
          if (err instanceof BrokerError && ["down", "busy"].includes(err.code)) throw err;
          out.trouble.push(`${name}: its sale ${missed}, and sending it ${resend} failed. ${brokerWords(err)}`);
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
    if (waiting.length && send && now.day === p.forDay && sellsOver) {
      let room: number | undefined;
      let prices: Map<string, number> | undefined;
      const hadSells = p.orders.some((x) => x.side === "sell");
      for (const o of waiting) {
        // Sent by a look that stopped before writing it down: it's at the broker already.
        if (await sync(o)) continue;
        // Planned before the bot was paused: the pause holds it back.
        if (opts.paused && !p.paused && heldBack(o)) {
          o.status = "dead";
          o.note = "The bot was paused, so it wasn't sent.";
          o.taken = true;
          continue;
        }
        // The other half of a switch: if the old side wasn't sold, buying the new one would hold both at once.
        if (!soldAll(o.leg)) {
          o.status = "dead";
          o.note = "It wasn't sent: the sale it was waiting for didn't go through.";
          continue;
        }
        room ??= (await getAccount()).buyingPower;
        prices ??= new Map((await getPositions()).map((x) => [x.symbol, x.price]));
        // What it costs now, not what it cost at last night's close.
        const px = Math.max(o.ref, prices.get(o.symbol) ?? 0) * (1 + BUY_CUSHION_PCT / 100);
        const qty = Math.min(o.qty, wholeShares(room / px));
        if (qty < 1) {
          o.status = "dead";
          o.note = o.second ? "The account couldn't pay for the rest." : hadSells ? "The account couldn't pay for it once the sells had filled." : "The account couldn't pay for it.";
          continue;
        }
        if (qty < o.qty) o.note = `Cut from ${o.qty} to ${qty} shares: that's what the account could pay for.`;
        try {
          const b = await placeOrder({ symbol: o.symbol, qty, side: "buy", tif: "day", clientId: o.clientId });
          o.qty = qty;
          o.orderId = b.id;
          o.status = "queued";
          room -= qty * px;
          const first = o.second ? p.orders.find((x) => `${x.clientId}-r` === o.clientId) : undefined;
          if (first) out.lines.push(`${legName(lineup, o.leg, o.symbol)}: only ${first.filledQty} of its ${first.qty} shares were bought at the open, so the rest was sent again.`);
        } catch (err) {
          if (err instanceof BrokerError && ["down", "busy"].includes(err.code)) throw err;
          o.status = "dead";
          o.note = brokerWords(err);
        }
      }
      for (const o of p.orders) if (o.status === "queued") await sync(o);
    } else if (waiting.length && (now.day > p.forDay || (now.day === p.forDay && now.closed))) {
      // A morning check that looked while the market was open that day means it was the sale before it that never finished.
      const looked = st.lastMorning?.day === p.forDay;
      for (const o of waiting) {
        if (await sync(o)) continue;
        o.status = "dead";
        o.note = looked ? "It wasn't sent: the sale before it didn't finish while the market was open." : "It was never sent: the morning check didn't run while the market was open.";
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
    // An order that was tried a second time is told by its second try, and one taken back on purpose isn't trouble.
    for (const o of p.orders) if (o.status === "dead" && o.note && !o.taken && (!o.retried || o.second) && !tryLater(o)) out.trouble.push(`${o.words}. ${o.note}`);
    out.later = p.orders.filter(tryLater).map((o) => `${o.words}. ${o.note ?? "It didn't go through at the open."}`);
    if (p.orders.every((o) => o.status === "filled" || o.status === "dead") && !p.orders.some(tryLater)) p.settledAt = stamp();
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
    if (opts.booksOnly) continue;
    const held = leg;
    if (busy(p, held) || (p && !p.settledAt && p.orders.some((o) => tryLater(o) && o.symbol === held.symbol && (o.side === "buy" || o.leg === held.key)))) {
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
      if (ORDER_DEAD.has(b.status)) throw new BrokerError("invalid", "The broker turned the stop order away.");
      leg.stop = { price: at, clientId, n, orderId: b.id };
      stopFor.set(leg.symbol, got - leg.shares);
      out.lines.push(`${legName(lineup, key, leg.symbol)}: stop placed at ${price(at)}, ${stopPct}% under the ${price(leg.entryPrice)} it was bought at.`);
    } catch (err) {
      if (err instanceof BrokerError && ["down", "busy"].includes(err.code)) throw err;
      leg.stop = { price: at, clientId, n };
      // The price is already under the stop: sell now, which is what the stop would have done.
      const now2 = (await getPositions().catch(() => [])).find((x) => x.symbol === leg.symbol)?.price;
      if (now2 !== undefined && now2 > 0 && now2 <= at) {
        try {
          const m = await placeOrder({ symbol: leg.symbol, qty: leg.shares, side: "sell", tif: "day", clientId: `${clientId}-m` });
          leg.stop = { price: at, clientId: `${clientId}-m`, n, orderId: m.id };
          stopFor.set(leg.symbol, got - leg.shares);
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

/** The price was already under its stop when the stop order was sent, so the holding is being sold instead. */
const sellingNow = (l: BotLeg): boolean => Boolean(l.stop?.orderId && l.stop.clientId.endsWith("-m"));

/** The stop orders under the short-term trades, and any trade without one right now. */
const stopsLine = (st: BotState): string[] => {
  const all = Object.values(st.held.sleeves).filter((l) => l.stopPct && !isStray(l.key));
  const legs = all.filter((l) => !sellingNow(l));
  if (!legs.length) return all.length ? [] : ["No stops needed: no short-term ideas are held."];
  const on = legs.filter((l) => l.stop?.orderId).map((l) => `${l.symbol} at ${price(l.stop!.price)}`);
  const off = legs.filter((l) => !l.stop?.orderId).map((l) => l.symbol);
  return [...(on.length ? [`Stops in place: ${on.join(", ")}.`] : []), ...(off.length ? [`No stop order under ${listWords(off)} right now.`] : [])];
};

// ── Taking queued orders back: Stop and Pause ─────────────────

/** Not over yet: at the broker, or waiting to go in just after the open. */
const live = (o: PendingOrder) => o.status === "queued" || o.status === "waiting";

/** The buys a pause holds back: new short-term trades, and the Core's top-ups, which can add borrowing. */
const heldBack = (o: PendingOrder) => o.side === "buy" && (o.reason === "entry" || o.reason === "topup");

/** Buys planned before a pause that it holds back, still to go through. */
const holdsBack = (p: Pending | undefined): boolean => Boolean(p && !p.settledAt && !p.paused && p.orders.some((o) => heldBack(o) && live(o)));

interface Takeback {
  /** Fills found on the way, a line each. */
  lines: string[];
  cancelled: PendingOrder[];
  /** Filled, in whole or in part, before the cancel reached the broker. */
  went: PendingOrder[];
  /** The broker hasn't confirmed the cancel yet. */
  left: PendingOrder[];
}

/**
 * Takes back the picked orders that are still to go through: queued at the broker for the next open, or waiting to go
 * in just after it. Whatever filled first is booked. Throws when the broker can't be reached. A settle comes after it:
 * that's what closes the day's orders and says what went wrong with them.
 */
async function takeBack(st: BotState, lineup: BotLineup | undefined, pick: (o: PendingOrder) => boolean, why: { sent: string; unsent: string }): Promise<Takeback> {
  const out: Takeback = { lines: [], cancelled: [], went: [], left: [] };
  const p = st.pending;
  if (!p || p.settledAt) return out;
  for (const o of p.orders) {
    if (!pick(o) || !live(o)) continue;
    // Looked up by its name first: a buy that was waiting may have gone in at a look that stopped before writing it down.
    if (!(await syncOrder(st, p, o, lineup, out.lines))) {
      o.status = "dead";
      o.note = why.unsent;
      o.taken = true;
      out.cancelled.push(o);
      continue;
    }
    if (o.status === "filled" || (o.status === "dead" && o.filledQty > 0)) out.went.push(o);
    // Its cancel was asked for before, and the broker has confirmed it only now.
    else if (o.status === "dead" && o.cancelWhy) out.cancelled.push(o);
    if (o.status !== "queued" || !o.orderId) continue;
    // Marked before it's asked: an answer lost on the way may have cancelled it all the same. Only the broker's yes makes the
    // mark sure. A refusal (the broker takes no cancels in the last two minutes before the open) or an ask that got no answer
    // leaves an order the broker still has open, and the look after it takes the mark off: the order goes ahead.
    o.cancelWhy = why.sent;
    if ((await cancelOrder(o.orderId)) === "cancelled") o.cancelSure = true;
    await syncOrder(st, p, o, lineup, out.lines);
    if (o.status === "queued") out.left.push(o);
    else if (o.filledQty > 0) out.went.push(o);
    else out.cancelled.push(o);
  }
  return out;
}

/** What was taken back, in a sentence or two. `what`: "order" or "buy". */
function takenWords(t: Takeback, forDay: string, what: string): string {
  const queued = `queued for the open on ${dayWords(forDay)}`;
  const the = (k: number) => (k === 1 ? `The ${what}` : `The ${k} ${what}s`);
  const c = t.cancelled.length;
  const w = t.went.length;
  const l = t.left.length;
  const partly = t.went.some((o) => o.status !== "filled") ? ", in whole or in part" : "";
  const out: string[] = [];
  if (c) out.push(`${the(c)} ${queued} ${c === 1 ? "was" : "were"} cancelled.`);
  if (w) out.push(c ? `${w === 1 ? "One other" : `${w} others`} had already gone through${partly}.` : `${the(w)} ${queued} had already gone through${partly}.`);
  if (l) {
    const lead = c || w ? (l === 1 ? `One ${what}` : `${l} ${what}s`) : `${the(l)} ${queued}`;
    out.push(`${lead} ${l === 1 ? "hasn't" : "haven't"} been confirmed as cancelled yet: if ${l === 1 ? "it goes" : "they go"} through, the bot books ${l === 1 ? "it" : "them"}.`);
  }
  return out.join(" ");
}

/**
 * Takes back the queued buys a pause holds back, and puts back a stop order that came off for the night for one of them.
 * Runs under the lock. Undefined: nothing queued is held back.
 */
async function holdBack(): Promise<{ said: string; lines: string[]; trouble: string[] } | undefined> {
  const st = await load();
  const p = st.pending;
  if (!p || !holdsBack(p)) return undefined;
  const lineup = await getLineup();
  const bl = lineup ? botLineup(lineup) : undefined;
  try {
    const now = await settleNow();
    const t = await takeBack(st, bl, heldBack, { sent: "Cancelled: the bot was paused.", unsent: "The bot was paused, so it wasn't sent." });
    // With the bot off no morning check comes: what the open left undone is told now, and its stop order goes back, as Stop does.
    const back = await settle(st, bl, now, { off: !st.on });
    const taken = takenWords(t, p.forDay, "buy");
    const rest = taken && p.orders.some(live) ? " The other orders queued for that open still go ahead." : "";
    return { said: `${taken}${rest}`, lines: [...orderLines(t.cancelled), ...t.lines, ...back.lines], trouble: back.trouble };
  } finally {
    // What was cancelled or booked before anything went wrong is kept.
    await save(st);
  }
}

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
  // The day's change is against the market day before: that evening's figure when the bot ran then, or else the broker's
  // own for that day's close. Never an older evening's, which would count several days' moves as one.
  const eng = book[lineup.core.engine];
  const i = eng ? lastIndexTo(eng, addDays(day, -1)) : -1;
  const prevDay = eng && i >= 0 ? eng.d[i] : undefined;
  const prior = prevDay ? st.equity.find((e) => e.day === prevDay) : undefined;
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
  const moved = switched(st);
  if (moved) {
    if (manual) throw new HttpError(409, moved);
    return { ok: false, why: moved, lines: [] };
  }
  if (ny.minutes < EVENING_FROM_MIN) {
    const words = `The evening run works between ${clockWords(EVENING_FROM_MIN)} and midnight, New York time: from ${clockWords(EVENING_FROM_MIN)} the broker takes orders for the next open. To see what it would do right now, use the dry run.`;
    if (manual) throw new HttpError(409, words);
    return { ok: false, why: words, lines: [] };
  }
  if (st.lastEvening?.day === ny.day && st.lastEvening.ok) return { ok: true, why: "Tonight's run is already done.", lines: st.lastEvening.lines ?? [], day: ny.day, forDay: st.pending?.forDay, orders: st.pending?.decidedOn === ny.day ? st.pending.orders.map(({ words, status, note }) => ({ words, status, note })) : [] };

  // What this run has found out about the day so far. A run that then has to stop still says it.
  let found: string[] = [];
  const stop = async (why: string, lines: string[] = [], todo = ""): Promise<RunReport> => {
    const all = [...lines, ...found];
    st.lastEvening = { day: ny.day, at: stamp(), ok: false, why, lines: all };
    await save(st);
    await alert(`tonight's run stopped. ${why}`, all, todo);
    return { ok: false, why, lines: all, day: ny.day };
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
  const bl = botLineup(lineup);
  const account = await getAccount();
  if (account.blocked) return stop("Alpaca has blocked trading on this paper account. Check the account in Alpaca's dashboard.");

  // 1. The books against the account.
  const done = await settle(st, bl, { day: ny.day, open: false, closed: true });
  // What today did to the books is kept until a run finishes tonight: an earlier try that had to stop has already saved the
  // books it changed. What this morning's looks did and haven't told (a summary that never went because its orders didn't all
  // finish, or a stop order placed after it went) is told tonight. A morning saved before that was counted had told all of it
  // once it settled.
  const morning = st.lastMorning?.day === ny.day ? st.lastMorning : undefined;
  const did = morning?.did ?? [];
  const untold = morning ? did.slice(morning.toldDid ?? (morning.settled ? did.length : 0)) : [];
  if (morning) st.lastMorning = { ...morning, toldDid: did.length };
  const today = [...(st.found?.day === ny.day ? st.found.lines : []), ...untold, ...done.lines];
  st.found = today.length ? { day: ny.day, lines: today } : undefined;
  found = [...today, ...done.trouble];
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
  const symbols = symbolsOf(bl, st.held);
  const { book, feed } = await freshPrices(symbols, settings.dataFrom);
  const late = symbols.filter((s) => closeOn(book[s], ny.day) === undefined);
  if (late.length) return stop(`Today's prices for ${late.join(", ")} haven't arrived yet. The bot will try again at its next check.`);
  await saveLive(book, feed);

  // 3. The limits, then tomorrow's orders. An earlier try tonight may have queued buys already, and the broker holds buying
  //    power back for them until the open: it's counted back in, so this try plans what that one did.
  const paused = await getRec<Pause>(KIND, "pause");
  const earlier = st.pending?.decidedOn === ny.day ? st.pending.orders : [];
  let heldFor = 0;
  for (const o of earlier) {
    if (o.side !== "buy") continue;
    const b = await getOrderByClientId(o.clientId);
    if (b && b.status !== "filled" && !ORDER_DEAD.has(b.status)) heldFor += (b.qty - b.filledQty) * o.ref;
  }
  const t = tonight(st, lineup, heldFor ? { ...account, buyingPower: account.buyingPower + heldFor } : account, positions, book, ny.day, cal.next, paused);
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
  // A name the bot cancelled itself (Stop or Pause took it back) gets the next free one: the broker won't take a name twice.
  const orders: PendingOrder[] = t.plan.orders.map((o) => ({ ...o, clientId: freshName(st, o.clientId), status: o.when === "after" ? "waiting" : "queued", filledQty: 0 }));
  // Planned under a pause (the owner's, or the daily limit's): its buys keep to what a pause allows already.
  const underPause = Boolean(paused) || t.limit === "pause";
  st.pending = { decidedOn: ny.day, forDay: cal.next, orders, ...(underPause ? { paused: true } : {}), ...(orders.length ? {} : { settledAt: stamp() }) };
  st.coreTrimmed = t.plan.coreTrimmed;
  st.equity = [...st.equity.filter((e) => e.day !== ny.day), { day: ny.day, value: Math.round(t.equity * 100) / 100, change: t.change }].slice(-400);
  st.account = { at: stamp(), equity: account.equity, cash: account.cash, buyingPower: account.buyingPower, multiplier: account.multiplier, positions: positions.length };
  await save(st);

  // Paused while they were being worked out: the buys a pause holds back aren't sent.
  if (!underPause && (await getRec<Pause>(KIND, "pause"))) {
    for (const o of orders) {
      if (!heldBack(o)) continue;
      o.status = "dead";
      o.note = "The bot was paused, so it wasn't sent.";
      o.taken = true;
    }
  }

  // An earlier try tonight may have sent an order that this one won't (the bot was paused in between, say): it comes off.
  const wanted = new Set(orders.filter(live).map((o) => o.clientId));
  for (const o of earlier) {
    if (wanted.has(o.clientId)) continue;
    const b = await getOrderByClientId(o.clientId);
    if (!b || b.status === "filled" || ORDER_DEAD.has(b.status)) continue;
    await cancelOrder(b.id);
    // Once the broker says it's off with nothing filled, a later try that wants it again sends it under a new name.
    const c = await getOrderByClientId(o.clientId);
    if (c && ORDER_DEAD.has(c.status) && c.filledQty === 0) {
      retire(st, o.clientId);
      // Saved at once: a try that stops later on would forget it, and the next try would find the cancelled order under
      // its old name and take it for one the broker turned away.
      await save(st);
    }
  }

  // Stops come off first where they'd be in the way: under a holding that's being sold, and under one whose fund is also
  // being bought, which the broker would refuse as a wash trade. Then the orders.
  const notes: string[] = [];
  for (const key of t.plan.cancelStops) {
    const leg = st.held.sleeves[key];
    if (!leg?.stop?.orderId) continue;
    const selling = orders.some((o) => live(o) && o.side === "sell" && o.leg === key);
    if (!selling && !orders.some((o) => live(o) && o.side === "buy" && o.symbol === leg.symbol)) continue;
    // "over" is also what a stop that has just sold answers: nothing more is sent on books that may be out of date.
    if ((await cancelOrder(leg.stop.orderId)) === "over") return stop(`The stop order on ${leg.symbol} changed at the broker while tonight's orders were being worked out, so none were placed. The bot will look again at its next check.`);
    leg.stop = { ...leg.stop, orderId: undefined };
    if (!selling) notes.push(`${legName(bl, key, leg.symbol)}: its stop order is off for the night, since ${leg.symbol} is also being bought at the next open. It goes back on after that buy.`);
  }
  for (const p of orders) {
    if (p.when !== "open" || p.status !== "queued") continue;
    try {
      const b = await placeOrder({ symbol: p.symbol, qty: p.qty, side: p.side, tif: "opg", clientId: p.clientId });
      p.orderId = b.id;
      if (ORDER_DEAD.has(b.status)) {
        p.status = "dead";
        p.note = "The broker turned it away.";
        p.refused = true;
      }
    } catch (err) {
      // The broker being unreachable ends the run; it will be tried again, and orders already in are found by name.
      if (!(err instanceof BrokerError) || !["invalid", "not_allowed"].includes(err.code)) throw err;
      if (p.side === "buy" && /buying power|wash trade/i.test(err.message)) {
        p.status = "waiting";
        p.when = "after";
        p.note = "The broker wouldn't queue it tonight, so it goes in just after the open.";
      } else {
        p.status = "dead";
        p.note = err.message;
        p.refused = true;
      }
    }
  }

  // The account's figure, what today did to the books (a stop that went off), then tonight's decisions.
  const lines = [...t.lines.slice(0, 1), ...today, ...t.lines.slice(1), ...notes, ...(orders.length ? [`Orders for the open on ${dayWords(cal.next)}:`, ...orderLines(orders)] : [])];
  st.lastEvening = { day: ny.day, at: stamp(), ok: true, lines };
  st.found = undefined;
  await save(st);
  await log("evening", `Evening run for ${dayWords(ny.day)}: ${orders.length ? `${orders.length} order${orders.length === 1 ? "" : "s"} for the next open` : "nothing to order"}.`, lines);
  await sendAlert([`Rainmaker paper bot: evening run, ${dayWords(ny.day)}`, ...lines].join("\n"));
  const dead = orders.filter((o) => o.status === "dead" && !o.taken);
  if (dead.length) await alert("some of tonight's orders weren't accepted.", orderLines(dead));
  if (done.trouble.length) await alertTrouble("something from today needs a look.", done.trouble);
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
      if (manual) throw err instanceof BrokerError ? new HttpError(502, why) : err;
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
  const moved = switched(st);
  if (moved) {
    if (manual) throw new HttpError(409, moved);
    return { ok: false, why: moved, lines: [] };
  }
  const cal = await marketDay(ny.day);
  const isOpen = cal.open && ny.minutes >= cal.openMin + 5 && ny.minutes < cal.closeMin;
  if (!isOpen) {
    const words = cal.open ? `The morning check works while the market is open, from ${clockWords(MORNING_FROM_MIN)} New York time.` : "The market's closed today.";
    if (manual) throw new HttpError(409, words);
    return { ok: false, why: words, lines: [] };
  }
  const lineup = await getLineup();
  // How much of this morning has been told. A morning saved before that was counted had told all of it once it settled.
  const prior = st.lastMorning?.day === ny.day ? st.lastMorning : undefined;
  const toldDid = prior ? (prior.toldDid ?? (prior.settled ? (prior.did ?? []).length : undefined)) : undefined;
  const due = st.pending?.forDay === ny.day ? st.pending.orders.filter((o) => !o.taken).length : 0;
  const missed = st.pending?.forDay !== ny.day;
  // Started since the last close: there hasn't been an evening to decide anything yet.
  const first = !st.pending && !st.lastEvening;
  // The evening before did run, and stopped before it got to its orders.
  const le = st.lastEvening;
  const stopped = Boolean(le && cal.prev && le.day === cal.prev && !le.ok);
  const paused = Boolean(await getRec<Pause>(KIND, "pause"));
  const done = await settle(st, lineup ? botLineup(lineup) : undefined, { day: ny.day, open: true, closed: false }, { paused });
  // The screen's look at the account moves on with this morning's fills. It's for the screen only, so a look that fails isn't the check's trouble.
  try {
    const [account, positions] = await Promise.all([getAccount(), getPositions()]);
    st.account = { at: stamp(), equity: account.equity, cash: account.cash, buyingPower: account.buyingPower, multiplier: account.multiplier, positions: positions.length };
  } catch {
    // What the last look saw stays on screen, with its time.
  }
  const opening = first
    ? ["The bot's first evening run is tonight, so nothing was queued for this morning's open."]
    : missed
      ? [stopped ? "The last evening run stopped before it got to its orders, so nothing was queued for this morning's open." : "Last night's run didn't happen, so nothing was queued for this morning's open."]
      : due
        ? []
        : ["No orders were due at this morning's open."];
  // An order can take more than one look to fill: what the earlier looks this morning saw is kept.
  const did = [...(prior?.did ?? []), ...done.lines];
  const lines = [...opening, ...did, ...stopsLine(st)];
  // The summary goes out once, when this morning's orders are all over and no holding is being sold under its stop, even
  // with a stop order still missing (that has its own alert). What a later look does is told by the evening run.
  const over = (!st.pending || st.pending.forDay !== ny.day || Boolean(st.pending.settledAt)) && !Object.values(st.held.sleeves).some(sellingNow);
  const tell = over && toldDid === undefined;
  st.lastMorning = { day: ny.day, at: stamp(), ok: true, settled: !done.unsettled, lines, did, ...(tell ? { toldDid: did.length } : toldDid === undefined ? {} : { toldDid }) };
  await save(st);
  if (tell) {
    await log("morning", `Morning check for ${dayWords(ny.day)}: ${did.length ? "the open's orders are in" : "nothing to do"}.`, lines);
    await sendAlert([`Rainmaker paper bot: morning check, ${dayWords(ny.day)}`, ...lines].join("\n"));
  }
  if (done.trouble.length) await alertTrouble("something from this morning needs a look.", done.trouble);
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
      if (manual) throw err instanceof BrokerError ? new HttpError(502, why) : err;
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
  // Keys that have gone, or been swapped for a real-money account's, or another account connected since it started: the bot
  // does nothing, and says so once a day.
  const problem = switched(st) ?? accountProblem();
  if (problem) {
    await alert(`${problem.charAt(0).toLowerCase()}${problem.slice(1)}`);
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
    const why = after.lastEvening?.day === ny.day && after.lastEvening.why ? ` ${after.lastEvening.why}` : "";
    await alert(`tonight's run hasn't finished.${why} The evening run has to be done by midnight New York time, or nothing new is ordered for the next open.`, [], " Open the Trading lab to run it by hand.");
    did.push("missed-run alert");
  }
  // Paused with buys it holds back still queued (a run was going when Pause was pressed, or the broker didn't answer then): they come off now.
  if (time() && holdsBack((await load()).pending) && (await getRec<Pause>(KIND, "pause"))) {
    try {
      const r = await locked(holdBack);
      if (r?.said) {
        did.push("paused: queued buys taken back");
        await log("pause", `The bot is paused: ${r.said.charAt(0).toLowerCase()}${r.said.slice(1)}`, r.lines);
        await sendAlert([`Rainmaker paper bot: the bot is paused. ${r.said}`, ...r.lines].join("\n"));
      } else if (r?.lines.length) await log("note", "Booked while the bot was paused:", r.lines);
      if (r?.trouble.length) await alertTrouble("something needs a look.", r.trouble);
    } catch (err) {
      did.push(`paused: ${brokerWords(err)}`);
    }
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
  if (!day) throw new HttpError(502, "No prices came back. Try again in a minute.");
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
  // The paper account itself: that it answers, what it's worth and whether it may borrow.
  const paper = accountReady();
  let account: BotChecks["account"];
  if (paper) {
    try {
      const a = await getAccount();
      const positions = await getPositions();
      account = { equity: a.equity, canBorrow: a.multiplier >= 2, blocked: a.blocked };
      await noteAccount(a, positions);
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
  const problem = accountProblem();
  if (problem) return problem;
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
    if (why || !lineup) throw new HttpError(409, why ?? "Run the Proof steps through to the portfolio first: that's what the bot trades.");
    const account = await getAccount();
    if (account.blocked) throw new HttpError(409, "Alpaca has blocked trading on this paper account. Check the account in Alpaca's dashboard.");
    // What its orders and stops did while it was off goes on the books first (a stop that went off, an order that filled before
    // it could be cancelled), so it isn't taken for a change made by hand. Nothing is sent before the books and the account agree.
    const bl = botLineup(lineup);
    const now = await settleNow();
    const caught = await settle(st, bl, now, { booksOnly: true });
    keepFound(st, caught.lines);
    await save(st);
    // With what the open left undone, which the morning check tries again once the bot is on: if Start stops short of
    // that, this is where it's said.
    const offLines = [...caught.lines, ...caught.trouble, ...caught.later];
    if (offLines.length) await log("note", "While the bot was off:", offLines);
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
      throw new HttpError(409, `The paper account already holds something the bot didn't buy (${names}). Sell everything first, or ${accountKind() === "alpaca" ? "reset the paper account in Alpaca's dashboard" : "start the practice account over"}.`);
    }
    const mine = `rm${st.tag}-`;
    const foreign = (await getOpenOrders()).filter((o) => !st.tag || !o.clientId.startsWith(mine));
    if (foreign.length) throw new HttpError(409, `The paper account has ${foreign.length} open order${foreign.length === 1 ? "" : "s"} the bot didn't place. ${accountKind() === "alpaca" ? `Cancel ${foreign.length === 1 ? "it" : "them"} in Alpaca's dashboard first.` : "Press Sell everything (it cancels every order) or start the practice account over first."}`);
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
    st.unsold = undefined;
    st.lineupFp = lineup.fp;
    st.broker = accountKind();
    st.halted = undefined;
    st.account = { at: stamp(), equity: account.equity, cash: account.cash, buyingPower: account.buyingPower, multiplier: account.multiplier, positions: positions.length };
    // A stop order missing under a short-term trade goes back on now, while the books and the account agree.
    const back = await settle(st, bl, now).catch(() => undefined);
    await save(st);
    await setBackground(true);
    const at = nowMs();
    const doneToday = st.lastEvening?.day === nyClock(at).day && st.lastEvening.ok;
    const words = `the bot is on${first ? "" : " again"}. Its next evening run is ${nextEveningWords(at, doneToday)}.`;
    await log("start", `Started${first ? "" : " again"} with ${usd(account.equity)} of pretend money${account.multiplier < 2 ? ", in an account that can't borrow" : ""}.`, back?.lines ?? []);
    await sendAlert(`Rainmaker paper bot: ${words}`);
    if (back?.trouble.length) await alertTrouble("something needs a look.", back.trouble);
  });
}

/**
 * Stops deciding and ordering, and takes back the orders queued for the next open: what filled first is booked, and a
 * stop order that came off for the night goes back on. What it holds, and the stops under it, stay. Says what it did.
 */
export async function stopBot(): Promise<string> {
  return lockedOrBusy(async () => {
    const st = await load();
    if (!st.on) return "The bot is off.";
    const lineup = await getLineup();
    const bl = lineup ? botLineup(lineup) : undefined;
    const forDay = st.pending && !st.pending.settledAt ? st.pending.forDay : undefined;
    let t: Takeback | undefined;
    let back: Settled | undefined;
    try {
      t = await takeBack(st, bl, () => true, { sent: "Cancelled when the bot was stopped.", unsent: "The bot was stopped, so it wasn't sent." });
      back = await settle(st, bl, await settleNow(), { off: true });
    } catch {
      // The broker didn't answer: the bot is turned off all the same, and says what may still happen.
    }
    // Taken back, but the settle after it didn't finish: what's over is still over.
    if (t && !back && st.pending && !st.pending.settledAt && !st.pending.orders.some(live)) st.pending.settledAt = stamp();
    st.on = false;
    st.stoppedAt = stamp();
    await save(st);
    await setBackground(false);
    const still = st.pending && !st.pending.settledAt ? st.pending.orders.filter((o) => o.status === "queued") : [];
    const bare = Object.values(st.held.sleeves)
      .filter((l) => l.stopPct && !isStray(l.key) && !l.stop?.orderId)
      .map((l) => l.symbol);
    const parts = ["The bot is off."];
    if (forDay && t) parts.push(takenWords(t, forDay, "order"));
    else if (forDay && still.length) {
      const one = still.length === 1;
      const how = accountKind() === "alpaca" ? `Cancel ${one ? "it" : "them"} in Alpaca's paper dashboard if you don't want ${one ? "it" : "them"}` : `Press Stop again to try once more`;
      parts.push(`${Who()} couldn't be reached to cancel ${one ? "the order" : `the ${still.length} orders`} queued for the open on ${dayWords(forDay)}, so ${one ? "it" : "they"} may still go through. ${how}: the bot books whatever filled when it's started again.`);
    }
    if (st.held.core || Object.keys(st.held.sleeves).length) parts.push(bare.length ? `What it holds is still at the broker, with stop orders under the short-term trades except ${listWords(bare)}, which ${bare.length === 1 ? "has" : "have"} none right now.` : "What it holds, and the stop orders under it, are still at the broker.");
    const said = parts.filter(Boolean).join(" ");
    const lines = [...orderLines(t?.cancelled ?? []), ...(t?.lines ?? []), ...(back?.lines ?? []), ...(back?.trouble ?? [])];
    await log("stop", said, lines);
    await sendAlert([`Rainmaker paper bot: ${said.charAt(0).toLowerCase()}${said.slice(1)}`, ...lines].join("\n"));
    return said;
  });
}

/** Holds back new short-term trades and new borrowing, and takes back the buys for them already queued. Says what it did. */
export async function pauseBot(): Promise<string> {
  const cur = await getRec<Pause>(KIND, "pause");
  if (!cur) await putRec<Pause>(KIND, "pause", { at: stamp(), by: "you", why: "Paused by hand." });
  let more = "";
  let lines: string[] = [];
  let trouble: string[] = [];
  try {
    // A run that's going finishes first: an evening run reads the pause again just before it sends anything.
    const r = await lockedSoon(holdBack, 25_000);
    // Paused already: a run going now began under the pause and reads it, so it queues nothing the pause holds back.
    if (!r) more = cur ? "" : " A run is going right now: a new trade it queues is taken back at the bot's next check.";
    else if (r.value) {
      if (r.value.said) more = ` ${r.value.said}`;
      lines = r.value.lines;
      trouble = r.value.trouble;
    }
  } catch {
    more = ` ${Who()} couldn't be reached to cancel the buys already queued for the open: the bot tries again at its next check.`;
  }
  if (!cur) {
    await log("pause", `Paused by hand: no new short-term trades. The Core, open trades and stops carry on.${more}`, lines);
    await sendAlert([`Rainmaker paper bot: paused. No new short-term trades until you resume it. The Core, open trades and stops carry on.${more}`, ...lines].join("\n"));
  } else if (more || lines.length) {
    // Paused already: what this press did is still told.
    await log("pause", `The bot is paused.${more}`, lines);
    await sendAlert([`Rainmaker paper bot: the bot is paused.${more}`, ...lines].join("\n"));
  }
  if (trouble.length) await alertTrouble("something needs a look.", trouble);
  return `Paused. No new short-term trades until you resume.${more}`;
}

export async function resumeBot(): Promise<void> {
  const cur = await getRec<Pause>(KIND, "pause");
  if (!cur) return;
  await deleteRec(KIND, "pause");
  await log("pause", "Resumed: new short-term trades are allowed again.");
  await sendAlert("Rainmaker paper bot: resumed. New short-term trades are allowed again from the next evening run.");
}

/** Cancels every order, sells everything, and turns the bot off. Says what it did, and names any fund the broker wouldn't sell. */
export async function liquidate(): Promise<string> {
  return lockedOrBusy(async () => {
    const problem = accountProblem();
    if (problem) throw new HttpError(409, problem);
    const st = await load();
    const lineup = await getLineup();
    // The record of fills stays whole: what the bot's orders and stops did since its last look is booked first.
    const caught = await settleNow()
      .then((now) => settle(st, lineup ? botLineup(lineup) : undefined, now, { booksOnly: true }))
      .then((r) => r.lines)
      .catch(() => [] as string[]);
    await save(st);
    let closed: Closed[];
    try {
      // Every open order comes off first, and the sales wait until none is left: shares held for an order (a stop, say) can't be sold.
      for (const o of await getOpenOrders()) await cancelOrder(o.id);
      for (let i = 0; i < 15 && (await getOpenOrders()).length; i++) await new Promise((r) => setTimeout(r, 1000));
      closed = await closeEverything();
    } catch (err) {
      throw new HttpError(502, brokerWords(err));
    }
    const sold = closed
      .filter((c) => c.ok)
      .map((c) => c.symbol)
      .sort();
    const unsold = closed.filter((c) => !c.ok).map((c) => ({ symbol: c.symbol, why: c.why ?? `${Who()} refused the sale.` }));
    st.on = false;
    st.stoppedAt = stamp();
    st.soldAll = st.stoppedAt;
    st.unsold = unsold.length ? unsold : undefined;
    // The account's numbers from before the sale would sit beside empty books: the screen asks for a fresh look instead.
    st.account = undefined;
    st.held = emptyBook();
    st.pending = undefined;
    st.halted = undefined;
    st.found = undefined;
    st.coreTrimmed = false;
    // A clean slate for whenever it's started again: its runs begin over, and its orders get names the broker
    // hasn't seen, so one that was cancelled just now can't be mistaken for one of the next run's.
    st.lastEvening = undefined;
    st.lastMorning = undefined;
    st.tag = randomBytes(2).toString("hex");
    await save(st);
    await setBackground(false);
    const words = unsold.length
      ? `Every order was cancelled${sold.length ? ` and ${listWords(sold)} ${sold.length === 1 ? "is" : "are"} being sold (at the next open if the market is closed)` : ""}, but the broker wouldn't sell ${listWords(unsold.map((u) => u.symbol))}. ${unsold.map((u) => `${unsold.length > 1 ? `${u.symbol}: ` : ""}${u.why.replace(/\.$/, "")}.`).join(" ")} Press Sell everything again${accountKind() === "alpaca" ? `, or sell ${unsold.length === 1 ? "it" : "them"} in Alpaca's paper dashboard` : ""}. The bot is off.`
      : sold.length
        ? `Every order was cancelled and everything is being sold (${sold.join(", ")}). Outside market hours the sales go through at the next open. The bot is off.`
        : "Every order was cancelled. The paper account held nothing to sell. The bot is off.";
    await log("stop", words, caught);
    await sendAlert([`Rainmaker paper bot: ${words}`, ...caught].join("\n"));
    return words;
  });
}

/** Back to the beginning: the books are cleared, and the lineup is whatever the Proof steps say now. */
export async function resetBot(): Promise<void> {
  await lockedOrBusy(async () => {
    const st = await load();
    if (st.on) throw new HttpError(409, "Stop the bot first.");
    if (accountReady()) {
      const positions = await getPositions().catch(() => undefined);
      if (positions === undefined) throw new HttpError(502, `${Who()} couldn't be reached to check the account is empty. Try again in a minute.`);
      if (positions.length) throw new HttpError(409, `The paper account still holds ${positions.map((p) => p.symbol).join(", ")}. Sell everything first. Sales made outside market hours go through at the next open.`);
    }
    await save(fresh());
    await deleteRec(KIND, "pause").catch(() => undefined);
    const view = await labView();
    if (view.portfolio?.lineup) await putRec(KIND, "lineup", view.portfolio.lineup);
    await log("note", "Started fresh: the bot's books are empty, and it will trade what the Proof steps say now.");
  });
}

/**
 * The practice account starts over with the starting money in the settings, and the bot's books start over with it:
 * nothing held, nothing queued. Only while the bot is off, and only on the practice account.
 */
export async function restartPractice(): Promise<string> {
  return lockedOrBusy(async () => {
    const st = await load();
    if (st.on) throw new HttpError(409, "Stop the bot first.");
    if (accountKind() !== "practice") throw new HttpError(409, "The bot trades on Alpaca's paper account, not the practice account. Its balance is reset in Alpaca's dashboard.");
    await practiceReset();
    await save(fresh());
    await deleteRec(KIND, "pause").catch(() => undefined);
    const view = await labView();
    if (view.portfolio?.lineup) await putRec(KIND, "lineup", view.portfolio.lineup);
    const { startCash } = await practiceView();
    const words = `The practice account started over with ${usd(startCash)} of pretend money, and the bot's books are empty.`;
    await log("note", words);
    return words;
  });
}

/** When the account and the books disagree: take the account's numbers as right. */
export async function adoptAccount(): Promise<void> {
  await lockedOrBusy(async () => {
    const st = await load();
    const lineup = await getLineup();
    // What the bot's own orders and stops did goes on the books first, so only what they don't explain is taken from the account.
    let caught: Settled;
    let positions: Position[];
    try {
      // With the bot off no morning check comes, so what the open left undone is told now.
      caught = await settle(st, lineup ? botLineup(lineup) : undefined, await settleNow(), { booksOnly: true, off: !st.on });
      positions = await getPositions();
    } catch (err) {
      throw new HttpError(502, brokerWords(err));
    }
    // Kept whatever happens next, and told in the log and that evening's summary. What went wrong is told at once.
    keepFound(st, caught.lines);
    await save(st);
    if (caught.trouble.length) await alertTrouble("something needs a look.", caught.trouble);
    const diff = reconcile(st.held, positions);
    if (!diff.length) {
      st.halted = undefined;
      await save(st);
      if (caught.lines.length) await log("note", "The bot's books were brought up to date, and they match the account.", caught.lines);
      return;
    }
    // Every difference is checked before anything is changed.
    const fixes = diff.map((m) => {
      const legs = [...(st.held.core?.symbol === m.symbol ? [st.held.core] : []), ...Object.values(st.held.sleeves).filter((l) => l.symbol === m.symbol)];
      if (!legs.length) throw new HttpError(409, `The account holds ${m.broker} ${m.symbol}, which isn't something the bot bought. ${accountKind() === "alpaca" ? "Sell it in Alpaca's paper dashboard, then try again." : "Sell everything, or start the practice account over, then try again."}`);
      if (legs.length > 1) throw new HttpError(409, `The Core and a short-term idea both hold ${m.symbol}, so the bot can't tell whose shares changed. Sell everything and start fresh.`);
      return { m, leg: legs[0], at: positions.find((x) => x.symbol === m.symbol) };
    });
    for (const { leg } of fixes) {
      if (!leg.stop?.orderId) continue;
      // "over": the stop is going through right now, and the books would be changed on numbers already out of date.
      if ((await cancelOrder(leg.stop.orderId)) === "over") {
        await save(st);
        throw new HttpError(409, `The stop order on ${leg.symbol} is going through at the broker right now. Try again in a minute.`);
      }
      leg.stop = { ...leg.stop, orderId: undefined };
    }
    const lines: string[] = [];
    for (const { m, leg, at } of fixes) {
      if (m.broker <= 0) {
        if (leg.key === "core") st.held.core = null;
        else delete st.held.sleeves[leg.key];
      } else {
        leg.shares = m.broker;
        // The account's own average price, which also follows a split: a stop order is placed from it.
        if (at && at.avgEntry > 0) leg.entryPrice = at.avgEntry;
      }
      lines.push(`${m.symbol}: ${m.bot} shares on the books, now ${m.broker} to match the account.`);
    }
    st.halted = undefined;
    await save(st);
    await log("note", "The bot's books were changed to match the account.", [...caught.lines, ...lines]);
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
    throw new HttpError(err instanceof BrokerError && err.code === "no_keys" ? 409 : 502, brokerWords(err));
  }
  await noteAccount(account, positions);
}

/** Keeps the newest look at the account, for the screen. */
async function noteAccount(account: Account, positions: Position[]): Promise<void> {
  const snap = { at: stamp(), equity: account.equity, cash: account.cash, buyingPower: account.buyingPower, multiplier: account.multiplier, positions: positions.length };
  await patchRec<Partial<BotState>>(KIND, "bot", (cur) => {
    // A fund Sell everything couldn't sell is forgotten once the account no longer holds it.
    const unsold = cur?.unsold?.filter((u) => positions.some((x) => x.symbol === u.symbol));
    return { ...(cur ?? fresh()), account: snap, unsold: unsold?.length ? unsold : undefined };
  });
}

// ── What the screen shows ─────────────────────────────────────

export interface BotView {
  /** The account the bot trades on: Alpaca's paper account or the practice account, whether it can work, and why not. */
  /** switched: the bot was started on the other account, so it's doing nothing until the owner sorts it out. */
  broker: { kind: AccountKind; ready: boolean; problem?: string; switched?: string; practice?: PracticeView };
  keys: { ready: boolean; live: boolean };
  on: boolean;
  startedAt?: string;
  stoppedAt?: string;
  /** Sell everything was pressed, and the bot hasn't been started since. */
  soldAll?: string;
  /** What Sell everything couldn't sell, while the bot is off. */
  unsold?: BotState["unsold"];
  /** Why it can't be started, when it can't. */
  blocked?: string;
  lineup?: { core: string; sleeves: string[]; worstDrop: number; fp: string; changed: boolean };
  account?: BotState["account"];
  /** stopOn: its stop order is at the broker. stopTried: one was placed before, or was turned away, and isn't there now. */
  holds: { name: string; symbol: string; shares: number; entryDay: string; entryPrice: number; stop?: number; stopOn: boolean; stopTried: boolean }[];
  pending?: { decidedOn: string; forDay: string; settled: boolean; orders: { words: string; status: string; note?: string }[] };
  lastEvening?: RunNote;
  lastMorning?: RunNote & { settled: boolean; did?: string[] };
  equity: BotState["equity"];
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
  const basis = lineup ? (await checksBasis(lineup)).basis : "";
  const safe = lineup ? (lineup.core.safe === CASH ? "cash" : lineup.core.safe) : "";
  const arriving = checkStatus(bg, Date.now());
  return {
    broker: {
      kind: accountKind(),
      ready: accountReady(),
      ...(accountProblem() ? { problem: accountProblem() } : {}),
      ...(switched(st) ? { switched: switched(st) } : {}),
      ...(accountKind() === "practice" ? { practice: await practiceView() } : {}),
    },
    keys: { ready: accountReady(), live: Boolean(accountKind() === "alpaca" && accountProblem()) },
    on: st.on,
    startedAt: st.startedAt,
    stoppedAt: st.stoppedAt,
    soldAll: st.soldAll,
    unsold: st.on ? undefined : st.unsold,
    blocked: st.on ? undefined : await whyNotStart(st, lineup),
    lineup: lineup ? { core: coreWords(lineup.core.engine, safe, lineup.core.rule), sleeves: lineup.sleeves.map((s) => s.name), worstDrop: lineup.worstDrop, fp: lineup.fp, changed: Boolean(st.lineupFp && st.lineupFp !== lineup.fp) } : undefined,
    account: st.account,
    holds: legs.map((l) => ({ name: legName(bl, l.key, l.symbol), symbol: l.symbol, shares: l.shares, entryDay: l.entryDay, entryPrice: l.entryPrice, stop: l.stop?.price ?? (l.stopPct ? stopPrice(l.entryPrice, l.stopPct) : undefined), stopOn: Boolean(l.stop?.orderId), stopTried: Boolean(l.stop) })),
    pending: st.pending ? { decidedOn: st.pending.decidedOn, forDay: st.pending.forDay, settled: Boolean(st.pending.settledAt), orders: st.pending.orders.map(({ words, status, note }) => ({ words, status, note })) } : undefined,
    lastEvening: st.lastEvening,
    lastMorning: st.lastMorning,
    equity: eq.slice(-260),
    startEquity: st.startEquity,
    limits: {
      paused: pause,
      blockedToday: st.blockDay === ny.day,
      dayChange: eq.length ? eq[eq.length - 1].change : undefined,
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
