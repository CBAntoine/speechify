import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { costsCheck, lookAheadGuard, syntheticChecks } from "../src/lib/trading/checks.ts";
import { clockWords, nyClock, nyDay } from "../src/lib/trading/clock.ts";
import { simulate, stats, thin, type SleeveSpec } from "../src/lib/trading/engine.ts";
import { fingerprint } from "../src/lib/trading/fingerprint.ts";
import { changes, correlation, ema, median, rollMax, rollMedian, rollMin, rollStd, rsi, seeded, sma } from "../src/lib/trading/indicators.ts";
import { quarterEnds, repick, repickProof, shiftYears, walkForward } from "../src/lib/trading/repick.ts";
import { assemble, funnel, funnelCounts, GATES, ideaRun, MIN_PROFIT_FACTOR, MIN_TRADES, pickCore, SAFE_MAX_CORR } from "../src/lib/trading/research.ts";
import { BREAKOUT, coreKey, DIP_BUY, exitNow, highVol, ruleParts, sleeveKey, sleeveSignals, TREND_200, trendSeries, type BreakoutRule } from "../src/lib/trading/signals.ts";
import { runStudy } from "../src/lib/trading/study.ts";
import { addDays, BITCOIN, bookUpTo, CASH, cleanSettings, daysBetween, defaultSettings, firstIndexFrom, lastIndexTo, readNumber, upTo, validDay, type Bars } from "../src/lib/trading/types.ts";
import { compactUsd, compactUsdFor, dayWords, GATE_WORDS, ideaWords, listWords, monthWords, pct, price, quarterWords, ratio, signedPct, togetherWords, usd } from "../src/lib/trading/words.ts";
import { makeMarket, weekdays } from "./fixtures/market.ts";

const near = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

/** Bars from rows of [open, high, low, close], on consecutive weekdays. */
function bars(rows: [number, number, number, number][], from = "2024-01-01"): Bars {
  const d = weekdays(from, addDays(from, rows.length * 2 + 10)).slice(0, rows.length);
  return { d, o: rows.map((r) => r[0]), h: rows.map((r) => r[1]), l: rows.map((r) => r[2]), c: rows.map((r) => r[3]), v: rows.map(() => 1000) };
}

/** A flat day at one price. */
const flat = (p: number): [number, number, number, number] => [p, p, p, p];

const market = makeMarket();
const settings = defaultSettings();
const last = market.SPY.d[market.SPY.d.length - 1];

// ── Indicators ────────────────────────────────────────────────

test("averages: simple and weighted", () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3).slice(2), [2, 3, 4]);
  assert.ok(sma([1, 2, 3, 4, 5], 3).slice(0, 2).every(Number.isNaN));
  const e = ema([1, 2, 3, 4, 5], 3);
  assert.ok(Number.isNaN(e[1]));
  assert.deepEqual(e.slice(2), [2, 3, 4]);
});

test("a moving average doesn't depend on where the price history starts", () => {
  // Prices to four decimals, like the broker's. A running total would carry rounding from every
  // earlier day, so the same window could come out a hair apart on a longer and a shorter history,
  // and a price exactly on its average would fall on different sides in the backtest and the bot.
  const rand = seeded(9);
  const x = Array.from({ length: 1500 }, () => Math.round((300 + 400 * rand()) * 10000) / 10000);
  for (const n of [5, 50, 200]) {
    const whole = sma(x, n);
    for (const start of [1, 7, 333, 1000]) {
      const part = sma(x.slice(start), n);
      for (let i = n - 1; i < part.length; i++) assert.equal(part[i], whole[i + start], `the ${n}-day average on day ${i + start}`);
    }
  }
  // A gap in the prices only blanks the windows it's in.
  const gap = sma([1, NaN, 3, 4, 5], 2);
  assert.ok(Number.isNaN(gap[1]) && Number.isNaN(gap[2]));
  assert.deepEqual(gap.slice(3), [3.5, 4.5]);
});

test("RSI: all gains is 100, all losses is 0, and a worked example", () => {
  assert.equal(rsi([1, 2, 3, 4], 2)[3], 100);
  assert.equal(rsi([4, 3, 2, 1], 2)[3], 0);
  const r = rsi([10, 11, 10.5, 10.8], 2);
  assert.ok(Number.isNaN(r[1]));
  near(r[2], 100 - 100 / 3, 1e-9);
  near(r[3], 100 - 100 / (1 + 0.4 / 0.125), 1e-9);
});

test("rolling highs, lows, spread and middle", () => {
  const x = [3, 1, 4, 1, 5, 9, 2, 6];
  assert.deepEqual(rollMax(x, 3).slice(2), [4, 4, 5, 9, 9, 9]);
  assert.deepEqual(rollMin(x, 3).slice(2), [1, 1, 1, 1, 2, 2]);
  near(rollStd([NaN, 1, 2, 3], 3)[3], 1);
  assert.ok(Number.isNaN(rollStd([NaN, 1, 2, 3], 3)[2]));
  // The fast rolling middle agrees with sorting each window.
  const rand = seeded(5);
  const y = [NaN, ...Array.from({ length: 400 }, () => Math.round(rand() * 50))];
  const fast = rollMedian(y, 21);
  for (let i = 0; i < y.length; i++) {
    const win = y.slice(Math.max(0, i - 20), i + 1);
    if (win.length < 21 || win.some(Number.isNaN)) assert.ok(Number.isNaN(fast[i]));
    else assert.equal(fast[i], median(win));
  }
});

test("correlation and the repeatable random stream", () => {
  const rand = seeded(1);
  const x = Array.from({ length: 50 }, () => rand());
  near(correlation(x, x.map((v) => 2 * v + 1)), 1, 1e-9);
  near(correlation(x, x.map((v) => -v)), -1, 1e-9);
  assert.ok(Number.isNaN(correlation(x.slice(0, 10), x.slice(0, 10))));
  assert.deepEqual(Array.from({ length: 5 }, seeded(42)), Array.from({ length: 5 }, seeded(42)));
  assert.ok(Number.isNaN(changes([1, 2])[0]));
  near(changes([1, 2])[1], 1);
});

// ── Settings and dates ────────────────────────────────────────

