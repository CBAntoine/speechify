import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyFill,
  bookFromFills,
  borrowLimit,
  dayLimit,
  DAY_BLOCK_PCT,
  DAY_PAUSE_PCT,
  dueNow,
  emptyBook,
  eveningPlan,
  expectedShares,
  isStray,
  limitsDrill,
  MAX_EXPOSURE,
  orderName,
  parity,
  reconcile,
  stopPrice,
  strayKey,
  wholeShares,
  type BotBook,
  type BotLineup,
  type EveningInput,
  type EveningPlan,
} from "../src/lib/trading/botplan.ts";
import { randomWalk } from "../src/lib/trading/checks.ts";
import { EVENING_FROM_MIN, MISSED_FROM_MIN, MORNING_FROM_MIN, nextEveningWords, nextNyTime, nyClock } from "../src/lib/trading/clock.ts";
import { simulate, type CoreSpec, type SleeveSpec } from "../src/lib/trading/engine.ts";
import { BREAKOUT, coreWords, DIP_BUY, sleeveKey, SLOT_PCT, TREND_200, trendSentence, trendSeries } from "../src/lib/trading/signals.ts";
import { bookUpTo, CASH, type PriceBook } from "../src/lib/trading/types.ts";
import { makeMarket } from "./fixtures/market.ts";

const market = makeMarket();
const lastDay = market.SPY.d[market.SPY.d.length - 1];

// A lineup that gives the comparison something to do: a Core that switches, an idea
// on the Core's own fund (one position at the broker), and one that gets stopped out.
const core: CoreSpec = { engine: "QQQ", safe: "GLD", rule: TREND_200 };
const sleeves: SleeveSpec[] = [
  { key: sleeveKey("QQQ", DIP_BUY), symbol: "QQQ", rule: DIP_BUY },
  { key: sleeveKey("SMH", BREAKOUT), symbol: "SMH", rule: BREAKOUT },
  { key: sleeveKey("HYG", DIP_BUY), symbol: "HYG", rule: DIP_BUY },
];
const lineup = (volHalf = false): BotLineup => ({ core, sleeves, volHalf, slotPct: SLOT_PCT });
const backtest = (volHalf = false) => simulate({ book: market, from: "2025-01-02", to: lastDay, capital: 100_000, costPct: 0.05, marginRatePct: 6.5, core, sleeves, volHalf });

// ── The bot against the backtest ──────────────────────────────

test("the bot orders what the backtest filled, every evening for two years, to the share", () => {
  const sim = backtest();
  const days = parity(market, lineup(), sim, sim.dates);
  assert.equal(days.length, sim.dates.length - 1, "every evening that has a next day");
  assert.deepEqual(
    days.filter((d) => !d.same),
    []
  );
  // And it was a real comparison: the Core switched, ideas were bought and sold.
  const all = days.flatMap((d) => d.bot);
  assert.ok(all.filter((o) => o.endsWith("(core)")).length >= 8, "the Core switched back and forth");
  assert.ok(all.filter((o) => o.startsWith("buy") && !o.endsWith("(core)")).length >= 10, "ideas were bought");
  assert.ok(all.filter((o) => o.startsWith("sell") && !o.endsWith("(core)")).length >= 10, "ideas were sold");
  assert.ok(sim.trades.some((t) => t.reason === "stop"), "a stop went off along the way, and the bot's books followed");
  assert.ok(sim.borrowedMax > 0, "with borrowed money in play, so the night's interest is part of the sizing");
});

test("the same holds with half-size positions on jumpy days, over the last 60 evenings", () => {
  const sim = backtest(true);
  const days = parity(market, lineup(true), sim, sim.dates.slice(-61));
  assert.equal(days.length, 60);
  assert.deepEqual(
    days.filter((d) => !d.same),
    []
  );
  // Half size really is used somewhere in the two years: the two backtests differ.
  assert.notDeepEqual(sim.fills.map((f) => Math.round(f.shares)), backtest().fills.map((f) => Math.round(f.shares)));
});

test("a difference is reported, not hidden", () => {
  const sim = backtest();
  // The bot is handed a lineup the backtest didn't run: one idea fewer.
  const days = parity(market, { ...lineup(), sleeves: sleeves.slice(1) }, sim, sim.dates);
  assert.ok(days.some((d) => !d.same));
});

