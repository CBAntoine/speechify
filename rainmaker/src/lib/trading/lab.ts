import "server-only";
import { HttpError } from "@/lib/http";
import { deleteRec, getRec, listRecs, patchRec, putRec } from "@/lib/records";
import { alpacaLiveKey, alpacaReady, bitcoinBars } from "./alpaca";
import { accountKind, type AccountKind } from "./broker";
import { BrokerError } from "./brokertypes";
import { NO_PRICE_SOURCE, priceSource, sourceName, stockBars, type Feed, type PriceSource } from "./prices";
import { tiingoCheck, tiingoReady, type TiingoCheck } from "./tiingo";
import { lookAheadGuard, syntheticChecks, type GuardResult, type SyntheticCheck } from "./checks";
import { nowMs, nyClock } from "./clock";
import { simulate, thin, type CoreSpec, type SimResult, type SleeveSpec, type Stats } from "./engine";
import { fingerprint } from "./fingerprint";
import { seeded } from "./indicators";
import { quarterEnds, repick, shiftYears, walkForward, type Repick } from "./repick";
import { assemble, coreRun, funnel, funnelCounts, ideaRun, pickCore, portfolioRun, type Assembly, type CorePick, type Gate, type IdeaKind, type IdeaRule, type Tested } from "./research";
import { BREAKOUT, DIP_BUY, ruleName, sleeveSignals, SLOT_PCT, TREND_200, trendSeries } from "./signals";
import { runStudy, type Study } from "./study";
import { addDays, BITCOIN, CASH, cleanSettings, daysBetween, defaultSettings, firstIndexFrom, lastIndexTo, upTo, validDay, type Bars, type PriceBook, type Settings } from "./types";
import { dayWords } from "./words";

// The research half of the Trading lab, as the server runs it: the owner's
// settings, the downloaded prices, and the seven steps of the guide that
// come before any order is placed. Three of the guide's house rules live
// here rather than in anyone's memory:
//  - Every step ends with a check and a fingerprint, saved with its result.
//  - A step is only as good as what it was built on: each result remembers
//    the fingerprints of the prices, settings and earlier steps it used, and
//    is shown as out of date the moment one of them changes.
//  - The locked test days are used once per strategy. The first run is
//    written to a ledger; asking again hands back what's written there.

const KIND = "trade";
const PX = "tradePx";
/** The full answer to each repick asked for as of a date that reaches into the locked days. */
const ASK = "tradeAsk";

// ── Settings ──────────────────────────────────────────────────

export async function getSettings(): Promise<Settings> {
  const saved = await getRec<Partial<Settings>>(KIND, "settings");
  return saved ? { ...defaultSettings(), ...saved } : defaultSettings();
}

export async function saveSettings(input: Record<string, unknown>): Promise<Settings> {
  let next: Settings;
  try {
    next = input.reset === true ? defaultSettings() : cleanSettings(input, await getSettings(), nyClock(nowMs()).day);
  } catch (err) {
    throw new HttpError(400, err instanceof Error ? err.message : "Those settings don't make sense.");
  }
  await putRec(KIND, "settings", next);
  return next;
}

// ── Prices ────────────────────────────────────────────────────

export interface DataMeta {
  at: string;
  /** Names this download: every price record saved by it carries the same one. */
  batch: string;
  /** Which source answered: Tiingo, or one of Alpaca's two feeds. */
  feed: Feed;
  /** Fingerprint of what was asked for (the tickers and the first day). */
  asked: string;
  from: string;
  /** The newest day any fund has a price for. */
  to: string;
  symbols: { symbol: string; first: string; last: string; days: number }[];
  /** Asked for, and nothing came back. */
  missing: string[];
  /** Prices came back but stop well before the newest day, so the fund is left out like a missing one. */
  stopped?: { symbol: string; last: string }[];
  notes: string[];
  /** Fingerprint of every price. */
  fp: string;
  pass: boolean;
}

interface PxRec extends Bars {
  symbol: string;
  batch: string;
}

const pxId = (symbol: string) => symbol.replace(/[^A-Z0-9.]/g, "_");
const askedFp = (s: Settings) => fingerprint(["prices", [...s.tickers].sort(), s.dataFrom]);

// The prices, kept between requests while this copy of the app stays warm.
let warm: { batch: string; book: PriceBook } | undefined;

async function loadBook(meta: DataMeta): Promise<PriceBook> {
  if (warm?.batch === meta.batch) return warm.book;
  const recs = await listRecs<PxRec>(PX, { limit: 200 });
  const book: PriceBook = {};
  for (const r of recs) if (r.batch === meta.batch) book[r.symbol] = { d: r.d, o: r.o, h: r.h, l: r.l, c: r.c, v: r.v };
  if (meta.symbols.some((x) => !book[x.symbol])) throw new HttpError(409, "The saved prices are incomplete. Download them again.");
  warm = { batch: meta.batch, book };
  return book;
}

function brokerError(err: unknown): unknown {
  if (!(err instanceof BrokerError)) return err;
  const status = err.code === "no_keys" || err.code === "live_key" || err.code === "refused" ? 409 : err.code === "busy" ? 429 : 502;
  return new HttpError(status, err.message);
}

