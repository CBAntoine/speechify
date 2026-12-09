import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENTS } from "../src/lib/agents/roster.ts";
import { buildBriefing } from "../src/lib/copilot/briefing.ts";
import { COPILOT_CRM_TOOLS } from "../src/lib/copilot/screens.ts";
import type { BotView, FillRec, LogLine } from "../src/lib/trading/bot.ts";
import type { Stats } from "../src/lib/trading/engine.ts";
import type { LabView, Lineup, StepState } from "../src/lib/trading/lab.ts";
import { EVERYTHING_MAX, labReport, needsALook, partOf, REPORT_PARTS, statsWords, tradingGlance, tradingNews, whenWords, type LabFacts } from "../src/lib/trading/report.ts";
import { BREAKOUT, DIP_BUY, SLOT_PCT, TREND_200 } from "../src/lib/trading/signals.ts";
import { defaultSettings } from "../src/lib/trading/types.ts";
import type { Db } from "../src/lib/types.ts";
import { sampleDb } from "./fixtures/samples.ts";

// The copilot's read of the Trading lab (src/lib/trading/report.ts): what the screens show, in words, and nothing that
// could act on the lab or give away the Telegram connect code or chat.

const IDS = ["download", "study", "checks", "core", "funnel", "portfolio", "repick"] as const;

function freshSteps(): StepState[] {
  return IDS.map((id, i) => (i === 0 ? { id, state: "ready", canRun: true } : { id, state: "blocked", canRun: false, why: "Download the prices first (step 2a)." }));
}

function emptyLab(): LabView {
  return { keys: { ready: false, live: false, account: "practice", tiingo: false, alpaca: false }, settings: defaultSettings(), settingsFp: "set-fp", isDefault: true, steps: freshSteps(), ledger: [], asks: [] };
}

const NO_PRICES = "The practice account needs prices from Tiingo, which is free and open to any country: connect it in Setup.";

function idleBot(): BotView {
  return {
    broker: { kind: "practice", ready: false, problem: NO_PRICES, practice: { started: false, startCash: 100_000, notes: [] } },
    keys: { ready: false, live: false },
    on: false,
    blocked: "the paper account isn't connected yet.",
    holds: [],
    equity: [],
    limits: { blockedToday: false, hwm: 0, drawdown: 0, worstDrop: 0.18, borrowStopped: false, dayBlockPct: 3, dayPausePct: 5 },
    schedule: { checks: { state: "never" }, nextEvening: "2026-12-09T00:00:00.000Z", nextMorning: "2026-12-09T14:35:00.000Z", nextEveningWords: "today after 7:00 PM", nyTime: "2:15 PM", nyDay: "2026-12-08", fp: "sched-fp" },
    telegram: { token: false, chat: false, fromSettings: false },
    log: [],
  };
}

const STATS: Stats = { ret: 0.21, perYear: 0.1, maxDd: 0.08, rd: 1.25, years: 2, trades: 6, wins: 4, avgTrade: 0.012, profitFactor: 2.5 };

const LINEUP: Lineup = {
  at: "2026-12-01T20:00:00.000Z",
  source: "research",
  coreKey: "core:SPY:GLD:sma200",
  core: { engine: "SPY", safe: "GLD", rule: TREND_200 },
  sleeves: [{ key: "dip:QQQ", symbol: "QQQ", kind: "dip", rule: DIP_BUY, name: "Dip Buy on QQQ", worstDd: 0.12, tradesPerYear: 8.4, rd: 1.9 }],
  volHalf: true,
  slotPct: SLOT_PCT,
  worstDrop: 0.18,
  coreWorstDd: 0.15,
  bench: [{ key: "brk:XLK", symbol: "XLK", kind: "breakout", rule: BREAKOUT, name: "Breakout on XLK", worstDd: 0.2, tradesPerYear: 5, rd: 1.1 }],
  fp: "lineup-fp",
};

// What the owner's Telegram connection looks like inside the app: neither of these may reach the copilot.
const CODE = "482913";
const CHAT_NAME = "Secret Chat Name";