test("settings: the guide's block, and what gets refused", () => {
  const s = defaultSettings();
  assert.equal(s.tickers.length, 24);
  assert.ok(s.tickers.includes(BITCOIN));
  assert.equal(s.capital, 100_000);
  assert.equal(s.costPct, 0.05);
  assert.deepEqual([s.trainFrom, s.trainTo, s.testFrom], ["2022-01-01", "2024-12-31", "2025-01-01"]);
  assert.deepEqual(cleanSettings({}, s), s);
  assert.deepEqual(cleanSettings({ tickers: "spy, qqq  btc" }, { ...s, engines: ["SPY"], safes: [] }).tickers, ["SPY", "QQQ", BITCOIN]);
  // A fund the Core may use is always studied too.
  assert.ok(cleanSettings({ engines: "VTI" }, s).tickers.includes("VTI"));
  assert.throws(() => cleanSettings({ tickers: "SPY, $$$" }, s), /isn't a ticker/);
  assert.throws(() => cleanSettings({ engines: [BITCOIN] }, s), /Bitcoin/);
  assert.throws(() => cleanSettings({ safes: ["SPY"] }, s), /not both/);
  assert.throws(() => cleanSettings({ testFrom: "2023-01-01" }, s), /in order/);
  assert.throws(() => cleanSettings({ dataFrom: "2021-12-01" }, s), /14 months/);
  assert.throws(() => cleanSettings({ capital: 5 }, s), /Starting money/);
  assert.throws(() => cleanSettings({ trainFrom: "2022-13-01" }, s), /Dates/);
  assert.equal(cleanSettings({ capital: "$250,000", costPct: "0.1" }, s).capital, 250_000);
});

test("settings: what a typed number means, and what isn't one", () => {
  const s = defaultSettings();
  assert.equal(readNumber("250,000"), 250_000);
  assert.equal(readNumber("$1,250,000.50"), 1_250_000.5);
  assert.equal(readNumber("0.05 %"), 0.05);
  assert.equal(readNumber(".5"), 0.5);
  // One comma that isn't a thousands comma is a decimal point.
  assert.equal(readNumber("0,1"), 0.1);
  assert.equal(readNumber("1,5"), 1.5);
  assert.equal(readNumber("0,100"), 0.1);
  assert.equal(readNumber("0,05"), 0.05);
  for (const bad of ["0x1", "1e3", "-5", "1.2.3", "1,2,3", "ten", "1 000,5,2"]) assert.ok(Number.isNaN(readNumber(bad)), bad);
  // Typed with a decimal comma, a cost is what was meant, not ten times it.
  assert.equal(cleanSettings({ costPct: "0,1" }, s).costPct, 0.1);
  assert.equal(cleanSettings({ marginRatePct: "1,5" }, s).marginRatePct, 1.5);
  assert.throws(() => cleanSettings({ capital: "250,5" }, s), /Starting money must be between/);
  // A field left blank keeps what was saved; it doesn't become zero.
  assert.equal(cleanSettings({ costPct: " " }, s).costPct, 0.05);
  assert.equal(cleanSettings({ costPct: "%" }, s).costPct, 0.05);
  assert.equal(cleanSettings({ costPct: 0 }, s).costPct, 0);
  assert.throws(() => cleanSettings({ costPct: "0x1" }, s), /isn't a number this can read/);
  assert.throws(() => cleanSettings({ capital: "lots" }, s), /Starting money: "lots" isn't a number/);
});

test("settings: cash is never a ticker, lists stop at their limit, and the locked test can't start in the future", () => {
  const s = defaultSettings();
  // "cash, SHY, ..." is how people write the safe choices. Cash is always one of them, so the word is dropped.
  const safe = cleanSettings({ safes: "cash, SHY, IEF, TLT, GLD" }, s);
  assert.deepEqual(safe.safes, ["SHY", "IEF", "TLT", "GLD"]);
  assert.ok(!safe.tickers.includes(CASH));
  assert.ok(!cleanSettings({ tickers: "SPY, QQQ, Cash, GLD" }, { ...s, engines: ["SPY"], safes: ["GLD"] }).tickers.includes(CASH));
  assert.deepEqual(cleanSettings({ safes: "cash" }, s).safes, []);
  assert.throws(() => cleanSettings({ engines: "cash" }, s), /at least one fund the Core can grow with/);
  // The list emptied isn't quietly swapped for something else.
  assert.throws(() => cleanSettings({ tickers: "" }, s), /at least one ticker/);
  assert.throws(() => cleanSettings({ tickers: " , ;" }, s), /at least one ticker/);
  // Too long a list is turned away as soon as it's too long, however long it is.
  const many = Array.from({ length: 200_000 }, (_, i) => `T${i.toString(36).toUpperCase()}`);
  const t0 = Date.now();
  assert.throws(() => cleanSettings({ tickers: many }, s), /more than 40 tickers/);
  assert.throws(() => cleanSettings({ tickers: many.join(",") }, s), /more than 40 tickers/);
  assert.ok(Date.now() - t0 < 1500, "refused at once");
  assert.equal(cleanSettings({ tickers: Array.from({ length: 5000 }, () => "spy").concat("QQQ") }, { ...s, engines: ["SPY"], safes: [] }).tickers.length, 2);
  // The first locked day: today or earlier, when today is known.
  assert.throws(() => cleanSettings({ testFrom: "2031-01-01" }, s, "2026-12-07"), /can't start in the future/);
  assert.equal(cleanSettings({ testFrom: "2026-12-07" }, s, "2026-12-07").testFrom, "2026-12-07");
  assert.equal(cleanSettings({ testFrom: "2031-01-01" }, s).testFrom, "2031-01-01");
});

test("dates and cutting prices off at a day", () => {
  assert.ok(validDay("2024-02-29"));
  assert.ok(!validDay("2023-02-29"));
  assert.equal(daysBetween("2024-12-31", "2025-01-02"), 2);
  assert.equal(addDays("2024-02-28", 2), "2024-03-01");
  const b = bars([flat(1), flat(2), flat(3), flat(4)]);
  assert.equal(upTo(b, b.d[1]).c.length, 2);
  assert.equal(upTo(b, "2030-01-01"), b);
  assert.equal(firstIndexFrom(b, b.d[2]), 2);
  assert.equal(firstIndexFrom(b, "2030-01-01"), 4);
  assert.equal(lastIndexTo(b, b.d[2]), 2);
  assert.equal(lastIndexTo(b, "2000-01-01"), -1);
  assert.equal(bookUpTo({ A: b }, b.d[0]).A.d.length, 1);
});

test("New York time, summer and winter", () => {
  const winter = nyClock(Date.parse("2026-12-07T00:30:00Z"));
  assert.deepEqual([winter.day, winter.hour, winter.minute, winter.weekday], ["2026-12-06", 19, 30, 0]);
  const summer = nyClock(Date.parse("2026-07-01T23:15:00Z"));
  assert.deepEqual([summer.day, summer.minutes, summer.weekday], ["2026-07-01", 19 * 60 + 15, 3]);
  // The broker stamps a daily bar with New York's midnight, which is the evening before in UTC terms only in name.
  assert.equal(nyDay("2023-09-29T04:00:00Z"), "2023-09-29");
  assert.equal(nyDay("2023-12-29T05:00:00Z"), "2023-12-29");
  assert.equal(clockWords(19 * 60 + 5), "7:05 PM");
  assert.equal(clockWords(9 * 60 + 35), "9:35 AM");
});

test("fingerprints: the same thing gives the same code", () => {
  assert.equal(fingerprint({ a: 1, b: [1, 2] }), fingerprint({ b: [1, 2], a: 1 }));
  assert.notEqual(fingerprint({ a: 1 }), fingerprint({ a: 1.0001 }));
  assert.equal(fingerprint({ a: 1, skip: undefined }), fingerprint({ a: 1 }));
  assert.match(fingerprint("x"), /^[0-9a-f]{10}$/);
});

// ── Signals ───────────────────────────────────────────────────

test("the trend line: unknown until there's history, then above or not", () => {
  const b = bars([flat(10), flat(11), flat(12), flat(9), flat(9)]);
  assert.deepEqual(trendSeries({ kind: "sma", n: 3 }, b), [null, null, true, false, false]);
  assert.deepEqual(trendSeries({ kind: "cross", fast: 2, slow: 3 }, b), [null, null, true, false, false]);
});

test("Breakout: buys a new high in an uptrend, sells a new low or a lost trend", () => {
  const rule: BreakoutRule = { type: "breakout", high: 3, exitLow: 2, trend: 2, stopPct: 10 };
  const b = bars([flat(10), flat(10), flat(10), flat(11), flat(10.5), flat(12), flat(11.9), flat(9)]);
  const s = sleeveSignals(rule, b);
  // Day 3 closes above the three days before it; day 5 too. Day 4 is higher than nothing new.
  assert.deepEqual(s.entry, [false, false, false, true, false, true, false, false]);
  // A close under the 2-day average (any down day) or under the two days before.
  assert.deepEqual(s.exitBase, [false, false, false, false, true, false, true, true]);
  assert.equal(s.stopPct, 10);
  assert.equal(exitNow(s, 4, 1), "signal");
  assert.equal(exitNow(s, 5, 99), null);
});

test("Dip Buy: buys a sharp drop above the long average, sells the bounce or after ten days", () => {
  // 210 slowly rising days, then two hard down days that stay above the 200-day average.
  const rows: [number, number, number, number][] = [];
  for (let i = 0; i < 210; i++) rows.push(flat(100 + i * 0.5));
  rows.push(flat(203), flat(201), flat(202), flat(206));
  const b = bars(rows, "2023-01-02");
  const s = sleeveSignals(DIP_BUY, b);
  assert.ok(!s.entry[209]);
  assert.ok(s.entry[211], "two down days in an uptrend");
  assert.ok(!s.exitBase[211]);
  assert.ok(s.exitBase[213], "a close back above the 5-day average");
  assert.equal(exitNow(s, 212, 10), "time");
  assert.equal(exitNow(s, 212, 9), null);
  // The same drop under the long average is not bought.
  const low = bars([...rows.slice(0, 210).map((r) => flat(400 - r[3])), flat(190), flat(185)], "2023-01-02");
  assert.ok(!sleeveSignals(DIP_BUY, low).entry[211]);
});

test("names that never change, and the seven parts in plain words", () => {
  assert.equal(sleeveKey("XLK", DIP_BUY), "dip:XLK:r10:m5:d10:s8:t200");
  assert.equal(sleeveKey("SMH", BREAKOUT), "brk:SMH:h50:l20:s10:t200");
  assert.equal(coreKey("SPY", "GLD", TREND_200), "core:SPY>GLD:sma200");
  assert.deepEqual(
    ruleParts("XLK", DIP_BUY).map((p) => p.part),
    ["Market", "Setup", "Filter", "Entry", "Exit", "Stop", "Size"]
  );
  assert.match(ruleParts("XLK", BREAKOUT)[5].text, /10% under/);
});

test("no rule looks ahead: cutting off the future never changes the past", () => {
  for (const sym of ["SPY", "XLU", "SMH"]) {
    const b = market[sym];
    assert.ok(lookAheadGuard((x) => [trendSeries(TREND_200, x)], b).pass);
    assert.ok(lookAheadGuard((x) => [trendSeries({ kind: "ema", n: 200 }, x), trendSeries({ kind: "cross", fast: 50, slow: 200 }, x)], b).pass);
    for (const rule of [DIP_BUY, BREAKOUT]) {
      const g = lookAheadGuard((x) => {
        const s = sleeveSignals(rule, x);
        return [s.entry, s.exitBase];
      }, b);
      assert.ok(g.pass, g.detail);
      assert.equal(g.checked, 30);
    }
    assert.ok(lookAheadGuard((x) => [highVol(x)], b).pass);
  }
  // And the whole engine: results up to a day are the same whether or not later days exist.
  const spec: SleeveSpec = { key: "k", symbol: "XLU", rule: DIP_BUY };
  const whole = simulate({ book: market, from: "2022-01-01", to: last, capital: 100_000, costPct: 0.05, core: { engine: "SPY", safe: "GLD", rule: TREND_200 }, sleeves: [spec] });
  const cut = "2024-06-28";
  const part = simulate({ book: bookUpTo(market, cut), from: "2022-01-01", to: last, capital: 100_000, costPct: 0.05, core: { engine: "SPY", safe: "GLD", rule: TREND_200 }, sleeves: [spec] });
  assert.equal(part.dates[part.dates.length - 1], cut);
  assert.deepEqual(whole.equity.slice(0, part.equity.length), part.equity);
});

test("the look-ahead check catches a signal that peeks", () => {
  const b = market.SPY;
  const peek = lookAheadGuard((x) => [x.c.map((c, i) => x.c[i + 1] > c)], b);
  assert.equal(peek.pass, false);
  assert.match(peek.detail ?? "", /changed from true to false/);
  // One that needs later prices to even run is caught as well.
  const crash = lookAheadGuard(
    (x) => {
      if (x.c.length < b.c.length) throw new Error("needs every day");
      return [x.c];
    },
    b
  );
  assert.equal(crash.pass, false);
});

// ── The engine ────────────────────────────────────────────────

const one = (b: Bars, spec: SleeveSpec, extra: Partial<Parameters<typeof simulate>[0]> = {}) => simulate({ book: { T: b }, from: b.d[0], to: b.d[b.d.length - 1], capital: 10_000, costPct: 0.05, sleeves: [spec], slotPct: 100, ...extra });

test("orders decided at a close fill at the next open, and both sides pay the cost", () => {
  const b = bars([flat(100), flat(100), [102, 104, 101, 103], [105, 106, 104, 104], flat(104)]);
  const sim = one(b, { key: "f", symbol: "T", rule: { type: "flags", flags: [false, true], holdDays: 1 } });
  assert.deepEqual(
    sim.fills.map((f) => [f.date, f.side, f.price]),
    [
      [b.d[2], "buy", 102],
      [b.d[3], "sell", 105],
    ]
  );
  const t = sim.trades[0];
  near(t.ret, (105 * 0.9995) / (102 * 1.0005) - 1, 1e-12);
  assert.equal(t.reason, "time");
  assert.equal(t.days, 2);
  // Sized from the signal day's close: the whole 10,000 at 100.
  near(t.shares, 100, 1e-9);
  near(sim.equity[4], 10_000 + t.pnl, 1e-6);
  // The day before anything is bought the account hasn't moved.
  assert.equal(sim.equity[1], 10_000);
  near(sim.equity[2], 10_000 - 100 * 102 * 1.0005 + 100 * 103, 1e-6);
});

test("a stop order sells at the stop during the day, or at the open after a gap down", () => {
  const rule: BreakoutRule = { type: "breakout", high: 2, exitLow: 2, trend: 2, stopPct: 8 };
  const spec: SleeveSpec = { key: "b", symbol: "T", rule };
  // Signal on day 2 (a new high). Bought at day 3's open of 102: the stop is 93.84.
  const intraday = one(bars([flat(100), flat(100), flat(101), [102, 104, 93, 103], flat(103)]), spec);
  assert.equal(intraday.trades[0].reason, "stop");
  near(intraday.trades[0].exitPrice, 102 * 0.92, 1e-9);
  assert.equal(intraday.trades[0].exitDate, intraday.dates[3]);

  // The buy day closes higher (no sell signal); the next day opens under the stop.
  const gap = one(bars([flat(100), flat(100), flat(101), [102, 105, 101.5, 104], [90, 91, 89, 90], flat(90)]), spec);
  assert.equal(gap.trades[0].reason, "stop");
  assert.equal(gap.trades[0].exitPrice, 90);
  assert.equal(gap.trades[0].exitDate, gap.dates[4]);

  // A low that only touches the stop counts; one a cent above doesn't.
  const touch = one(bars([flat(100), flat(100), flat(101), [102, 104, 93.84, 103], [103, 104, 103, 104]]), spec);
  assert.equal(touch.trades[0].reason, "stop");
  const miss = one(bars([flat(100), flat(100), flat(101), [102, 104, 93.85, 103], [103, 104, 103, 104]]), spec);
  assert.equal(miss.trades[0].reason, "open");
});

test("the Core switches at the next open after the close crosses its line, paying both ways", () => {
  // Closes: above the 3-day average from day 2, below it on day 4.
  const engine = bars([flat(10), flat(10), flat(11), [11.2, 11.5, 11, 11.4], [11, 11.1, 9.9, 10], [10.2, 10.4, 10, 10.1], flat(10.1)]);
  const safe = bars([flat(50), flat(50), flat(50), flat(50), flat(50), [51, 52, 51, 52], flat(52)]);
  const sim = simulate({ book: { E: engine, S: safe }, from: engine.d[0], to: engine.d[6], capital: 10_000, costPct: 0.05, core: { engine: "E", safe: "S", rule: { kind: "sma", n: 3 } } });
  assert.deepEqual(
    sim.fills.map((f) => [f.date, f.symbol, f.side, f.price]),
    [
      // Not above its line on the first evenings: the safe fund, bought on day 1.
      [engine.d[1], "S", "buy", 50],
      // Day 2 closes above: switch on day 3.
      [engine.d[3], "S", "sell", 50],
      [engine.d[3], "E", "buy", 11.2],
      // Day 4 closes below: switch back on day 5.
      [engine.d[5], "E", "sell", 10.2],
      [engine.d[5], "S", "buy", 51],
    ]
  );
  assert.deepEqual(sim.coreHolds, [CASH, "S", "S", "E", "E", "S", "S"]);
  // Every switch is sized from the account's value at the close it was decided on.
  const buyE = sim.fills[2];
  near(buyE.shares, sim.equity[2] / 11, 1e-9);
  const core = sim.trades.filter((t) => t.key === "core");
  assert.deepEqual(core.map((t) => t.reason), ["switch", "switch", "open"]);

  // With cash as the safe side nothing is held below the line.
  const cash = simulate({ book: { E: engine }, from: engine.d[0], to: engine.d[6], capital: 10_000, costPct: 0.05, core: { engine: "E", safe: CASH, rule: { kind: "sma", n: 3 } } });
  assert.deepEqual(cash.coreHolds, [CASH, CASH, CASH, "E", "E", CASH, CASH]);
  assert.equal(cash.fills.length, 2);
});

test("the account adds up: what it ends with is what it started with plus every trade", () => {
  const specs: SleeveSpec[] = [
    { key: "a", symbol: "XLU", rule: DIP_BUY },
    { key: "b", symbol: "SMH", rule: BREAKOUT },
  ];
  const sim = simulate({ book: market, from: "2022-01-01", to: "2024-12-31", capital: 100_000, costPct: 0.05, core: { engine: "SPY", safe: "GLD", rule: TREND_200 }, sleeves: specs });
  const sum = sim.trades.reduce((s, t) => s + t.pnl, 0);
  near(sim.equity[sim.equity.length - 1], 100_000 + sum, 1e-4);
  assert.ok(sim.borrowedMax > 0, "ideas beside a full Core are bought with borrowed money");
  // Every buy is a day after a decision, and no idea holds two positions at once.
  for (const key of ["a", "b"]) {
    const mine = sim.fills.filter((f) => f.key === key);
    mine.forEach((f, i) => assert.equal(f.side, i % 2 === 0 ? "buy" : "sell"));
  }
  // Interest on the borrowed money makes it worth a little less, never more.
  const charged = simulate({ book: market, from: "2022-01-01", to: "2024-12-31", capital: 100_000, costPct: 0.05, marginRatePct: 6.5, core: { engine: "SPY", safe: "GLD", rule: TREND_200 }, sleeves: specs });
  const gap = sim.equity[sim.equity.length - 1] - charged.equity[charged.equity.length - 1];
  assert.ok(gap > 0 && gap < 100_000 * 0.065 * 3, `interest of ${gap}`);
});

test("interest is charged for every night, weekends included", () => {
  // A Core of the whole account plus an idea of the whole account again: half is borrowed from day 2 on.
  const days = 12;
  const b = bars(Array.from({ length: days }, () => flat(100)), "2024-01-01");
  const run = (rate: number) => simulate({ book: { T: b }, from: b.d[0], to: b.d[days - 1], capital: 10_000, costPct: 0, marginRatePct: rate, core: { engine: "T", safe: "T", rule: { kind: "sma", n: 1 } }, sleeves: [{ key: "f", symbol: "T", rule: { type: "flags", flags: [true], holdDays: 99 } }], slotPct: 100 });
  const free = run(0);
  assert.equal(free.equity[days - 1], 10_000);
  const paid = run(36);
  // Borrowing 10,000 from the second day (bought at its open) to the last close: 0.1% a night.
  const nights = daysBetween(b.d[1], b.d[days - 1]);
  const owed = 10_000 * ((1 + 0.36 / 360) ** nights - 1);
  near(10_000 - paid.equity[days - 1], owed, owed * 0.02);
  assert.ok(nights > days - 2, "the weekend's nights are counted");
});

test("a repick's schedule: an idea that loses its place is sold at the next open, a new one waits for its signal", () => {
  const b = bars(Array.from({ length: 10 }, (_, i) => flat(100 + i)), "2024-01-01");
  const a: SleeveSpec = { key: "a", symbol: "T", rule: { type: "flags", flags: [false, true], holdDays: 99 } };
  const c: SleeveSpec = { key: "c", symbol: "T", rule: { type: "flags", flags: [false, true, false, false, false, false, true], holdDays: 99 } };
  const sim = simulate({
    book: { T: b },
    from: b.d[0],
    to: b.d[9],
    capital: 10_000,
    costPct: 0,
    sleeves: [a, c],
    slotPct: 50,
    schedule: [
      { from: b.d[0], keys: ["a"] },
      { from: b.d[4], keys: ["c"] },
    ],
  });
  assert.deepEqual(
    sim.fills.map((f) => [f.key, f.side, f.date, f.reason]),
    [
      ["a", "buy", b.d[2], "signal"],
      // Dropped at the close of day 4: sold at day 5's open.
      ["a", "sell", b.d[5], "dropped"],
      // c's first signal was on day 1, before it had a place. It waits for the one on day 6.
      ["c", "buy", b.d[7], "signal"],
    ]
  );
});

test("the figures: return, worst fall, and winners against losers", () => {
  const s = stats({ dates: ["2024-01-01", "2024-07-01", "2024-12-31"], equity: [120, 90, 110] }, 100, [
    { ret: 0.2 } as never,
    { ret: -0.1 } as never,
    { ret: 0.05 } as never,
  ]);
  near(s.ret, 0.1);
  near(s.maxDd, 0.25);
  near(s.perYear, 0.1, 0.002);
  near(s.rd, s.perYear / 0.25);
  assert.equal(s.trades, 3);
  assert.equal(s.wins, 2);
  near(s.profitFactor!, 2.5);
  near(s.avgTrade!, 0.05);
  // No losing trades: there's nothing to divide by.
  assert.equal(stats({ dates: ["2024-01-01"], equity: [101] }, 100, [{ ret: 0.01 } as never]).profitFactor, null);
  assert.equal(stats({ dates: [], equity: [] }, 100).ret, 0);
  // A fall from the starting money counts even when the first day is already down.
  near(stats({ dates: ["2024-01-01", "2024-01-02"], equity: [80, 90] }, 100).maxDd, 0.2);
  const t = thin(["a", "b", "c", "d", "e", "f", "g"], [1, 2, 3, 4, 5, 6, 7], 3);
  assert.deepEqual(t, { d: ["a", "d", "g"], v: [1, 4, 7] });
});

test("the engine's honesty checks: the guide's three, and that costs are charged", () => {
  const checks = syntheticChecks(0.05);
  assert.deepEqual(checks.map((c) => c.id), ["planted", "noise", "cheat", "costs"]);
  for (const c of checks) assert.ok(c.pass, `${c.name}: ${c.measured}`);
  // At the guide's cost the planted edge has the guide's band.
  assert.equal(checks[0].expected, "+0.60% to +1.20% a trade");
  // The checks are real: a different cost moves what pure noise has to show.
  assert.match(syntheticChecks(0.5)[1].expected, /-1\.00%/);
  // And they hold for any cost the settings allow: the band moves with it, so a dearer trade doesn't lock the lab.
  for (const cost of [0, 0.2, 0.5, 2]) for (const c of syntheticChecks(cost)) assert.ok(c.pass, `${c.name} at a cost of ${cost}%: ${c.measured}, wanted ${c.expected}`);
  assert.equal(syntheticChecks(0.2)[0].expected, "+0.30% to +0.90% a trade");
});

test("the costs check catches a backtest that charges nothing, too little or too much", () => {
  // 600 trades that each made 1% before costs, through engines that charge different things.
  const engine = (charges: (costPct: number) => number) => (costPct: number) => {
    const c = charges(costPct) / 100;
    return { trades: 600, avgTrade: (1.01 * (1 - c)) / (1 + c) - 1 };
  };
  assert.equal(costsCheck(0.05, engine((c) => c)).pass, true);
  assert.equal(costsCheck(0.05, engine((c) => c)).measured, "0.101% off each trade over 600 trades");
  assert.equal(costsCheck(0.05, engine(() => 0)).pass, false, "no cost at all");
  assert.equal(costsCheck(0.05, engine((c) => c / 2)).pass, false, "one side only");
  assert.equal(costsCheck(0.05, engine((c) => -0.02 + c * 0)).pass, false, "a rebate");
  assert.equal(costsCheck(0.05, engine((c) => c * 1.1)).pass, false, "a tenth too much");
  // Too few trades to say, or a different set of trades once costs are on.
  assert.equal(costsCheck(0.05, () => ({ trades: 20, avgTrade: 0 })).pass, false);
  assert.equal(costsCheck(0.05, (c) => ({ trades: c ? 599 : 600, avgTrade: 0 })).pass, false);
  // The real engine, on the real check's trades, at the dearest setting.
  const real = syntheticChecks(2)[3];
  assert.equal(real.id, "costs");
  assert.match(real.expected, /^3\.9\d\d% off each trade$/);
});

// ── The study ─────────────────────────────────────────────────

const study = runStudy(market, settings.tickers, settings.trainFrom, settings.trainTo);

test("the study only ever sees the training days", () => {
  const cutOff = runStudy(bookUpTo(market, settings.trainTo), settings.tickers, settings.trainFrom, settings.trainTo);
  assert.deepEqual(cutOff, study);
  assert.equal(study.tickers.length, 24);
  const spy = study.tickers.find((t) => t.symbol === "SPY")!;
  assert.equal(spy.days, weekdays(settings.trainFrom, settings.trainTo).length);
  assert.equal(spy.trend.upDays + spy.trend.downDays, spy.days);
});

test("labels need enough signals, a gain, and better than an ordinary stretch", () => {
  for (const t of study.tickers) {
    for (const [b, min] of [
      [t.keepsGoing, 6],
      [t.snapsBack, 12],
    ] as const) {
      if (b.label) assert.ok(b.signals >= min && b.avg! > 0 && b.avg! > b.usual!, t.symbol);
      if (b.signals < min) assert.equal(b.label, false);
    }
  }
  // The made-up market has funds built to bounce and funds built to run.
  assert.ok(study.tickers.find((t) => t.symbol === "XLU")!.snapsBack.label);
  assert.ok(study.tickers.find((t) => t.symbol === "SMH")!.keepsGoing.label);
  // With an impossible minimum nothing earns a label.
  const strict = runStudy(market, ["XLU", "SMH"], settings.trainFrom, settings.trainTo, { keeps: 999, snaps: 999 });
  assert.ok(strict.tickers.every((t) => !t.keepsGoing.label && !t.snapsBack.label));
});

test("the correlation table is square, symmetric, and 1 with itself", () => {
  const { symbols, m } = study.corr;
  assert.equal(m.length, symbols.length);
  for (let i = 0; i < symbols.length; i++) {
    assert.equal(m[i][i], 1);
    for (let j = 0; j < symbols.length; j++) assert.equal(m[i][j], m[j][i]);
  }
  const at = (a: string, b: string) => m[symbols.indexOf(a)][symbols.indexOf(b)]!;
  assert.ok(at("SPY", "DIA") > 0.8);
  assert.ok(at("SPY", "TLT") < 0);
});

// ── The Core ──────────────────────────────────────────────────

const core = pickCore(market, settings, study);

test("the Core: the growth fund with the widest trend gap, and a safe fund that earns its place", () => {
  const gaps = core.engines.map((e) => e.gap ?? -Infinity);
  assert.deepEqual(gaps, [...gaps].sort((a, b) => b - a));
  assert.equal(core.spec.engine, core.engines[0].symbol);
  assert.deepEqual(core.spec.rule, TREND_200);
  const safe = core.safes.find((s) => s.symbol === core.spec.safe)!;
  assert.ok(safe.ok && safe.corr! < SAFE_MAX_CORR && safe.downYear! > 0);
  for (const s of core.safes) if (s.ok) assert.ok(s.downYear! <= safe.downYear!);
  assert.equal(core.key, coreKey(core.spec.engine, core.spec.safe, TREND_200));
  assert.equal(core.neighbors.length, 5);
  assert.equal(core.trainPass, core.train.ret > 0 && core.neighbors.every((n) => n.pass) && core.doubleCost.pass);
  assert.ok(core.doubleCost.stats.ret < core.train.ret, "double the cost, less money");
  // When no safe fund beats doing nothing on the growth fund's bad days, it's cash.
  const lone = pickCore(market, { ...settings, safes: ["TLT"] }, study);
  assert.equal(lone.spec.safe, CASH);
  assert.throws(() => pickCore(market, { ...settings, engines: ["NOPE"] }, study), /growth funds/);
});

// ── The funnel ────────────────────────────────────────────────

const ideas = funnel(market, settings, study, settings.tickers, settings.trainFrom, settings.trainTo);

test("the funnel: every tradable fund gets both ideas, and each gate is a real gate", () => {
  assert.equal(ideas.length, 46, "23 funds, two ideas each; Bitcoin isn't traded");
  assert.ok(!ideas.some((i) => i.symbol === BITCOIN));
  for (const i of ideas) {
    const t = study.tickers.find((x) => x.symbol === i.symbol)!;
    const labelled = i.kind === "dip" ? t.snapsBack.label : t.keepsGoing.label;
    if (!labelled) {
      // An idea that doesn't suit the fund is never even tested.
      assert.equal(i.failed, "label");
      assert.equal(i.train, undefined);
      continue;
    }
    const st = i.train!;
    const expected = !(st.ret > 0) ? "profit" : st.trades < MIN_TRADES[i.kind] ? "trades" : st.profitFactor !== null && st.profitFactor < MIN_PROFIT_FACTOR ? "factor" : i.neighbors!.every((n) => n.pass) ? undefined : "neighbors";
    assert.equal(i.failed, expected, i.key);
    if (i.neighbors) assert.equal(i.neighbors.length, i.kind === "dip" ? 4 : 2);
  }
  const counts = funnelCounts(ideas);
  assert.deepEqual(counts.map((c) => c.gate), ["start", ...GATES]);
  for (let k = 1; k < counts.length; k++) assert.ok(counts[k].left <= counts[k - 1].left);
  assert.equal(counts[0].left, 46);
  assert.equal(counts[6].left, 0, "nothing has had its locked run yet");
  assert.ok(ideas.some((i) => !i.failed && i.kind === "dip") && ideas.some((i) => !i.failed && i.kind === "breakout"), "the made-up market lets both kinds through");
});

test("the funnel never sees a day after training", () => {
  const cutOff = funnel(bookUpTo(market, settings.trainTo), settings, study, settings.tickers, settings.trainFrom, settings.trainTo);
  assert.deepEqual(cutOff, ideas);
});

// ── The portfolio ─────────────────────────────────────────────

test("the portfolio: one idea at a time, each one has to help, never two on one fund", () => {
  const p = { book: market, core: core.spec, capital: settings.capital, costPct: settings.costPct, marginRatePct: settings.marginRatePct };
  const candidates = ideas.filter((i) => !i.failed).map((i) => ({ key: i.key, symbol: i.symbol, rule: i.rule }));
  const a = assemble(p, candidates, settings.trainFrom, settings.trainTo);
  assert.ok(a.chosen.length >= 1 && a.chosen.length <= 3);
  const symbols = a.chosen.map((k) => k.split(":")[1]);
  assert.equal(new Set(symbols).size, symbols.length);
  // The first step is the Core by itself; each idea added lifts return-for-drawdown.
  assert.equal(a.steps[0].added, undefined);
  const added = a.steps.filter((s) => s.added);
  assert.deepEqual(added.map((s) => s.added), a.chosen);
  let prev = a.steps[0].stats.rd;
  for (const s of added) {
    assert.ok(s.stats.rd > prev);
    prev = s.stats.rd;
  }
  assert.equal(a.volHalf, a.volTest!.half.rd > a.volTest!.full.rd);
  assert.deepEqual(a.final, a.volHalf ? a.volTest!.half : a.volTest!.full);

  // Two ideas on the same fund: only one can ever be in.
  const twins = [
    { key: "dip:XLU:x", symbol: "XLU", rule: DIP_BUY },
    { key: "brk:XLU:x", symbol: "XLU", rule: BREAKOUT },
  ];
  const t = assemble(p, twins, settings.trainFrom, settings.trainTo);
  assert.ok(t.chosen.length <= 1);
  if (t.chosen.length) assert.ok(t.steps.some((s) => s.tried.some((x) => /already has an idea/.test(x.skipped ?? ""))));
  // With nothing to add it's the Core alone, and there's no size rule to test.
  const none = assemble(p, [], settings.trainFrom, settings.trainTo);
  assert.deepEqual([none.chosen, none.volHalf, none.volTest], [[], false, undefined]);
  assert.deepEqual(none.final, a.steps[0].stats);
});

// ── The quarterly repick ──────────────────────────────────────

test("quarter-ends and year shifts", () => {
  assert.deepEqual(quarterEnds("2026-12-04", 3), ["2026-03-31", "2026-06-30", "2026-09-30"]);
  assert.deepEqual(quarterEnds("2026-09-30", 2), ["2026-06-30", "2026-09-30"]);
  assert.equal(quarterEnds("2026-12-04", 11)[0], "2024-03-31");
  assert.equal(shiftYears("2024-02-29", -1), "2023-02-28");
  assert.equal(shiftYears("2026-09-30", -3), "2023-09-30");
});

test("a repick: found on two years, checked on the year after, at most three, and blind to the future", () => {
  const r = repick(market, settings, "2025-06-30");
  assert.deepEqual([r.pickFrom, r.pickTo, r.checkFrom, r.checkTo], ["2022-07-01", "2024-06-30", "2024-07-01", "2025-06-30"]);
  assert.ok(r.picks.length <= 3 && r.picks.length >= 1);
  assert.equal(new Set(r.picks.map((k) => k.split(":")[1])).size, r.picks.length);
  const chosen = r.ideas.filter((i) => i.chosen);
  assert.deepEqual(chosen.map((i) => i.key), r.picks);
  for (const i of chosen) assert.ok(!i.failed && i.recent!.ret > 0 && i.recent!.trades >= 1);
  // Best recent return-for-drawdown first.
  for (let k = 1; k < chosen.length; k++) assert.ok(chosen[k - 1].recent!.rd >= chosen[k].recent!.rd);
  for (const i of r.ideas) if (i.failed === "recent") assert.ok(!(i.recent!.ret > 0) || i.recent!.trades < 1);
  assert.deepEqual(repick(bookUpTo(market, "2025-06-30"), settings, "2025-06-30"), r);
  assert.deepEqual(repickProof(market, settings, "2025-06-30"), { date: "2025-06-30", same: true });
  // The check itself proves the recent year matters: an idea's recent run stops at the date.
  const idea = chosen[0];
  assert.deepEqual(idea.recent, ideaRun(market, settings, idea.symbol, idea.rule, r.checkFrom, r.checkTo).stats);
});

test("the walk-forward: eleven quarters of repicks against the Core alone", () => {
  const wf = walkForward(market, settings, core.spec);
  assert.equal(wf.quarters.length, 11);
  assert.equal(wf.skipped, 0);
  assert.equal(wf.quarters[0].quarter, "2024-03-31");
  // A quarter that ends on a weekend is decided on the last trading day before it.
  assert.equal(wf.quarters[0].decided, "2024-03-29");
  assert.equal(wf.from, "2024-03-30");
  assert.equal(wf.to, last);
  assert.equal(wf.proof.same, true);
  assert.equal(wf.equity.length, wf.coreEquity.length);
  assert.equal(wf.dates[0], "2024-04-01");
  for (const q of wf.quarters) assert.deepEqual(q.picks, repick(market, settings, q.decided).picks);
  // No quarter's picks can see past its own day: the same replay on prices that stop a year earlier
  // decides the quarters the two share in exactly the same way.
  const cut = "2025-12-05";
  const earlier = walkForward(bookUpTo(market, cut), settings, core.spec);
  const shared = earlier.quarters.filter((q) => wf.quarters.some((w) => w.quarter === q.quarter));
  assert.ok(shared.length >= 7, `${shared.length} quarters in both`);
  for (const q of shared) assert.deepEqual(q, wf.quarters.find((w) => w.quarter === q.quarter), q.quarter);
  // The shorter replay starts earlier (it has eleven quarters of its own), so it does decide quarters the longer one doesn't.
  assert.ok(earlier.quarters[0].quarter < wf.quarters[0].quarter);
  // Prices that start too late leave the early quarters out, and say so.
  const late = Object.fromEntries(Object.entries(market).map(([k, b]) => [k, { d: b.d.slice(400), o: b.o.slice(400), h: b.h.slice(400), l: b.l.slice(400), c: b.c.slice(400), v: b.v.slice(400) }]));
  const short = walkForward(late, settings, core.spec);
  assert.ok(short.skipped > 0 && short.quarters.length === 11 - short.skipped);
  assert.throws(() => walkForward({ SPY: upTo(market.SPY, "2021-01-01"), GLD: upTo(market.GLD, "2021-01-01") }, settings, { engine: "SPY", safe: "GLD", rule: TREND_200 }), /don't go back far enough/);
});

// ── Words ─────────────────────────────────────────────────────

test("numbers and dates are written one way everywhere", () => {
  assert.equal(pct(0.1234), "12.3%");
  assert.equal(pct(-0.1234), "−12.3%");
  assert.equal(pct(-0.0001), "0.0%", "no minus zero");
  assert.equal(pct(null), "–");
  assert.equal(pct(Number.NaN), "–");
  assert.equal(pct(0.00456, 2), "0.46%");
  assert.equal(signedPct(0.05), "+5.0%");
  assert.equal(signedPct(-0.05), "−5.0%");
  assert.equal(signedPct(0), "0.0%", "zero has no sign");
  assert.equal(signedPct(0.0001), "0.0%");
  assert.equal(signedPct(undefined), "–");
  assert.equal(usd(123456.7), "$123,457");
  assert.equal(usd(-1500), "−$1,500");
  assert.equal(usd(null), "–");
  assert.equal(price(233.1), "$233.10", "a share price, to the cent");
  assert.equal(price(1513.3363), "$1,513.34");
  assert.equal(price(0.5), "$0.50");
  assert.equal(price(-5), "−$5.00");
  assert.equal(price(undefined), "–");
  assert.equal(price(Number.NaN), "–");
  assert.equal(compactUsd(123456), "$123K");
  assert.equal(compactUsd(12345), "$12.3K");
  assert.equal(compactUsd(1_250_000), "$1.25M");
  assert.equal(compactUsd(950), "$950");
  assert.equal(compactUsd(-250_000), "−$250K");
  // An axis whose lines are close together still reads differently at each line.
  assert.deepEqual([100_000, 100_100, 100_200].map(compactUsdFor([100_000, 100_100, 100_200])), ["$100K", "$100.1K", "$100.2K"]);
  assert.deepEqual([100_000, 100_050].map(compactUsdFor([100_000, 100_050])), ["$100K", "$100.05K"]);
  assert.deepEqual([100_000, 100_002].map(compactUsdFor([100_000, 100_002])), ["$100,000", "$100,002"]);
  assert.deepEqual([80_000, 100_000, 120_000].map(compactUsdFor([80_000, 100_000, 120_000])), ["$80K", "$100K", "$120K"]);
  assert.equal(compactUsdFor([100_000, 100_100])(100_169), "$100.2K");
  assert.equal(compactUsdFor([])(123_456), "$123K");
  assert.equal(ratio(1.836), "1.84");
  assert.equal(ratio(-0.5), "−0.50");
  assert.equal(ratio(null), "–");
  assert.equal(dayWords("2024-03-08"), "Mar 8, 2024");
  assert.equal(dayWords(undefined), "–");
  assert.equal(monthWords("2024-12-31"), "Dec 2024");
  assert.equal(quarterWords("2024-03-29"), "Q1 2024");
  assert.equal(quarterWords("2024-12-31"), "Q4 2024");
});

test("the lab's own vocabulary", () => {
  assert.equal(ideaWords(sleeveKey("XLU", DIP_BUY)), "Dip Buy on XLU");
  assert.equal(ideaWords(sleeveKey("SMH", BREAKOUT)), "Breakout on SMH");
  assert.equal(listWords([]), "");
  assert.equal(listWords(["A"]), "A");
  assert.equal(listWords(["A", "B"]), "A and B");
  assert.equal(listWords(["A", "B", "C"]), "A, B and C");
  assert.equal(togetherWords(0.9), "move together closely");
  assert.equal(togetherWords(0), "move independently");
  assert.equal(togetherWords(-0.7), "move opposite");
  assert.equal(togetherWords(null), "not enough shared days to say");
  // Every gate the funnel can stop an idea at has words for it.
  for (const g of GATES) {
    assert.ok(GATE_WORDS[g].name.length > 5, g);
    assert.ok(GATE_WORDS[g].failed.length > 5, g);
  }
});

test("house rules in the code: two broker addresses, and a key never follows a redirect", () => {
  const dir = new URL("../src/lib/trading/", import.meta.url).pathname;
  const sources = readdirSync(dir)
    .filter((f) => f.endsWith(".ts"))
    .map((f) => ({ f, text: readFileSync(dir + f, "utf8") }));
  // Pretend money only: the broker client knows the market-data address and the paper-trading one, and no other.
  const alpaca = sources.find((s) => s.f === "alpaca.ts")!.text;
  assert.deepEqual([...new Set(alpaca.match(/https:\/\/[a-z0-9.-]+/g) ?? [])].sort(), ["https://data.alpaca.markets", "https://paper-api.alpaca.markets"]);
  // Nothing else in the lab reaches the broker by address: it all goes through that one file.
  for (const s of sources) if (s.f !== "alpaca.ts") assert.ok(!/alpaca\.markets/.test(s.text), s.f);
  // Every call that leaves carries a key (in a header, or in its address), so none may follow a
  // redirect: that would hand the key to wherever it points.
  let calls = 0;
  for (const s of sources) {
    for (const line of s.text.split("\n")) {
      if (!/\bfetch\(/.test(line)) continue;
      calls++;
      assert.match(line, /redirect: "error"/, `${s.f}: ${line.trim().slice(0, 80)}`);
    }
  }
  assert.ok(calls >= 2, "the broker client and the alerts both make outside calls");
});