/** Why prices can't be downloaded now, or undefined when they can. A real-money account's keys are never used, even only for prices. */
function pricesBlocked(): string | undefined {
  const source = priceSource();
  if (!source) return NO_PRICE_SOURCE;
  if (source === "alpaca" && alpacaLiveKey()) return "These are keys for a real-money Alpaca account. The Trading lab only works with a paper account's keys: replace them, or connect Tiingo instead. Setup has the steps.";
  return undefined;
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** One download at a time: two at once would each save over, and tidy away, the other's prices. */
async function soleDownload<T>(fn: () => Promise<T>): Promise<T> {
  const me = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
  let mine = false;
  await patchRec<{ by: string; until: number }>(KIND, "downloading", (cur) => {
    mine = !cur || cur.until < Date.now();
    return mine ? { by: me, until: Date.now() + 5 * 60_000 } : undefined;
  });
  if (!mine) throw new HttpError(409, "Prices are already being downloaded. Give it a minute, then look again.");
  try {
    return await fn();
  } finally {
    await patchRec<{ by: string; until: number }>(KIND, "downloading", (cur) => (cur?.by === me ? { by: "", until: 0 } : undefined)).catch(() => undefined);
  }
}

async function runDownload(s: Settings): Promise<DataMeta> {
  const why = pricesBlocked();
  if (why) throw new HttpError(409, why);
  const from = sourceName();
  const stocks = s.tickers.filter((t) => t !== BITCOIN);
  let got: { book: PriceBook; feed: Feed };
  let btc: Bars | undefined;
  try {
    [got, btc] = await Promise.all([stockBars(stocks, s.dataFrom), s.tickers.includes(BITCOIN) ? bitcoinBars(s.dataFrom).catch(() => undefined) : Promise.resolve(undefined)]);
  } catch (err) {
    throw brokerError(err);
  }
  const book = got.book;

  // Today's bar isn't finished until the market has closed and its last trades are in.
  const now = nyClock(nowMs());
  if (now.minutes < 16 * 60 + 20) {
    for (const b of Object.values(book)) {
      if (b.d[b.d.length - 1] !== now.day) continue;
      for (const col of [b.d, b.o, b.h, b.l, b.c, b.v] as unknown[][]) col.pop();
    }
  }
  for (const sym of Object.keys(book)) if (!book[sym].d.length) delete book[sym];
  if (Object.keys(book).length < 2) throw new HttpError(502, `${from} sent back no prices for these tickers. Check the list in your settings, then try again.`);

  const marketDays = new Set<string>();
  for (const b of Object.values(book)) for (const d of b.d) marketDays.add(d);
  const days = [...marketDays].sort();
  const to = days[days.length - 1];

  // A fund whose prices stop well before the newest day (it closed, or its prices came back cut short)
  // is left out, like one that sent nothing. Research on a history that just ends would be wrong without saying so.
  const stopped: { symbol: string; last: string }[] = [];
  const recent = days[Math.max(0, days.length - 6)];
  for (const sym of Object.keys(book)) {
    const lastDay = book[sym].d[book[sym].d.length - 1];
    if (lastDay >= recent) continue;
    stopped.push({ symbol: sym, last: lastDay });
    delete book[sym];
  }
  if (Object.keys(book).length < 2) throw new HttpError(502, `${from}'s prices came back cut short for nearly every ticker. Try the download again in a minute.`);

  // Bitcoin trades every day; it's lined up with the funds by keeping the days the stock market was open.
  if (btc) {
    const keep: Bars = { d: [], o: [], h: [], l: [], c: [], v: [] };
    btc.d.forEach((d, i) => {
      if (!marketDays.has(d)) return;
      keep.d.push(d);
      keep.o.push(btc!.o[i]);
      keep.h.push(btc!.h[i]);
      keep.l.push(btc!.l[i]);
      keep.c.push(btc!.c[i]);
      keep.v.push(btc!.v[i]);
    });
    // The same rule as the funds: a history that just ends isn't studied as if it were whole.
    const lastDay = keep.d[keep.d.length - 1];
    if (lastDay !== undefined && lastDay < recent) stopped.push({ symbol: BITCOIN, last: lastDay });
    else if (keep.d.length) book[BITCOIN] = keep;
  }

  const missing = s.tickers.filter((t) => !book[t] && !stopped.some((x) => x.symbol === t));
  const notes: string[] = [];
  for (const x of stopped) notes.push(`${x.symbol}'s prices stop on ${dayWords(x.last)}, well before the newest day, so it's left out of every step. Download again; if it's still the same, take it off your list.`);
  if (got.feed === "iex") notes.push("These prices come from one exchange (IEX), which is what this Alpaca account is allowed. Opens and closes can be a few cents away from the official ones.");
  if (missing.length) notes.push(`No prices came back for ${list(missing)}. ${missing.length === 1 ? "It's" : "They're"} left out of every step. Check the spelling against ${from}'s list of funds.`);
  for (const [sym, b] of Object.entries(book)) {
    if (addDays(b.d[0], 300) > s.trainFrom) notes.push(`${sym} only has prices from ${b.d[0]}, so its 200-day average isn't ready when training starts.`);
    if (sym === BITCOIN) continue;
    const have = new Set(b.d);
    const gaps = days.filter((d) => d >= b.d[0] && d <= b.d[b.d.length - 1] && !have.has(d)).length;
    if (gaps > 3) notes.push(`${sym} has no price on ${gaps} of the days the market was open.`);
  }
  if (daysBetween(to, now.day) > 5) notes.push(`The newest prices are from ${to}.`);
  if (book[BITCOIN]) notes.push("Bitcoin's day ends in the evening, New York time, a few hours after the funds' day does.");

  const batch = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const symbols = Object.keys(book).sort();
  for (let i = 0; i < symbols.length; i += 6) {
    await Promise.all(symbols.slice(i, i + 6).map((sym) => putRec<PxRec>(PX, pxId(sym), { symbol: sym, batch, ...book[sym] })));
  }
  const meta: DataMeta = {
    at: new Date().toISOString(),
    batch,
    feed: got.feed,
    asked: askedFp(s),
    from: s.dataFrom,
    to,
    symbols: symbols.map((sym) => ({ symbol: sym, first: book[sym].d[0], last: book[sym].d[book[sym].d.length - 1], days: book[sym].d.length })),
    missing,
    stopped,
    notes,
    fp: fingerprint(book),
    pass: missing.length === 0 && stopped.length === 0,
  };
  await putRec(KIND, "data", meta);
  warm = { batch, book };
  // Prices of tickers that are no longer on the list. Only those: never a record this download has just written.
  const old = await listRecs<PxRec>(PX, { limit: 200 });
  await Promise.all(old.filter((r) => !book[r.symbol]).map((r) => deleteRec(PX, pxId(r.symbol))));
  return meta;
}

// ── What each step saves ──────────────────────────────────────

/** A value over time, thinned for drawing. `ref` is what it's compared with, on the same days. */
export interface Curve {
  d: string[];
  v: number[];
  ref?: number[];
}

interface StepBase {
  at: string;
  /** Fingerprint of everything this was built on. */
  basis: string;
  /** Fingerprint of the result. */
  fp: string;
  /** The step's own check. */
  pass: boolean;
}

export interface StudyStep extends StepBase {
  study: Study;
  /** The same study with every price after training cut off came out identical. */
  sealed: boolean;
}

export interface ChecksStep extends StepBase {
  synthetic: SyntheticCheck[];
  guards: { name: string; symbol: string; result: GuardResult }[];
  /** The whole backtest re-run with the future cut off at random dates. */
  replay: { pass: boolean; cuts: number; symbol: string; detail?: string };
}

/** The money settings a run used. A saved run is never repeated, so it says what it ran with. */
export interface Money {
  capital: number;
  costPct: number;
  marginRatePct: number;
}

/** A strategy's one run on the locked test days, as the ledger has it. */
export interface Locked {
  key: string;
  at: string;
  from: string;
  to: string;
  stats: Stats;
  pass: boolean;
  /** It was already in the ledger: this is the saved result, not a new run. */
  reused: boolean;
  curve?: Curve;
  /** The money it ran with. */
  money: Money;
  /** What the settings say now that this run didn't use: other money, or another first locked day. */
  changed?: { money?: boolean; from?: boolean };
}

export interface CoreStep extends StepBase {
  pick: CorePick;
  name: string;
  train: Curve;
  locked?: Locked;
}

export interface IdeaRow {
  key: string;
  symbol: string;
  kind: IdeaKind;
  rule: IdeaRule;
  name: string;
  failed?: Gate;
  train?: Stats;
  neighbors?: Tested[];
  locked?: Locked;
  /** Its value over the training days, with the whole account, for the ones still standing. */
  curve?: Curve;
}

export interface FunnelStep extends StepBase {
  counts: { gate: Gate | "start"; left: number }[];
  ideas: IdeaRow[];
  /** Every idea's training figures, worked out again with each price after the training days cut off. */
  sealed: { checked: number; same: boolean; first?: string };
}

export interface LineupSleeve {
  key: string;
  symbol: string;
  kind: IdeaKind;
  rule: IdeaRule;
  name: string;
  /** Its worst fall in testing, by itself with the whole account, as a fraction. */
  worstDd: number;
  /** How often it traded in testing. */
  tradesPerYear: number;
  /** Return for drawdown on the training days. */
  rd: number;
}

/** What gets traded: the Core, up to three short-term ideas, and the ideas waiting on the bench. */
export interface Lineup {
  at: string;
  /** research: the steps on this screen. The others are changes made later, each one logged. */
  source: "research" | "kill" | "swap" | "rotate";
  coreKey: string;
  core: CoreSpec;
  sleeves: LineupSleeve[];
  /** Half-size positions on jumpy days. */
  volHalf: boolean;
  slotPct: number;
  /** The whole portfolio's worst fall in testing, as a fraction. */
  worstDrop: number;
  /** The Core's own worst fall in testing. */
  coreWorstDd: number;
  bench: LineupSleeve[];
  fp: string;
}

export interface PortfolioStep extends StepBase {
  candidates: number;
  assembly: Assembly;
  train: { stats: Stats; core: Stats; curve: Curve };
  locked?: Locked;
  /** No idea made the Core better, so the portfolio is the Core alone. */
  coreOnly: boolean;
  /** The full portfolio lost money on the locked test days, so the lineup falls back to the Core alone. */
  fellBack: boolean;
  lineup: Lineup;
}

export interface RepickStep extends StepBase {
  key: string;
  ranAt: string;
  reused: boolean;
  /** The money the saved replay ran with, and whether the settings have moved on since. */
  money: Money;
  moneyChanged: boolean;
  quarters: { quarter: string; decided: string; picks: string[] }[];
  from: string;
  to: string;
  withRepicks: Stats;
  coreOnly: Stats;
  curve: Curve;
  proof: { date: string; same: boolean };
  skipped: number;
  /** Repicking each quarter scored better than leaving the Core alone. */
  better: boolean;
}

type Walk = Omit<RepickStep, keyof StepBase | "key" | "ranAt" | "reused" | "money" | "moneyChanged">;

// ── The locked-test ledger ────────────────────────────────────

export interface LedgerEntry {
  key: string;
  what: "core" | "idea" | "lineup" | "walk";
  /** In plain words, for the list. */
  name: string;
  at: string;
  from: string;
  to: string;
  /** Fingerprint of the prices it ran on. */
  data: string;
  /** The money settings it ran with. */
  money?: Money;
  stats: Stats;
  pass: boolean;
  curve?: Curve;
  walk?: Walk;
}

/**
 * A repick asked for as of a date. Its most recent year is read by design,
 * and from the first locked day on that year is made of locked days, so
 * each one is written down the first time it's asked for.
 */
export interface AskEntry {
  key: string;
  at: string;
  /** The day it was asked as of. */
  date: string;
  /** The recent year it read. */
  from: string;
  to: string;
  data: string;
  money: Money;
  picks: string[];
}

interface Ledger {
  entries: Record<string, LedgerEntry>;
  asks?: Record<string, AskEntry>;
}

type Wanted = { key: string; what: LedgerEntry["what"]; name: string; run: () => Pick<LedgerEntry, "from" | "to" | "stats" | "pass" | "curve" | "walk"> };

const moneyOf = (s: Settings): Money => ({ capital: s.capital, costPct: s.costPct, marginRatePct: s.marginRatePct });
const sameMoney = (a: Money, b: Money) => a.capital === b.capital && a.costPct === b.costPct && a.marginRatePct === b.marginRatePct;
/** Which funds a strategy could have chosen from. Part of what makes a quarterly replay, or a repick, the strategy it is. */
const universe = (s: Settings) => fingerprint([...s.tickers].sort());

/**
 * The one door to the locked test days. Anything already in the ledger is
 * handed back as it was saved; only what's missing is run, and it's written
 * down before anyone sees it. A strategy is named by its rules and its
 * funds and by nothing else: not by the first locked day or by the money
 * settings, so changing either can't buy it a second run.
 */
async function lockedOnce(s: Settings, meta: DataMeta, wanted: Wanted[]): Promise<Map<string, { entry: LedgerEntry; reused: boolean }>> {
  const before = (await getRec<Ledger>(KIND, "ledger"))?.entries ?? {};
  const fresh: Record<string, LedgerEntry> = {};
  const at = new Date().toISOString();
  for (const w of wanted) if (!before[w.key] && !fresh[w.key]) fresh[w.key] = { key: w.key, what: w.what, name: w.name, at, data: meta.fp, money: moneyOf(s), ...w.run() };
  let after = before;
  if (Object.keys(fresh).length) {
    const saved = await patchRec<Ledger>(KIND, "ledger", (cur) => {
      const entries = { ...(cur?.entries ?? {}) };
      let added = false;
      for (const [k, e] of Object.entries(fresh)) {
        if (entries[k]) continue;
        entries[k] = e;
        added = true;
      }
      return added ? { ...(cur ?? {}), entries } : undefined;
    });
    after = saved?.entries ?? before;
  }
  // Someone else's run of the same thing may have been written first: theirs stands, and this one is a reuse of it.
  return new Map(wanted.map((w) => [w.key, { entry: after[w.key] ?? fresh[w.key], reused: Boolean(before[w.key]) || (after[w.key] !== undefined && after[w.key].at !== at) }]));
}

function lockedOf(x: { entry: LedgerEntry; reused: boolean }, s: Settings): Locked {
  const e = x.entry;
  const money = e.money ?? moneyOf(s);
  const changed = { ...(sameMoney(money, moneyOf(s)) ? {} : { money: true }), ...(e.from === s.testFrom ? {} : { from: true }) };
  return { key: e.key, at: e.at, from: e.from, to: e.to, stats: e.stats, pass: e.pass, reused: x.reused, curve: e.curve, money, ...(Object.keys(changed).length ? { changed } : {}) };
}

// ── Helpers ───────────────────────────────────────────────────

function curve(dates: string[], values: number[], ref?: number[], max = 260): Curve {
  const a = thin(dates, values, max);
  return ref ? { d: a.d, v: a.v, ref: thin(dates, ref, max).v } : a;
}

/** One run's values on another run's days. */
function onDates(sim: Pick<SimResult, "dates" | "equity">, dates: string[], capital: number): number[] {
  const at = new Map(sim.dates.map((d, i) => [d, sim.equity[i]]));
  let last = capital;
  return dates.map((d) => (last = at.get(d) ?? last));
}

/** The same money simply left in one fund over the same days. */
function holding(bars: Bars, dates: string[], capital: number): number[] {
  const i0 = firstIndexFrom(bars, dates[0] ?? "");
  const base = i0 > 0 ? bars.c[i0 - 1] : bars.o[0];
  const at = new Map(bars.d.map((d, i) => [d, bars.c[i]]));
  let last = capital;
  return dates.map((d) => {
    const c = at.get(d);
    if (c !== undefined && base > 0) last = (capital * c) / base;
    return last;
  });
}

const coreName = (spec: CoreSpec) => `${spec.engine} while it's above its 200-day average, ${spec.safe === CASH ? "cash" : spec.safe} while it isn't`;
const ideaName = (symbol: string, rule: IdeaRule) => `${ruleName(rule)} on ${symbol}`;
const money = (s: Settings) => [s.capital, s.costPct, s.marginRatePct];
const windows = (s: Settings) => [s.trainFrom, s.trainTo, s.testFrom];

/** Needs a few weeks of locked days to mean anything. */
function lockedWindow(s: Settings, meta: DataMeta, book: PriceBook, symbol: string): string {
  const b = book[symbol];
  const n = b ? lastIndexTo(b, meta.to) - firstIndexFrom(b, s.testFrom) + 1 : 0;
  if (n < 40) throw new HttpError(409, `The locked test starts on ${s.testFrom}, but the prices only run to ${meta.to}. It needs at least 40 market days: download newer prices, or move the test's first day in your settings.`);
  return meta.to;
}

/** A result without the parts that differ from one run to the next for no reason of its own: when it ran, and whether the ledger already had it. */
function steady(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(steady);
  if (!v || typeof v !== "object") return v;
  const o: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) if (k !== "at" && k !== "ranAt" && k !== "reused") o[k] = steady(x);
  return o;
}

