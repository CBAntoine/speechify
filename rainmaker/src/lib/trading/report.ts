// The Trading lab as the copilot reads it: everything its screens show, in plain words, and nothing that acts. The
// owner's ElevenLabs copilot gets it from its trading_lab tool, and the app's snapshot carries a glance at it. It's
// built from the views the screens get (labView and botView), so it says what the screens say. Those carry no key, no
// Telegram token and no chat; this leaves out the Telegram connect code and the chat's name as well, and the server
// takes out any trace of a key before it goes (reader.ts). No server imports, so it's unit tested.
//
// When the lab gains something new to look at, it belongs here too: the copilot can only tell what this says.

import type { BotView, FillRec, LogLine } from "./bot.ts";
import { clockWords, EVENING_FROM_MIN, MORNING_FROM_MIN, nyClock } from "./clock.ts";
import type { Stats } from "./engine.ts";
import type { ChecksStep, CoreStep, FunnelStep, LabView, Lineup, Locked, PortfolioStep, RepickStep, StepId, StepState, StudyStep } from "./lab.ts";
import { GATES } from "./research.ts";
import { coreWords } from "./signals.ts";
import { KEEPS_DAYS, SNAPS_DAYS } from "./study.ts";
import { BITCOIN, CASH } from "./types.ts";
import { dayWords, GATE_WORDS, ideaWords, listWords, pct, price, quarterWords, ratio, signedPct, togetherWords, usd } from "./words.ts";

/** What the lab, the bot and the bot's newest fills look like right now, as the screens get them. */
export interface LabFacts {
  lab: LabView;
  bot: BotView;
  /** Newest first. */
  fills: FillRec[];
}

export const REPORT_PARTS = ["overview", "settings", "research", "bot", "log", "everything"] as const;
export type ReportPart = (typeof REPORT_PARTS)[number];

const ALSO: Record<string, ReportPart> = {
  all: "everything",
  full: "everything",
  architecture: "settings",
  rules: "settings",
  "house rules": "settings",
  logic: "research",
  proof: "research",
  steps: "research",
  ledger: "research",
  harness: "bot",
  "paper bot": "bot",
  holdings: "bot",
  orders: "bot",
  fills: "bot",
  alerts: "bot",
  schedule: "bot",
  history: "log",
};

/** The part asked for: the overview when it's missing or not one of them. */
export function partOf(x: unknown): ReportPart {
  const t = typeof x === "string" ? x.trim().toLowerCase() : "";
  return (REPORT_PARTS as readonly string[]).includes(t) ? (t as ReportPart) : (ALSO[t] ?? "overview");
}

const READ_ONLY =
  "Read-only. You can explain all of this. You can't run a step, change a setting, start, stop, pause or resume the bot, send, cancel or sell anything, or connect its alerts: the owner presses those buttons. Say which button, on which tab.";

const MORE =
  "For the details, call trading_lab again with part settings (the settings and house rules), research (every step's results, the lineup and the locked-test ledger), bot (the paper bot in full: account, holdings, orders, runs, its checks, limits, schedule, alerts and fills) or log (everything the bot has written down).";

/** The most "everything" may come to, in characters: one tool answer carries 60,000. */
export const EVERYTHING_MAX = 50_000;

/** The report for one part. */
export function labReport(f: LabFacts, part: ReportPart): Record<string, unknown> {
  const head = { part, times: "Times are New York time.", read_only: READ_ONLY };
  if (part === "everything") {
    const all = { ...head, overview: overview(f), settings: settingsPart(f.lab), research: researchPart(f.lab), bot: botPart(f), log: logPart(f.bot.log) };
    if (JSON.stringify(all).length <= EVERYTHING_MAX) return all;
    // Too long for one answer: the research and the log in short, and where the rest is.
    const r = researchPart(f.lab);
    return {
      ...all,
      research: { steps: r.steps, lineup: r.lineup, locked_test_ledger: Array.isArray(r.locked_test_ledger) ? r.locked_test_ledger.slice(0, 10) : r.locked_test_ledger },
      log: { what_the_bot_wrote_down: f.bot.log.slice(0, 10).map((l) => logLine(l, 4)), newest_first: true },
      cut_short: "All of it was too long for one answer, so the research and the log are cut short here. Call trading_lab with part research for every step's results, or part log for everything the bot wrote down.",
    };
  }
  if (part === "settings") return { ...head, ...settingsPart(f.lab) };
  if (part === "research") return { ...head, ...researchPart(f.lab) };
  if (part === "bot") return { ...head, ...botPart(f) };
  if (part === "log") return { ...head, ...logPart(f.bot.log) };
  return { ...head, ...overview(f), more: MORE };
}

// ── Words ─────────────────────────────────────────────────────

