import "server-only";
import { nowMs, nyDay } from "./clock";
import { BITCOIN, type Bars, type PriceBook } from "./types";

// Alpaca: where the Trading lab gets its prices and where the paper bot
// keeps its pretend account. Two rules are built in here rather than left
// to whoever calls it:
//  - Paper only. The one trading address in this file is the paper one, and
//    a key that belongs to a real-money account is refused before any call.
//  - The keys never leave. They go into request headers and nowhere else:
//    not into an error, a log line or anything a screen is given.

const DATA = "https://data.alpaca.markets";
const PAPER = "https://paper-api.alpaca.markets";

export class AlpacaError extends Error {
  status: number;
  /** no_keys, live_key, refused (the keys were turned away), not_allowed, busy, invalid, down */
  code: string;
  constructor(code: string, message: string, status = 0) {
    super(message);
    this.name = "AlpacaError";
    this.code = code;
    this.status = status;
  }
}

function keys(): { id: string; secret: string } | undefined {
  const id = process.env.ALPACA_API_KEY?.trim();
  const secret = process.env.ALPACA_SECRET_KEY?.trim();
  return id && secret ? { id, secret } : undefined;
}

/** Both keys are in the hosting's settings. Says nothing about what they are. */
export function alpacaReady(): boolean {
  return Boolean(keys());
}

/**
 * Belt and braces for text that leaves the server, such as the copilot's read of the lab: any trace of either key is
 * taken out. None should ever be there. The keys stay in this file.
 */
export function hideAlpacaKeys(text: string): string {
  const k = keys();
  let out = text;
  for (const v of k ? [k.id, k.secret] : []) if (v.length >= 8) out = out.split(v).join("[hidden]");
  return out;
}

/** The key is a real-money one (those start with AK; paper keys start with PK). */
export function alpacaLiveKey(): boolean {
  return /^AK/i.test(keys()?.id ?? "");
}

const NEEDS_KEYS = "Connect your Alpaca paper account first: the steps are in Setup.";
const LIVE_KEY = "These are keys for a real-money Alpaca account. The Trading lab only works with a paper account's keys: replace them in Setup.";

interface CallOpts {
  method?: "GET" | "POST" | "DELETE";
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  /** Works without keys (the public crypto prices). */
  open?: boolean;
  timeoutMs?: number;
}

/** Whatever the broker says back, a key never rides along in it. */
function hideKeys(text: string, k: { id: string; secret: string } | undefined): string {
  if (!k) return text;
  return text.split(k.secret).join("(hidden)").split(k.id).join("(hidden)");
}

const UNREADABLE = "Alpaca's answer couldn't be read. Try again in a minute.";

/** A list from the broker, or an error: never an empty list made up from an answer that wasn't one. */
function listOf(v: unknown): Record<string, unknown>[] {
  if (!Array.isArray(v)) throw new AlpacaError("down", UNREADABLE);
  return v as Record<string, unknown>[];
}

function objectOf(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new AlpacaError("down", UNREADABLE);
  return v as Record<string, unknown>;
}