function finish<T extends object>(basis: string, pass: boolean, payload: T): T & StepBase {
  return { ...payload, at: new Date().toISOString(), basis, pass, fp: fingerprint({ basis, pass, payload: steady(payload) }) };
}

// ── Step 2: the asset study ───────────────────────────────────

function runStudyStep(s: Settings, book: PriceBook, basis: string): StudyStep {
  const symbols = s.tickers.filter((t) => book[t]);
  const study = runStudy(book, symbols, s.trainFrom, s.trainTo);
  // The check: nothing in the study may come from after the last training day.
  const cut: PriceBook = {};
  for (const sym of symbols) cut[sym] = upTo(book[sym], s.trainTo);
  const sealed = fingerprint(study) === fingerprint(runStudy(cut, symbols, s.trainFrom, s.trainTo));
  const r4 = (x: number | null) => (x === null ? null : Math.round(x * 10000) / 10000);
  study.corr.m = study.corr.m.map((row) => row.map(r4));
  return finish(basis, sealed && study.tickers.length >= 2, { study, sealed });
}

// ── Step 3: the engine's honesty checks ───────────────────────

function replayCheck(s: Settings, book: PriceBook, symbol: string): ChecksStep["replay"] {
  const b = book[symbol];
  const a = firstIndexFrom(b, s.trainFrom);
  const z = lastIndexTo(b, s.trainTo);
  if (z - a < 60) return { pass: false, cuts: 0, symbol, detail: `${symbol} doesn't have enough training days to replay.` };
  const input = (bars: Bars, to: string) => ({
    book: { [symbol]: bars },
    from: s.trainFrom,
    to,
    capital: s.capital,
    costPct: s.costPct,
    marginRatePct: s.marginRatePct,
    core: { engine: symbol, safe: CASH, rule: TREND_200 },
    sleeves: [
      { key: "dip", symbol, rule: DIP_BUY },
      { key: "brk", symbol, rule: BREAKOUT },
    ] as SleeveSpec[],
  });
  const full = simulate(input(b, s.trainTo));
  const rand = seeded(13);
  const cuts = 5;
  for (let n = 0; n < cuts; n++) {
    const k = a + 30 + Math.floor(rand() * (z - a - 30));
    const day = b.d[k];
    const part = simulate(input(upTo(b, day), day));
    for (let i = 0; i < part.equity.length; i++) {
      if (part.dates[i] !== full.dates[i] || Math.abs(part.equity[i] - full.equity[i]) > 1e-6) {
        return { pass: false, cuts: n + 1, symbol, detail: `With prices cut off after ${day}, the account's value on ${part.dates[i]} came out different.` };
      }
    }
  }
  return { pass: true, cuts, symbol };
}