/** When something happened, New York time: "Dec 7, 2026, 7:02 PM". */
export function whenWords(iso: string | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "–";
  const c = nyClock(t);
  return `${dayWords(c.day)}, ${clockWords(c.minutes)}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const passed = (ok: boolean | undefined) => (ok ? "Passed" : "Failed");

/** One of the order check's orders, "buy 66 SPY (core)", as the screen gives it: "Buy 66 SPY for the Core". */
function orderWords(raw: string): string {
  const m = /^(buy|sell) (\d+) (\S+) \((.+)\)$/.exec(raw);
  if (!m) return raw;
  return `${m[1] === "buy" ? "Buy" : "Sell"} ${m[2]} ${m[3]} for ${m[4] === "core" ? "the Core" : ideaWords(m[4])}`;
}

/** A result's figures in one line, as the screen's tiles give them. */
export function statsWords(s: Stats | undefined, trades = "trades"): string {
  if (!s) return "not run";
  const whole = s.years >= 0.5;
  const out = [
    whole ? `${signedPct(s.perYear)} a year (${signedPct(s.ret)} over ${s.years.toFixed(1)} years)` : `${signedPct(s.ret)} over ${Math.max(1, Math.round(s.years * 12))} months`,
    `worst fall ${pct(s.maxDd)}`,
    `return for drawdown ${ratio(s.rd)}`,
    `${s.trades} ${trades}${s.trades ? `, ${s.wins} made money` : ""}`,
  ];
  if (s.trades && s.avgTrade !== null) out.push(`on average ${signedPct(s.avgTrade, 2)} each`);
  if (s.trades) out.push(s.profitFactor === null ? "no losing ones" : `winners made ${ratio(s.profitFactor)} times what losers lost`);
  return out.join("; ");
}

function lockedWords(l: Locked | undefined, trades = "trades", none = "Not run on the locked test days."): string {
  if (!l) return none;
  const money = `${usd(l.money.capital)}, ${l.money.costPct}% a trade and ${l.money.marginRatePct}% a year on borrowed money`;
  const moved = [l.changed?.money ? "the money settings" : "", l.changed?.from ? "the first locked day" : ""].filter(Boolean);
  return `${l.pass ? "Made money" : "Lost money"} on the locked test days, ${dayWords(l.from)} to ${dayWords(l.to)}: ${statsWords(l.stats, trades)}. Its one run there was on ${whenWords(l.at)}, with ${money}.${moved.length ? ` ${listWords(moved)} have changed since; the run is never repeated.` : ""}`;
}

const STEP_NAMES: Record<StepId, { n: string; title: string; tab: string }> = {
  download: { n: "2a", title: "Prices", tab: "Logic" },
  study: { n: "2b", title: "Asset study", tab: "Logic" },
  checks: { n: "3", title: "Honesty checks on the backtest", tab: "Proof" },
  core: { n: "4", title: "The Core", tab: "Proof" },
  funnel: { n: "5", title: "Short-term ideas: the funnel", tab: "Proof" },
  portfolio: { n: "6", title: "The portfolio", tab: "Proof" },
  repick: { n: "7", title: "Quarterly repick", tab: "Proof" },
};

const stepName = (id: StepId) => `step ${STEP_NAMES[id].n}, ${STEP_NAMES[id].title} (${STEP_NAMES[id].tab} tab)`;

function stepLine(s: StepState): string {
  const name = stepName(s.id);
  const check = s.pass === undefined ? "" : s.pass ? " Its check passed." : " Its check failed.";
  if (s.state === "done") return `${name[0].toUpperCase()}${name.slice(1)}: done ${whenWords(s.at)}.${check}${!s.canRun && s.why ? ` It can't be run again right now: ${s.why}` : ""}`;
  if (s.state === "stale") return `${name[0].toUpperCase()}${name.slice(1)}: out of date (last run ${whenWords(s.at)}).${check} ${s.why ?? ""}`.trim();
  if (s.state === "ready") return `${name[0].toUpperCase()}${name.slice(1)}: not run yet, and ready to run.`;
  return `${name[0].toUpperCase()}${name.slice(1)}: can't run yet. ${s.why ?? ""}`.trim();
}

const SOURCE: Record<Lineup["source"], string> = {
  research: "the portfolio step (step 6)",
  kill: "a kill line",
  swap: "a quarterly swap you approved",
  rotate: "a rotation that passed its checks",
};

function lineupWords(l: Lineup) {
  const safe = l.core.safe === CASH ? "cash" : l.core.safe;
  const half = l.volHalf ? `, ${l.slotPct / 2}% on jumpy days` : "";
  return {
    core: `${coreWords(l.core.engine, safe, l.core.rule)}. Decided at each day's close, traded at the next day's open. Its own worst fall in testing: ${pct(l.coreWorstDd)}.`,
    short_term_ideas: l.sleeves.length
      ? l.sleeves.map((s) => `${s.name}: ${l.slotPct}% of the account${half}, bought with borrowed money on top of the Core. Worst fall in testing ${pct(s.worstDd)}, about ${Math.round(s.tradesPerYear)} trades a year.`)
      : "None: the Core trades alone.",
    bench: l.bench.length ? l.bench.map((b) => `${b.name}: passed every gate, waiting (worst fall in testing ${pct(b.worstDd)}, return for drawdown ${ratio(b.rd)}).`) : "Empty.",
    worst_fall_in_testing: `${pct(l.worstDrop)} for the whole portfolio.`,
    set_by: `${SOURCE[l.source] ?? l.source}, ${whenWords(l.at)}.`,
  };
}

// ── The overview ──────────────────────────────────────────────

/** Where prices come from and where the bot's pretend orders go. */
function connectWords(k: LabView["keys"]): string {
  if (k.live) return "The saved Alpaca keys are for a real-money account, so the lab refuses them and the bot won't run. Delete both to use the practice account built into the app, or replace them with a paper account's keys. Architecture tab → Prices and your paper account has the steps.";
  if (!k.ready) return "Not connected yet. The practice account built into the app works from any country, Canada included, and needs a free Tiingo key for its prices; an Alpaca paper account works too where Alpaca takes accounts (it doesn't in Canada). Architecture tab → Prices and your paper account has the steps.";
  const orders = k.account === "practice" ? "the bot's pretend orders go to the practice account built into the app, which fills them at Tiingo's prices" : "the bot's pretend orders go to an Alpaca paper account";
  // What Tiingo itself last said about its key, as the connect card's steps show it.
  const c = k.tiingo ? k.tiingoCheck : undefined;
  const said = !c
    ? ""
    : c.ok
      ? ` Tiingo last answered with its key on ${whenWords(new Date(c.at).toISOString())}.`
      : ` But Tiingo turned its saved key away on ${whenWords(new Date(c.at).toISOString())}${c.text ? `, saying “${c.text}”${/[.!?]$/.test(c.text) ? "" : "."}` : "."} Until it's replaced, Tiingo's prices can't be downloaded and the practice account can't fill orders. Architecture tab → Prices and your paper account has the steps.`;
  return `Connected. Prices come from ${k.source === "alpaca" ? "Alpaca" : "Tiingo"}, and ${orders}. The keys are saved in the hosting's settings; the app never shows them.${said}`;
}

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function researchGlance(lab: LabView) {
  const s = lab.steps;
  const done = s.filter((x) => x.state === "done").length;
  const stale = s.filter((x) => x.state === "stale").length;
  const next = s.find((x) => x.state !== "done");
  return {
    progress: `${done} of ${s.length} research steps done and up to date${stale ? `, ${stale} out of date` : ""}.`,
    steps: s.map(stepLine),
    next: next ? `Next: ${stepName(next.id)}. ${next.canRun ? "It can run now: its Run button, or Run the remaining steps." : (next.why ?? "It can't run yet.")}` : "Every step is done and up to date.",
    prices: lab.data ? `${plural(lab.data.symbols.length, "fund")}, ${dayWords(lab.data.from)} to ${dayWords(lab.data.to)}, downloaded ${whenWords(lab.data.at)}. The newest day is ${plural(lab.data.ageDays, "day")} old.` : "Not downloaded yet.",
    locked_test: `${plural(lab.ledger.length, "use")} of the locked test days in the ledger${lab.asks.length ? `, and ${plural(lab.asks.length, "repick")} asked for as of a locked day` : ""}.`,
  };
}

