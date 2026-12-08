import "server-only";
import { getRec, patchRec, putRec } from "@/lib/records";
import { BrokerError, type Account, type Closed, type NewOrder, type Order, type Position } from "./brokertypes";
import { nowMs, nyClock } from "./clock";
import { hhmm, marketCalendar, nyMs } from "./nyse";
import { accountOf, advance, cancel, marketNow, needs, newPractice, openOrdersOf, orderByClientId, place, positionsOf, sellAll, setMark, type Ctx, type DayFeed, type Need, type PState } from "./practicecore";
import { eachFew, eodRows, minuteRows, tiingoReady, troubleOnly } from "./tiingo";
import { addDays, defaultSettings, type Settings } from "./types";

// The practice account on the server: practicecore.ts holds its rules, this
// file keeps it in a saved record and fetches the prices each look needs from
// Tiingo. A look brings the account up to now before it answers, so what it
// says is never older than its newest prices.
//
// Tiingo's free plan allows 50 requests an hour, so a fund's minutes are
// fetched at most every 15 minutes. That changes when a fill is seen, never
// what it is: every minute since the last look is gone through, so a stop
// order fills at the minute the price reached it, however late it's noticed.

const KIND = "tradePractice";
const ID = "account";

/** A fund's minutes are asked for at most this often. */
const MINUTES_EVERY_MS = 15 * 60_000;
/** A day's official figures are out from about 5:30 PM New York time: the close and 90 minutes. */
const EOD_AFTER_MS = 90 * 60_000;
/** Until they're out, they're asked for at most this often. */
const EOD_EVERY_MS = 15 * 60_000;

export const NO_PRICES = "The practice account needs prices from Tiingo, which is free and open to any country: connect it in Setup.";

interface Rec {
  v: 1;
  acct: PState;
  /** When Tiingo was last asked for a fund's minutes or official figures of a day ("m|SPY|2026-12-08" → ms). */
  asked: Record<string, number>;
  /** The last look that didn't get Tiingo's prices, and why, in words. Cleared by the next look that got them. */
  problem?: { at: number; text: string };
}

/** The lab's settings, read here rather than through lab.ts, which would make the two files import each other. */
async function settingsNow(): Promise<Settings> {
  const saved = await getRec<Partial<Settings>>("trade", "settings");
  return saved ? { ...defaultSettings(), ...saved } : defaultSettings();
}

/** When a market day's trading ends. */
function closeOf(day: string): number {
  const d = marketCalendar(day, day)[0];
  return nyMs(day, d ? hhmm(d.close) : 16 * 60);
}

interface Fetched {
  feed: Map<string, DayFeed>;
  asked: Record<string, number>;
  /** The newest official close of a fund a buy is being sized for. */
  latest: Map<string, { day: string; c: number }>;
  errors: BrokerError[];
}

/** What stops a look's other requests: each would only fail the same way and use up the plan's requests. */
const STOPS = new Set(["down", "busy", "refused", "no_keys"]);

/**
 * Fetches what a look needs and hasn't had lately. A fund Tiingo can't find counts as looked up, with nothing found.
 * Once Tiingo is down, busy or turns the key away, the rest wait for the next look.
 */
async function fetchFor(list: Need[], asked: Record<string, number>, now: number, priced?: string): Promise<Fetched> {
  const out: Fetched = { feed: new Map(), asked: {}, latest: new Map(), errors: [] };
  const entry = (symbol: string, day: string) => {
    const k = `${symbol}|${day}`;
    let e = out.feed.get(k);
    if (!e) out.feed.set(k, (e = {}));
    return e;
  };
  const jobs: (() => Promise<void>)[] = [];
  const eodDays = new Map<string, string[]>();
  for (const n of list) {
    const close = closeOf(n.day);
    if (n.minutes) {
      const k = `m|${n.symbol}|${n.day}`;
      const last = asked[k] ?? 0;
      // Fetched after the day was over: there's nothing more to come.
      if (last < close + 60_000 && now - last >= MINUTES_EVERY_MS) {
        jobs.push(async () => {
          try {
            entry(n.symbol, n.day).minutes = await minuteRows(n.symbol, n.day);
          } catch (err) {
            if (!(err instanceof BrokerError) || err.code !== "not_found") throw err;
            entry(n.symbol, n.day).minutes = [];
          }
          out.asked[k] = now;
        });
      }
    }
    if (n.eod && now >= close + EOD_AFTER_MS && now - (asked[`e|${n.symbol}|${n.day}`] ?? 0) >= EOD_EVERY_MS) eodDays.set(n.symbol, [...(eodDays.get(n.symbol) ?? []), n.day]);
  }
  // A buy needs a price to be sized: the newest close, when the market's shut.
  if (priced && !marketNow(now).open) eodDays.set(priced, [...(eodDays.get(priced) ?? []), addDays(nyClock(now).day, -10), nyClock(now).day]);
  for (const [symbol, days] of eodDays) {
    const sorted = [...new Set(days)].sort();
    jobs.push(async () => {
      let got: Awaited<ReturnType<typeof eodRows>> = [];
      try {
        got = await eodRows(symbol, sorted[0], sorted[sorted.length - 1]);
      } catch (err) {
        if (!(err instanceof BrokerError) || err.code !== "not_found") throw err;
      }
      for (const r of got) entry(symbol, r.day).eod = r.raw;
      const newest = got[got.length - 1];
      if (newest) out.latest.set(symbol, { day: newest.day, c: newest.raw.c });
      for (const d of sorted) out.asked[`e|${symbol}|${d}`] = now;
    });
  }
  await eachFew(jobs, 4, async (job) => {
    if (out.errors.some((e) => STOPS.has(e.code))) return;
    try {
      await job();
    } catch (err) {
      out.errors.push(err instanceof BrokerError ? err : new BrokerError("down", "Tiingo's answer couldn't be read."));
    }
  });
  return out;
}

