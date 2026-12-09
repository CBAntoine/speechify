"use client";

import { useState, type FormEvent } from "react";
import { ChevronDown, CircleCheck, CircleX, Fingerprint, LoaderCircle, Play, Save, ShieldCheck } from "lucide-react";
import { api, useToast } from "@/components/client";
import { ItemSteps } from "@/components/setup/SetupList";
import type { SetupItem } from "@/lib/setup";
import type { BotView } from "@/lib/trading/bot";
import type { LabView, StepId, StepState } from "@/lib/trading/lab";
import type { Settings } from "@/lib/trading/types";
import { dayWords } from "@/lib/trading/words";
import { Harness } from "./Harness";
import { Check, StepCard } from "./parts";
import { ChecksBody, CoreBody, FunnelBody, LedgerCard, PortfolioBody, PricesBody, RepickBody, StudyBody } from "./steps";

// The Trading lab: the guide's phases as tabs, each of its steps as a card
// that runs, shows its check and its fingerprint, and waits for the step
// before it. The first three tabs are research and place no orders; the
// fourth is the paper bot (Harness.tsx).

type Tab = "architecture" | "logic" | "proof" | "harness";

const TABS: { id: Tab; label: string; sub: string }[] = [
  { id: "architecture", label: "Architecture", sub: "The house rules, your paper account and the settings every step uses." },
  { id: "logic", label: "Logic", sub: "Prices, and how each fund on your list actually behaves." },
  { id: "proof", label: "Proof", sub: "Nothing is traded until it has been tested here, on days it has never seen." },
  { id: "harness", label: "Harness", sub: "The paper bot: it trades the tested portfolio with pretend money, inside limits it can't cross, and tells you what it did." },
];

/** The order steps run in, the tab each one is on, and how it's numbered in the guide. */
const STEPS: { id: StepId; n: string; tab: Tab; doing: string }[] = [
  { id: "download", n: "2a", tab: "logic", doing: "downloading prices" },
  { id: "study", n: "2b", tab: "logic", doing: "studying each fund" },
  { id: "checks", n: "3", tab: "proof", doing: "checking the backtest is honest" },
  { id: "core", n: "4", tab: "proof", doing: "picking and testing the Core" },
  { id: "funnel", n: "5", tab: "proof", doing: "putting the short-term ideas through their gates" },
  { id: "portfolio", n: "6", tab: "proof", doing: "building the portfolio" },
  { id: "repick", n: "7", tab: "proof", doing: "replaying the quarterly repicks" },
];

const message = (err: unknown) => (err instanceof Error ? err.message : "That didn't work. Try again.");