test("what the backtest held at a close, in whole shares", () => {
  const sim = backtest();
  const mid = sim.dates[200];
  const book = bookFromFills(sim.fills, mid);
  const open = sim.trades.filter((t) => t.entryDate <= mid && (t.exitDate > mid || t.reason === "open"));
  assert.equal(Object.keys(book.sleeves).length, open.filter((t) => t.key !== "core").length);
  assert.equal(book.core?.symbol ?? CASH, sim.coreHolds[200]);
  for (const leg of [book.core, ...Object.values(book.sleeves)]) {
    if (!leg) continue;
    assert.ok(Number.isInteger(leg.shares) && leg.shares > 0);
    assert.ok(leg.entryDay <= mid);
  }
});

test("planning the same evening twice gives the same orders under the same names", () => {
  const sim = backtest();
  let busiest: EveningPlan | undefined;
  for (let g = 0; g + 1 < sim.dates.length; g++) {
    const inp: EveningInput = { day: sim.dates[g], nextDay: sim.dates[g + 1], book: bookUpTo(market, sim.dates[g]), lineup: lineup(), held: bookFromFills(sim.fills, sim.dates[g]), equity: sim.sizedOn[g], buyingPower: Infinity, tag: "ab12" };
    const a = eveningPlan(inp);
    if (!a.orders.length) continue;
    assert.deepEqual(eveningPlan(inp), a);
    assert.equal(new Set(a.orders.map((o) => o.clientId)).size, a.orders.length, "every order has its own name");
    for (const o of a.orders) {
      assert.ok(Number.isInteger(o.qty) && o.qty >= 1, "whole shares");
      assert.ok(o.clientId.startsWith("rmab12-") && o.clientId.length <= 48);
    }
    const firstBuy = a.orders.findIndex((o) => o.side === "buy");
    assert.ok(firstBuy < 0 || a.orders.slice(firstBuy).every((o) => o.side === "buy"), "sells come before buys");
    if (!busiest || a.orders.length > busiest.orders.length) busiest = a;
  }
  assert.ok(busiest && busiest.orders.length >= 2);
});

// ── Names, fills and the books ────────────────────────────────

test("an order's name is made from the day, what it's for and which way it goes", () => {
  assert.equal(orderName("ab12", "2026-12-08", "core", "SPY", "buy"), "rmab12-20261208-core-SPY-buy");
  assert.equal(orderName("ab12", "2026-12-08", "core", "SPY", "sell"), "rmab12-20261208-core-SPY-sell");
  const key = sleeveKey("XLK", DIP_BUY);
  const name = orderName("ab12", "2026-12-08", key, "XLK", "buy");
  assert.match(name, /^rmab12-20261208-[0-9a-f]{8}-XLK-buy$/);
  assert.equal(orderName("ab12", "2026-12-08", key, "XLK", "buy"), name);
  assert.notEqual(orderName("ab12", "2026-12-09", key, "XLK", "buy"), name);
  assert.notEqual(orderName("cd34", "2026-12-08", key, "XLK", "buy"), name, "a fresh start has its own names");
  assert.notEqual(orderName("ab12", "2026-12-08", sleeveKey("XLK", BREAKOUT), "XLK", "buy"), name, "two ideas on one fund don't share a name");
  assert.match(orderName("ab12", "2026-12-08", key, "XLK", "stop", 2), /-XLK-stop-2$/);
});

test("whole shares, rounded down, and a stop to the cent", () => {
  assert.equal(wholeShares(85.99), 85);
  assert.equal(wholeShares(100 - 1e-12), 100, "a rounding hair under a whole share is that share");
  assert.equal(wholeShares(0.4), 0);
  assert.equal(wholeShares(-3), 0);
  assert.equal(wholeShares(Number.NaN), 0);
  assert.equal(stopPrice(100, 8), 92);
  assert.equal(stopPrice(233.17, 8), 214.52);
  assert.equal(stopPrice(50, 10), 45);
});