function runChecksStep(s: Settings, book: PriceBook, basis: string): ChecksStep {
  const synthetic = syntheticChecks(s.costPct);
  const funds = [...new Set(["SPY", ...s.engines])].filter((t) => book[t]);
  if (!funds.length) throw new HttpError(409, "None of the growth funds has prices. Download prices again, or change the list in your settings.");
  const first = funds[0];
  const guards: ChecksStep["guards"] = funds.map((symbol) => ({ name: "Trend switch: above or below the 200-day average", symbol, result: lookAheadGuard((b) => [trendSeries(TREND_200, b)], book[symbol], { dates: 30, seed: 7, from: 250 }) }));
  for (const rule of [DIP_BUY, BREAKOUT]) {
    guards.push({
      name: `${ruleName(rule)}: its buy and sell signals`,
      symbol: first,
      result: lookAheadGuard(
        (b) => {
          const g = sleeveSignals(rule, b);
          return [g.entry, g.exitBase];
        },
        book[first],
        { dates: 30, seed: 7, from: 250 }
      ),
    });
  }
  const replay = replayCheck(s, book, first);
  return finish(basis, synthetic.every((c) => c.pass) && guards.every((g) => g.result.pass) && replay.pass, { synthetic, guards, replay });
}

// ── Step 4: the Core ──────────────────────────────────────────

