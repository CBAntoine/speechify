import { test } from "node:test";
import assert from "node:assert/strict";
import { BrokerError } from "../src/lib/trading/brokertypes.ts";
import { nyClock } from "../src/lib/trading/clock.ts";
import { earlyClose, hhmm, holidays, isMarketDay, marketCalendar, nyMs } from "../src/lib/trading/nyse.ts";
import { accountOf, advance, cancel, marketNow, needs, newPractice, openOrdersOf, orderByClientId, place, positionsOf, sellAll, setMark, type Ctx, type DayFeed, type Minute, type PState } from "../src/lib/trading/practicecore.ts";

// ── The market's calendar ─────────────────────────────────────────

test("the exchange's holidays for 2025, 2026 and 2027 match its published lists", () => {
  assert.deepEqual([...holidays(2025)].sort(), ["2025-01-01", "2025-01-09", "2025-01-20", "2025-02-17", "2025-04-18", "2025-05-26", "2025-06-19", "2025-07-04", "2025-09-01", "2025-11-27", "2025-12-25"]);
  // July 4, 2026 is a Saturday: the Friday before is the holiday.
  assert.deepEqual([...holidays(2026)].sort(), ["2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25"]);
  // Juneteenth and Christmas on a Saturday, July 4 on a Sunday.
  assert.deepEqual([...holidays(2027)].sort(), ["2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"]);
});

test("New Year's Day on a Saturday doesn't close the Friday before, and Juneteenth starts in 2022", () => {
  assert.equal(isMarketDay("2021-12-31"), true);
  assert.equal(isMarketDay("2022-06-20"), false);
  assert.equal(isMarketDay("2021-06-18"), true);
  assert.equal(isMarketDay("2026-12-12"), false, "a Saturday");
  assert.equal(isMarketDay("2026-12-08"), true);
});

test("the early closes: the day after Thanksgiving, and Christmas Eve and July 3 from Monday to Thursday", () => {
  for (const d of ["2025-11-28", "2025-12-24", "2025-07-03", "2026-11-27", "2026-12-24", "2024-07-03", "2027-11-26"]) assert.equal(earlyClose(d), true, d);
  for (const d of ["2026-07-02", "2026-12-23", "2025-12-26", "2027-12-23"]) assert.equal(earlyClose(d), false, d);
  assert.deepEqual(
    marketCalendar("2026-12-21", "2026-12-31").map((d) => `${d.date} ${d.close}`),
    ["2026-12-21 16:00", "2026-12-22 16:00", "2026-12-23 16:00", "2026-12-24 13:00", "2026-12-28 16:00", "2026-12-29 16:00", "2026-12-30 16:00", "2026-12-31 16:00"],
  );
});

test("New York times land on the right moment through both clock changes", () => {
  assert.equal(new Date(nyMs("2026-03-06", 570)).toISOString(), "2026-03-06T14:30:00.000Z");
  assert.equal(new Date(nyMs("2026-03-09", 570)).toISOString(), "2026-03-09T13:30:00.000Z");
  assert.equal(new Date(nyMs("2026-11-02", 570)).toISOString(), "2026-11-02T14:30:00.000Z");
  assert.equal(new Date(nyMs("2026-03-08", 180)).toISOString(), "2026-03-08T07:00:00.000Z");
  for (const [day, m] of [["2026-03-08", 600], ["2026-11-01", 600], ["2026-12-08", 960], ["2026-06-30", 0]] as const) {
    const c = nyClock(nyMs(day, m));
    assert.deepEqual([c.day, c.minutes], [day, m]);
  }
});

// ── The practice account ──────────────────────────────────────────

const D0 = "2026-12-07"; // Monday
const D1 = "2026-12-08";
const D2 = "2026-12-09";
const at = (day: string, hm: string, sec = 0) => nyMs(day, hhmm(hm)) + sec * 1000;
type Data = Record<string, Record<string, DayFeed>>;
const ctxAt = (now: number, data: Data = {}): Ctx => ({ now, feed: (s, d) => data[s]?.[d], costPct: 0.05, marginRatePct: 6.5 });
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** A whole regular session at one price, with some minutes changed. */
function minutes(day: string, base: number, over: Record<string, Partial<Minute>> = {}): Minute[] {
  const out: Minute[] = [];
  for (let m = 570; m < 960; m++) out.push({ t: nyMs(day, m), o: base, h: base, l: base, c: base, ...over[hm(m)] });
  return out;
}
const eod = (c: number, more: Partial<{ o: number; l: number; div: number; split: number }> = {}) => ({ o: more.o ?? c, h: c, l: more.l ?? c, c, div: more.div ?? 0, split: more.split ?? 1 });
/** An account that has held 100 SPY since the close before, bought at 600. */
function holding(now: number, cash = 40_000): PState {
  const s = newPractice(100_000, now);
  s.cash = cash;
  s.holdings.SPY = { qty: 100, avgEntry: 600 };
  s.heldAtClose = { SPY: 100 };
  setMark(s, "SPY", 600, at(s.closedThrough, "16:00"));
  return s;
}
const refusal = (code: string, re: RegExp) => (err: unknown) => err instanceof BrokerError && err.code === code && re.test(err.message);