async function call<T>(base: string, path: string, opts: CallOpts = {}): Promise<T> {
  const k = keys();
  if (!k && !opts.open) throw new AlpacaError("no_keys", NEEDS_KEYS);
  if (k && alpacaLiveKey()) throw new AlpacaError("live_key", LIVE_KEY);
  const url = new URL(base + path);
  for (const [name, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== "") url.searchParams.set(name, String(v));
  const headers: Record<string, string> = { accept: "application/json" };
  if (k) {
    headers["APCA-API-KEY-ID"] = k.id;
    headers["APCA-API-SECRET-KEY"] = k.secret;
  }
  if (opts.body !== undefined) headers["content-type"] = "application/json";

  let lastErr: AlpacaError | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1200 * attempt));
    let res: Response;
    let text: string;
    try {
      // A redirect is refused: following one would hand both keys to wherever it points.
      res = await fetch(url, { method: opts.method ?? "GET", headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000), cache: "no-store", redirect: "error" });
      text = res.status === 204 ? "" : await res.text();
    } catch {
      lastErr = new AlpacaError("down", "Alpaca didn't answer. Try again in a minute.");
      continue;
    }
    if (res.status === 204) return undefined as T;
    let json: unknown;
    let readable = true;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
      readable = false;
    }
    if (res.ok) {
      // An answer that can't be read is never taken for "nothing there": prices, holdings and orders all depend on it.
      if (readable && (json !== undefined || opts.method === "DELETE")) return json as T;
      lastErr = new AlpacaError("down", "Alpaca's answer couldn't be read. Try again in a minute.", res.status);
      continue;
    }
    const said = typeof (json as { message?: unknown })?.message === "string" ? hideKeys(String((json as { message: string }).message), k).slice(0, 240) : "";
    if (res.status === 401) throw new AlpacaError("refused", "Alpaca turned the keys away. Check both were copied whole from a paper account, then update them in Setup.", 401);
    if (res.status === 429 || res.status >= 500) {
      lastErr = new AlpacaError(res.status === 429 ? "busy" : "down", res.status === 429 ? "Alpaca is asking for fewer requests. Try again in a minute." : "Alpaca is having trouble. Try again in a few minutes.", res.status);
      continue;
    }
    throw new AlpacaError(res.status === 403 ? "not_allowed" : "invalid", said ? `Alpaca said: ${said}` : `Alpaca refused the request (${res.status}).`, res.status);
  }
  throw lastErr ?? new AlpacaError("down", "Alpaca didn't answer. Try again in a minute.");
}

// ── Prices ────────────────────────────────────────────────────

type RawBar = { t: string; o: number; h: number; l: number; c: number; v: number };

function addBar(book: PriceBook, symbol: string, day: string, b: RawBar) {
  if (![b.o, b.h, b.l, b.c].every((x) => Number.isFinite(x) && x > 0)) return;
  const bars = (book[symbol] ??= { d: [], o: [], h: [], l: [], c: [], v: [] });
  // Pages arrive in order; a day that's already there is the same bar again.
  if (bars.d.length && bars.d[bars.d.length - 1] >= day) return;
  bars.d.push(day);
  bars.o.push(round4(b.o));
  bars.h.push(round4(Math.max(b.h, b.o, b.c)));
  bars.l.push(round4(Math.min(b.l, b.o, b.c)));
  bars.c.push(round4(b.c));
  bars.v.push(Math.round(Number(b.v) || 0));
}

const round4 = (x: number) => Math.round(x * 10000) / 10000;

async function pages(base: string, path: string, query: Record<string, string | number | undefined>, each: (symbol: string, b: RawBar) => void, open = false) {
  let token: string | undefined;
  for (let page = 0; page < 60; page++) {
    const r = await call<{ bars?: Record<string, RawBar[]> | null; next_page_token?: string | null }>(base, path, { query: { ...query, page_token: token }, open, timeoutMs: 30_000 });
    // A page of prices always says "bars", even when it holds none. Anything else isn't a page.
    if (!r || typeof r !== "object" || !("bars" in r) || (r.bars !== null && typeof r.bars !== "object")) throw new AlpacaError("down", UNREADABLE);
    for (const [symbol, list] of Object.entries(r.bars ?? {})) for (const b of Array.isArray(list) ? list : []) each(symbol, b);
    token = r.next_page_token ?? undefined;
    if (!token) return;
  }
  throw new AlpacaError("down", "Alpaca kept sending more pages of prices than there should be. Try again.");
}

/** Which of Alpaca's price feeds answered: every exchange, or the one exchange a paper account is always allowed. */
export type Feed = "sip" | "iex";

/**
 * Daily prices for funds, adjusted for splits and dividends, from `from` to
 * about now. Asks for prices from every exchange first (free for anything
 * older than 15 minutes); an account that isn't allowed those gets the
 * prices of the one exchange it is allowed, and the answer says which.
 */
export async function stockBars(symbols: string[], from: string, to?: string): Promise<{ book: PriceBook; feed: Feed }> {
  if (!symbols.length) return { book: {}, feed: "sip" };
  const end = to ?? new Date(nowMs() - 20 * 60_000).toISOString();
  const fetchFeed = async (feed: Feed) => {
    const book: PriceBook = {};
    await pages(DATA, "/v2/stocks/bars", { symbols: symbols.join(","), timeframe: "1Day", start: from, end, limit: 10000, adjustment: "all", feed, sort: "asc" }, (symbol, b) => addBar(book, symbol, nyDay(b.t), b));
    return book;
  };
  try {
    return { book: await fetchFeed("sip"), feed: "sip" };
  } catch (err) {
    if (!(err instanceof AlpacaError) || err.code !== "not_allowed") throw err;
  }
  try {
    return { book: await fetchFeed("iex"), feed: "iex" };
  } catch (err) {
    // Every account is allowed this feed. Turned away here too, it's the keys and not the feed.
    if (err instanceof AlpacaError && err.code === "not_allowed") throw new AlpacaError("refused", "Alpaca wouldn't give prices to these keys. Check both were copied whole from a paper account, then update them in Setup.", err.status);
    throw err;
  }
}