async function runCoreStep(s: Settings, meta: DataMeta, book: PriceBook, study: Study, basis: string): Promise<CoreStep> {
  let pick: CorePick;
  try {
    pick = pickCore(book, s, study);
  } catch (err) {
    throw new HttpError(409, err instanceof Error ? err.message : "The Core couldn't be picked.");
  }
  const eb = book[pick.spec.engine];
  const trainRun = coreRun(book, s, pick.spec, s.trainFrom, s.trainTo);
  const train = curve(trainRun.sim.dates, trainRun.sim.equity, holding(eb, trainRun.sim.dates, s.capital));
  let locked: Locked | undefined;
  if (pick.trainPass) {
    const to = lockedWindow(s, meta, book, pick.spec.engine);
    const key = pick.key;
    const got = await lockedOnce(s, meta, [
      {
        key,
        what: "core",
        name: `Core: ${coreName(pick.spec)}`,
        run: () => {
          const r = coreRun(book, s, pick.spec, s.testFrom, to);
          return { from: s.testFrom, to, stats: r.stats, pass: r.stats.ret > 0, curve: curve(r.sim.dates, r.sim.equity, holding(eb, r.sim.dates, s.capital)) };
        },
      },
    ]);
    locked = lockedOf(got.get(key)!, s);
  }
  return finish(basis, pick.trainPass && Boolean(locked?.pass), { pick, name: coreName(pick.spec), train, locked });
}

// ── Step 5: the short-term funnel ─────────────────────────────

async function runFunnelStep(s: Settings, meta: DataMeta, book: PriceBook, study: Study, basis: string): Promise<FunnelStep> {
  const symbols = s.tickers.filter((t) => t !== BITCOIN && book[t]);
  const ideas = funnel(book, s, study, symbols, s.trainFrom, s.trainTo);
  const through = ideas.filter((i) => !i.failed);
  const to = through.length ? lockedWindow(s, meta, book, through[0].symbol) : meta.to;
  const got = await lockedOnce(
    s,
    meta,
    through.map((i) => ({
      key: i.key,
      what: "idea" as const,
      name: ideaName(i.symbol, i.rule),
      run: () => {
        const r = ideaRun(book, s, i.symbol, i.rule, s.testFrom, to);
        return { from: s.testFrom, to, stats: r.stats, pass: r.stats.ret > 0, curve: curve(r.sim.dates, r.sim.equity, undefined, 80) };
      },
    }))
  );
  const rows: IdeaRow[] = ideas.map((i) => {
    const row: IdeaRow = { key: i.key, symbol: i.symbol, kind: i.kind, rule: i.rule, name: ideaName(i.symbol, i.rule), failed: i.failed, train: i.train, neighbors: i.neighbors };
    const l = got.get(i.key);
    if (!i.failed && l) {
      row.locked = lockedOf(l, s);
      i.locked = l.entry.stats;
      if (!l.entry.pass) row.failed = i.failed = "locked";
      const sim = ideaRun(book, s, i.symbol, i.rule, s.trainFrom, s.trainTo).sim;
      row.curve = curve(sim.dates, sim.equity, undefined, 80);
    }
    return row;
  });
  // The check, in two parts. The counts: every gate lets through no more than the one before it.
  // And no peeking: each idea's training figures are worked out again with every price after the
  // training days cut off, and have to come out exactly the same.
  const counts = funnelCounts(ideas);
  const ordered = counts.every((c, k) => k === 0 || c.left <= counts[k - 1].left);
  const cut: PriceBook = {};
  for (const sym of symbols) cut[sym] = upTo(book[sym], s.trainTo);
  const tested = ideas.filter((i) => i.train);
  const leak = tested.find((i) => fingerprint(ideaRun(cut, s, i.symbol, i.rule, s.trainFrom, s.trainTo).stats) !== fingerprint(i.train));
  const sealed = { checked: tested.length, same: !leak, ...(leak ? { first: ideaName(leak.symbol, leak.rule) } : {}) };
  return finish(basis, ordered && sealed.same, { counts, ideas: rows, sealed });
}

// ── Step 6: the portfolio ─────────────────────────────────────

function sleeveOf(row: IdeaRow): LineupSleeve {
  const t = row.train!;
  const l = row.locked!.stats;
  const years = t.years + l.years;
  return { key: row.key, symbol: row.symbol, kind: row.kind, rule: row.rule, name: row.name, worstDd: Math.max(t.maxDd, l.maxDd), tradesPerYear: years > 0 ? (t.trades + l.trades) / years : 0, rd: t.rd };
}