test("fills move the books: buys, sells, a part fill, and the Core's old fund", () => {
  let book = emptyBook();
  book = applyFill(book, { leg: "core", symbol: "SPY", side: "buy" }, 150, 600, "2026-12-08");
  book = applyFill(book, { leg: "k1", symbol: "XLK", side: "buy", stopPct: 8 }, 80, 250, "2026-12-08");
  assert.deepEqual(expectedShares(book), { SPY: 150, XLK: 80 });
  assert.equal(book.sleeves.k1.stopPct, 8);
  assert.equal(book.sleeves.k1.entryDay, "2026-12-08");

  // More of the same: one holding, at the average price.
  book = applyFill(book, { leg: "core", symbol: "SPY", side: "buy" }, 50, 620, "2026-12-09");
  assert.equal(book.core?.shares, 200);
  assert.equal(book.core?.entryPrice, 605);
  assert.equal(book.core?.entryDay, "2026-12-08");

  // A sale filled in part leaves the rest.
  const part = applyFill(book, { leg: "k1", symbol: "XLK", side: "sell" }, 30, 260, "2026-12-10");
  assert.equal(part.sleeves.k1.shares, 50);
  assert.equal(book.sleeves.k1.shares, 80, "the book passed in is left alone");
  assert.deepEqual(Object.keys(applyFill(part, { leg: "k1", symbol: "XLK", side: "sell" }, 50, 260, "2026-12-10").sleeves), []);

  // The Core switches: sold, then the new fund bought.
  let moved = applyFill(book, { leg: "core", symbol: "SPY", side: "sell" }, 200, 610, "2026-12-11");
  assert.equal(moved.core, null);
  moved = applyFill(moved, { leg: "core", symbol: "IEF", side: "buy" }, 1200, 100, "2026-12-11");
  assert.deepEqual(expectedShares(moved), { IEF: 1200, XLK: 80 });

  // The new fund fills and the old one's sale doesn't: the old one stays on the books until it's sold.
  let stuck = applyFill(book, { leg: "core", symbol: "IEF", side: "buy" }, 1200, 100, "2026-12-11");
  assert.equal(stuck.core?.symbol, "IEF");
  assert.ok(isStray(strayKey("SPY")));
  assert.equal(stuck.sleeves[strayKey("SPY")].shares, 200);
  assert.deepEqual(expectedShares(stuck), { IEF: 1200, SPY: 200, XLK: 80 });
  stuck = applyFill(stuck, { leg: "core", symbol: "SPY", side: "sell" }, 200, 610, "2026-12-11");
  assert.deepEqual(expectedShares(stuck), { IEF: 1200, XLK: 80 });
});

test("the account matches the books, or the differences are named", () => {
  const book: BotBook = {
    core: { key: "core", symbol: "SPY", shares: 150, entryDay: "2026-12-01", entryPrice: 600 },
    sleeves: { a: { key: "a", symbol: "SPY", shares: 30, entryDay: "2026-12-02", entryPrice: 590 }, b: { key: "b", symbol: "XLK", shares: 80, entryDay: "2026-12-02", entryPrice: 250 } },
  };
  // One position per ticker at the broker: the Core's and an idea's shares of the same fund add up.
  assert.deepEqual(
    reconcile(book, [
      { symbol: "XLK", qty: 80 },
      { symbol: "SPY", qty: 180 },
    ]),
    []
  );
  assert.deepEqual(
    reconcile(book, [
      { symbol: "SPY", qty: 180 },
      { symbol: "GLD", qty: 5 },
    ]),
    [
      { symbol: "GLD", bot: 0, broker: 5 },
      { symbol: "XLK", bot: 80, broker: 0 },
    ]
  );
  assert.deepEqual(reconcile(emptyBook(), []), []);
});

// ── One evening, on made-up prices where every signal is chosen ─

function evening(opts: { coreStays?: boolean } = {}) {
  const n = 320;
  const book: PriceBook = { AAA: randomWalk(n, 31), BBB: randomWalk(n, 32), CCC: randomWalk(n, 33), DDD: randomWalk(n, 34) };
  const day = book.AAA.d[n - 1];
  const at = (i: number) => book.AAA.d.map((_, k) => k === i);
  const px = (s: string) => book[s].c[n - 1];
  const rule = { kind: "sma", n: 5 } as const;
  const above = trendSeries(rule, book.AAA)[n - 1] === true;
  const want = above ? "AAA" : "BBB";
  const other = above ? "BBB" : "AAA";
  const coreNow = opts.coreStays ? want : other;
  const equity = 100_000;
  const lineup: BotLineup = {
    core: { engine: "AAA", safe: "BBB", rule },
    sleeves: [
      { key: "buy-me", symbol: "CCC", rule: { type: "flags", flags: at(n - 1), holdDays: 5 } },
      { key: "sell-me", symbol: "DDD", rule: { type: "flags", flags: at(n - 4), holdDays: 3 } },
    ],
    volHalf: false,
    slotPct: SLOT_PCT,
  };
  const held: BotBook = {
    core: { key: "core", symbol: coreNow, shares: Math.floor(equity / px(coreNow)), entryDay: book.AAA.d[n - 40], entryPrice: px(coreNow) },
    sleeves: { "sell-me": { key: "sell-me", symbol: "DDD", shares: Math.floor((equity * 0.2) / px("DDD")), entryDay: book.DDD.d[n - 3], entryPrice: px("DDD"), stopPct: 8, stop: { price: 90, clientId: "s", n: 0, orderId: "o1" } } },
  };
  const inp: EveningInput = { day, nextDay: "2001-01-01", book, lineup, held, equity, buyingPower: 2 * equity, tag: "t" };
  return { inp, px, want, other, coreNow, equity, book, n };
}