export function TradingLab({ initial, connect, alpaca, bot, alerts, tab: asked }: { initial: LabView; connect: SetupItem; alpaca: SetupItem; bot: BotView; alerts: SetupItem; tab?: string }) {
  const toast = useToast();
  const [view, setView] = useState(initial);
  const [tab, setTab] = useState<Tab>(() => {
    const want = TABS.find((t) => t.id === asked);
    if (want) return want.id;
    if (!initial.keys.ready || initial.keys.live) return "architecture";
    // Once the bot has been started, it's what the owner comes here to see.
    if (bot.startedAt) return "harness";
    const early = initial.steps.filter((s) => s.id === "download" || s.id === "study");
    return early.every((s) => s.state === "done") ? "proof" : "logic";
  });
  const [busy, setBusy] = useState<StepId | null>(null);
  const [all, setAll] = useState(false);

  const st = (id: StepId): StepState => view.steps.find((s) => s.id === id) ?? { id, state: "blocked", canRun: false };
  const post = (step: StepId) => api<LabView>("/api/trading", { method: "POST", json: { action: "run", step } });

  async function run(id: StepId) {
    setBusy(id);
    try {
      setView(await post(id));
    } catch (err) {
      toast(message(err), "error");
    } finally {
      setBusy(null);
    }
  }

  /** Every step that isn't done on what's there now, in order, until one can't run. */
  async function runAll() {
    setAll(true);
    let v = view;
    let ran = 0;
    try {
      for (const s of STEPS) {
        const now = v.steps.find((x) => x.id === s.id);
        if (!now || now.state === "done") continue;
        if (!now.canRun) {
          toast(`Stopped at step ${s.n}. ${now.why ?? "It can't run yet."}`, ran ? "ok" : "error");
          return;
        }
        setBusy(s.id);
        setTab(s.tab);
        v = await post(s.id);
        setView(v);
        ran++;
      }
      toast(ran ? "Every research step has run. Each card shows its check." : "Every research step is already up to date.");
    } catch (err) {
      toast(message(err), "error");
    } finally {
      setBusy(null);
      setAll(false);
    }
  }

  const done = view.steps.filter((s) => s.state === "done").length;
  const total = view.steps.length;
  const working = STEPS.find((s) => s.id === busy);
  // Prices can be downloaded. A real-money Alpaca key is flagged on the Architecture tab, and the bot won't run on it.
  const connected = view.keys.ready;
  const locked = busy !== null || all;
  const card = (id: StepId) => ({ st: st(id), busy: busy === id, locked, onRun: () => void run(id), n: STEPS.find((s) => s.id === id)?.n ?? "" });
  const s = view.settings;

  return (
    <div className="stack tl" style={{ gap: 16 }}>
      {/* The copilot reads this screen and can switch its tabs. Everything else here is out of its reach: an AI helper never runs a step, starts the bot or sends an order. */}
      <section className="card card-pad tl-top" data-copilot-ignore>
        <div className="tl-top-text">
          <b>{working ? `Working on step ${working.n}: ${working.doing}…` : !connected ? "Start by connecting your prices" : done === total ? "Every research step is up to date" : `${done} of ${total} research steps done`}</b>
          <span className="muted small">
            {working
              ? "Keep this screen open. A step can take up to a minute or two."
              : !connected
                ? "The Architecture tab has the steps. It's free, works from any country, Canada included, and the trading is pretend money."
                : done === total
                  ? "Run a step again any time: prices move on, and a step says when it's out of date."
                  : "Each step runs, checks its own work, and unlocks the next."}
          </span>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Research steps done">
            <div style={{ width: `${(done / total) * 100}%` }} />
          </div>
        </div>
        <button type="button" className="btn primary" disabled={locked || !connected || done === total} onClick={() => void runAll()}>
          {all ? <LoaderCircle size={15} className="spin" /> : <Play size={15} />}
          {all ? "Working…" : "Run the remaining steps"}
        </button>
      </section>

      <div>
        <div className="tabs" role="tablist" aria-label="The guide's phases">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" className="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <p className="muted small tl-tab-sub">{TABS.find((t) => t.id === tab)?.sub}</p>
      </div>

      {tab === "architecture" && (
        <div className="tl-panel" data-copilot-ignore>
          <HouseRules settings={s} />
          <Connect prices={connect} alpaca={alpaca} keys={view.keys} />
          <SettingsCard view={view} disabled={locked} onSaved={setView} />
        </div>
      )}

      {tab === "logic" && (
        <div className="tl-panel" data-copilot-ignore>
          <StepCard
            {...card("download")}
            title="Prices"
            guide="prompt 1"
            runWord="Download prices"
            what={`Downloads daily prices for every ticker on your list from ${view.keys.source === "alpaca" ? "Alpaca" : "Tiingo"}, adjusted for splits and dividends, back to ${dayWords(s.dataFrom)}. Bitcoin comes from Alpaca's public crypto prices, which need no account, and is kept on stock-market days only.`}
          >
            {view.data && <PricesBody data={view.data} />}
          </StepCard>
          <StepCard
            {...card("study")}
            title="Asset study"
            guide="prompt 1"
            what={`Measures how each fund behaved on the training days (${dayWords(s.trainFrom)} to ${dayWords(s.trainTo)}): whether it keeps going after a new high, snaps back after a sharp drop, how much its long-term trend matters, and how closely the funds move together. Later steps only pair a rule with a fund it suits.`}
          >
            {view.study && <StudyBody step={view.study} settings={s} />}
          </StepCard>
        </div>
      )}

      {tab === "proof" && (
        <div className="tl-panel" data-copilot-ignore>
          <StepCard
            {...card("checks")}
            title="Honesty checks on the backtest"
            guide="prompt 2"
            what="Before any result is believed, the backtest has to prove it can't cheat. It must find an edge that was planted, find nothing in pure noise, catch a signal that peeks at tomorrow, and give the same answers when the future is cut off. Every trade is decided at the close and filled at the next day's open, with your cost on each buy and each sell."
          >
            {view.checks && <ChecksBody step={view.checks} />}
          </StepCard>
          <StepCard
            {...card("core")}
            title="The Core"
            guide="prompt 3"
            what="Picks the growth fund whose trend matters most, and a safe fund to hold while the growth fund is below its 200-day average, using training days only. Then it has to earn its place: the same idea with other averages must make money too, it must survive double the cost, and only then does it get its one run on the locked test days."
          >
            {view.core && <CoreBody step={view.core} />}
          </StepCard>
          <StepCard
            {...card("funnel")}
            title="Short-term ideas: the funnel"
            guide="prompt 4"
            what="Tries two exact rules, a Dip Buy and a Breakout, on every fund, and puts each pairing through six gates. Only the ideas that pass the first five on training days get their one run on the locked test days."
          >
            {view.funnel && <FunnelBody step={view.funnel} settings={s} />}
          </StepCard>
          <StepCard
            {...card("portfolio")}
            title="The portfolio"
            guide="prompt 5"
            what="Starts with the Core and adds up to three of the ideas that survived, one at a time, keeping one only if it improves return for drawdown on the training days. It tests half size on jumpy days, and then the finished lineup gets its one run on the locked test days."
          >
            {view.portfolio && <PortfolioBody step={view.portfolio} live={view.lineup} />}
          </StepCard>
          <StepCard
            {...card("repick")}
            title="Quarterly repick"
            guide="prompt 6"
            what="Replays the recent quarter-ends as if you had been there. At each one the ideas are picked again using only the prices up to that day, traded for the next quarter, and compared with holding the Core alone. It also proves a repick can't see the future."
          >
            {view.repick && <RepickBody step={view.repick} onView={setView} />}
          </StepCard>
          <LedgerCard ledger={view.ledger} asks={view.asks} />
        </div>
      )}

      {/* Kept mounted, so a dry run's result or a code on screen survives a look at another tab. */}
      <div className="tl-panel" data-copilot-ignore hidden={tab !== "harness"}>
        <Harness initial={bot} alerts={alerts} />
      </div>
    </div>
  );
}