/**
 * One look at the practice account: the prices it needs, the account brought up to now, then `fn`. What changed is
 * saved. A look that only reads doesn't create the account: it's made the first time something is placed.
 */
async function look<T>(fn: (s: PState, ctx: Ctx) => T, opts: { writes?: boolean; priced?: string } = {}): Promise<T> {
  if (!tiingoReady()) throw new BrokerError("no_keys", NO_PRICES);
  const now = nowMs();
  const settings = await settingsNow();
  const saved = await getRec<Rec>(KIND, ID);
  const list = needs(saved?.acct ?? newPractice(settings.capital, now), now);
  const priced = opts.priced?.trim().toUpperCase();
  const market = marketNow(now);
  if (priced && market.open && !list.some((n) => n.symbol === priced && n.minutes)) list.push({ symbol: priced, day: market.day, minutes: true, eod: false });
  const got = await fetchFor(list, saved?.asked ?? {}, now, priced);
  // A key Tiingo turns away is for the owner to fix. Anything else (busy, down) leaves the account as it was, to catch up at the next look.
  const fatal = got.errors.find((e) => e.code === "refused" || e.code === "no_keys");
  if (fatal) throw fatal;
  const ctx: Ctx = { now, feed: (symbol, day) => got.feed.get(`${symbol}|${day}`), costPct: settings.costPct, marginRatePct: settings.marginRatePct };
  let result!: T;
  let failed: { err: unknown } | undefined;
  await patchRec<Rec>(KIND, ID, (cur) => {
    const r: Rec = cur ?? { v: 1, acct: newPractice(settings.capital, now), asked: {} };
    const before = cur ? JSON.stringify(cur) : "";
    advance(r.acct, ctx);
    if (priced) priceFor(r.acct, priced, got, now);
    failed = undefined;
    try {
      result = fn(r.acct, ctx);
    } catch (err) {
      failed = { err };
    }
    r.asked = Object.fromEntries(Object.entries({ ...r.asked, ...got.asked }).filter(([, t]) => t > now - 3 * 86_400_000));
    if (got.errors.length) r.problem = { at: now, text: troubleOnly(got.errors[0].message) };
    else if (Object.keys(got.asked).length) delete r.problem;
    if (!cur && !opts.writes) return undefined;
    return JSON.stringify(r) === before ? undefined : r;
  });
  if (failed) throw failed.err;
  return result;
}

/** The price a buy is sized at: the newest minute while the market's open, the newest close while it's shut. */
function priceFor(s: PState, symbol: string, got: Fetched, now: number): void {
  const market = marketNow(now);
  if (market.open) {
    const last = (got.feed.get(`${symbol}|${market.day}`)?.minutes ?? []).filter((m) => m.t + 60_000 <= now).at(-1);
    if (last) setMark(s, symbol, last.c, last.t + 60_000);
    return;
  }
  const latest = got.latest.get(symbol);
  if (latest) setMark(s, symbol, latest.c, closeOf(latest.day));
}

// ── What the bot asks ─────────────────────────────────────────────

export async function practiceAccount(): Promise<Account> {
  return look((s, ctx) => accountOf(s, ctx.now, ctx.costPct));
}

export async function practicePositions(): Promise<Position[]> {
  return look((s) => positionsOf(s));
}

export async function practiceOpenOrders(): Promise<Order[]> {
  return look((s) => openOrdersOf(s));
}

export async function practiceOrder(clientId: string): Promise<Order | undefined> {
  return look((s) => orderByClientId(s, clientId));
}

export async function practicePlace(o: NewOrder): Promise<Order> {
  return look((s, ctx) => place(s, o, ctx), { writes: true, priced: o.side === "buy" ? o.symbol : undefined });
}

export async function practiceCancel(id: string): Promise<"cancelled" | "gone" | "over"> {
  return look((s, ctx) => cancel(s, id, ctx.now), { writes: true });
}

export async function practiceSellAll(): Promise<Closed[]> {
  return look((s, ctx) => sellAll(s, ctx), { writes: true });
}

// ── What the screen shows ─────────────────────────────────────────

export interface PracticeView {
  /** False until the first order: the account is made then, with the starting money in the settings at that moment. */
  started: boolean;
  startedAt?: string;
  startCash: number;
  /** What it did that the owner should hear about (dividends, splits, prices that looked like a split), newest first. */
  notes: { at: string; text: string }[];
  /** The last look that didn't get Tiingo's prices, while that's still so. */
  problem?: { at: string; text: string };
}

/** The practice account as saved, without fetching anything: for the screen and the copilot's report. */
export async function practiceView(): Promise<PracticeView> {
  const r = await getRec<Rec>(KIND, ID);
  if (!r) return { started: false, startCash: (await settingsNow()).capital, notes: [] };
  return {
    started: true,
    startedAt: new Date(r.acct.startedAt).toISOString(),
    startCash: r.acct.startCash,
    notes: [...r.acct.notes].reverse().slice(0, 10).map((n) => ({ at: new Date(n.at).toISOString(), text: n.text })),
    ...(r.problem ? { problem: { at: new Date(r.problem.at).toISOString(), text: r.problem.text } } : {}),
  };
}

/** Starts the practice account over with the starting money in the settings. The bot must be off: the caller checks. */
export async function practiceReset(): Promise<void> {
  const settings = await settingsNow();
  await putRec<Rec>(KIND, ID, { v: 1, acct: newPractice(settings.capital, nowMs()), asked: {} });
}