const find = (p: EveningPlan, leg: string, side: "buy" | "sell") => p.orders.find((o) => o.leg === leg && o.side === side);
const valueAfter = (p: EveningPlan, held: BotBook, px: (s: string) => number) => Object.entries(expectedShares(p.orders.reduce((bk, o) => applyFill(bk, o, o.qty, o.ref, p.nextDay), held))).reduce((sum, [s, q]) => sum + q * px(s), 0);

test("an ordinary evening: the Core switches, one idea is bought, one is sold", () => {
  const { inp, px, want, other, equity } = evening();
  const p = eveningPlan(inp);
  assert.deepEqual(p.problems, []);
  assert.equal(p.coreWant, want);
  assert.equal(find(p, "core", "sell")?.symbol, other);
  assert.equal(find(p, "core", "sell")?.qty, inp.held.core?.shares, "all of the old fund");
  assert.equal(find(p, "core", "buy")?.qty, Math.floor(equity / px(want)), "the whole account's worth of the new one, in whole shares");
  assert.equal(find(p, "buy-me", "buy")?.qty, Math.floor((equity * 0.2) / px("CCC")), "a fifth of the account");
  assert.equal(find(p, "buy-me", "buy")?.reason, "entry");
  assert.equal(find(p, "sell-me", "sell")?.reason, "time");
  assert.equal(find(p, "sell-me", "sell")?.qty, inp.held.sleeves["sell-me"].shares);
  assert.deepEqual(p.cancelStops, ["sell-me"], "its stop comes off before it's sold");
  assert.ok(p.orders.every((o) => o.when === "open"));
  assert.ok(p.notes.length >= 3);
});

test("no new short-term trades: the buy is left out, the sale and the Core carry on", () => {
  const { inp } = evening();
  const why = "The bot is paused, so no new short-term trades.";
  const p = eveningPlan({ ...inp, noEntries: why });
  assert.equal(find(p, "buy-me", "buy"), undefined);
  assert.ok(find(p, "sell-me", "sell"));
  assert.ok(find(p, "core", "sell") && find(p, "core", "buy"));
  assert.deepEqual(p.skipped, [{ leg: "buy-me", why }]);
  assert.ok(p.notes.some((n) => n.includes(why)));
  assert.deepEqual(p.problems, []);
});

test("an idea that's been switched off or dropped from the lineup is sold, and not bought again", () => {
  const { inp } = evening();
  const off = eveningPlan({ ...inp, disabled: ["sell-me", "buy-me"] });
  assert.equal(find(off, "sell-me", "sell")?.reason, "dropped");
  assert.equal(find(off, "buy-me", "buy"), undefined);
  const dropped = eveningPlan({ ...inp, lineup: { ...inp.lineup, sleeves: inp.lineup.sleeves.slice(0, 1) } });
  assert.equal(find(dropped, "sell-me", "sell")?.reason, "dropped");
  assert.ok(dropped.notes.some((n) => n.includes("no longer in the lineup")));
});