// ── The house rules ───────────────────────────────────────────

function HouseRules({ settings: s }: { settings: Settings }) {
  const rules: { name: string; text: string }[] = [
    { name: "Pretend money only.", text: "Orders go only to the practice account built into Rainmaker or to an Alpaca paper account. There is no real-money address anywhere in this app, and it refuses a real-money account's keys." },
    { name: "Keys stay out of sight.", text: "Your Tiingo and broker keys live in your hosting's settings, never in a chat. Rainmaker checks that they're there without showing, printing or logging them." },
    { name: "Rules don't change after a bad week.", text: "A rule that's trading changes in three ways only: its kill line, set before it started; a quarterly swap you approve; or a rotation that passes its checks. Each change is written to a log." },
    { name: "Every step ends with a check and a fingerprint.", text: "A step shows a tick or a cross for what it verified, and a short code that changes if anything in its result does." },
    { name: "The locked test days are used once per strategy.", text: `Days from ${dayWords(s.testFrom)} on are locked away. A strategy gets one run on them, the result goes in the ledger, and it's never run again.` },
    { name: "Rules are found on training days only.", text: `Labels, picks and gates use ${dayWords(s.trainFrom)} to ${dayWords(s.trainTo)}. Steps 2b and 3 prove that nothing later leaks in.` },
  ];
  return (
    <section className="card tl-step">
      <div className="tl-step-head">
        <div>
          <div className="tl-step-n">Always on</div>
          <h2>House rules</h2>
        </div>
        <span className="badge outline">
          <ShieldCheck size={12} /> Built in
        </span>
      </div>
      <p className="muted tl-step-what">The guide&apos;s permanent rules. They aren&apos;t settings: the lab is built so that it can&apos;t break them.</p>
      <ol className="tl-rules">
        {rules.map((r) => (
          <li key={r.name}>
            <b>{r.name}</b> {r.text}
          </li>
        ))}
      </ol>
    </section>
  );
}