function overview(f: LabFacts) {
  const { lab, bot } = f;
  return {
    what_it_is:
      "The Trading lab follows the ALPHA guide: it finds trading rules on past prices (the training days), tests each one once on days it has never seen (the locked test), then trades the tested portfolio as a paper bot. Pretend money only: on the practice account built into the app, which works from any country, Canada included, or on an Alpaca paper account where Alpaca takes accounts.",
    new_york_now: `${bot.schedule.nyTime}, ${dayWords(bot.schedule.nyDay)}`,
    paper_account: connectWords(lab.keys),
    research: researchGlance(lab),
    lineup: lab.lineup ? lineupWords(lab.lineup) : "No lineup yet: the Proof steps run through to the portfolio (step 6) make one.",
    paper_bot: botGlance(f),
    needs_a_look: needsALook(lab, bot),
    latest_from_the_bot: bot.log.slice(0, 5).map((l) => logLine(l, 4)),
  };
}

/** Whatever the owner should hear about first: what's broken, waiting on them, or not set up while the bot is on. */
export function needsALook(lab: LabView, bot: BotView): string[] {
  const out: string[] = [];
  if (lab.keys.live || bot.keys.live) out.push(connectWords(lab.keys));
  else if (bot.broker.problem && (bot.on || bot.startedAt)) out.push(`The bot can't run: ${lowerFirst(bot.broker.problem)}`);
  if (bot.broker.switched) out.push(bot.broker.switched);
  const pp = bot.broker.practice?.problem;
  if (pp) out.push(`The practice account's last look didn't get Tiingo's prices (${whenWords(pp.at)}): ${pp.text} It catches up at its next look, so no fill is missed.`);
  if (bot.halted) {
    const diff = bot.halted.mismatches.map((m) => `${m.symbol}: the bot's books say ${plural(m.bot, "share")}, the account holds ${m.broker}`);
    out.push(`${bot.on ? "The bot stopped itself" : "The bot can't start"} (${whenWords(bot.halted.at)}): ${bot.halted.why}${diff.length ? ` ${diff.join("; ")}.` : ""} Nothing is ordered until the two agree. On the Harness tab: "Use the account's numbers" if you changed the account yourself, or Sell everything to start fresh.`);
  }
  const p = bot.limits.paused;
  if (p?.by === "limit") out.push(`A safety limit paused the bot (${whenWords(p.at)}): ${p.why} It stays paused until you press Resume on the Harness tab.`);
  if (!bot.on) for (const u of bot.unsold ?? []) out.push(`Sell everything couldn't sell ${u.symbol}: ${u.why} Press Sell everything again${bot.broker.kind === "alpaca" ? ", or sell it in Alpaca's paper dashboard" : ""}.`);
  for (const h of bot.holds) if (h.stop !== undefined && !h.stopOn && h.stopTried) out.push(`${h.name} has no stop order at the broker right now (its stop is ${price(h.stop)}). The bot tries again at its next check.`);
  if (bot.pending?.settled) for (const o of bot.pending.orders) if (o.status === "dead" && o.note && !/^Cancelled/.test(o.note)) out.push(`${o.words}: ${o.note}`);
  if (bot.lastEvening && !bot.lastEvening.ok) out.push(`The evening run of ${dayWords(bot.lastEvening.day)} stopped before it finished${bot.lastEvening.why ? `: ${bot.lastEvening.why}` : "."}`);
  if (bot.lastMorning && !bot.lastMorning.ok) out.push(`The morning check of ${dayWords(bot.lastMorning.day)} stopped before it finished${bot.lastMorning.why ? `: ${bot.lastMorning.why}` : "."}`);
  if (bot.on && bot.limits.borrowStopped) out.push(`The account fell further than the backtest's worst fall (${pct(bot.limits.worstDrop)}), so the bot stopped borrowing.`);
  if (bot.on && (bot.schedule.checks.state === "never" || bot.schedule.checks.state === "stopped")) out.push("Background checks aren't arriving, so the bot only runs while the app is open. Setup → Keep working while the app is closed.");
  if (bot.on && !(bot.telegram.token && bot.telegram.chat)) out.push("Alerts aren't set up, so nothing reaches your phone when the bot needs you. Harness tab → Schedule and alerts → Alerts on Telegram.");
  if (bot.telegram.lastError) out.push(`The last alert didn't reach Telegram (${whenWords(bot.telegram.lastErrorAt)}): ${bot.telegram.lastError}`);
  return out;
}

// ── The paper bot ─────────────────────────────────────────────

function botStatus(b: BotView): string {
  if (b.halted) return b.on ? `On, but it stopped itself ${whenWords(b.halted.at)}: ${b.halted.why} It places no orders until its books and the account agree.` : `Off, and it can't start: ${b.halted.why}`;
  if (b.on) return `On since ${whenWords(b.startedAt)}${b.limits.paused ? ", and paused" : ""}.`;
  if (b.stoppedAt) return `Off since ${whenWords(b.stoppedAt)}. ${b.soldAll ? "Sell everything was pressed." : "What it holds is still in the paper account."} Nothing runs while it's off.`;
  return "Off: it has never been started.";
}