test("where the market stands: open, shut for the night, and the weekend", () => {
  assert.deepEqual([marketNow(at(D1, "10:00")).open, marketNow(at(D1, "10:00")).day], [true, D1]);
  assert.deepEqual([marketNow(at(D1, "20:00")).open, marketNow(at(D1, "20:00")).day], [false, D2]);
  assert.deepEqual([marketNow(at("2026-12-12", "12:00")).open, marketNow(at("2026-12-12", "12:00")).next.day], [false, "2026-12-14"]);
  assert.equal(newPractice(1000, at(D1, "10:00")).closedThrough, D0);
  assert.equal(newPractice(1000, at(D1, "20:00")).closedThrough, D1);
  assert.equal(newPractice(1000, at(D1, "08:00")).closedThrough, D0);
});

test("an order for the open fills at the day's first trade, with the trading cost in its price", () => {
  const s = newPractice(100_000, at(D0, "20:00"));
  setMark(s, "SPY", 600, at(D0, "16:00"));
  const o = place(s, { symbol: "SPY", qty: 100, side: "buy", tif: "opg", clientId: "b1" }, ctxAt(at(D0, "20:00")));
  assert.equal(o.status, "accepted");
  // Asked twice by the same name: the same order, not a second one.
  assert.equal(place(s, { symbol: "SPY", qty: 100, side: "buy", tif: "opg", clientId: "b1" }, ctxAt(at(D0, "20:01"))).id, o.id);
  assert.equal(s.orders.length, 1);
  const data = { SPY: { [D1]: { minutes: minutes(D1, 600, { "09:30": { o: 601 } }) } } };
  // Before the first minute is over, nothing has filled.
  advance(s, ctxAt(at(D1, "09:30", 30), data));
  assert.equal(orderByClientId(s, "b1")!.status, "accepted");
  advance(s, ctxAt(at(D1, "09:45"), data));
  const b = orderByClientId(s, "b1")!;
  assert.deepEqual([b.status, b.filledQty, b.filledPrice, b.filledAt], ["filled", 100, 601.3005, new Date(at(D1, "09:30")).toISOString()]);
  assert.equal(s.cash, 39_869.95);
  assert.deepEqual(positionsOf(s), [{ symbol: "SPY", qty: 100, avgEntry: 601.3005, price: 600, value: 60_000 }]);
});

test("a stop order goes off only on prices from after it was placed, and a market order during the day fills at the next minute", () => {
  const s = newPractice(100_000, at(D0, "20:00"));
  setMark(s, "SPY", 600, at(D0, "16:00"));
  place(s, { symbol: "SPY", qty: 100, side: "buy", tif: "opg", clientId: "b1" }, ctxAt(at(D0, "20:00")));
  const data = { SPY: { [D1]: { minutes: minutes(D1, 600, { "09:30": { o: 601 }, "09:50": { l: 590 }, "10:02": { o: 597, l: 594 }, "10:20": { o: 610 } }) } } };
  advance(s, ctxAt(at(D1, "10:00", 30), data));
  place(s, { symbol: "SPY", qty: 100, side: "sell", tif: "gtc", stopPrice: 595, clientId: "s1" }, ctxAt(at(D1, "10:00", 30), data));
  advance(s, ctxAt(at(D1, "10:01", 59), data));
  assert.equal(orderByClientId(s, "s1")!.status, "new", "the 9:50 low was before the stop was placed");
  advance(s, ctxAt(at(D1, "10:05"), data));
  const st = orderByClientId(s, "s1")!;
  assert.deepEqual([st.status, st.filledPrice, st.filledAt], ["filled", 594.7025, new Date(at(D1, "10:02")).toISOString()]);
  assert.equal(s.cash, 99_340.2);
  assert.deepEqual(positionsOf(s), []);
  // Bought again during the day: the minute after the order, at its open.
  setMark(s, "SPY", 600, at(D1, "10:05"));
  const d = place(s, { symbol: "SPY", qty: 10, side: "buy", tif: "day", clientId: "d1" }, ctxAt(at(D1, "10:19", 10), data));
  assert.equal(d.status, "new");
  advance(s, ctxAt(at(D1, "10:30"), data));
  assert.equal(orderByClientId(s, "d1")!.filledPrice, 610.305);
});