async function runPortfolioStep(s: Settings, meta: DataMeta, book: PriceBook, core: CoreStep, fun: FunnelStep, basis: string): Promise<PortfolioStep> {
  const spec = core.pick.spec;
  const passed = fun.ideas.filter((i) => !i.failed && i.locked && i.train);
  const candidates: SleeveSpec[] = passed.map((i) => ({ key: i.key, symbol: i.symbol, rule: i.rule }));
  const p = { book, core: spec, capital: s.capital, costPct: s.costPct, marginRatePct: s.marginRatePct };
  const assembly = assemble(p, candidates, s.trainFrom, s.trainTo);
  const chosen = candidates.filter((c) => assembly.chosen.includes(c.key));
  const trainRun = portfolioRun(p, chosen, s.trainFrom, s.trainTo, { volHalf: assembly.volHalf });
  const coreTrain = coreRun(book, s, spec, s.trainFrom, s.trainTo);
  const train = { stats: trainRun.stats, core: coreTrain.stats, curve: curve(trainRun.sim.dates, trainRun.sim.equity, onDates(coreTrain.sim, trainRun.sim.dates, s.capital)) };

  const coreLocked = core.locked!;
  let locked: Locked;
  if (chosen.length) {
    const to = lockedWindow(s, meta, book, spec.engine);
    const key = `lineup:${core.pick.key}+${[...assembly.chosen].sort().join("+")}${assembly.volHalf ? "+half" : ""}`;
    const got = await lockedOnce(s, meta, [
      {
        key,
        what: "lineup",
        name: `Portfolio: the Core with ${list(chosen.map((c) => ideaName(c.symbol, c.rule as IdeaRule)))}${assembly.volHalf ? ", half size on jumpy days" : ""}`,
        run: () => {
          const r = portfolioRun(p, chosen, s.testFrom, to, { volHalf: assembly.volHalf });
          const alone = coreRun(book, s, spec, s.testFrom, to);
          return { from: s.testFrom, to, stats: r.stats, pass: r.stats.ret > 0, curve: curve(r.sim.dates, r.sim.equity, onDates(alone.sim, r.sim.dates, s.capital)) };
        },
      },
    ]);
    locked = lockedOf(got.get(key)!, s);
  } else {
    // The Core alone has already had its one run.
    locked = { ...coreLocked, reused: true };
  }
  const fellBack = chosen.length > 0 && !locked.pass;
  const live = fellBack ? [] : chosen;
  const rows = new Map(passed.map((i) => [i.key, i]));
  const sleeves = live.map((c) => sleeveOf(rows.get(c.key)!));
  const bench = passed.filter((i) => !live.some((c) => c.key === i.key)).map(sleeveOf);
  const coreWorstDd = Math.max(core.pick.train.maxDd, coreLocked.stats.maxDd);
  const body = {
    source: "research" as const,
    coreKey: core.pick.key,
    core: spec,
    sleeves,
    volHalf: live.length > 0 && assembly.volHalf,
    slotPct: SLOT_PCT,
    worstDrop: live.length ? Math.max(trainRun.stats.maxDd, locked.stats.maxDd) : coreWorstDd,
    coreWorstDd,
    bench,
  };
  const lineup: Lineup = { ...body, at: new Date().toISOString(), fp: fingerprint(body) };
  return finish(basis, (fellBack ? coreLocked.pass : locked.pass) && core.pass, { candidates: candidates.length, assembly, train, locked, coreOnly: !chosen.length, fellBack, lineup });
}

// ── Step 7: the quarterly repick, walked forward ──────────────

const repickSettings = (s: Settings) => ({ tickers: s.tickers, capital: s.capital, costPct: s.costPct, marginRatePct: s.marginRatePct });

async function runRepickStep(s: Settings, meta: DataMeta, book: PriceBook, core: CoreStep, basis: string): Promise<RepickStep> {
  const spec = core.pick.spec;
  const quarter = quarterEnds(meta.to, 1)[0];
  // One replay for each quarter-end, Core and list of funds: a replay on other funds is another strategy, and says so.
  const key = `walk:${core.pick.key}@${quarter}#${universe(s)}`;
  const funds = s.tickers.filter((t) => t !== BITCOIN && book[t]).length;
  const got = await lockedOnce(s, meta, [
    {
      key,
      what: "walk",
      name: `Quarterly repicks up to ${dayWords(quarter)} across ${funds} funds, against the Core alone`,
      run: () => {
        let wf;
        try {
          wf = walkForward(book, repickSettings(s), spec, 11);
        } catch (err) {
          throw new HttpError(409, err instanceof Error ? err.message : "The quarterly repick couldn't be replayed.");
        }
        const walk: Walk = {
          quarters: wf.quarters,
          from: wf.from,
          to: wf.to,
          withRepicks: wf.withRepicks,
          coreOnly: wf.coreOnly,
          curve: curve(wf.dates, wf.equity, onDates({ dates: wf.coreDates, equity: wf.coreEquity }, wf.dates, s.capital)),
          proof: wf.proof,
          skipped: wf.skipped,
          better: wf.withRepicks.rd > wf.coreOnly.rd,
        };
        return { from: wf.from, to: wf.to, stats: wf.withRepicks, pass: wf.proof.same, walk };
      },
    },
  ]);
  const x = got.get(key)!;
  const ran = x.entry.money ?? moneyOf(s);
  return finish(basis, x.entry.pass, { key, ranAt: x.entry.at, reused: x.reused, money: ran, moneyChanged: !sameMoney(ran, moneyOf(s)), ...x.entry.walk! });
}

/** A repick as of a date, and whether it had to be written in the ledger. */
export interface Asked {
  repick: Repick;
  /** Its recent year reaches into the locked days, so it's on the record. reused: it was asked for before, and this is that saved answer. */
  recorded?: { at: string; reused: boolean; moneyChanged: boolean };
}

const askId = (key: string) => fingerprint(["ask", key]);

/**
 * The repick as of any date: which ideas would get the places, from prices
 * up to that day and nothing after. A repick reads its most recent year by
 * design. When that year reaches into the locked days the ask goes in the
 * ledger before anyone sees the answer, and asking again for the same day
 * and the same funds hands back what was saved.
 */
export async function repickAt(date: unknown): Promise<Asked> {
  const saved = await loadSaved();
  if (!saved.data) throw new HttpError(409, "Download prices first.");
  if (!validDay(date)) throw new HttpError(400, "Dates look like 2024-03-08.");
  const s = saved.settings;
  const book = await loadBook(saved.data);
  const ref = book[s.engines.find((e) => book[e]) ?? ""] ?? Object.values(book)[0];
  const ix = lastIndexTo(ref, date);
  const earliest = addDays(shiftYears(ref.d[0], 3), 300);
  if (ix < 0 || ref.d[ix] < earliest) throw new HttpError(400, `A repick looks back three years and needs ten more months for the long averages, so the earliest date these prices allow is ${earliest}.`);
  const day = ref.d[ix];
  if (day < s.testFrom) return { repick: repick(book, repickSettings(s), day) };

  const key = `ask:${day}#${universe(s)}`;
  const answer = async (entry: AskEntry): Promise<Asked | undefined> => {
    const rec = await getRec<{ repick: Repick }>(ASK, askId(key));
    return rec ? { repick: rec.repick, recorded: { at: entry.at, reused: true, moneyChanged: !sameMoney(entry.money, moneyOf(s)) } } : undefined;
  };
  const had = saved.ledger.asks?.[key];
  if (had) {
    const kept = await answer(had);
    if (kept) return kept;
  }
  const r = repick(book, repickSettings(s), day);
  const at = new Date().toISOString();
  const mine: AskEntry = { key, at, date: day, from: r.checkFrom, to: r.checkTo, data: saved.data.fp, money: moneyOf(s), picks: r.picks };
  const led = await patchRec<Ledger>(KIND, "ledger", (cur) => (cur?.asks?.[key] ? undefined : { entries: cur?.entries ?? {}, asks: { ...(cur?.asks ?? {}), [key]: mine } }));
  const stands = led?.asks?.[key] ?? mine;
  if (stands.at !== at) {
    // Asked for at the same moment from somewhere else, or written earlier without its answer: the entry that's there stands.
    const kept = await answer(stands);
    if (kept) return kept;
  }
  await putRec(ASK, askId(key), { key, at: stands.at, repick: r });
  return { repick: r, recorded: { at: stands.at, reused: stands.at !== at, moneyChanged: false } };
}