function pausedWords(b: BotView): string {
  const p = b.limits.paused;
  if (!p) return "No.";
  return `${p.by === "you" ? "You paused it" : `A safety limit paused it: ${p.why}`} (${whenWords(p.at)}). No new short-term trades and no new borrowing until Resume is pressed (Harness tab, Safety limits). The Core still switches, and sells and stop orders still work.`;
}

function accountWords(b: BotView): string {
  const a = b.account;
  if (!a) return "Not looked at yet.";
  const since = b.startEquity ? ` That's ${signedPct(a.equity / b.startEquity - 1)} since the bot started with ${usd(b.startEquity)}.` : "";
  const last = b.equity[b.equity.length - 1];
  const day = last ? ` At the last evening run's close (${dayWords(last.day)}) it was worth ${usd(last.value)}${last.change === undefined ? "" : `, ${signedPct(last.change, 2)} on the market day before`}.` : "";
  const worth =
    a.cash < 0
      ? `Worth ${usd(a.equity)} of pretend money as of ${whenWords(a.at)}. Its cash is ${usd(a.cash)}: below zero, borrowed against what it holds.`
      : `Worth ${usd(a.equity)} of pretend money, ${usd(a.cash)} of it in cash, as of ${whenWords(a.at)}.`;
  return `${worth}${since}${day} ${a.multiplier >= 2 ? "It may borrow, as the backtest assumes." : "It can't borrow."}`;
}

function holdsWords(b: BotView): string[] | string {
  if (!b.holds.length) return b.unsold?.length && !b.on ? `Nothing on the bot's books. The paper account still holds ${listWords(b.unsold.map((u) => u.symbol))}, which the broker wouldn't sell.` : b.soldAll ? "Nothing: everything was sold, or will be at the next open." : "Nothing: the account is in cash.";
  return b.holds.map((h) => {
    const stop = h.stop === undefined ? "" : h.stopOn ? ` Its stop order is at the broker, at ${price(h.stop)}.` : ` Its stop, at ${price(h.stop)}, is ${h.stopTried ? "not in place" : "not placed yet"}.`;
    return `${h.name}: ${plural(h.shares, "share")} of ${h.symbol}, bought ${dayWords(h.entryDay)} at ${price(h.entryPrice)}.${stop}`;
  });
}

const ORDER_STATUS: Record<string, string> = { queued: "queued at the broker", waiting: "goes in just after the open", filled: "filled", dead: "over" };

function ordersWords(b: BotView) {
  const p = b.pending;
  if (!p) return "None.";
  return {
    for_the_open_on: dayWords(p.forDay),
    decided_on: dayWords(p.decidedOn),
    all_over: p.settled ? "Yes." : "Not yet.",
    orders: p.orders.length ? p.orders.map((o) => `${o.words}: ${ORDER_STATUS[o.status] ?? o.status}${o.note ? `. ${o.note}` : o.status === "dead" ? ", not filled." : "."}`) : "None: nothing to change that evening.",
  };
}

function runWords(r: BotView["lastEvening"], what: string): string {
  if (!r) return "None yet.";
  const lines = r.lines?.length ? ` ${r.lines.slice(0, 15).map((x) => `• ${x}`).join(" ")}` : "";
  return `The ${what} of ${dayWords(r.day)}, at ${whenWords(r.at)}: ${r.ok ? "done" : "stopped before it finished"}${r.why ? `. ${r.why}` : "."}${lines}`;
}

function morningWords(b: BotView): string {
  const m = b.lastMorning;
  if (!m) return "None yet.";
  const did = m.did?.length ? ` This morning: ${m.did.slice(0, 15).map((x) => `• ${x}`).join(" ")}` : "";
  return `${runWords(m, "morning check")}${m.settled ? " The open's orders are all over." : " Some of the open's orders aren't over yet."}${did}`;
}

function scheduleWords(b: BotView): string {
  const s = b.schedule;
  const c = s.checks;
  const runs = b.on ? `Its next evening run is ${s.nextEveningWords}. The morning check comes after the open, from ${whenWords(s.nextMorning)}.` : "Nothing runs while the bot is off.";
  const arriving =
    c.state === "on" ? `Background checks are arriving${c.everyMin ? `, about every ${plural(c.everyMin, "minute")}` : ""}, so it runs while the app is closed.`
    : c.state === "often" ? `Background checks are arriving more often than needed (about every ${plural(c.everyMin ?? 1, "minute")}).`
    : c.state === "stopped" ? `Background checks stopped arriving (the last was ${whenWords(c.lastAt)}): until they're back, the bot only runs while the app is open. Setup → Keep working while the app is closed.`
    : "No background checks have arrived, so the bot only runs while the app is open. Setup → Keep working while the app is closed.";
  return `${runs} ${arriving}`;
}

function alertsWords(b: BotView): string {
  const t = b.telegram;
  if (!t.token) return "Telegram alerts aren't set up: no Telegram bot's token is saved yet. Harness tab → Schedule and alerts → Alerts on Telegram has the steps.";
  if (!t.chat) return t.code ? "Telegram: a code is waiting on the Harness tab for you to send to your Telegram bot; then press Connect." : "Telegram: the bot's token is saved, but no chat is connected yet. Harness tab → Alerts on Telegram: Get a code, send it to your bot, then Connect.";
  const err = t.lastError ? ` The last alert didn't reach Telegram (${whenWords(t.lastErrorAt)}): ${t.lastError}` : "";
  return `Telegram alerts are on${t.fromSettings ? " (the chat is set in the hosting's settings)" : ""}.${t.lastOkAt ? ` The last one went ${whenWords(t.lastOkAt)}.` : ""}${err}`;
}