test("a stop the price opens under fills at the opening price, not the stop's", () => {
  const s = holding(at(D0, "20:00"));
  place(s, { symbol: "SPY", qty: 100, side: "sell", tif: "gtc", stopPrice: 595, clientId: "s1" }, ctxAt(at(D0, "20:00")));
  advance(s, ctxAt(at(D1, "09:31"), { SPY: { [D1]: { minutes: minutes(D1, 589, { "09:30": { o: 590, l: 588 } }) } } }));
  assert.equal(orderByClientId(s, "s1")!.filledPrice, 589.705);
  assert.equal(s.cash, 98_970.5);
});

test("a stop on a day without minutes goes by the day's official low once the figures are out", () => {
  const s = holding(at(D0, "20:00"));
  place(s, { symbol: "SPY", qty: 100, side: "sell", tif: "gtc", stopPrice: 595, clientId: "s1" }, ctxAt(at(D0, "20:00")));
  advance(s, ctxAt(at(D1, "18:00"), { SPY: { [D1]: { minutes: [], eod: eod(598, { o: 599, l: 593 }) } } }));
  const st = orderByClientId(s, "s1")!;
  assert.deepEqual([st.status, st.filledPrice], ["filled", px(595 * 0.9995)]);
  assert.equal(s.closedThrough, D1);
});

const px = (x: number) => Math.round(x * 10_000) / 10_000;

test("an order no price came through for ends with the day, and the close waits for the day's figures until shortly before the next open", () => {
  const s = newPractice(100_000, at(D0, "20:00"));
  setMark(s, "SPY", 600, at(D0, "16:00"));
  place(s, { symbol: "SPY", qty: 10, side: "buy", tif: "opg", clientId: "b1" }, ctxAt(at(D0, "20:00")));
  const none = { SPY: { [D1]: { minutes: [] } } };
  advance(s, ctxAt(at(D1, "16:30"), none));
  assert.equal(s.closedThrough, D0, "waiting for the day's figures");
  assert.equal(orderByClientId(s, "b1")!.status, "accepted");
  advance(s, ctxAt(at(D2, "09:00"), none));
  assert.equal(s.closedThrough, D1);
  const b = s.orders[0];
  assert.deepEqual([b.status, b.why], ["expired", "No price came through for SPY at the open."]);
  // A market order sent in the last minute: no minute after it, so it ends at the close.
  const t = holding(at(D0, "20:00"));
  const data = { SPY: { [D1]: { minutes: minutes(D1, 600), eod: eod(600) } } };
  advance(t, ctxAt(at(D1, "15:59", 30), data));
  place(t, { symbol: "SPY", qty: 5, side: "buy", tif: "day", clientId: "late" }, ctxAt(at(D1, "15:59", 30), data));
  advance(t, ctxAt(at(D1, "18:00"), data));
  assert.deepEqual([t.orders[0].status, t.orders[0].why], ["expired", "No price came through for SPY before the close."]);
});

test("a cancel says whether it took", () => {
  const s = newPractice(100_000, at(D0, "20:00"));
  setMark(s, "SPY", 600, at(D0, "16:00"));
  const o = place(s, { symbol: "SPY", qty: 10, side: "buy", tif: "opg", clientId: "b1" }, ctxAt(at(D0, "20:00")));
  assert.equal(cancel(s, o.id, at(D0, "20:05")), "cancelled");
  assert.equal(cancel(s, o.id, at(D0, "20:06")), "over");
  assert.equal(cancel(s, "pa-999", at(D0, "20:06")), "gone");
  assert.equal(orderByClientId(s, "b1")!.status, "canceled");
  assert.deepEqual(openOrdersOf(s), []);
});