// ── The paper account ─────────────────────────────────────────

/** Prices, and where the bot's pretend orders go: the practice account (with Tiingo's prices), or an Alpaca paper account. */
function Connect({ prices, alpaca, keys }: { prices: SetupItem; alpaca: SetupItem; keys: LabView["keys"] }) {
  const practice = keys.account === "practice";
  // Tiingo itself turned its saved token away: its prices can't be downloaded, and the practice account can't fill orders.
  const refused = keys.tiingo && keys.tiingoCheck?.ok === false;
  // Prices from somewhere means an account too: Tiingo's key runs the practice account, and Alpaca's keys are an account of their own.
  const good = keys.ready && !keys.live && !refused;
  const status = keys.live ? "Real-money keys: not accepted" : !keys.ready ? "Not connected" : refused ? "Tiingo turned its token away" : practice ? "Practice account" : "Alpaca paper account";
  return (
    <section className="card tl-step" id="connect">
      <div className="tl-step-head">
        <div>
          <div className="tl-step-n">
            Before step 1 <span>· the guide&apos;s broker setup</span>
          </div>
          <h2>Prices and your paper account</h2>
        </div>
        <span className={`badge ${good ? "good" : "warm"}`}>
          {good && <CircleCheck size={12} />} {status}
        </span>
      </div>
      <p className="muted tl-step-what">
        The bot trades pretend money in one of two places. The practice account is built into Rainmaker and works from any country, Canada included: all it needs is a free Tiingo key for prices. If Alpaca takes accounts where you live (it doesn&apos;t in Canada), its paper account works too.
      </p>

      <div className="stack" style={{ gap: 10 }}>
        <b>The practice account, with prices from Tiingo</b>
        <p className="muted small" style={{ margin: 0 }}>
          {prices.why}
        </p>
        {prices.done && (
          <Check pass>
            {keys.tiingoCheck?.ok
              ? "Tiingo's key is saved, and Tiingo answered with it. Checked without showing it."
              : "Tiingo's key is saved. Checked without showing it. Tiingo itself confirms it the first time it's asked for prices."}
          </Check>
        )}
        <ItemSteps item={prices} />
      </div>

      <details className="fold" open={keys.alpaca}>
        <summary>
          <span>
            <b>Or: an Alpaca paper account</b>
            <small>{alpaca.status}. Not open to Canada.</small>
          </span>
          <ChevronDown size={17} className="chev faint" aria-hidden />
        </summary>
        <div className="fold-body stack" style={{ gap: 10 }}>
          <p className="muted small" style={{ margin: 0 }}>
            {alpaca.why}
          </p>
          {alpaca.done && <Check pass>Both Alpaca keys are saved, and neither is a real-money key. Checked without showing them. Alpaca itself confirms them the first time the bot looks at the account.</Check>}
          <ItemSteps item={alpaca} />
        </div>
      </details>

      {(keys.ready || keys.live) && (
        <div className="tl-result">
          {keys.live && <Check pass={false}>The saved Alpaca keys belong to a real-money account, so the bot won&apos;t run. Delete both to use the practice account, or swap them for a paper account&apos;s keys: the Alpaca card above has the steps.</Check>}
          {keys.ready && (
            <Check pass={!keys.live && !refused}>
              Prices come from {keys.source === "alpaca" ? "Alpaca" : "Tiingo"}, and the bot&apos;s pretend orders go to {practice ? "the practice account built into Rainmaker" : "your Alpaca paper account"}.
              {!practice && keys.tiingo ? " Alpaca's keys are saved, so the bot uses Alpaca: delete them to use the practice account instead." : ""}
              {refused ? ` But Tiingo turned its saved token away, so until a fresh copy replaces it, prices can't be downloaded${practice ? " and the practice account can't fill orders" : ""}. The steps are above.` : ""}
            </Check>
          )}
        </div>
      )}
    </section>
  );
}