/** The practice account, when it's the one the bot uses: what it is, when it started, and what it did that the owner should hear about. */
function practiceWords(b: BotView) {
  const p = b.broker.practice;
  if (b.broker.kind !== "practice" || !p) return undefined;
  return {
    what_it_is: "A paper account built into the app, for anyone Alpaca won't take (Canada, for one). Pretend money, filled at Tiingo's real prices minute by minute: an order for the open fills at the first minute's price, a stop order at the first minute that reaches it, each buy and sell pays the cost in the settings, and borrowed money pays the settings' interest each night. Dividends are paid in and splits change the share count.",
    started: p.started ? `${whenWords(p.startedAt)}, with ${usd(p.startCash)} of pretend money.` : `Not yet: it opens with ${usd(p.startCash)} of pretend money the first time the bot sends an order.`,
    what_it_noted: p.notes.length ? p.notes.map((n) => `${whenWords(n.at)}: ${n.text}`) : "Nothing yet: no dividends, splits or missing prices.",
    ...(p.problem ? { trouble: `The last look didn't get Tiingo's prices (${whenWords(p.problem.at)}): ${p.problem.text} It catches up at its next look, so no fill is missed.` } : {}),
  };
}

function botGlance(f: LabFacts) {
  const b = f.bot;
  const practice = practiceWords(b);
  return {
    status: botStatus(b),
    trades_on: b.broker.kind === "practice" ? "The practice account built into the app, with Tiingo's prices." : "An Alpaca paper account.",
    ...(b.broker.switched ? { account_changed: b.broker.switched } : {}),
    ...(practice ? { practice_account: practice } : {}),
    ...(!b.on && b.blocked ? { can_it_start: `Not yet: ${b.blocked}` } : {}),
    paused: pausedWords(b),
    account: accountWords(b),
    holding: holdsWords(b),
    orders_for_the_open: ordersWords(b),
    last_evening_run: runWords(b.lastEvening, "evening run"),
    last_morning_check: morningWords(b),
    schedule: scheduleWords(b),
    alerts: alertsWords(b),
  };
}

const HOW: Record<FillRec["how"], string> = { open: "at the open", after: "just after the open", stop: "by its stop order", retry: "on a second try" };
const WHY: Record<string, string> = {
  switch: "the Core switched",
  entry: "a new short-term trade",
  signal: "its exit signal",
  time: "its time was up",
  dropped: "the idea left the lineup",
  trim: "the Core was trimmed",
  topup: "the Core was topped back up",
  stop: "its stop went off",
};

function fillLine(x: FillRec): string {
  const leg = x.leg === "core" ? "Core" : /^(dip|brk):/.test(x.leg) ? ideaWords(x.leg) : x.symbol;
  return `${whenWords(x.at)}: ${x.side === "buy" ? "bought" : "sold"} ${x.qty} ${x.symbol} at ${price(x.price)} ${HOW[x.how] ?? ""} (${leg}${WHY[x.reason] ? `: ${WHY[x.reason]}` : ""}).`;
}

function checksWords(b: BotView) {
  const c = b.checks;
  if (!c) return "Not run yet. They have to pass before the bot may start.";
  const a = c.account;
  return {
    result: `${passed(c.pass)}, ${whenWords(c.at)}${c.current ? "." : ", but out of date: the lineup, the prices or the money settings have changed since. Run the checks again."}`,
    account: !c.paper ? "The account wasn't ready when the checks ran: no prices connected, or a real-money account's keys." : !a ? "The paper account didn't answer." : a.blocked ? "Alpaca has blocked trading on this paper account." : `The paper account answered, holding ${usd(a.equity)} of pretend money${a.canBorrow ? ", and it may borrow, as the backtest assumes" : ", and it can't borrow"}.`,
    same_as_the_backtest: `${c.same} of the last ${plural(c.days, "evening")} (${dayWords(c.from)} to ${dayWords(c.to)}, ${plural(c.orders, "order")}, sized on ${usd(c.sizedOn)}): the bot would have ordered exactly what the backtest filled the next morning.${c.days < 60 ? " The check needs 60 evenings." : ""}${c.off ? ` First difference, ${dayWords(c.off.day)}: the bot would order ${c.off.bot.map(orderWords).join("; ") || "nothing"}, the backtest filled ${c.off.backtest.map(orderWords).join("; ") || "nothing"}.${c.off.why ? ` ${c.off.why}` : ""}` : ""}`,
    no_double_orders: c.names.unique && c.names.repeat ? `Asked twice about the same evening it gives the same orders under the same names, and none of the ${c.names.count} names is used twice.` : !c.names.repeat ? "Asked twice about the same evening, it gave different orders." : "Two orders came out with the same name.",
    whole_shares: c.whole ? "Every order is for a whole number of shares." : "An order came out for part of a share.",
    fingerprint: c.fp,
  };
}

function drillWords(b: BotView) {
  const d = b.drill;
  if (!d) return "Not tried yet (Try each limit). It has to pass before the bot may start.";
  return {
    result: `${passed(d.pass)}, ${whenWords(d.at)}${d.current ? "." : ", but out of date: the lineup has changed since."}`,
    limits: d.lines.map((l) => `${passed(l.pass)}: ${l.name}. ${l.saw}`),
    fingerprint: d.fp,
  };
}

function limitsWords(b: BotView): string {
  const l = b.limits;
  return [
    `The account is ${pct(l.drawdown)} under its high of ${usd(l.hwm)}. Borrowing stops if it falls more than ${pct(l.worstDrop)}, the backtest's worst${l.borrowStopped ? ": that has happened, so borrowing is off" : ""}.`,
    `A fall of ${l.dayBlockPct}% in a day holds new short-term trades back that night${l.blockedToday ? " (that's tonight)" : ""}; ${l.dayPausePct}% pauses the bot until you resume it.`,
    l.dayChange === undefined ? "" : `The last market day: ${signedPct(l.dayChange, 2)}.`,
    "None of them ever stops a Core switch, a sale or a stop order.",
  ]
    .filter(Boolean)
    .join(" ");
}