test("a buy the broker's buying power doesn't cover waits for the morning", () => {
  const { inp, px, want, equity } = evening();
  const none = eveningPlan({ ...inp, buyingPower: 0 });
  assert.ok(none.orders.filter((o) => o.side === "sell").every((o) => o.when === "open"));
  assert.ok(none.orders.filter((o) => o.side === "buy").every((o) => o.when === "after"));
  assert.match(find(none, "core", "buy")!.words, /once tonight's sells have filled/);
  // Room for the idea but not for the Core: only the Core's buy waits.
  const some = eveningPlan({ ...inp, buyingPower: equity * 0.25 });
  assert.equal(find(some, "core", "buy")?.when, "after");
  assert.equal(find(some, "buy-me", "buy")?.when, "open");
  assert.ok(Math.floor(equity / px(want)) * px(want) > equity * 0.25);
  // The names don't depend on when an order goes out.
  assert.deepEqual(none.orders.map((o) => o.clientId), eveningPlan(inp).orders.map((o) => o.clientId));
});

test("paused: the Core switches, but not further into borrowed money", () => {
  const { inp, px, want, coreNow, equity, book, n } = evening();
  // The Core's fund has fallen to four fifths of the account, and one idea is held and staying.
  const stay = { key: "buy-me", symbol: "CCC", shares: Math.floor((equity * 0.2) / px("CCC")), entryDay: book.CCC.d[n - 2], entryPrice: px("CCC"), stopPct: 8 };
  const held: BotBook = { core: { key: "core", symbol: coreNow, shares: Math.floor((equity * 0.8) / px(coreNow)), entryDay: book.AAA.d[n - 40], entryPrice: px(coreNow) }, sleeves: { "buy-me": stay } };
  const why = "The bot is paused, so no new short-term trades.";

  const free = eveningPlan({ ...inp, held });
  assert.equal(find(free, "core", "buy")?.qty, Math.floor(equity / px(want)), "not paused: the whole account's worth, on top of the idea");
  assert.equal(free.coreTrimmed, false);

  const paused = eveningPlan({ ...inp, held, noEntries: why, noNewBorrow: true });
  assert.deepEqual(paused.problems, []);
  assert.equal(find(paused, "core", "sell")?.qty, held.core!.shares, "the Core still leaves its old fund, all of it");
  const buy = find(paused, "core", "buy")!;
  const room = equity - stay.shares * px("CCC");
  assert.ok(buy.qty < find(free, "core", "buy")!.qty, "a smaller buy than it would otherwise make");
  assert.ok(buy.qty * px(want) <= room + 1e-6, "the Core and the idea together don't go past the account's own money");
  assert.ok(Math.abs(buy.qty - Math.floor(room / px(want))) <= 1, "and it uses the room there is, in whole shares");
  assert.match(buy.words, /of the account\)/);
  assert.ok(paused.notes.includes("The bot is paused, so the Core doesn't take the account further into borrowed money."));
  assert.equal(paused.coreTrimmed, true);
  assert.equal(find(paused, "buy-me", "sell"), undefined, "the idea it holds stays where it is");

  // Nothing else held: the Core may use all of the account's own money, paused or not.
  const alone = eveningPlan({ ...inp, held: { core: held.core, sleeves: {} }, noEntries: why, noNewBorrow: true });
  assert.equal(find(alone, "core", "buy")?.qty, Math.floor(equity / px(want)));
});