test("it never sells or stops more shares than it holds and hasn't already promised", () => {
  const s = holding(at(D0, "20:00"));
  assert.throws(() => place(s, { symbol: "SPY", qty: 150, side: "sell", tif: "opg", clientId: "x" }, ctxAt(at(D0, "20:00"))), refusal("not_allowed", /^insufficient qty available for order \(requested: 150, available: 100\)$/));
  place(s, { symbol: "SPY", qty: 100, side: "sell", tif: "opg", clientId: "sell" }, ctxAt(at(D0, "20:00")));
  assert.throws(() => place(s, { symbol: "SPY", qty: 100, side: "sell", tif: "gtc", stopPrice: 590, clientId: "stop" }, ctxAt(at(D0, "20:01"))), refusal("not_allowed", /available: 0/));
  assert.throws(() => place(s, { symbol: "QQQ", qty: 1, side: "sell", tif: "opg", clientId: "short" }, ctxAt(at(D0, "20:01"))), refusal("not_allowed", /available: 0/));
  // Held fewer by the open than the sale was for: it sells what's there and says so.
  s.holdings.SPY.qty = 60;
  advance(s, ctxAt(at(D1, "09:31"), { SPY: { [D1]: { minutes: minutes(D1, 600) } } }));
  const o = orderByClientId(s, "sell")!;
  assert.deepEqual([o.status, o.filledQty], ["expired", 60]);
  assert.deepEqual(positionsOf(s), []);
});