/** Bitcoin's daily prices at Alpaca (its days are counted in UTC, and it trades at weekends). Works without keys. */
export async function bitcoinBars(from: string): Promise<Bars | undefined> {
  const book: PriceBook = {};
  const today = new Date(nowMs()).toISOString().slice(0, 10);
  await pages(
    DATA,
    "/v1beta3/crypto/us/bars",
    { symbols: BITCOIN, timeframe: "1Day", start: from, limit: 10000, sort: "asc" },
    (symbol, b) => {
      const day = b.t.slice(0, 10);
      // Today's bar is still being made.
      if (day < today) addBar(book, symbol, day, b);
    },
    true
  );
  return book[BITCOIN];
}

// ── The paper account ─────────────────────────────────────────

export interface Account {
  equity: number;
  /** What it was worth at the last close. */
  lastEquity: number;
  cash: number;
  /** What it may buy right now, and what of that it may still hold overnight (the smaller of the broker's two figures). */
  buyingPower: number;
  /** 1: no borrowing. 2 or more: a margin account. */
  multiplier: number;
  status: string;
  blocked: boolean;
}

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

export async function getAccount(): Promise<Account> {
  const a = objectOf(await call<unknown>(PAPER, "/v2/account"));
  // A larger account gets extra buying power for trades closed the same day. The bot holds overnight, so it counts the overnight figure.
  const overnight = a.regt_buying_power == null ? Number.NaN : Number(a.regt_buying_power);
  return {
    equity: n(a.equity),
    lastEquity: n(a.last_equity),
    cash: n(a.cash),
    buyingPower: Number.isFinite(overnight) ? Math.min(n(a.buying_power), overnight) : n(a.buying_power),
    multiplier: n(a.multiplier) || 1,
    status: String(a.status ?? ""),
    blocked: Boolean(a.trading_blocked || a.account_blocked || a.trade_suspended_by_user),
  };
}

export interface Position {
  symbol: string;
  qty: number;
  avgEntry: number;
  price: number;
  value: number;
}

export async function getPositions(): Promise<Position[]> {
  const list = listOf(await call<unknown>(PAPER, "/v2/positions"));
  return list.map((p) => ({ symbol: String(p.symbol), qty: n(p.qty), avgEntry: n(p.avg_entry_price), price: n(p.current_price), value: n(p.market_value) }));
}

export interface Order {
  id: string;
  clientId: string;
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  filledQty: number;
  filledPrice: number | null;
  /** new, accepted, filled, partially_filled, canceled, expired, rejected, … */
  status: string;
  type: string;
  tif: string;
  stopPrice: number | null;
  submittedAt?: string;
  filledAt?: string;
}

function order(o: Record<string, unknown>): Order {
  return {
    id: String(o.id),
    clientId: String(o.client_order_id ?? ""),
    symbol: String(o.symbol),
    side: o.side === "sell" ? "sell" : "buy",
    qty: n(o.qty),
    filledQty: n(o.filled_qty),
    filledPrice: o.filled_avg_price == null ? null : n(o.filled_avg_price),
    status: String(o.status ?? ""),
    type: String(o.type ?? o.order_type ?? ""),
    tif: String(o.time_in_force ?? ""),
    stopPrice: o.stop_price == null ? null : n(o.stop_price),
    submittedAt: typeof o.submitted_at === "string" ? o.submitted_at : undefined,
    filledAt: typeof o.filled_at === "string" ? o.filled_at : undefined,
  };
}

/** Over without filling. */
export const ORDER_DEAD = new Set(["canceled", "expired", "rejected", "done_for_day", "replaced"]);