// ── Step 1: the settings every step uses ──────────────────────

type Form = Record<"tickers" | "engines" | "safes" | "capital" | "trainFrom" | "trainTo" | "testFrom" | "costPct" | "marginRatePct" | "dataFrom", string>;

const formOf = (s: Settings): Form => ({
  tickers: s.tickers.join(", "),
  engines: s.engines.join(", "),
  safes: s.safes.join(", "),
  capital: String(s.capital),
  trainFrom: s.trainFrom,
  trainTo: s.trainTo,
  testFrom: s.testFrom,
  costPct: String(s.costPct),
  marginRatePct: String(s.marginRatePct),
  dataFrom: s.dataFrom,
});

function SettingsCard({ view, disabled, onSaved }: { view: LabView; disabled: boolean; onSaved: (v: LabView) => void }) {
  const toast = useToast();
  const [form, setForm] = useState<Form>(() => formOf(view.settings));
  const [saving, setSaving] = useState(false);
  const saved = formOf(view.settings);
  const dirty = (Object.keys(form) as (keyof Form)[]).some((k) => form[k].trim() !== saved[k]);
  const used = view.ledger.length > 0;
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function send(settings: Record<string, unknown>, done: string) {
    setSaving(true);
    try {
      const v = await api<LabView>("/api/trading", { method: "POST", json: { action: "settings", settings } });
      onSaved(v);
      setForm(formOf(v.settings));
      toast(done);
    } catch (err) {
      toast(message(err), "error");
    } finally {
      setSaving(false);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    // The locked days are used once per strategy, and moving their first day doesn't change that:
    // the ledger hands back the run a strategy has already had, on the days it had it.
    const moved = used && form.testFrom !== saved.testFrom;
    void send(form, moved ? "Saved. Strategies that have had their locked run keep that result: only ones that haven't been tested yet use the new day." : "Saved. Steps that used the old settings are marked out of date.");
  }

  function reset() {
    if (!confirm("Put every setting back to the guide's defaults? Steps that used your own settings will be marked out of date.")) return;
    void send({ reset: true }, "Back to the guide's defaults.");
  }

  const paper = view.keys.ready && !view.keys.live;
  const pass = paper;
  return (
    <section className="card tl-step" id="step-settings">
      <div className="tl-step-head">
        <div>
          <div className="tl-step-n">
            Step 1 <span>· guide prompt 0</span>
          </div>
          <h2>Settings</h2>
        </div>
        {pass ? (
          <span className="badge good">
            <CircleCheck size={12} /> Passed its check
          </span>
        ) : (
          <span className="badge hot">
            <CircleX size={12} /> Didn&apos;t pass
          </span>
        )}
      </div>
      <p className="muted tl-step-what">
        What every later step works from. These start as the guide&apos;s own: daily prices, 23 widely traded funds and Bitcoin, $100,000 of pretend money, rules found on 2022 to 2024 and tested on 2025 onwards, and a cost of 0.05% on each buy and each sell.
      </p>

      <form onSubmit={save} className="tl-form">
        <label className="field tl-span">
          <span>Tickers to study</span>
          <textarea className="textarea" rows={3} style={{ minHeight: 76 }} value={form.tickers} onChange={set("tickers")} spellCheck={false} autoCapitalize="characters" />
          <small>Separated by commas. BTC/USD is Bitcoin: it&apos;s studied but never traded, because the paper bot buys at the stock market&apos;s open.</small>
        </label>
        <label className="field">
          <span>Growth funds the Core picks from</span>
          <input className="input" value={form.engines} onChange={set("engines")} spellCheck={false} autoCapitalize="characters" />
          <small>The guide calls these Engine candidates.</small>
        </label>
        <label className="field">
          <span>Safe funds the Core picks from</span>
          <input className="input" value={form.safes} onChange={set("safes")} spellCheck={false} autoCapitalize="characters" />
          <small>Cash is always a choice too.</small>
        </label>
        <label className="field">
          <span>Starting money (US dollars)</span>
          <input className="input" inputMode="decimal" value={form.capital} onChange={set("capital")} />
          <small>Pretend money for the tests. The paper bot buys whole shares, so with a small amount a fifth of the account may not buy one share of some funds.</small>
        </label>
        <label className="field">
          <span>Prices downloaded from</span>
          <input className="input" type="date" value={form.dataFrom} onChange={set("dataFrom")} />
          <small>Early enough for a 200-day average to be ready on the first training day.</small>
        </label>
        <label className="field">
          <span>Training days from</span>
          <input className="input" type="date" value={form.trainFrom} onChange={set("trainFrom")} />
        </label>
        <label className="field">
          <span>Training days to</span>
          <input className="input" type="date" value={form.trainTo} onChange={set("trainTo")} />
        </label>
        <label className="field">
          <span>Locked test days from</span>
          <input className="input" type="date" value={form.testFrom} onChange={set("testFrom")} />
          <small>From here to the newest day. Each strategy sees these days once: moving this day later on doesn&apos;t give one that has had its run another.</small>
        </label>
        <label className="field">
          <span>Cost of each buy and each sell (%)</span>
          <input className="input" inputMode="decimal" value={form.costPct} onChange={set("costPct")} />
          <small>0.05 means a round trip costs 0.10%.</small>
        </label>
        <label className="field">
          <span>Interest on borrowed money (% a year)</span>
          <input className="input" inputMode="decimal" value={form.marginRatePct} onChange={set("marginRatePct")} />
          <small>Charged in the tests when short-term ideas are bought on top of the Core. Not in the guide: added so borrowing isn&apos;t free.</small>
        </label>
        <div className="row wrap tl-span" style={{ gap: 8 }}>
          <button type="submit" className="btn primary" disabled={!dirty || saving || disabled}>
            {saving ? <LoaderCircle size={15} className="spin" /> : <Save size={15} />} Save settings
          </button>
          {!view.isDefault && (
            <button type="button" className="btn ghost" onClick={reset} disabled={saving || disabled}>
              Back to the guide&apos;s defaults
            </button>
          )}
          {dirty && <span className="small muted">Not saved yet.</span>}
        </div>
      </form>

      <div className="tl-result">
        <Check pass>The saved settings make sense: the dates are in order, the training days end before the locked days begin, and every growth and safe fund is on the list.</Check>
        {view.keys.tiingo && view.keys.tiingoCheck?.ok === false ? (
          <Check pass={false}>Tiingo&apos;s key is saved, but Tiingo turned it away, so prices can&apos;t be downloaded until a fresh copy replaces it. The card above has the steps.</Check>
        ) : (
          <Check pass={view.keys.ready}>{view.keys.ready ? `Prices can be downloaded: ${view.keys.source === "alpaca" ? "Alpaca's paper-account keys are" : "Tiingo's key is"} saved. Checked without showing ${view.keys.source === "alpaca" ? "them" : "it"}.` : "Prices aren't connected yet. The card above has the steps."}</Check>
        )}
        {(view.keys.alpaca || view.keys.live) && <Check pass={!view.keys.live}>{view.keys.live ? "The saved Alpaca keys belong to a real-money account, which the lab refuses. The card above says how to swap or remove them." : "The Alpaca keys belong to a paper account, not a real-money one."}</Check>}
      </div>
      <div className="tl-foot">
        <Fingerprint size={13} /> Fingerprint <span className="mono">{view.settingsFp}</span>
        <span>· {view.isDefault ? "the guide's defaults" : "your own settings"}</span>
      </div>
    </section>
  );
}