function botPart(f: LabFacts) {
  const b = f.bot;
  return {
    ...botGlance(f),
    what_it_does:
      `On each market day after ${clockWords(EVENING_FROM_MIN)} New York time it settles what filled, checks its books against the account, works out the next day's orders with the same rules the backtest used and queues them for the opening auction. After ${clockWords(MORNING_FROM_MIN)} the next morning it checks what filled and puts a stop order under each new short-term trade.`,
    lineup: b.lineup ? { core: b.lineup.core, short_term_ideas: b.lineup.sleeves.length ? b.lineup.sleeves : "None: the Core trades alone.", changed: b.lineup.changed ? "The lineup has changed since the bot was started; the log says when and why." : "Not since the bot was started." } : (b.blocked ?? "No lineup yet."),
    safety_limits: limitsWords(b),
    its_own_checks: checksWords(b),
    try_each_limit: drillWords(b),
    value_at_each_close: b.equity.slice(-10).map((e) => `${dayWords(e.day)}: ${usd(e.value)}${e.change === undefined ? "" : ` (${signedPct(e.change, 2)})`}`),
    newest_fills: f.fills.length ? f.fills.slice(0, 20).map(fillLine) : "None yet.",
    ...(b.soldAll ? { sold_everything: `Sell everything was pressed ${whenWords(b.soldAll)}.` } : {}),
  };
}

// ── The settings and house rules ──────────────────────────────

function settingsPart(lab: LabView) {
  const s = lab.settings;
  return {
    settings: {
      where: "Architecture tab → Settings. Only you change them; a change marks the steps built on them out of date.",
      defaults: lab.isDefault ? "These are the lab's defaults." : "Changed from the lab's defaults.",
      studied: `${plural(s.tickers.length, "ticker")}: ${s.tickers.map((t) => (t === BITCOIN ? "Bitcoin (studied, never traded)" : t)).join(", ")}.`,
      growth_funds_for_the_core: s.engines.join(", "),
      safe_funds_for_the_core: `${s.safes.join(", ")}, or cash`,
      starting_money: `${usd(s.capital)} of pretend money.`,
      prices_from: dayWords(s.dataFrom),
      training_days: `${dayWords(s.trainFrom)} to ${dayWords(s.trainTo)}: rules, labels and picks are found on these only.`,
      locked_test_days: `${dayWords(s.testFrom)} to the newest day: each strategy gets one run on them.`,
      costs: `${s.costPct}% on each buy and each sell, plus ${s.marginRatePct}% a year on borrowed money.`,
      fingerprint: lab.settingsFp,
    },
    house_rules: [
      "Pretend money only: orders go only to the practice account built into the app or to an Alpaca paper account. There's no real-money address anywhere in the app, and it refuses a real-money account's keys.",
      "Keys stay out of sight: the Tiingo key, the broker keys and the Telegram token live in the hosting's settings, never in a chat. The app checks they're there without showing, printing or logging them.",
      "Rules don't change after a bad week: a rule that's trading changes in three ways only, its kill line, a quarterly swap the owner approves, or a rotation that passes its checks, and each change is written to the log.",
      "One set of rules: the backtest and the paper bot read the same signals, so what was tested is what trades.",
      "Every step ends with a check and a fingerprint: a tick or a cross for what it verified, and a short code that changes if anything in its result does.",
      `The locked test days (from ${dayWords(s.testFrom)}) are used once per strategy: the result goes in the ledger and is never run again.`,
      `Rules are found on the training days only (${dayWords(s.trainFrom)} to ${dayWords(s.trainTo)}); steps 2b and 3 prove nothing later leaks in.`,
      "An AI helper stays out: the copilot reads the lab and switches its tabs, and can't run a step, start, stop or pause the bot, or send an order.",
    ],
  };
}

// ── The research steps ────────────────────────────────────────

function studyWords(st: StudyStep | undefined) {
  if (!st) return "Not run yet.";
  const t = st.study.tickers;
  const c = st.study.corr;
  const pairs: { a: string; b: string; v: number }[] = [];
  for (let i = 0; i < c.symbols.length; i++) {
    for (let j = i + 1; j < c.symbols.length; j++) {
      const v = c.m[i]?.[j];
      if (typeof v === "number" && Number.isFinite(v)) pairs.push({ a: c.symbols[i], b: c.symbols[j], v });
    }
  }
  pairs.sort((x, y) => y.v - x.v);
  const pair = (p: { a: string; b: string; v: number }) => `${p.a} and ${p.b}: ${ratio(p.v)}, they ${togetherWords(p.v)}`;
  return {
    days: `${dayWords(st.study.from)} to ${dayWords(st.study.to)} (training days only).`,
    keep_going: `${t.filter((x) => x.keepsGoing.label).length} of ${t.length} carry on after a new high: ${listWords(t.filter((x) => x.keepsGoing.label).map((x) => x.symbol)) || "none"}.`,
    snap_back: `${t.filter((x) => x.snapsBack.label).length} of ${t.length} bounce after a sharp drop: ${listWords(t.filter((x) => x.snapsBack.label).map((x) => x.symbol)) || "none"}.`,
    funds: t.map((x) => {
      const label = [x.keepsGoing.label ? "keeps going" : "", x.snapsBack.label ? "snaps back" : ""].filter(Boolean).join(" and ") || "neither";
      return `${x.symbol === BITCOIN ? "Bitcoin (studied, never traded)" : x.symbol}: ${label}. After a new high, the next ${KEEPS_DAYS} days: ${signedPct(x.keepsGoing.avg, 2)} (usually ${signedPct(x.keepsGoing.usual, 2)}; ${plural(x.keepsGoing.signals, "time")}). After a sharp drop, the next ${SNAPS_DAYS} days: ${signedPct(x.snapsBack.avg, 2)} (usually ${signedPct(x.snapsBack.usual, 2)}; ${plural(x.snapsBack.signals, "time")}). A year above its 200-day average ${signedPct(x.trend.up)}, below it ${signedPct(x.trend.down)}: a trend gap of ${signedPct(x.trend.gap)}. A calm day moves ${pct(x.moves.calm, 2)}, a jumpy one ${pct(x.moves.jumpy, 2)}.`;
    }),
    move_together_most: pairs.slice(0, 5).map(pair),
    move_together_least: pairs.slice(-5).reverse().map(pair),
    check: st.sealed ? "Passed: the same study with every price after the training days cut off came out identical." : "Failed: cutting off the prices after the training days changed the study, so it used days it shouldn't.",
    fingerprint: st.fp,
  };
}