test("the Core's side of its line, said as a sentence", () => {
  assert.equal(trendSentence("SPY", TREND_200, true), "SPY closed above its 200-day average");
  assert.equal(trendSentence("SPY", TREND_200, false), "SPY didn't close above its 200-day average");
  assert.equal(trendSentence("QQQ", { kind: "ema", n: 150 }, true), "QQQ closed above its 150-day weighted average");
  assert.equal(trendSentence("QQQ", { kind: "cross", fast: 50, slow: 200 }, false), "QQQ's 50-day average isn't above its 200-day average");
  assert.equal(coreWords("SPY", "GLD", TREND_200), "SPY while it closes above its 200-day average, GLD while it doesn't");
  assert.equal(coreWords("IWM", "cash", { kind: "cross", fast: 50, slow: 200 }), "IWM while its 50-day average is above its 200-day average, cash while it isn't");
  // The evening's notes use it, so they read as sentences.
  const stays = eveningPlan(evening({ coreStays: true }).inp);
  assert.ok(stays.notes.some((x) => /^AAA (closed above|didn't close above) its 5-day average, so the Core stays in (AAA|BBB)\.$/.test(x)), stays.notes.join(" | "));
  const moves = eveningPlan(evening().inp);
  assert.ok(moves.notes.some((x) => /^AAA (closed above|didn't close above) its 5-day average, so the Core moves from (AAA|BBB) to (AAA|BBB) at the next open\.$/.test(x)), moves.notes.join(" | "));
});

test("never more in the market than the lineup allows", () => {
  const { inp, px } = evening();
  const big = eveningPlan({ ...inp, lineup: { ...inp.lineup, slotPct: 80 } });
  assert.equal(find(big, "buy-me", "buy"), undefined);
  assert.match(big.skipped[0].why, /more of the account in the market/);
  assert.ok(find(big, "core", "buy"), "the Core still switches");
  assert.deepEqual(big.problems, []);
  assert.ok(valueAfter(big, inp.held, px) <= inp.equity * MAX_EXPOSURE);
  // Already past the line, with nothing new to buy: sales still go out.
  const heavy: BotBook = { core: inp.held.core, sleeves: { ...inp.held.sleeves, extra: { key: "extra", symbol: "CCC", shares: Math.floor(inp.equity / px("CCC")), entryDay: inp.day, entryPrice: px("CCC") } } };
  const p = eveningPlan({ ...inp, held: heavy, lineup: { ...inp.lineup, sleeves: inp.lineup.sleeves.slice(1) } });
  assert.deepEqual(p.problems, []);
  assert.ok(find(p, "extra", "sell") && find(p, "sell-me", "sell"));
});

test("a stop comes off for the night when the same ticker is being bought", () => {
  const { inp, want, book, n } = evening();
  // An idea on the fund the Core is about to buy, held with its stop at the broker.
  const twin: SleeveSpec = { key: "twin", symbol: want, rule: { type: "flags", flags: [], holdDays: 50 } };
  const held: BotBook = { core: inp.held.core, sleeves: { twin: { key: "twin", symbol: want, shares: 10, entryDay: book[want].d[n - 2], entryPrice: 100, stopPct: 8, stop: { price: 92, clientId: "s", n: 0, orderId: "o9" } } } };
  const p = eveningPlan({ ...inp, held, lineup: { ...inp.lineup, sleeves: [twin] } });
  assert.equal(find(p, "core", "buy")?.symbol, want);
  assert.equal(find(p, "twin", "sell"), undefined, "the idea itself isn't sold");
  assert.deepEqual(p.cancelStops, ["twin"]);
});

test("borrowing off: ideas are paid for out of the Core, and the Core is topped back up afterwards", () => {
  const { inp, px, want, equity } = evening({ coreStays: true });
  const base = eveningPlan(inp);
  assert.equal(find(base, "core", "sell"), undefined, "with borrowing on, the Core is left alone");
  assert.equal(find(base, "core", "buy"), undefined);

  const p = eveningPlan({ ...inp, noBorrow: true });
  assert.deepEqual(p.problems, []);
  const trim = find(p, "core", "sell");
  assert.equal(trim?.reason, "trim");
  assert.ok(find(p, "buy-me", "buy"));
  assert.ok(p.coreTrimmed);
  // The one idea left takes a fifth, so the Core comes down to four fifths.
  assert.equal(inp.held.core!.shares - trim!.qty, Math.floor((equity * 0.8) / px(want)));
  assert.ok(valueAfter(p, inp.held, px) <= equity * 1.001, "nothing borrowed");

  // Borrowing back on, with the Core still at four fifths and no ideas held.
  const trimmed: BotBook = { core: { ...inp.held.core!, shares: Math.floor((equity * 0.8) / px(want)) }, sleeves: {} };
  const quiet = { ...inp, held: trimmed, lineup: { ...inp.lineup, sleeves: [] } };
  const back = eveningPlan({ ...quiet, coreTrimmed: true });
  assert.equal(find(back, "core", "buy")?.reason, "topup");
  assert.equal(find(back, "core", "buy")?.qty, Math.floor(equity / px(want)) - trimmed.core!.shares);
  assert.equal(back.coreTrimmed, false);
  // A Core that was never trimmed is never topped up: the backtest doesn't rebalance either.
  assert.deepEqual(eveningPlan(quiet).orders, []);
});

test("missing prices stop the plan instead of guessing", () => {
  const { inp, book } = evening();
  const short: PriceBook = { ...book, CCC: bookUpTo({ CCC: book.CCC }, book.CCC.d[book.CCC.d.length - 2]).CCC };
  const p = eveningPlan({ ...inp, book: short });
  assert.ok(p.problems.some((x) => x.includes("no price for CCC")));
  const none = eveningPlan({ ...inp, equity: Number.NaN });
  assert.ok(none.problems.length > 0);
});

// ── Safety limits ─────────────────────────────────────────────

test("a day's fall: 3% blocks new short-term trades for the night, 5% pauses the bot", () => {
  assert.equal(DAY_BLOCK_PCT, 3);
  assert.equal(DAY_PAUSE_PCT, 5);
  assert.equal(dayLimit(97_100, 100_000).limit, "ok");
  assert.equal(dayLimit(97_000, 100_000).limit, "block");
  assert.equal(dayLimit(95_100, 100_000).limit, "block");
  assert.equal(dayLimit(95_000, 100_000).limit, "pause");
  assert.equal(dayLimit(104_000, 100_000).limit, "ok");
  assert.ok(Math.abs(dayLimit(97_000, 100_000).change + 0.03) < 1e-12);
  // Nothing to compare with: nothing is set off.
  assert.deepEqual(dayLimit(97_000, 0), { change: 0, limit: "ok" });
  assert.equal(dayLimit(Number.NaN, 100_000).limit, "ok");
});

test("the borrowing stop: off past the worst fall in testing, back on once half of it is recovered", () => {
  let s = borrowLimit({ hwm: 0, stopped: false }, 100_000, 0.2);
  assert.deepEqual(s, { hwm: 100_000, stopped: false, dd: 0, change: null });
  s = borrowLimit(s, 110_000, 0.2);
  assert.equal(s.hwm, 110_000);
  s = borrowLimit(s, 88_000, 0.2);
  assert.equal(s.stopped, false, "exactly at the line isn't past it");
  s = borrowLimit(s, 87_000, 0.2);
  assert.equal(s.change, "stopped");
  s = borrowLimit(s, 95_000, 0.2);
  assert.ok(s.stopped && s.change === null, "still more than half the fall to recover");
  s = borrowLimit(s, 99_000, 0.2);
  assert.equal(s.change, "resumed");
  assert.equal(s.hwm, 110_000, "the high stays where it was");
  // No worst fall to compare with: it never stops.
  assert.equal(borrowLimit({ hwm: 100_000, stopped: false }, 10_000, 0).stopped, false);
});

test("every limit, tried by itself on a made-up evening", () => {
  for (const worst of [0.18, 0.31, 0]) {
    const lines = limitsDrill(worst);
    assert.equal(lines.length, 6);
    assert.equal(new Set(lines.map((l) => l.name)).size, 6);
    for (const l of lines) {
      assert.ok(l.pass, `${l.name}: ${l.saw}`);
      assert.ok(l.saw.length > 20);
    }
  }
  assert.deepEqual(limitsDrill(0.18), limitsDrill(0.18), "the same drill every time");
});

// ── When things run ───────────────────────────────────────────

test("what's due, on New York time", () => {
  const at = (iso: string) => nyClock(Date.parse(iso));
  const none = { evening: false, morning: false, missed: false };
  // Monday 7 December 2026, New York is five hours behind UTC.
  assert.deepEqual(dueNow(at("2026-12-07T18:59:00-05:00"), {}), none);
  assert.deepEqual(dueNow(at("2026-12-07T19:00:00-05:00"), {}), { ...none, evening: true });
  assert.deepEqual(dueNow(at("2026-12-07T19:30:00-05:00"), { eveningDay: "2026-12-07", eveningOk: true }), none);
  assert.deepEqual(dueNow(at("2026-12-07T19:30:00-05:00"), { eveningDay: "2026-12-07", eveningOk: false }), { ...none, evening: true }, "a run that stopped is tried again");
  assert.deepEqual(dueNow(at("2026-12-07T19:30:00-05:00"), { eveningDay: "2026-12-04", eveningOk: true }), { ...none, evening: true });
  assert.deepEqual(dueNow(at("2026-12-07T23:30:00-05:00"), {}), { evening: true, morning: false, missed: true });
  assert.deepEqual(dueNow(at("2026-12-07T23:45:00-05:00"), { missedDay: "2026-12-07" }), { ...none, evening: true }, "one alert a night");
  assert.deepEqual(dueNow(at("2026-12-07T23:45:00-05:00"), { eveningDay: "2026-12-07", eveningOk: true }), none);
  // After midnight the broker's window for the open is the next evening's business.
  assert.deepEqual(dueNow(at("2026-12-08T00:10:00-05:00"), {}), none);
  assert.deepEqual(dueNow(at("2026-12-08T09:34:00-05:00"), {}), none);
  assert.deepEqual(dueNow(at("2026-12-08T09:35:00-05:00"), {}), { ...none, morning: true });
  assert.deepEqual(dueNow(at("2026-12-08T11:00:00-05:00"), { morningDay: "2026-12-08" }), none);
  assert.deepEqual(dueNow(at("2026-12-08T11:00:00-05:00"), { morningDay: "2026-12-08", unsettled: true }), { ...none, morning: true });
  assert.deepEqual(dueNow(at("2026-12-08T16:00:00-05:00"), { unsettled: true }), none);
  // Weekends: nothing. Summer time: still seven in the evening, New York's.
  assert.deepEqual(dueNow(at("2026-12-05T20:00:00-05:00"), {}), none);
  assert.deepEqual(dueNow(at("2026-12-06T10:00:00-05:00"), {}), none);
  assert.deepEqual(dueNow(at("2026-07-06T19:05:00-04:00"), {}), { ...none, evening: true });
  assert.deepEqual(dueNow(at("2026-07-06T18:05:00-04:00"), {}), none);
});

test("when the next evening run is, in words: tonight once it's past seven in New York, else the day by name", () => {
  const words = (iso: string, doneToday = false) => nextEveningWords(Date.parse(iso), doneToday);
  // Started on a Saturday morning: Monday's.
  assert.equal(words("2026-10-03T10:40:00-04:00"), "on Monday, Oct 5, at 7:00 PM New York time");
  // A weekday before seven: today's, named by its day, so it reads the same on a clock that isn't New York's.
  assert.equal(words("2026-10-05T10:00:00-04:00"), "on Monday, Oct 5, at 7:00 PM New York time");
  assert.equal(words("2026-10-05T18:59:00-04:00"), "on Monday, Oct 5, at 7:00 PM New York time");
  // From seven on a weekday the run is due now: it isn't put off to tomorrow.
  assert.equal(words("2026-10-05T19:00:00-04:00"), "tonight, at its next check (it's already past 7:00 PM in New York)");
  assert.equal(words("2026-10-05T23:59:00-04:00"), "tonight, at its next check (it's already past 7:00 PM in New York)");
  // Unless tonight's has been done: then it's the next weekday's.
  assert.equal(words("2026-10-05T19:00:00-04:00", true), "on Tuesday, Oct 6, at 7:00 PM New York time");
  assert.equal(words("2026-10-05T21:30:00-04:00", true), "on Tuesday, Oct 6, at 7:00 PM New York time");
  assert.equal(words("2026-10-09T21:30:00-04:00", true), "on Monday, Oct 12, at 7:00 PM New York time");
  // "Done today" before seven can't be tonight's run: nothing changes.
  assert.equal(words("2026-10-05T10:00:00-04:00", true), "on Monday, Oct 5, at 7:00 PM New York time");
  // Friday night after seven with nothing done: tonight. Past midnight it's Saturday: Monday's.
  assert.equal(words("2026-10-09T20:00:00-04:00"), "tonight, at its next check (it's already past 7:00 PM in New York)");
  assert.equal(words("2026-10-10T00:30:00-04:00"), "on Monday, Oct 12, at 7:00 PM New York time");
  // Across a year's end and a clock change.
  assert.equal(words("2026-12-31T20:00:00-05:00", true), "on Friday, Jan 1, at 7:00 PM New York time");
  assert.equal(words("2026-10-31T12:00:00-04:00"), "on Monday, Nov 2, at 7:00 PM New York time");
});

test("when the next run is, on New York's clock, through weekends and clock changes", () => {
  const next = (iso: string, minutes: number) => new Date(nextNyTime(Date.parse(iso), minutes)).toISOString();
  // A Monday in winter: New York is five hours behind UTC.
  assert.equal(next("2026-12-07T18:00:00-05:00", EVENING_FROM_MIN), "2026-12-08T00:00:00.000Z");
  assert.equal(next("2026-12-07T19:00:00-05:00", EVENING_FROM_MIN), "2026-12-08T00:00:00.000Z", "on the minute still counts");
  assert.equal(next("2026-12-07T19:00:30-05:00", EVENING_FROM_MIN), "2026-12-09T00:00:00.000Z", "past it: tomorrow's");
  assert.equal(next("2026-12-07T08:00:00-05:00", MORNING_FROM_MIN), "2026-12-07T14:35:00.000Z");
  assert.equal(next("2026-12-07T12:00:00-05:00", MORNING_FROM_MIN), "2026-12-08T14:35:00.000Z");
  assert.equal(next("2026-12-07T12:00:00-05:00", MISSED_FROM_MIN), "2026-12-08T04:30:00.000Z");
  // Friday night and the weekend: Monday's.
  assert.equal(next("2026-12-04T20:00:00-05:00", EVENING_FROM_MIN), "2026-12-08T00:00:00.000Z");
  assert.equal(next("2026-12-05T10:00:00-05:00", EVENING_FROM_MIN), "2026-12-08T00:00:00.000Z");
  assert.equal(next("2026-12-06T23:59:00-05:00", MORNING_FROM_MIN), "2026-12-07T14:35:00.000Z");
  // The clocks go forward on Sunday 8 March 2026 and back on Sunday 1 November: still seven in the evening, New York's.
  assert.equal(next("2026-03-06T20:00:00-05:00", EVENING_FROM_MIN), "2026-03-09T23:00:00.000Z");
  assert.equal(next("2026-10-30T20:00:00-04:00", EVENING_FROM_MIN), "2026-11-03T00:00:00.000Z");
  assert.equal(next("2026-07-06T10:00:00-04:00", EVENING_FROM_MIN), "2026-07-06T23:00:00.000Z");
  // Whatever it answers is a weekday at exactly that time.
  for (const iso of ["2026-01-01T03:00:00Z", "2026-03-07T12:00:00Z", "2026-03-08T06:59:00Z", "2026-11-01T05:30:00Z", "2026-11-01T06:30:00Z", "2026-06-20T23:59:59Z"]) {
    for (const minutes of [MORNING_FROM_MIN, EVENING_FROM_MIN, MISSED_FROM_MIN]) {
      const t = nextNyTime(Date.parse(iso), minutes);
      const c = nyClock(t);
      assert.ok(t >= Date.parse(iso) && t - Date.parse(iso) < 4 * 86_400_000, `${iso} ${minutes}`);
      assert.equal(c.minutes, minutes, `${iso} ${minutes}`);
      assert.ok(c.weekday >= 1 && c.weekday <= 5, `${iso} ${minutes}`);
    }
  }
});