// ── What's saved, and what state each step is in ──────────────

export type StepId = "download" | "study" | "checks" | "core" | "funnel" | "portfolio" | "repick";
export const STEP_IDS: StepId[] = ["download", "study", "checks", "core", "funnel", "portfolio", "repick"];

interface Saved {
  settings: Settings;
  data?: DataMeta;
  study?: StudyStep;
  checks?: ChecksStep;
  core?: CoreStep;
  funnel?: FunnelStep;
  portfolio?: PortfolioStep;
  repick?: RepickStep;
  ledger: Ledger;
  lineup?: Lineup;
}

async function loadSaved(): Promise<Saved> {
  const [settings, data, study, checks, core, fun, portfolio, rp, ledger, lineup] = await Promise.all([
    getSettings(),
    getRec<DataMeta>(KIND, "data"),
    getRec<StudyStep>(KIND, "study"),
    getRec<ChecksStep>(KIND, "checks"),
    getRec<CoreStep>(KIND, "core"),
    getRec<FunnelStep>(KIND, "funnel"),
    getRec<PortfolioStep>(KIND, "portfolio"),
    getRec<RepickStep>(KIND, "repick"),
    getRec<Ledger>(KIND, "ledger"),
    getRec<Lineup>(KIND, "lineup"),
  ]);
  return { settings, data, study, checks, core, funnel: fun, portfolio, repick: rp, ledger: ledger ?? { entries: {} }, lineup };
}

export interface StepState {
  id: StepId;
  /** blocked: something before it is missing. ready: never run. done: run on what's there now. stale: run on older prices, settings or steps. */
  state: "blocked" | "ready" | "done" | "stale";
  canRun: boolean;
  /** Why it can't run, or why it's out of date. */
  why?: string;
  pass?: boolean;
  at?: string;
  fp?: string;
}

type Plan = { basis?: string; why?: string };

/** What has to be run, or run again, before a step that's built on it. Undefined when nothing does. */
function runFirst(parts: { name: string; plural?: boolean; ran: boolean; current: boolean }[]): string | undefined {
  const missing = parts.filter((p) => !p.current);
  if (!missing.length) return undefined;
  const names = list(missing.map((p) => p.name));
  if (missing.some((p) => !p.ran)) return `Run ${names} first.`;
  const many = missing.length > 1 || missing[0].plural === true;
  return `${names[0].toUpperCase()}${names.slice(1)} ${many ? "are" : "is"} out of date. Run ${many ? "them" : "it"} again first.`;
}

/** What each step would be built on right now. Missing: it can't run yet, and `why` says what's in the way. */
function plan(v: Saved): Record<StepId, Plan> {
  const s = v.settings;
  const data = v.data;
  // The prices have to cover what the settings ask for: every ticker on the list was asked for
  // (it has prices, or is known to have none), and the first day is no earlier than what was downloaded.
  const known = new Set<string>([...(data?.symbols.map((x) => x.symbol) ?? []), ...(data?.missing ?? []), ...(data?.stopped ?? []).map((x) => x.symbol)]);
  const dataOk = Boolean(data) && s.tickers.every((t) => known.has(t)) && s.dataFrom >= data!.from;
  const none: Plan = { why: data ? "Your settings ask for prices that haven't been downloaded yet. Download prices again first." : "Download prices first." };
  const study: Plan = dataOk ? { basis: fingerprint(["study", data!.fp, s.tickers, s.trainFrom, s.trainTo]) } : none;
  const checks: Plan = dataOk ? { basis: fingerprint(["checks", data!.fp, s.costPct, s.engines, money(s), s.trainFrom, s.trainTo]) } : none;
  const studyNow = v.study && v.study.basis === study.basis ? v.study : undefined;
  const checksNow = v.checks && v.checks.basis === checks.basis ? v.checks : undefined;

  const first = runFirst([
    { name: "the asset study", ran: Boolean(v.study), current: Boolean(studyNow) },
    { name: "the honesty checks", plural: true, ran: Boolean(v.checks), current: Boolean(checksNow) },
  ]);
  let built: Plan;
  if (!dataOk) built = none;
  else if (first || !studyNow || !checksNow) built = { why: first };
  else if (!studyNow.pass) built = { why: "The asset study didn't pass its check, so nothing can be built on it yet." };
  else if (!checksNow.pass) built = { why: "The backtest didn't pass its honesty checks, so nothing it says can be trusted yet." };
  else built = {};
  const core: Plan = built.why ? built : { basis: fingerprint(["core", studyNow!.fp, checksNow!.fp, s.engines, s.safes, money(s), windows(s)]) };
  const fun: Plan = built.why ? built : { basis: fingerprint(["funnel", studyNow!.fp, checksNow!.fp, s.tickers, money(s), windows(s)]) };
  const coreNow = v.core && v.core.basis === core.basis ? v.core : undefined;
  const funNow = v.funnel && v.funnel.basis === fun.basis ? v.funnel : undefined;

  const needCore: Plan = built.why ? built : !coreNow ? { why: v.core ? "The Core is out of date. Run its step again first." : "Pick the Core first." } : !coreNow.pass ? { why: "The Core didn't pass its tests, so there's nothing to build on. Its card says which test it failed." } : {};
  const portfolio: Plan = needCore.why ? needCore : !funNow ? { why: v.funnel ? "The short-term funnel is out of date. Run it again first." : "Run the short-term funnel first." } : { basis: fingerprint(["portfolio", coreNow!.fp, funNow.fp]) };
  const rp: Plan = needCore.why ? needCore : { basis: fingerprint(["repick", coreNow!.fp, data!.fp, s.tickers, money(s)]) };
  const blocked = pricesBlocked();
  const keys: Plan = blocked ? { why: blocked } : { basis: askedFp(s) };
  return { download: keys, study, checks, core, funnel: fun, portfolio, repick: rp };
}