function checksStepWords(st: ChecksStep | undefined) {
  if (!st) return "Not run yet.";
  return {
    result: passed(st.pass),
    checks: [
      ...st.synthetic.map((c) => `${passed(c.pass)}: ${c.name}. ${c.what} Measured: ${c.measured}. Expected: ${c.expected}.`),
      ...st.guards.map((g) => `${passed(g.result.pass)}: No peeking, ${g.symbol}, ${g.name}. ${g.result.pass ? `${g.result.checked} random cut-off dates, nothing before the cut changed.` : (g.result.detail ?? `It changed at ${g.result.failedAt ?? "the first date tried"}.`)}`),
      `${passed(st.replay.pass)}: the whole backtest replayed on ${st.replay.symbol} with the future cut off. ${st.replay.pass ? `${st.replay.cuts} cut-off dates, the same value every day.` : (st.replay.detail ?? "The values didn't match.")}`,
    ],
    fingerprint: st.fp,
  };
}

function coreStepWords(st: CoreStep | undefined) {
  if (!st) return "Not run yet.";
  const p = st.pick;
  const safe = p.spec.safe === CASH ? "cash" : p.spec.safe;
  return {
    rule: `Hold ${coreWords(p.spec.engine, safe, p.spec.rule)}. Decided at each day's close, traded at the next day's open.`,
    growth_funds: p.engines.map((e) => `${e.symbol}${e.symbol === p.spec.engine ? " (picked)" : ""}: a trend gap of ${signedPct(e.gap)} (a year above its average ${signedPct(e.up)}, below it ${signedPct(e.down)}).`),
    safe_funds: [
      ...p.safes.map((s) => `${s.symbol}${s.symbol === p.spec.safe ? " (picked)" : ""}: ${signedPct(s.downYear)} a year on ${p.spec.engine}'s down days, moving with it ${ratio(s.corr)}${s.ok ? "" : ": not usable"}.`),
      `Cash${p.spec.safe === CASH ? " (picked)" : ""}: earns nothing. The safe fund is the best earner on the growth fund's down days that moves with it less than 0.5; cash when none beats doing nothing.`,
    ],
    training_days: statsWords(p.train, "switches"),
    relatives: [...p.neighbors, p.doubleCost].map((n) => `${n.name === "At double the cost" ? n.name : `Switch on the ${n.name}`}: ${signedPct(n.stats.perYear)} a year, return for drawdown ${ratio(n.stats.rd)}, ${n.pass ? "made money" : "lost money"}.`),
    checks: [
      `${passed(p.train.ret > 0)}: made money after costs on the training days.`,
      `${passed(p.neighbors.every((n) => n.pass))}: its close relatives made money too, so it isn't down to one lucky number.`,
      `${passed(p.doubleCost.pass)}: still made money with the cost of trading doubled.`,
    ],
    locked_test: lockedWords(st.locked, "switches", "Not run: the Core has to pass all three training checks before it gets its one look at the locked days."),
    fingerprint: st.fp,
  };
}

function funnelWords(st: FunnelStep | undefined) {
  if (!st) return "Not run yet.";
  const through = st.ideas.filter((i) => !i.failed && i.locked);
  const start = st.counts[0]?.left ?? 0;
  return {
    gates: st.counts.map((c, k) => `${GATE_WORDS[c.gate].name}: ${c.left}${k ? ` (${st.counts[k - 1].left - c.left} stopped here)` : ""}`),
    result: through.length ? `${through.length} of ${start} ideas got through all six gates.` : `None of the ${start} ideas got through all six gates. That's a real answer: the portfolio is the Core alone.`,
    got_through: through.map((i) => `${i.name}. Training days: ${statsWords(i.train)}. ${lockedWords(i.locked)}`),
    stopped: GATES.map((g) => ({ g, names: st.ideas.filter((i) => i.failed === g).map((i) => i.name) }))
      .filter((x) => x.names.length)
      .map((x) => `${GATE_WORDS[x.g].failed} (${x.names.length}): ${listWords(x.names)}.`),
    check: st.pass ? `Passed: the funnel adds up, and nothing peeked. All ${st.sealed?.checked ?? 0} ideas tested gave the same training figures with every price after the training days cut off.` : st.sealed && !st.sealed.same ? `Failed: ${st.sealed.first ?? "an idea"} gave different training figures once the later prices were cut off.` : "Failed: the funnel's counts don't add up.",
    fingerprint: st.fp,
  };
}

function portfolioWords(st: PortfolioStep | undefined) {
  if (!st) return "Not run yet.";
  const a = st.assembly;
  return {
    built_one_idea_at_a_time: a.steps.map((s, k) => `${k === 0 ? "The Core alone" : s.added ? `Add ${ideaWords(s.added)}` : "Nothing else made it better"}: return for drawdown ${ratio(s.stats.rd)}.`),
    half_size_on_jumpy_days: a.volTest ? `${a.volHalf ? "On" : "Off"}: half size scored ${ratio(a.volTest.half.rd)} against ${ratio(a.volTest.full.rd)} at full size.` : a.volHalf ? "On." : "Off.",
    training_days: { portfolio: statsWords(st.train.stats), core_alone: statsWords(st.train.core, "switches") },
    locked_test: lockedWords(st.locked),
    notes: [
      st.coreOnly ? "No short-term idea made the Core better on the training days, so the portfolio is the Core alone." : "",
      st.fellBack ? "With the ideas added, the portfolio lost money on the locked test days. The Core passed its own locked test, so the lineup falls back to the Core alone and the ideas wait on the bench." : "",
    ].filter(Boolean),
    check: passed(st.pass),
    fingerprint: st.fp,
  };
}