export async function getOpenOrders(): Promise<Order[]> {
  const list = listOf(await call<unknown>(PAPER, "/v2/orders", { query: { status: "open", limit: 500 } }));
  return list.map(order);
}

export async function getOrderByClientId(clientId: string): Promise<Order | undefined> {
  try {
    return order(objectOf(await call<unknown>(PAPER, "/v2/orders:by_client_order_id", { query: { client_order_id: clientId } })));
  } catch (err) {
    if (err instanceof AlpacaError && err.status === 404) return undefined;
    throw err;
  }
}

export interface NewOrder {
  symbol: string;
  qty: number;
  side: "buy" | "sell";
  /** opg: at the next opening auction. day: now, or at the next open if the market's closed. gtc: until cancelled (stop orders). */
  tif: "opg" | "day" | "gtc";
  /** A stop order sells once the price falls to this. Left out: a market order. */
  stopPrice?: number;
  /** The same name always means the same order, so asking twice never places two. */
  clientId: string;
}

/** Places an order, or hands back the one already placed under the same name. */
export async function placeOrder(o: NewOrder): Promise<Order> {
  if (!Number.isInteger(o.qty) || o.qty <= 0) throw new AlpacaError("invalid", "An order needs a whole number of shares.");
  const existing = await getOrderByClientId(o.clientId);
  if (existing) return existing;
  const body: Record<string, unknown> = { symbol: o.symbol, qty: String(o.qty), side: o.side, type: o.stopPrice ? "stop" : "market", time_in_force: o.tif, client_order_id: o.clientId };
  if (o.stopPrice) body.stop_price = (Math.round(o.stopPrice * 100) / 100).toFixed(2);
  try {
    return order(objectOf(await call<unknown>(PAPER, "/v2/orders", { method: "POST", body })));
  } catch (err) {
    // Two runs at the same moment: the other one's order stands.
    if (err instanceof AlpacaError && /client_order_id/i.test(err.message)) {
      const again = await getOrderByClientId(o.clientId);
      if (again) return again;
    }
    throw err;
  }
}

/**
 * Cancels an order. cancelled: it's off. gone: the broker doesn't know it.
 * over: it could no longer be cancelled, which is what a filled order
 * answers too, so whoever asked has to look at the order before acting.
 */
export async function cancelOrder(id: string): Promise<"cancelled" | "gone" | "over"> {
  try {
    await call(PAPER, `/v2/orders/${encodeURIComponent(id)}`, { method: "DELETE" });
    return "cancelled";
  } catch (err) {
    if (err instanceof AlpacaError && err.status === 404) return "gone";
    if (err instanceof AlpacaError && err.status === 422) return "over";
    throw err;
  }
}

export interface Closed {
  symbol: string;
  /** The broker took the sale. */
  ok: boolean;
  /** What it said when it didn't. */
  why?: string;
}

/**
 * Sells everything the account holds, cancelling any order still open. The broker answers fund by fund: a sale it
 * wouldn't take (shares still held for another order, say) comes back with its words, never as a sale.
 */
export async function closeEverything(): Promise<Closed[]> {
  const out = await call<unknown>(PAPER, "/v2/positions", { method: "DELETE", query: { cancel_orders: "true" } });
  if (out === undefined) return [];
  const k = keys();
  return listOf(out).map((r) => {
    const body = r.body && typeof r.body === "object" ? (r.body as Record<string, unknown>) : {};
    const status = Number(r.status);
    const said = typeof body.message === "string" ? hideKeys(body.message, k).slice(0, 200) : "";
    const turnedAway = typeof body.status === "string" && ORDER_DEAD.has(body.status);
    const ok = status >= 200 && status < 300 && !turnedAway;
    return { symbol: String(r.symbol ?? body.symbol ?? "?"), ok, ...(ok ? {} : { why: said ? `Alpaca said: ${said}` : `Alpaca refused the sale (${status || "no answer"}).` }) };
  });
}

export interface MarketDay {
  date: string;
  open: string;
  close: string;
}

/** The days the market is open between two dates, inclusive. */
export async function getCalendar(from: string, to: string): Promise<MarketDay[]> {
  const list = listOf(await call<unknown>(PAPER, "/v2/calendar", { query: { start: from, end: to } }));
  return list.map((d) => ({ date: String(d.date), open: String(d.open), close: String(d.close) }));
}