test("a stop has to be under the price, and only sells", () => {
  const s = holding(at(D0, "20:00"));
  assert.throws(() => place(s, { symbol: "SPY", qty: 100, side: "sell", tif: "gtc", stopPrice: 600, clientId: "x" }, ctxAt(at(D0, "20:00"))), refusal("invalid", /under SPY's price/));
  assert.throws(() => place(s, { symbol: "SPY", qty: 100, side: "buy", tif: "gtc", stopPrice: 590, clientId: "y" }, ctxAt(at(D0, "20:00"))), refusal("invalid", /only to sell/));
  assert.throws(() => place(s, { symbol: "SPY", qty: 1.5, side: "sell", tif: "opg", clientId: "z" }, ctxAt(at(D0, "20:00"))), refusal("invalid", /whole share/));
  assert.throws(() => place(s, { symbol: "SPY", qty: 1, side: "sell", tif: "opg", clientId: "w" }, ctxAt(at(D1, "11:00"))), refusal("invalid", /while the market is closed/));
});

test("a buy has to fit in the buying power, which counts the buys already queued", () => {
  const s = newPractice(100_000, at(D0, "20:00"));
  setMark(s, "SPY", 600, at(D0, "16:00"));
  assert.equal(accountOf(s, at(D0, "20:00"), 0.05).buyingPower, 200_000);
  assert.throws(() => place(s, { symbol: "SPY", qty: 400, side: "buy", tif: "opg", clientId: "big" }, ctxAt(at(D0, "20:00"))), refusal("not_allowed", /^insufficient buying power/));
  place(s, { symbol: "SPY", qty: 300, side: "buy", tif: "opg", clientId: "b1" }, ctxAt(at(D0, "20:00")));
  assert.equal(accountOf(s, at(D0, "20:00"), 0.05).buyingPower, 19_910);
  assert.throws(() => place(s, { symbol: "SPY", qty: 50, side: "buy", tif: "opg", clientId: "b2" }, ctxAt(at(D0, "20:00"))), refusal("not_allowed", /buying power/));
  assert.throws(() => place(s, { symbol: "IWM", qty: 1, side: "buy", tif: "opg", clientId: "b3" }, ctxAt(at(D0, "20:00"))), refusal("invalid", /no recent price for IWM/));
});

test("a dividend goes to the shares held the evening before, and the account's value at the last close is the broker's", () => {
  const s = holding(at(D0, "20:00"));
  setMark(s, "SPY", 600, at(D0, "16:00"));
  place(s, { symbol: "SPY", qty: 50, side: "buy", tif: "opg", clientId: "more" }, ctxAt(at(D0, "20:00")));
  const data = { SPY: { [D1]: { minutes: minutes(D1, 600), eod: eod(600, { div: 1.5 }) } } };
  advance(s, ctxAt(at(D1, "12:00"), data));
  assert.equal(accountOf(s, at(D1, "12:00"), 0.05).lastEquity, 100_000);
  advance(s, ctxAt(at(D1, "18:00"), data));
  assert.equal(s.closedThrough, D1);
  // 40,000 − 50 × 600.30 + 100 × 1.50
  assert.equal(s.cash, 10_135);
  assert.match(s.notes.at(-1)!.text, /SPY paid a dividend of \$1\.50 a share: \$150\.00 on 100 shares\./);
  assert.deepEqual(s.heldAtClose, { SPY: 150 });
  // The evening after the close: still against the close before. The next morning: against this one.
  assert.equal(accountOf(s, at(D1, "20:00"), 0.05).lastEquity, 100_000);
  assert.equal(accountOf(s, at(D2, "10:00"), 0.05).lastEquity, 100_135);
});

test("borrowed money pays interest to the next market day, over the weekend on a Friday", () => {
  const thu = "2026-12-10";
  const fri = "2026-12-11";
  const s = holding(at(thu, "20:00"), -50_000);
  advance(s, ctxAt(at(fri, "18:00"), { SPY: { [fri]: { minutes: minutes(fri, 600), eod: eod(600) } } }));
  assert.equal(s.closedThrough, fri);
  assert.equal(s.cash, -50_027.08);
});

test("a split: nothing trades on the jump, the stop comes off, and the shares and their price are put right at the close", () => {
  const s = holding(at(D0, "20:00"));
  place(s, { symbol: "SPY", qty: 100, side: "sell", tif: "gtc", stopPrice: 570, clientId: "s1" }, ctxAt(at(D0, "20:00")));
  const data = { SPY: { [D1]: { minutes: minutes(D1, 300, { "09:30": { o: 301 } }), eod: eod(300, { split: 2 }) } } };
  advance(s, ctxAt(at(D1, "10:00"), data));
  const st = orderByClientId(s, "s1")!;
  assert.equal(st.status, "canceled");
  assert.equal(s.orders[0].why, "SPY opened 50% below its last price, which usually means a split, so nothing in it was traded that day.");
  assert.equal(accountOf(s, at(D1, "10:00"), 0.05).equity, 100_000, "valued at the last price before the jump");
  assert.throws(() => place(s, { symbol: "SPY", qty: 10, side: "sell", tif: "day", clientId: "x" }, ctxAt(at(D1, "10:00"), data)), refusal("not_allowed", /split/));
  advance(s, ctxAt(at(D1, "18:00"), data));
  assert.deepEqual(positionsOf(s), [{ symbol: "SPY", qty: 200, avgEntry: 300, price: 300, value: 60_000 }]);
  assert.deepEqual(s.frozen, {});
  assert.match(s.notes.at(-1)!.text, /SPY split 2 for 1: 100 shares became 200\./);
});

test("sell everything: now while the market's open, at the next open while it's shut, cancelling every order first", () => {
  const s = holding(at(D0, "20:00"));
  place(s, { symbol: "SPY", qty: 100, side: "sell", tif: "gtc", stopPrice: 570, clientId: "s1" }, ctxAt(at(D0, "20:00")));
  const data = { SPY: { [D1]: { minutes: minutes(D1, 600, { "11:01": { o: 605 } }) } } };
  advance(s, ctxAt(at(D1, "11:00", 20), data));
  assert.deepEqual(sellAll(s, ctxAt(at(D1, "11:00", 20), data)), [{ symbol: "SPY", ok: true }]);
  assert.equal(orderByClientId(s, "s1")!.status, "canceled");
  assert.equal(openOrdersOf(s)[0].type, "market");
  advance(s, ctxAt(at(D1, "11:03"), data));
  assert.deepEqual(positionsOf(s), []);
  assert.equal(s.cash, 40_000 + 100 * 604.6975);
  const t = holding(at(D0, "20:00"));
  sellAll(t, ctxAt(at(D0, "21:00")));
  const o = openOrdersOf(t)[0];
  assert.deepEqual([o.status, o.side, o.type, o.qty], ["accepted", "sell", "market", 100]);
  assert.equal(t.orders[0].forDay, D1);
});

test("it asks for the minutes of the day under way and the figures of each close that's due", () => {
  const s = holding(at(D0, "20:00"));
  assert.deepEqual(needs(s, at(D0, "21:00")), []);
  assert.deepEqual(needs(s, at(D1, "10:00")), [{ symbol: "SPY", day: D1, minutes: true, eod: false }]);
  assert.deepEqual(needs(s, at(D1, "16:30")), [{ symbol: "SPY", day: D1, minutes: true, eod: true }]);
  // Two closes behind: only the official figures of the older day.
  assert.deepEqual(needs(s, at(D2, "10:00")), [
    { symbol: "SPY", day: D1, minutes: false, eod: true },
    { symbol: "SPY", day: D2, minutes: true, eod: false },
  ]);
});
