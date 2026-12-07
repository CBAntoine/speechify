// The Trading lab's shared shapes: daily prices, and the owner's settings
// (the guide's "My Settings" block). No server imports, so it's unit tested
// and the screens can use it too.

/** Daily prices for one ticker, in columns, oldest first. `d` holds New York dates, "2024-03-08". */
export interface Bars {
  d: string[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
  v: number[];
}

export type PriceBook = Record<string, Bars>;

/** Holding nothing: the Core's safe side when no bond or gold fund beats it. */
export const CASH = "CASH";
/** Studied, never traded: its market has no opening auction and no plain stop orders at the broker. */
export const BITCOIN = "BTC/USD";

export interface Settings {
  /** Everything that's studied. */
  tickers: string[];
  /** The Core's growth side is picked from these. */
  engines: string[];
  /** The Core's safe side is picked from these, or cash. */
  safes: string[];
  /** Pretend money the tests start with, in US dollars. */
  capital: number;
  /** Rules are found on these days only. */
  trainFrom: string;
  trainTo: string;
  /** From here to the newest day is the locked test: each strategy sees it once. */
  testFrom: string;
  /** Cost of each buy and each sell, in percent. */
  costPct: number;
  /** Yearly interest on borrowed money, in percent, charged on what's borrowed overnight. */
  marginRatePct: number;
  /** Prices are downloaded from here, so the long averages are ready by the first training day. */
  dataFrom: string;
}

/** 23 widely traded funds and Bitcoin. The course's own list isn't published, so this one is ours. */
export const DEFAULT_TICKERS = ["SPY", "QQQ", "IWM", "DIA", "SHY", "IEF", "TLT", "GLD", "XLK", "XLF", "XLE", "XLV", "XLI", "XLY", "XLP", "XLU", "XLB", "EFA", "EEM", "VNQ", "SLV", "HYG", "SMH", BITCOIN];

export function defaultSettings(): Settings {
  return {
    tickers: [...DEFAULT_TICKERS],
    engines: ["SPY", "QQQ", "IWM", "DIA"],
    safes: ["SHY", "IEF", "TLT", "GLD"],
    capital: 100_000,
    trainFrom: "2022-01-01",
    trainTo: "2024-12-31",
    testFrom: "2025-01-01",
    costPct: 0.05,
    marginRatePct: 6.5,
    dataFrom: "2020-01-01",
  };
}

const TICKER = /^[A-Z][A-Z0-9.]{0,5}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function validTicker(s: string): boolean {
  return s === BITCOIN || TICKER.test(s);
}

/** A real calendar date, "2024-02-29". */
export function validDay(s: unknown): s is string {
  if (typeof s !== "string" || !DAY.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

function tickerList(raw: unknown, max: number): string[] | undefined {
  const tooMany = `That's more than ${max} tickers.`;
  if (typeof raw === "string" && raw.length > 4000) throw new Error(tooMany);
  const parts = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[\s,;]+/) : undefined;
  if (!parts) return undefined;
  const out: string[] = [];
  for (const p of parts) {
    const typed = String(p).slice(0, 24).trim();
    const s = typed.toUpperCase();
    // Cash is always one of the Core's safe choices. As a word in a list it means that, never a fund to download.
    if (!s || s === CASH) continue;
    const t = s === "BTC" || s === "BTCUSD" || s === "BTC-USD" ? BITCOIN : s;
    if (!validTicker(t)) throw new Error(`"${typed.slice(0, 12)}" isn't a ticker this can use. Use letters, like SPY.`);
    if (out.includes(t)) continue;
    // Checked as it goes, so a list of any length is turned away at once.
    if (out.length >= max) throw new Error(tooMany);
    out.push(t);
  }
  return out;
}

/**
 * A typed number. "250,000" and "1,250,000.50" use commas for thousands and
 * "0,1" uses one for the decimal point; anything that could be read two
 * ways, or isn't a number at all, is NaN rather than a guess.
 */
export function readNumber(typed: string): number {
  const t = typed.replace(/[$%\s]/g, "");
  // Thousands never start with a zero: "0,100" is a tenth written with a decimal comma.
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ""));
  if (/^\d+,\d+$/.test(t)) return Number(t.replace(",", "."));
  return /^(\d+(\.\d*)?|\.\d+)$/.test(t) ? Number(t) : Number.NaN;
}