function busyBot(): BotView {
  const idle = idleBot();
  return {
    ...idle,
    broker: { kind: "alpaca", ready: true },
    keys: { ready: true, live: false },
    on: true,
    startedAt: "2026-11-02T15:00:00.000Z",
    blocked: undefined,
    lineup: { core: "SPY while it closes above its 200-day average, GLD while it doesn't", sleeves: ["Dip Buy on QQQ"], worstDrop: 0.18, fp: "lineup-fp", changed: false },
    account: { at: "2026-12-08T00:05:00.000Z", equity: 104_250, cash: 12_000, buyingPower: 200_000, multiplier: 2, positions: 2 },
    startEquity: 100_000,
    holds: [
      { name: "Core", symbol: "SPY", shares: 140, entryDay: "2026-11-03", entryPrice: 590.12, stopOn: false, stopTried: false },
      { name: "Dip Buy on QQQ", symbol: "QQQ", shares: 30, entryDay: "2026-12-05", entryPrice: 512.4, stop: 471.41, stopOn: false, stopTried: true },
    ],
    pending: {
      decidedOn: "2026-12-07",
      forDay: "2026-12-08",
      settled: true,
      orders: [
        { words: "Buy 30 QQQ for Dip Buy on QQQ", status: "filled" },
        { words: "Sell 10 SPY for the Core", status: "dead", note: "The broker turned it down: not enough shares." },
        { words: "Buy 5 GLD for the Core", status: "dead", note: "Cancelled when the bot was paused." },
      ],
    },
    lastEvening: { day: "2026-12-07", at: "2026-12-08T00:02:00.000Z", ok: false, why: "The paper account didn't answer." },
    lastMorning: { day: "2026-12-08", at: "2026-12-08T14:40:00.000Z", ok: true, settled: true, did: ["Bought 30 QQQ at $512.40."] },
    equity: [
      { day: "2026-12-04", value: 103_000 },
      { day: "2026-12-07", value: 104_250, change: 0.0121 },
    ],
    limits: {
      paused: { at: "2026-12-08T00:03:00.000Z", by: "limit", why: "The account fell 5.2% in a day." },
      blockedToday: true,
      dayChange: -0.052,
      hwm: 110_000,
      drawdown: 0.0523,
      worstDrop: 0.18,
      borrowStopped: false,
      canBorrow: true,
      dayBlockPct: 3,
      dayPausePct: 5,
    },
    halted: { at: "2026-12-08T00:04:00.000Z", why: "The bot's books and the paper account don't agree.", mismatches: [{ symbol: "SPY", bot: 140, broker: 130 }] },
    schedule: { ...idle.schedule, checks: { state: "stopped", lastAt: "2026-12-06T17:00:00.000Z" } },
    telegram: { token: true, chat: true, fromSettings: false, name: CHAT_NAME, code: CODE, lastOkAt: "2026-12-07T00:05:00.000Z", lastError: "Telegram said the bot was blocked.", lastErrorAt: "2026-12-08T00:06:00.000Z" },
    log: [
      { id: "l2", at: "2026-12-08T00:04:00.000Z", kind: "alert", text: "The bot stopped itself.", lines: ["SPY: the books say 140, the account holds 130."] },
      { id: "l1", at: "2026-11-02T15:00:00.000Z", kind: "start", text: "Started with $100,000.", lines: Array.from({ length: 14 }, (_, i) => `line ${i + 1}`) },
    ],
  };
}

const FILLS: FillRec[] = [
  { id: "f2", at: "2026-12-08T14:31:00.000Z", day: "2026-12-08", leg: "dip:QQQ", symbol: "QQQ", side: "buy", qty: 30, price: 512.4, reason: "entry", how: "open", clientId: "rm-t-2" },
  { id: "f1", at: "2026-11-03T14:31:00.000Z", day: "2026-11-03", leg: "core", symbol: "SPY", side: "buy", qty: 140, price: 590.12, reason: "switch", how: "open", clientId: "rm-t-1" },
];

function busy(): LabFacts {
  const lab: LabView = {
    ...emptyLab(),
    keys: { ready: true, live: false, source: "alpaca", account: "alpaca", tiingo: false, alpaca: true },
    lineup: LINEUP,
    ledger: [{ key: "core:SPY:GLD:sma200", what: "core", name: "The Core: SPY or GLD", at: "2026-12-01T19:00:00.000Z", from: "2025-01-02", to: "2026-11-30", data: "px-fp", money: { capital: 100_000, costPct: 0.05, marginRatePct: 6.5 }, stats: STATS, pass: true }],
  };
  return { lab, bot: busyBot(), fills: FILLS };
}