function states(v: Saved): StepState[] {
  const p = plan(v);
  const results: Record<StepId, { basis: string; pass: boolean; at: string; fp: string } | undefined> = {
    download: v.data ? { basis: v.data.asked, pass: v.data.pass, at: v.data.at, fp: v.data.fp } : undefined,
    study: v.study,
    checks: v.checks,
    core: v.core,
    funnel: v.funnel,
    portfolio: v.portfolio,
    repick: v.repick,
  };
  return STEP_IDS.map((id) => {
    const r = results[id];
    const { basis, why } = p[id];
    // Prices stay "done" when the list hasn't changed, even though the keys aren't needed to look at them.
    const current = r && (id === "download" ? r.basis === askedFp(v.settings) : basis !== undefined && r.basis === basis);
    if (r && current) return { id, state: "done", canRun: basis !== undefined, pass: r.pass, at: r.at, fp: r.fp, why: basis === undefined ? why : undefined };
    if (r) return { id, state: "stale", canRun: basis !== undefined, pass: r.pass, at: r.at, fp: r.fp, why: why ?? (id === "download" ? "Your list of tickers or the first day has changed since these were downloaded." : "The prices, the settings or an earlier step have changed since this ran.") };
    return { id, state: basis !== undefined ? "ready" : "blocked", canRun: basis !== undefined, why };
  });
}

// ── The view, and running a step ──────────────────────────────

export interface LabView {
  keys: {
    /** Prices can be downloaded: Tiingo's key is saved, or a paper account's Alpaca keys. */
    ready: boolean;
    /** Alpaca's saved keys are a real-money account's. Nothing here uses them, and the bot won't run on them. */
    live: boolean;
    /** Where prices come from now. */
    source?: PriceSource;
    /** Where the paper bot's orders go: Alpaca's paper account when its keys are saved, otherwise the practice account. */
    account: AccountKind;
    /** What's saved in the hosting's settings, checked without reading it. */
    tiingo: boolean;
    alpaca: boolean;
    /** What Tiingo last said about its key with this version of the app: it answered, or it turned the key away. */
    tiingoCheck?: TiingoCheck;
  };
  settings: Settings;
  settingsFp: string;
  isDefault: boolean;
  data?: DataMeta & { ageDays: number };
  steps: StepState[];
  study?: StudyStep;
  checks?: ChecksStep;
  core?: CoreStep;
  funnel?: FunnelStep;
  portfolio?: PortfolioStep;
  repick?: RepickStep;
  /** Every use of the locked test days, newest first. */
  ledger: Omit<LedgerEntry, "curve" | "walk">[];
  /** Every repick asked for as of a day on or after the first locked one, newest first. */
  asks: AskEntry[];
  lineup?: Lineup;
}

async function viewOf(v: Saved): Promise<LabView> {
  const said = tiingoReady() ? await tiingoCheck().catch(() => undefined) : undefined;
  const ledger = Object.values(v.ledger.entries)
    .map((e) => ({ key: e.key, what: e.what, name: e.name, at: e.at, from: e.from, to: e.to, data: e.data, money: e.money, stats: e.stats, pass: e.pass }))
    .sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
  const asks = Object.values(v.ledger.asks ?? {}).sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
  return {
    keys: { ready: !pricesBlocked(), live: alpacaLiveKey(), source: priceSource(), account: accountKind(), tiingo: tiingoReady(), alpaca: alpacaReady(), ...(said ? { tiingoCheck: said } : {}) },
    settings: v.settings,
    settingsFp: fingerprint(v.settings),
    isDefault: fingerprint(v.settings) === fingerprint(defaultSettings()),
    data: v.data ? { ...v.data, ageDays: Math.max(0, daysBetween(v.data.to, nyClock(nowMs()).day)) } : undefined,
    steps: states(v),
    study: v.study,
    checks: v.checks,
    core: v.core,
    funnel: v.funnel,
    portfolio: v.portfolio,
    repick: v.repick,
    ledger,
    asks,
    lineup: v.lineup,
  };
}

export async function labView(): Promise<LabView> {
  return viewOf(await loadSaved());
}

/** Runs one step, saves it with its check and fingerprint, and returns the screen's view. */
export async function runStep(id: unknown): Promise<LabView> {
  if (typeof id !== "string" || !STEP_IDS.includes(id as StepId)) throw new HttpError(400, "Unknown step");
  const step = id as StepId;
  const v = await loadSaved();
  const { basis, why } = plan(v)[step];
  if (basis === undefined) throw new HttpError(409, why ?? "That step can't run yet.");
  const s = v.settings;
  if (step === "download") {
    v.data = await soleDownload(() => runDownload(s));
    return viewOf(v);
  }
  const meta = v.data!;
  const book = await loadBook(meta);
  if (step === "study") await putRec(KIND, "study", (v.study = runStudyStep(s, book, basis)));
  else if (step === "checks") await putRec(KIND, "checks", (v.checks = runChecksStep(s, book, basis)));
  else if (step === "core") await putRec(KIND, "core", (v.core = await runCoreStep(s, meta, book, v.study!.study, basis)));
  else if (step === "funnel") await putRec(KIND, "funnel", (v.funnel = await runFunnelStep(s, meta, book, v.study!.study, basis)));
  else if (step === "portfolio") {
    v.portfolio = await runPortfolioStep(s, meta, book, v.core!, v.funnel!, basis);
    await putRec(KIND, "portfolio", v.portfolio);
    // What research proposes becomes what's traded only while nothing is being traded yet.
    // Once the paper bot has started, the lineup changes through its own logged rules and nothing else.
    const bot = await getRec<{ startedAt?: string }>(KIND, "bot");
    if (!bot?.startedAt) await putRec(KIND, "lineup", (v.lineup = v.portfolio.lineup));
  } else await putRec(KIND, "repick", (v.repick = await runRepickStep(s, meta, book, v.core!, basis)));
  // The ledger may have grown.
  v.ledger = (await getRec<Ledger>(KIND, "ledger")) ?? v.ledger;
  return viewOf(v);
}

/** For the paper bot and the weekly review: the prices research was done on. */
export async function researchBook(): Promise<{ meta: DataMeta; book: PriceBook } | undefined> {
  const meta = await getRec<DataMeta>(KIND, "data");
  return meta ? { meta, book: await loadBook(meta) } : undefined;
}

export async function getLineup(): Promise<Lineup | undefined> {
  return getRec<Lineup>(KIND, "lineup");
}