function num(raw: unknown, lo: number, hi: number, what: string): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  let n: number;
  if (typeof raw === "number") n = raw;
  else {
    const typed = String(raw).trim();
    // A field left blank keeps what was saved.
    if (!typed.replace(/[$%\s]/g, "")) return undefined;
    n = readNumber(typed);
    if (Number.isNaN(n)) throw new Error(`${what}: "${typed.slice(0, 16)}" isn't a number this can read. Use digits and a point, like 0.05.`);
  }
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${what} must be between ${lo.toLocaleString("en-US")} and ${hi.toLocaleString("en-US")}.`);
  return n;
}

/**
 * The owner's changes applied to the settings they had. Throws a sentence
 * the screen can show when something doesn't make sense. `today` is the
 * day in New York, when the caller knows it: the locked test can't start
 * later than that.
 */
export function cleanSettings(input: Record<string, unknown>, base: Settings, today?: string): Settings {
  const s: Settings = { ...base, tickers: [...base.tickers], engines: [...base.engines], safes: [...base.safes] };
  const tickers = tickerList(input.tickers, 40);
  if (tickers && !tickers.length) throw new Error("List at least one ticker to study.");
  if (tickers) s.tickers = tickers;
  const engines = tickerList(input.engines, 8);
  if (engines) s.engines = engines;
  const safes = tickerList(input.safes, 8);
  if (safes) s.safes = safes;
  s.capital = num(input.capital, 1_000, 100_000_000, "Starting money") ?? s.capital;
  s.costPct = num(input.costPct, 0, 2, "The cost of a trade") ?? s.costPct;
  s.marginRatePct = num(input.marginRatePct, 0, 30, "The interest on borrowed money") ?? s.marginRatePct;
  for (const k of ["trainFrom", "trainTo", "testFrom", "dataFrom"] as const) {
    if (input[k] === undefined) continue;
    if (!validDay(input[k])) throw new Error("Dates look like 2024-03-08.");
    s[k] = input[k];
  }
  // Anything traded has to be studied first.
  for (const t of [...s.engines, ...s.safes]) if (!s.tickers.includes(t)) s.tickers.push(t);
  if (s.tickers.length < 2) throw new Error("Pick at least two tickers to study.");
  if (!s.engines.length) throw new Error("Pick at least one fund the Core can grow with.");
  if ([...s.engines, ...s.safes].includes(BITCOIN)) throw new Error("Bitcoin can be studied, but the paper bot can't trade it: its market has no opening auction.");
  if (s.engines.some((e) => s.safes.includes(e))) throw new Error("A fund can be on the growth list or the safe list, not both.");
  if (!(s.dataFrom < s.trainFrom && s.trainFrom < s.trainTo && s.trainTo < s.testFrom)) throw new Error("The dates must run in order: prices from, training from, training to, then the locked test.");
  if (today && s.testFrom > today) throw new Error("The locked test can't start in the future. Its first day has to be today or earlier.");
  if (daysBetween(s.dataFrom, s.trainFrom) < 420) throw new Error("Prices need to start at least 14 months before training does, so the 250-day averages are ready.");
  if (daysBetween(s.trainFrom, s.trainTo) < 365) throw new Error("Training needs at least a year of days.");
  return s;
}

/** Whole calendar days from one date to another. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** A date moved by whole days. */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** The bars up to and including a date: what was known that evening. */
export function upTo(bars: Bars, day: string): Bars {
  let n = bars.d.length;
  while (n > 0 && bars.d[n - 1] > day) n--;
  return n === bars.d.length ? bars : { d: bars.d.slice(0, n), o: bars.o.slice(0, n), h: bars.h.slice(0, n), l: bars.l.slice(0, n), c: bars.c.slice(0, n), v: bars.v.slice(0, n) };
}

export function bookUpTo(book: PriceBook, day: string): PriceBook {
  const out: PriceBook = {};
  for (const [s, b] of Object.entries(book)) out[s] = upTo(b, day);
  return out;
}

/** The first `n` bars. */
export function firstBars(bars: Bars, n: number): Bars {
  return { d: bars.d.slice(0, n), o: bars.o.slice(0, n), h: bars.h.slice(0, n), l: bars.l.slice(0, n), c: bars.c.slice(0, n), v: bars.v.slice(0, n) };
}

/** Index of the first bar on or after a date (bars.d.length when there's none). */
export function firstIndexFrom(bars: Bars, day: string): number {
  let lo = 0;
  let hi = bars.d.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars.d[mid] < day) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Index of the last bar on or before a date (-1 when there's none). */
export function lastIndexTo(bars: Bars, day: string): number {
  let lo = 0;
  let hi = bars.d.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars.d[mid] <= day) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