test("an empty lab reads as not started, with nothing to look at", () => {
  const r = labReport({ lab: emptyLab(), bot: idleBot(), fills: [] }, "overview");
  assert.equal(r.part, "overview");
  assert.match(String(r.read_only), /^Read-only\. .*can't run a step/);
  assert.match(String(r.paper_account), /^Not connected yet\. The practice account built into the app works from any country, Canada included, and needs a free Tiingo key/);
  assert.match(String(r.paper_account), /Architecture tab → Prices and your paper account has the steps\.$/);
  const research = r.research as Record<string, unknown>;
  assert.equal(research.progress, "0 of 7 research steps done and up to date.");
  assert.equal((research.steps as string[])[0], "Step 2a, Prices (Logic tab): not run yet, and ready to run.");
  assert.equal((research.steps as string[])[1], "Step 2b, Asset study (Logic tab): can't run yet. Download the prices first (step 2a).");
  assert.match(String(research.next), /^Next: step 2a, Prices \(Logic tab\)\. It can run now/);
  assert.equal(research.prices, "Not downloaded yet.");
  assert.match(String(r.lineup), /^No lineup yet/);
  const bot = r.paper_bot as Record<string, unknown>;
  assert.equal(bot.status, "Off: it has never been started.");
  assert.equal(bot.can_it_start, "Not yet: the paper account isn't connected yet.");
  assert.equal(bot.holding, "Nothing: the account is in cash.");
  assert.equal(bot.orders_for_the_open, "None.");
  assert.match(String(bot.alerts), /^Telegram alerts aren't set up/);
  assert.deepEqual(r.needs_a_look, []);
  assert.deepEqual(r.latest_from_the_bot, []);
  assert.match(String(r.more), /part settings .* research .* bot .* log/);
});

test("what needs a look comes first: a stop, a pause, a missing stop order, a turned-down order, a failed run", () => {
  const f = busy();
  const look = needsALook(f.lab, f.bot);
  assert.ok(look.some((x) => x.startsWith("The bot stopped itself (Dec 7, 2026, 7:04 PM)") && x.includes("SPY: the bot's books say 140 shares, the account holds 130")), look.join("\n"));
  assert.ok(look.some((x) => x.startsWith("A safety limit paused the bot (Dec 7, 2026, 7:03 PM): The account fell 5.2% in a day.")));
  assert.ok(look.includes("Dip Buy on QQQ has no stop order at the broker right now (its stop is $471.41). The bot tries again at its next check."));
  assert.ok(look.includes("Sell 10 SPY for the Core: The broker turned it down: not enough shares."));
  assert.ok(!look.some((x) => x.includes("Cancelled when the bot was paused")), "an order the bot cancelled itself isn't trouble");
  assert.ok(look.includes("The evening run of Dec 7, 2026 stopped before it finished: The paper account didn't answer."));
  assert.ok(look.some((x) => x.startsWith("Background checks aren't arriving")));
  assert.ok(look.some((x) => x.startsWith("The last alert didn't reach Telegram (Dec 7, 2026, 7:06 PM)")));
  assert.ok(!look.some((x) => x.startsWith("Alerts aren't set up")), "alerts are set up");
  // A real-money key comes before everything else.
  const live = needsALook({ ...f.lab, keys: { ready: false, live: true, account: "alpaca", tiingo: false, alpaca: true } }, { ...f.bot, keys: { ready: false, live: true }, broker: { kind: "alpaca", ready: false, problem: "These are keys for a real-money Alpaca account." } });
  assert.match(live[0], /^The saved Alpaca keys are for a real-money account, so the lab refuses them and the bot won't run\. Delete both to use the practice account/);
  assert.equal(live.filter((x) => /real-money/.test(x)).length, 1, "said once");
  // Keys gone while the bot runs, and alerts with nowhere to go.
  const gone = needsALook({ ...f.lab, keys: { ready: false, live: false, account: "practice", tiingo: false, alpaca: false } }, { ...idleBot(), on: true, startedAt: "2026-11-02T15:00:00.000Z" });
  assert.equal(gone[0], "The bot can't run: the practice account needs prices from Tiingo, which is free and open to any country: connect it in Setup.");
  assert.ok(gone.some((x) => x.startsWith("Alerts aren't set up, so nothing reaches your phone")));
});

test("the practice account: where the orders go, what it noted, and trouble reaching Tiingo", () => {
  const f = busy();
  const lab: LabView = { ...f.lab, keys: { ready: true, live: false, source: "tiingo", account: "practice", tiingo: true, alpaca: false } };
  const bot: BotView = {
    ...f.bot,
    broker: {
      kind: "practice",
      ready: true,
      practice: {
        started: true,
        startedAt: "2026-11-02T15:00:00.000Z",
        startCash: 100_000,
        notes: [{ at: "2026-12-05T22:00:00.000Z", text: "SPY paid a dividend of $1.50 a share: $210.00 on 140 shares." }],
        problem: { at: "2026-12-08T15:00:00.000Z", text: "Tiingo didn't answer." },
      },
    },
  };
  const r = labReport({ lab, bot, fills: [] }, "overview");
  assert.equal(r.paper_account, "Connected. Prices come from Tiingo, and the bot's pretend orders go to the practice account built into the app, which fills them at Tiingo's prices. The keys are saved in the hosting's settings; the app never shows them.");
  assert.match(String(r.what_it_is), /practice account built into the app, which works from any country, Canada included/);
  // What Tiingo itself last said about its key, as the connect card's steps show it.
  const at = Date.parse("2026-12-08T15:00:00.000Z");
  const said = (tiingoCheck: LabView["keys"]["tiingoCheck"]) => labReport({ lab: { ...lab, keys: { ...lab.keys, tiingoCheck } }, bot, fills: [] }, "overview").paper_account;
  assert.match(String(said({ ok: true, at })), /never shows them\. Tiingo last answered with its key on Dec 8, 2026, 10:00 AM\.$/);
  assert.match(String(said({ ok: false, at, text: "Invalid token." })), /never shows them\. But Tiingo turned its saved key away on Dec 8, 2026, 10:00 AM, saying “Invalid token\.” Until it's replaced, Tiingo's prices can't be downloaded and the practice account can't fill orders\./);
  const glance = r.paper_bot as Record<string, unknown>;
  assert.equal(glance.trades_on, "The practice account built into the app, with Tiingo's prices.");
  const p = glance.practice_account as Record<string, unknown>;
  assert.match(String(p.what_it_is), /for anyone Alpaca won't take \(Canada, for one\)/);
  assert.equal(p.started, "Nov 2, 2026, 10:00 AM, with $100,000 of pretend money.");
  assert.deepEqual(p.what_it_noted, ["Dec 5, 2026, 5:00 PM: SPY paid a dividend of $1.50 a share: $210.00 on 140 shares."]);
  assert.equal(p.trouble, "The last look didn't get Tiingo's prices (Dec 8, 2026, 10:00 AM): Tiingo didn't answer. It catches up at its next look, so no fill is missed.");
  assert.ok((r.needs_a_look as string[]).includes("The practice account's last look didn't get Tiingo's prices (Dec 8, 2026, 10:00 AM): Tiingo didn't answer. It catches up at its next look, so no fill is missed."));
  assert.equal(tradingGlance(lab, bot).trades_on, "the practice account built into the app");

  // Not started yet: it opens with the settings' money at the bot's first order.
  const fresh = labReport({ lab, bot: { ...bot, broker: { kind: "practice", ready: true, practice: { started: false, startCash: 50_000, notes: [] } } }, fills: [] }, "bot");
  assert.equal((fresh.practice_account as Record<string, unknown>).started, "Not yet: it opens with $50,000 of pretend money the first time the bot sends an order.");
  assert.equal((fresh.practice_account as Record<string, unknown>).what_it_noted, "Nothing yet: no dividends, splits or missing prices.");

  // Started on one account while the other is connected now: the bot does nothing and says why.
  const moved = "The bot was started on Alpaca's paper account, and its keys are no longer saved, so it's doing nothing. Put them back in Setup, or stop the bot and start it again on the practice account.";
  const sw = labReport({ lab, bot: { ...bot, broker: { ...bot.broker, switched: moved } }, fills: [] }, "overview");
  assert.ok((sw.needs_a_look as string[]).includes(moved));
  assert.equal((sw.paper_bot as Record<string, unknown>).account_changed, moved);

  // Alpaca's account: no practice section, and Sell everything's leftovers can be sold in Alpaca's dashboard.
  const a = labReport(f, "overview");
  assert.equal(a.paper_account, "Connected. Prices come from Alpaca, and the bot's pretend orders go to an Alpaca paper account. The keys are saved in the hosting's settings; the app never shows them.");
  assert.equal((a.paper_bot as Record<string, unknown>).trades_on, "An Alpaca paper account.");
  assert.equal((a.paper_bot as Record<string, unknown>).practice_account, undefined);
  const leftover = { ...f.bot, on: false, unsold: [{ symbol: "QQQ", why: "The broker turned the sale down." }] } as BotView;
  assert.ok(needsALook(f.lab, leftover).includes("Sell everything couldn't sell QQQ: The broker turned the sale down. Press Sell everything again, or sell it in Alpaca's paper dashboard."));
  assert.ok(needsALook(lab, { ...leftover, broker: bot.broker }).includes("Sell everything couldn't sell QQQ: The broker turned the sale down. Press Sell everything again."));
});

test("the bot part says what the Harness tab shows", () => {
  const bot = labReport(busy(), "bot");
  assert.equal(bot.status, "On, but it stopped itself Dec 7, 2026, 7:04 PM: The bot's books and the paper account don't agree. It places no orders until its books and the account agree.");
  assert.match(String(bot.paused), /^A safety limit paused it: The account fell 5\.2% in a day\. \(Dec 7, 2026, 7:03 PM\)\. No new short-term trades/);
  assert.equal(
    bot.account,
    "Worth $104,250 of pretend money, $12,000 of it in cash, as of Dec 7, 2026, 7:05 PM. That's +4.2% since the bot started with $100,000. At the last evening run's close (Dec 7, 2026) it was worth $104,250, +1.21% on the market day before. It may borrow, as the backtest assumes."
  );
  assert.deepEqual(bot.holding, [
    "Core: 140 shares of SPY, bought Nov 3, 2026 at $590.12.",
    "Dip Buy on QQQ: 30 shares of QQQ, bought Dec 5, 2026 at $512.40. Its stop, at $471.41, is not in place.",
  ]);
  assert.deepEqual(bot.orders_for_the_open, {
    for_the_open_on: "Dec 8, 2026",
    decided_on: "Dec 7, 2026",
    all_over: "Yes.",
    orders: ["Buy 30 QQQ for Dip Buy on QQQ: filled.", "Sell 10 SPY for the Core: over. The broker turned it down: not enough shares.", "Buy 5 GLD for the Core: over. Cancelled when the bot was paused."],
  });
  assert.match(String(bot.last_evening_run), /^The evening run of Dec 7, 2026, at Dec 7, 2026, 7:02 PM: stopped before it finished\. The paper account didn't answer\./);
  assert.match(String(bot.last_morning_check), /The open's orders are all over\. This morning: • Bought 30 QQQ at \$512\.40\.$/);
  assert.match(String(bot.schedule), /^Its next evening run is today after 7:00 PM\. .* Background checks stopped arriving \(the last was Dec 6, 2026, 12:00 PM\)/);
  assert.equal(bot.alerts, "Telegram alerts are on. The last one went Dec 6, 2026, 7:05 PM. The last alert didn't reach Telegram (Dec 7, 2026, 7:06 PM): Telegram said the bot was blocked.");
  assert.match(String(bot.what_it_does), /after 7:00 PM New York time .* After 9:3\d AM the next morning/);
  assert.match(String(bot.safety_limits), /^The account is 5\.2% under its high of \$110,000\. Borrowing stops if it falls more than 18\.0%, the backtest's worst\. A fall of 3% in a day holds new short-term trades back that night \(that's tonight\); 5% pauses the bot until you resume it\. The last market day: −5\.20%\./);
  assert.equal(bot.its_own_checks, "Not run yet. They have to pass before the bot may start.");
  assert.match(String(bot.try_each_limit), /^Not tried yet/);
  assert.deepEqual(bot.value_at_each_close, ["Dec 4, 2026: $103,000", "Dec 7, 2026: $104,250 (+1.21%)"]);
  assert.deepEqual(bot.newest_fills, [
    "Dec 8, 2026, 9:31 AM: bought 30 QQQ at $512.40 at the open (Dip Buy on QQQ: a new short-term trade).",
    "Nov 3, 2026, 9:31 AM: bought 140 SPY at $590.12 at the open (Core: the Core switched).",
  ]);
  const lineup = bot.lineup as Record<string, unknown>;
  assert.equal(lineup.changed, "Not since the bot was started.");
  // Cash below zero is money borrowed, as the screen's Cash tile says.
  const f = busy();
  const borrowed = labReport({ ...f, bot: { ...f.bot, account: { ...f.bot.account!, cash: -19_840 } } }, "bot");
  assert.match(String(borrowed.account), /^Worth \$104,250 of pretend money as of Dec 7, 2026, 7:05 PM\. Its cash is −\$19,840: below zero, borrowed against what it holds\. That's /);
});

test("long lists give the newest and say how many more, and everything stays inside one answer", () => {
  const f = busy();
  const entry = f.lab.ledger[0];
  const ledger = Array.from({ length: 45 }, (_, i) => ({ ...entry, key: `k${i}`, name: `Strategy ${i}` }));
  const r = labReport({ ...f, lab: { ...f.lab, ledger } }, "research");
  const lines = r.locked_test_ledger as string[];
  assert.equal(lines.length, 41);
  assert.match(lines[0], /^Strategy 0: made money/);
  assert.equal(lines[40], "And 5 older, on the Proof tab.");
  // A lab that's been running a long time: a long ledger and a full log.
  const long = "x".repeat(150);
  const log: LogLine[] = Array.from({ length: 40 }, (_, i) => ({ id: `l${i}`, at: "2026-12-08T00:00:00.000Z", kind: "evening", text: `Evening run ${i}.`, lines: Array.from({ length: 12 }, () => long) }));
  const big: LabFacts = { ...f, lab: { ...f.lab, ledger }, bot: { ...f.bot, log } };
  const all = labReport(big, "everything");
  const size = JSON.stringify(all).length;
  assert.ok(size < 60_000, `everything is ${size} characters`);
  assert.match(String(all.cut_short), /part research .* part log/);
  assert.equal(((all.log as Record<string, unknown>).what_the_bot_wrote_down as string[]).length, 10);
  assert.equal(((all.research as Record<string, unknown>).locked_test_ledger as string[]).length, 10);
  assert.ok(Array.isArray((all.research as Record<string, unknown>).steps));
  // The log by itself still has all of it.
  assert.equal((labReport(big, "log").what_the_bot_wrote_down as string[]).length, 40);
  // A lab that fits isn't cut.
  assert.ok(JSON.stringify(labReport(f, "everything")).length <= EVERYTHING_MAX);
  assert.equal(labReport(f, "everything").cut_short, undefined);
});

test("the settings, the house rules, the research steps and the ledger", () => {
  const f = busy();
  const s = labReport(f, "settings");
  const settings = s.settings as Record<string, string>;
  assert.equal(settings.training_days, "Jan 1, 2022 to Dec 31, 2024: rules, labels and picks are found on these only.");
  assert.equal(settings.locked_test_days, "Jan 1, 2025 to the newest day: each strategy gets one run on them.");
  assert.equal(settings.costs, "0.05% on each buy and each sell, plus 6.5% a year on borrowed money.");
  assert.equal(settings.starting_money, "$100,000 of pretend money.");
  assert.match(settings.studied, /^24 tickers: SPY, .*Bitcoin \(studied, never traded\)\.$/);
  assert.equal(settings.defaults, "These are the lab's defaults.");
  const rules = s.house_rules as string[];
  assert.equal(rules.length, 8);
  assert.match(rules[7], /^An AI helper stays out: the copilot reads the lab .* can't run a step, start, stop or pause the bot, or send an order\.$/);

  const r = labReport(f, "research");
  const lineup = r.lineup as Record<string, unknown>;
  assert.equal(lineup.core, "SPY while it closes above its 200-day average, GLD while it doesn't. Decided at each day's close, traded at the next day's open. Its own worst fall in testing: 15.0%.");
  assert.deepEqual(lineup.short_term_ideas, ["Dip Buy on QQQ: 20% of the account, 10% on jumpy days, bought with borrowed money on top of the Core. Worst fall in testing 12.0%, about 8 trades a year."]);
  assert.deepEqual(lineup.bench, ["Breakout on XLK: passed every gate, waiting (worst fall in testing 20.0%, return for drawdown 1.10)."]);
  assert.equal(lineup.set_by, "the portfolio step (step 6), Dec 1, 2026, 3:00 PM.");
  assert.deepEqual(r.locked_test_ledger, [
    "The Core: SPY or GLD: made money, Jan 2, 2025 to Nov 30, 2026 (+10.0% a year (+21.0% over 2.0 years); worst fall 8.0%; return for drawdown 1.25; 6 switches, 4 made money; on average +1.20% each; winners made 2.50 times what losers lost). Used Dec 1, 2026, 2:00 PM.",
  ]);
  for (const k of ["asset_study", "honesty_checks", "the_core", "short_term_funnel", "the_portfolio", "quarterly_repick"]) assert.equal(r[k], "Not run yet.", k);
  assert.equal(r.prices, "Not downloaded yet.");
  assert.equal(r.repicks_asked_for, "None.");
});

test("figures in words, and times in New York", () => {
  assert.equal(whenWords("2026-12-08T00:02:00.000Z"), "Dec 7, 2026, 7:02 PM");
  assert.equal(whenWords("2026-07-01T23:00:00.000Z"), "Jul 1, 2026, 7:00 PM", "summer time");
  assert.equal(whenWords(undefined), "–");
  assert.equal(statsWords(undefined), "not run");
  assert.equal(statsWords({ ...STATS, years: 0.3, ret: 0.05, trades: 0, wins: 0, avgTrade: null, profitFactor: null }), "+5.0% over 4 months; worst fall 8.0%; return for drawdown 1.25; 0 trades");
  assert.match(statsWords({ ...STATS, profitFactor: null }), /no losing ones$/);
});

test("the log, newest first, with long entries cut short", () => {
  const log = labReport(busy(), "log");
  const lines = log.what_the_bot_wrote_down as string[];
  assert.equal(lines[0], "Dec 7, 2026, 7:04 PM, Alert: The bot stopped itself. • SPY: the books say 140, the account holds 130.");
  assert.match(lines[1], /^Nov 2, 2026, 10:00 AM, Started: Started with \$100,000\. • line 1 .* • line 12 \(and 2 more\)$/);
  assert.equal(log.newest_first, true);
  assert.equal(labReport({ lab: emptyLab(), bot: idleBot(), fills: [] }, "log").what_the_bot_wrote_down, "Nothing yet.");
  const kinds: LogLine["kind"][] = ["start", "stop", "evening", "morning", "alert", "pause", "note"];
  const each = labReport({ lab: emptyLab(), bot: { ...idleBot(), log: kinds.map((kind, i) => ({ id: `k${i}`, at: "2026-12-08T00:00:00.000Z", kind, text: "x" })) }, fills: [] }, "log");
  assert.ok((each.what_the_bot_wrote_down as string[]).every((l) => /^Dec 7, 2026, 7:00 PM, [A-Z][a-z]+( [a-z]+)?: x$/.test(l)));
});

test("every part, everything included, leaves out the Telegram code and the chat's name", () => {
  const f = busy();
  for (const part of REPORT_PARTS) {
    const text = JSON.stringify(labReport(f, part));
    assert.ok(!text.includes(CODE), `${part} gives away the connect code`);
    assert.ok(!text.includes(CHAT_NAME), `${part} gives away the chat's name`);
  }
  const all = labReport(f, "everything");
  for (const k of ["overview", "settings", "research", "bot", "log"]) assert.ok(all[k], k);
  // While a code waits to be sent, the report says so without it.
  const waiting: LabFacts = { ...f, bot: { ...f.bot, telegram: { token: true, chat: false, fromSettings: false, code: CODE } } };
  assert.equal(labReport(waiting, "bot").alerts, "Telegram: a code is waiting on the Harness tab for you to send to your Telegram bot; then press Connect.");
  assert.ok(!JSON.stringify(labReport(waiting, "everything")).includes(CODE));
  assert.ok(!JSON.stringify(tradingGlance(waiting.lab, waiting.bot)).includes(CODE));
  // A busy lab's overview stays small enough for a voice conversation.
  const size = JSON.stringify(labReport(f, "overview")).length;
  assert.ok(size < 9_000, `the overview is ${size} characters`);
});

test("the part asked for, in the copilot's words", () => {
  assert.equal(partOf(undefined), "overview");
  assert.equal(partOf(""), "overview");
  assert.equal(partOf("nonsense"), "overview");
  assert.equal(partOf(" Bot "), "bot");
  assert.equal(partOf("all"), "everything");
  assert.equal(partOf("house rules"), "settings");
  assert.equal(partOf("ledger"), "research");
  assert.equal(partOf("holdings"), "bot");
  assert.equal(partOf("history"), "log");
  assert.equal(partOf(7), "overview");
});

test("the app's snapshot carries a glance, and the greeting what's waiting and what filled", () => {
  const f = busy();
  const g = tradingGlance(f.lab, f.bot);
  assert.equal(g.research, "0 of 7 steps done");
  assert.equal(g.paper_bot, "stopped itself: needs you");
  assert.equal(g.account, "$104,250, +4.2% since the bot started");
  assert.deepEqual(g.holding, ["140 SPY", "30 QQQ"]);
  assert.equal(g.orders_waiting_for_the_open, 0);
  assert.equal((g.needs_a_look as string[]).length, 3);
  assert.match(String(g.details), /trading_lab/);
  const quiet = tradingGlance(emptyLab(), idleBot());
  assert.equal(quiet.paper_bot, "off");
  assert.equal(quiet.account, null);
  assert.deepEqual(quiet.needs_a_look, []);

  const since = Date.parse("2026-12-07T00:00:00.000Z");
  assert.deepEqual(tradingNews(f.bot, f.fills, since), { first: ["the paper bot stopped itself to wait for you"], then: ["1 paper trade filled"] });
  assert.deepEqual(tradingNews(idleBot(), [], since), { first: [], then: [] });
  const pausedBy = (by: "you" | "limit"): BotView => ({ ...busyBot(), halted: undefined, limits: { ...busyBot().limits, paused: { at: "2026-12-08T00:03:00.000Z", by, why: "x" } } });
  assert.deepEqual(tradingNews(pausedBy("limit"), [], since).first, ["a safety limit paused the paper bot"]);
  assert.deepEqual(tradingNews(pausedBy("you"), [], since).first, [], "a pause the owner made isn't news to them");
  assert.deepEqual(tradingNews({ ...f.bot, on: false }, [], since).first, [], "a bot that's off isn't waiting");

  const seed = sampleDb();
  const db: Db = { ...seed, leads: [], drafts: [], tasks: [], activity: [], orders: [] };
  const now = new Date("2026-12-08T15:00:00.000Z");
  assert.equal(buildBriefing(db, "2026-12-07T00:00:00.000Z", now, tradingNews(f.bot, f.fills, since)), "Since your last visit: the paper bot stopped itself to wait for you and 1 paper trade filled.");
  assert.equal(buildBriefing(db, "2026-12-07T00:00:00.000Z", now), "All quiet since your last visit.");
});

test("the copilot's trading_lab tool only reads, and no team agent gets it", () => {
  assert.ok((COPILOT_CRM_TOOLS as readonly string[]).includes("trading_lab"));
  assert.ok(AGENTS.every((a) => !(a.tools as string[]).includes("trading_lab")), "the copilot's only");
  const tools = readFileSync(new URL("../src/lib/agents/tools.ts", import.meta.url), "utf8");
  const entry = /\n {2}trading_lab: \{[\s\S]*?\n {2}\},\n/.exec(tools)?.[0] ?? "";
  assert.ok(entry, "the tool is there");
  const calls = [...new Set([...entry.matchAll(/\b([A-Za-z_]\w*)\(/g)].map((m) => m[1]))].sort();
  assert.deepEqual(calls, ["partOf", "readTradingLab"], "it calls nothing but the reader");
  // The reader loads the views the screens get, and takes out any trace of a key before they leave.
  const reader = readFileSync(new URL("../src/lib/trading/reader.ts", import.meta.url), "utf8");
  const imports = [...reader.matchAll(/^import (.+) from "(.+)";$/gm)].map((m) => `${m[1]} from ${m[2]}`);
  assert.deepEqual(imports, [
    "{ hideAlpacaKeys } from ./alpaca",
    "{ botView, recentFills } from ./bot",
    "{ labView } from ./lab",
    "{ labReport, tradingGlance, tradingNews, type LabFacts, type ReportPart } from ./report",
    "{ hideTelegram } from ./telegram",
    "{ hideTiingoKey } from ./tiingo",
  ]);
  assert.match(reader, /^import "server-only";$/m);
  assert.match(reader, /hideTelegram\(hideTiingoKey\(hideAlpacaKeys\(JSON\.stringify\(x\)\)\)\)/);
  // The words come from pure modules: the bot and the lab only lend their types.
  const report = readFileSync(new URL("../src/lib/trading/report.ts", import.meta.url), "utf8");
  for (const m of report.matchAll(/^import (?!type )[^;]+ from "(.+)";$/gm)) assert.ok(["./clock.ts", "./research.ts", "./signals.ts", "./study.ts", "./types.ts", "./words.ts"].includes(m[1]), m[1]);
  const copilot = readFileSync(new URL("../src/components/copilot/Copilot.tsx", import.meta.url), "utf8");
  assert.match(copilot, /useConversationClientTool\("trading_lab", \(p: Params\) => crm\("trading_lab", p\)\);/);
});