function repickWords(st: RepickStep | undefined) {
  if (!st) return "Not run yet.";
  return {
    what_it_is: "Each quarter, the ideas are picked again from the three years before it and checked on its most recent year; this replays that over the past to see whether repicking beats leaving the Core alone.",
    quarters: st.quarters.map((q) => `${quarterWords(q.quarter)} (decided ${dayWords(q.decided)}): ${q.picks.length ? listWords(q.picks.map(ideaWords)) : "no ideas, the Core alone"}.`),
    from_to: `${dayWords(st.from)} to ${dayWords(st.to)}.`,
    repicking_each_quarter: statsWords(st.withRepicks),
    the_core_alone: statsWords(st.coreOnly, "switches"),
    verdict: st.better ? "Repicking the ideas each quarter scored better than leaving the Core alone over these quarters." : "Repicking the ideas each quarter didn't beat leaving the Core alone over these quarters.",
    proof: st.proof.same ? `Passed: the repick of ${dayWords(st.proof.date)} came out the same with every later price cut off.` : `Failed: the repick of ${dayWords(st.proof.date)} changed once the later prices were cut off.`,
    ...(st.skipped ? { skipped: `${plural(st.skipped, "quarter")} skipped: not enough prices before it.` } : {}),
    ran: `${st.reused ? "The saved replay from" : "Replayed"} ${whenWords(st.ranAt)}, with ${usd(st.money.capital)}.${st.moneyChanged ? " The money settings have changed since; it isn't replayed." : ""}`,
    check: passed(st.pass),
    fingerprint: st.fp,
  };
}

/** A list that's newest first, cut to its newest `n`, saying how many more there are (the screen has them all). */
function newest<T>(xs: T[], n: number, line: (x: T) => string): string[] {
  const out = xs.slice(0, n).map(line);
  return xs.length > n ? [...out, `And ${xs.length - n} older, on the Proof tab.`] : out;
}

function researchPart(lab: LabView) {
  const d = lab.data;
  return {
    steps: lab.steps.map(stepLine),
    prices: d
      ? {
          downloaded: whenWords(d.at),
          days: `${dayWords(d.from)} to ${dayWords(d.to)} (the newest is ${plural(d.ageDays, "day")} old).`,
          funds: d.symbols.map((x) => `${x.symbol === BITCOIN ? "Bitcoin" : x.symbol}: ${dayWords(x.first)} to ${dayWords(x.last)}`),
          ...(d.missing.length ? { nothing_came_back_for: d.missing } : {}),
          ...(d.stopped?.length ? { stopped_early: d.stopped.map((x) => `${x.symbol} (last ${dayWords(x.last)})`) } : {}),
          ...(d.notes.length ? { notes: d.notes } : {}),
          check: passed(d.pass),
          fingerprint: d.fp,
        }
      : "Not downloaded yet.",
    asset_study: studyWords(lab.study),
    honesty_checks: checksStepWords(lab.checks),
    the_core: coreStepWords(lab.core),
    short_term_funnel: funnelWords(lab.funnel),
    the_portfolio: portfolioWords(lab.portfolio),
    lineup: lab.lineup ? lineupWords(lab.lineup) : "No lineup yet.",
    quarterly_repick: repickWords(lab.repick),
    locked_test_ledger: lab.ledger.length
      ? newest(lab.ledger, 40, (e) => `${e.name}: ${e.pass ? "made money" : "lost money"}, ${dayWords(e.from)} to ${dayWords(e.to)} (${statsWords(e.stats, e.what === "core" ? "switches" : "trades")}). Used ${whenWords(e.at)}.`)
      : "No strategy has used the locked test days yet.",
    repicks_asked_for: lab.asks.length ? newest(lab.asks, 20, (x) => `As of ${dayWords(x.date)}, asked ${whenWords(x.at)}: it read ${dayWords(x.from)} to ${dayWords(x.to)} and picked ${x.picks.length ? listWords(x.picks.map(ideaWords)) : "no ideas"}.`) : "None.",
  };
}

// ── The log ───────────────────────────────────────────────────

const LOG_KIND: Record<LogLine["kind"], string> = { start: "Started", stop: "Stopped", evening: "Evening run", morning: "Morning check", alert: "Alert", pause: "Pause", note: "Note" };

function logLine(l: LogLine, maxLines = 12): string {
  const lines = l.lines ?? [];
  const more = lines.length ? ` ${lines.slice(0, maxLines).map((x) => `• ${x}`).join(" ")}${lines.length > maxLines ? ` (and ${lines.length - maxLines} more)` : ""}` : "";
  return `${whenWords(l.at)}, ${LOG_KIND[l.kind] ?? l.kind}: ${l.text}${more}`;
}

function logPart(log: LogLine[]) {
  return { what_the_bot_wrote_down: log.length ? log.map((l) => logLine(l)) : "Nothing yet.", newest_first: true };
}

// ── For the app's snapshot and the copilot's greeting ─────────

/** A few lines for the app's snapshot: enough to know whether to ask for more. */
export function tradingGlance(lab: LabView, bot: BotView): Record<string, unknown> {
  const done = lab.steps.filter((s) => s.state === "done").length;
  const a = bot.account;
  return {
    research: `${done} of ${lab.steps.length} steps done`,
    paper_bot: bot.halted ? "stopped itself: needs you" : bot.on ? (bot.limits.paused ? "on, paused" : "on") : "off",
    trades_on: bot.broker.kind === "practice" ? "the practice account built into the app" : "an Alpaca paper account",
    account: a ? `${usd(a.equity)}${bot.startEquity ? `, ${signedPct(a.equity / bot.startEquity - 1)} since the bot started` : ""}` : null,
    holding: bot.holds.map((h) => `${h.shares} ${h.symbol}`),
    orders_waiting_for_the_open: bot.pending && !bot.pending.settled ? bot.pending.orders.filter((o) => o.status === "queued" || o.status === "waiting").length : 0,
    needs_a_look: needsALook(lab, bot).slice(0, 3),
    details: "Call trading_lab for everything in the lab.",
  };
}

/**
 * What the copilot's greeting says about the paper bot: first what's waiting on the owner (said each time until it's
 * dealt with, like drafts waiting for approval), then what it did since `since`.
 */
export function tradingNews(bot: BotView, fills: FillRec[], since: number): { first: string[]; then: string[] } {
  const first: string[] = [];
  if (bot.on && bot.halted) first.push("the paper bot stopped itself to wait for you");
  else if (bot.on && bot.limits.paused?.by === "limit") first.push("a safety limit paused the paper bot");
  const after = (iso?: string) => Boolean(iso) && Date.parse(iso!) > since;
  const made = fills.filter((x) => after(x.at)).length;
  return { first, then: made ? [`${plural(made, "paper trade")} filled`] : [] };
}
