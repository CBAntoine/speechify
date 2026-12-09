"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { BellRing, CircleCheck, CircleX, Eraser, Fingerprint, FlaskConical, LoaderCircle, OctagonAlert, Pause, Play, Power, RefreshCw, RotateCw, Send, Square, TriangleAlert, Unplug } from "lucide-react";
import { api, useToast } from "@/components/client";
import { ItemSteps } from "@/components/setup/SetupList";
import type { SetupItem } from "@/lib/setup";
import type { BotView, RunReport } from "@/lib/trading/bot";
import { clockWords, EVENING_FROM_MIN, MISSED_FROM_MIN, MORNING_FROM_MIN } from "@/lib/trading/clock";
import { dayWords, ideaWords, listWords, pct, price, signedPct, usd } from "@/lib/trading/words";
import { LineChart, Tile } from "./charts";
import { Check, Fold, When } from "./parts";

// The guide's fourth phase: the paper bot that trades the tested portfolio
// with pretend money, the limits it can't cross, and how it's scheduled and
// reports back. Three cards, one for each of the guide's steps 9 to 11.
// Everything shown comes from the server (BotView); nothing here decides
// anything about trading.

type DryReport = RunReport & { holds: string[]; equity: number };
/** said: what Stop, Pause or Sell everything did, in the server's words. */
type Answer = { bot: BotView; report?: RunReport | DryReport | null; said?: string };
type Act = (action: string, opts?: { extra?: Record<string, unknown>; done?: string | ((bot: BotView, said?: string) => string) }) => Promise<Answer | undefined>;
type Ctx = { bot: BotView; busy: string | null; act: Act };

const message = (err: unknown) => (err instanceof Error ? err.message : "That didn't work. Try again.");

export function Harness({ initial, alerts }: { initial: BotView; alerts: SetupItem }) {
  const toast = useToast();
  const [bot, setBot] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const working = useRef(false);

  const act: Act = useCallback(
    async (action, opts = {}) => {
      working.current = true;
      setBusy(action);
      try {
        const r = await api<Answer>("/api/trading", { method: "POST", json: { action, ...(opts.extra ?? {}) } });
        setBot(r.bot);
        if (opts.done) toast(typeof opts.done === "string" ? opts.done : opts.done(r.bot, r.said));
        return r;
      } catch (err) {
        toast(message(err), "error");
        // What's on screen may be behind what the server did before it stopped.
        void api<BotView>("/api/trading?part=bot")
          .then(setBot)
          .catch(() => undefined);
        return undefined;
      } finally {
        working.current = false;
        setBusy(null);
      }
    },
    [toast]
  );

  // While the bot is on, the screen keeps up with it: its runs happen by themselves.
  useEffect(() => {
    if (!bot.on) return;
    const pull = () => {
      if (document.visibilityState !== "visible" || working.current) return;
      void api<BotView>("/api/trading?part=bot")
        .then((v) => {
          if (!working.current) setBot(v);
        })
        .catch(() => undefined);
    };
    const every = setInterval(pull, 60_000);
    document.addEventListener("visibilitychange", pull);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", pull);
    };
  }, [bot.on]);

  const ctx: Ctx = { bot, busy, act };
  return (
    <>
      <BotCard {...ctx} />
      <LimitsCard {...ctx} />
      <ScheduleCard {...ctx} alerts={alerts} />
    </>
  );
}

// ── Small pieces ──────────────────────────────────────────────

function ActBtn({ id, busy, onClick, icon, children, className = "btn", disabled }: { id: string; busy: string | null; onClick: () => void; icon?: ReactNode; children: ReactNode; className?: string; disabled?: boolean }) {
  return (
    <button type="button" className={className} disabled={disabled || busy !== null} onClick={onClick}>
      {busy === id ? <LoaderCircle size={15} className="spin" /> : icon}
      {children}
    </button>
  );
}

/** A time of day on the owner's own clock (filled in once the page is on their device). */
function LocalTime({ at }: { at: string | number }) {
  const [text, setText] = useState("");
  useEffect(() => {
    setText(new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
  }, [at]);
  return <>{text || "…"}</>;
}

/** What a run wrote down, a line each. Lines that list an order keep their dot. */
function Lines({ lines }: { lines: string[] }) {
  return (
    <ul className="tl-lines">
      {lines.map((l, k) => (
        <li key={k} className={l.startsWith("• ") ? "sub" : undefined}>
          {l}
        </li>
      ))}
    </ul>
  );
}

const ORDER_STATUS: Record<string, { words: string; tone: string }> = {
  queued: { words: "At the broker", tone: "outline" },
  waiting: { words: "Goes in after the open", tone: "warm" },
  filled: { words: "Filled", tone: "good" },
  dead: { words: "Didn't go through", tone: "hot" },
};

function Orders({ orders }: { orders: { words: string; status?: string; note?: string }[] }) {
  return (
    <ul className="tl-orders">
      {orders.map((o, k) => {
        const s = o.status ? ORDER_STATUS[o.status] : undefined;
        return (
          <li key={k}>
            <span>
              {o.words}
              {o.note && <small>{o.note}</small>}
            </span>
            {s && <span className={`badge ${s.tone}`}>{s.words}</span>}
          </li>
        );
      })}
    </ul>
  );
}

type Note = { day: string; at: string; ok: boolean; why?: string; lines?: string[] };

function RunNote({ title, note, none }: { title: string; note?: Note; none: string }) {
  return (
    <div className="tl-run">
      <div className="tl-run-head">
        <b>{title}</b>
        {note && (
          <span className="small muted">
            {dayWords(note.day)} · <LocalTime at={note.at} /> your time
          </span>
        )}
      </div>
      {!note && <p className="small muted">{none}</p>}
      {note && !note.ok && <Check pass={false}>{note.why ?? "It stopped before it finished."}</Check>}
      {note && note.ok && note.why && <p className="small muted">{note.why}</p>}
      {note?.lines && note.lines.length > 0 && <Lines lines={note.lines} />}
    </div>
  );
}

/** "buy 54 XLV (brk:XLV:h50:l20:s10:t200)" → "Buy 54 XLV · Breakout on XLV". */
function orderWords(raw: string): string {
  const m = /^(buy|sell) (\d+) (\S+) \((.+)\)$/.exec(raw);
  if (!m) return raw;
  return `${m[1] === "buy" ? "Buy" : "Sell"} ${m[2]} ${m[3]} · ${m[4] === "core" ? "Core" : ideaWords(m[4])}`;
}

// ── Step 9: the paper bot ─────────────────────────────────────

function BotCard({ bot, busy, act }: Ctx) {
  const toast = useToast();
  const [last, setLast] = useState<{ title: string; report: RunReport } | null>(null);
  const paused = Boolean(bot.limits.paused);
  const acct = bot.account;
  const eq = bot.equity;
  // From the same figure as the Worth tile beside it, so the two can't disagree.
  const since = bot.startEquity && acct ? acct.equity / bot.startEquity - 1 : undefined;
  // With the bot off nothing is due, so the cards for its last runs mustn't name a time for the next one.
  const noRuns = bot.soldAll ? "None since everything was sold. Nothing runs while the bot is off." : "None yet. Nothing runs while the bot is off.";
  const unsold = !bot.on && bot.unsold?.length ? bot.unsold : undefined;
  const practice = bot.broker.kind === "practice";
  const pv = practice ? bot.broker.practice : undefined;

  function start() {
    const carry = bot.pending && !bot.pending.settled ? ` The orders it queued for the open on ${dayWords(bot.pending.forDay)} aren't all over yet: it carries on with them.` : "";
    if (!confirm(`Start the paper bot? It places orders on ${practice ? "the practice account built into Rainmaker" : "your Alpaca paper account"} by itself: new trades from its next evening run, and straight away a stop order under any short-term trade that's missing one (or a sale, if the price is already under its stop).${carry} It's pretend money.`)) return;
    // Said from the server's answer: after 7:00 PM New York time on a weekday, the first run is tonight.
    void act("bot-start", { done: (b) => `The bot is on. Its next evening run is ${b.schedule.nextEveningWords}.` });
  }

  function stop() {
    if (!confirm("Stop the bot? It stops deciding and ordering, and cancels the orders it has queued for the next open. What it holds, and the stop orders under it, stay at the broker.")) return;
    // In the server's words: what it cancelled, and anything it couldn't.
    void act("bot-stop", { done: (_b, said) => said ?? "The bot is off." });
  }

  async function runNow(kind: "evening" | "morning") {
    const r = await act(kind === "evening" ? "bot-evening" : "bot-morning");
    if (!r?.report) return;
    setLast({ title: kind === "evening" ? "Tonight's run, just now" : "The morning check, just now", report: r.report });
    if (!r.report.ok) toast(r.report.why ?? "It stopped before it finished.", "error");
    else toast(r.report.why ?? (kind === "evening" ? "Tonight's run is done." : "The morning check is done."));
  }

  return (
    <section className="card tl-step" id="step-bot">
      <div className="tl-step-head">
        <div>
          <div className="tl-step-n">
            Step 9 <span>· guide prompt 8</span>
          </div>
          <h2>The paper bot</h2>
        </div>
        {bot.halted ? (
          <span className="badge hot">
            <OctagonAlert size={12} /> Stopped: needs you
          </span>
        ) : bot.on ? (
          <span className={`badge ${paused ? "warm" : "good"}`}>
            <CircleCheck size={12} /> {paused ? "On, paused" : "On"}
          </span>
        ) : (
          <span className="badge outline">Off</span>
        )}
      </div>
      <p className="muted tl-step-what">
        Trades the portfolio from step 6 {practice ? "on the practice account built into Rainmaker, which fills its orders at Tiingo's real prices" : "on your Alpaca paper account"}, with pretend money. On each market day, after{" "}
        {clockWords(EVENING_FROM_MIN)} New York time, it works out tomorrow&apos;s orders with the same rules the backtest used and queues them for the opening auction. After {clockWords(MORNING_FROM_MIN)} the next morning it checks what
        filled and puts a stop order under every short-term trade. It can only reach pretend money.
      </p>

      {bot.halted && (
        <div className="tl-alert" role="alert">
          <b>
            <OctagonAlert size={15} /> {bot.on ? "The bot stopped itself: " : "The bot can't start: "}
            {bot.halted.why}
          </b>
          <ul className="tl-lines">
            {bot.halted.mismatches.map((m) => (
              <li key={m.symbol}>
                {m.symbol}: the bot&apos;s books say {m.bot} share{m.bot === 1 ? "" : "s"}, the account holds {m.broker}.
              </li>
            ))}
          </ul>
          <p className="small">
            No orders are placed until the two agree.{" "}
            {practice ? "If the practice account's notes under The practice account explain the difference (a split, say), take the account's numbers as right." : "If you changed the paper account yourself in Alpaca, take the account's numbers as right."} If you don&apos;t know
            why they differ, sell everything and start fresh.
          </p>
          <div className="row wrap" style={{ gap: 8 }}>
            <ActBtn
              id="bot-adopt"
              busy={busy}
              onClick={() => {
                if (confirm("Change the bot's books to match the paper account? Stop orders on the funds that differ are placed again at the bot's next check.")) void act("bot-adopt", { done: "The bot's books now match the account." });
              }}
            >
              Use the account&apos;s numbers
            </ActBtn>
          </div>
        </div>
      )}

      {bot.on && bot.broker.switched && <Check pass={false}>{bot.broker.switched}</Check>}
      {bot.on && !bot.broker.switched && !bot.keys.ready && !bot.keys.live && <Check pass={false}>The bot can&apos;t run. {bot.broker.problem ?? "Its account isn't connected."} The Architecture tab has the steps.</Check>}
      {bot.on && bot.keys.live && (
        <Check pass={false}>The saved keys are for a real-money Alpaca account, so the bot does nothing. It only works with pretend money: the Architecture tab has the steps to swap them for a paper account&apos;s keys, or to remove them and use the practice account.</Check>
      )}

      {!bot.lineup ? (
        <p className="small muted">{bot.blocked ?? "Run the Proof steps through to the portfolio first: that's what the bot trades."}</p>
      ) : (
        <>
          <div className="tl-lineup">
            <div>
              <span className="badge brand">Core</span>
              <span>{bot.lineup.core}</span>
            </div>
            <div>
              <span className="badge outline">Ideas</span>
              <span>{bot.lineup.sleeves.length ? bot.lineup.sleeves.join(", ") : "None: the Core trades alone."}</span>
            </div>
          </div>
          {bot.lineup.changed && <p className="small muted">The lineup has changed since the bot was started. The log under step 11 says when and why.</p>}

          <h3 className="tl-h">The bot&apos;s own checks</h3>
          <p className="small muted" style={{ margin: 0 }}>
            Before it may start, the bot has to show that it orders what the backtest would, and that asking it twice can&apos;t order twice. Nothing is sent anywhere.
          </p>
          <div className="row wrap" style={{ gap: 10 }}>
            <ActBtn id="bot-checks" busy={busy} className={`btn ${bot.checks?.pass && bot.checks.current ? "" : "primary"}`} onClick={() => void act("bot-checks")} icon={bot.checks ? <RotateCw size={15} /> : <Play size={15} />}>
              {busy === "bot-checks" ? "Checking…" : bot.checks ? "Run the checks again" : "Run the bot's checks"}
            </ActBtn>
            {bot.checks && !bot.checks.current && <span className="badge warm">Out of date</span>}
          </div>
          {bot.checks && <ChecksBlock c={bot.checks} practice={practice} />}

          <div className="row wrap" style={{ gap: 10 }}>
            {bot.on ? (
              <ActBtn id="bot-stop" busy={busy} onClick={stop} icon={<Square size={14} />}>
                Stop the bot
              </ActBtn>
            ) : (
              <ActBtn id="bot-start" busy={busy} className="btn primary" disabled={Boolean(bot.blocked)} onClick={start} icon={<Power size={15} />}>
                {bot.startedAt ? "Start the bot again" : "Start the bot"}
              </ActBtn>
            )}
            <span className="small muted" style={{ flex: 1, minWidth: 180 }}>
              {bot.on ? (
                <>
                  On since <When at={bot.startedAt} end />
                </>
              ) : bot.blocked ? (
                bot.blocked
              ) : bot.stoppedAt ? (
                <>
                  Stopped <When at={bot.stoppedAt} end /> {bot.soldAll ? (unsold ? "Everything else was sold, or will be at the next open if the market was closed." : "Everything was sold, or will be at the next open if the market was closed.") : "What it holds is still in the paper account."}
                </>
              ) : (
                "Everything it needs has passed. Starting it places no order until the next evening run."
              )}
            </span>
          </div>

          {unsold && (
            <div className="tl-check bad" role="status">
              <TriangleAlert size={16} />
              <span>
                The broker wouldn&apos;t sell {listWords(unsold.map((u) => u.symbol))}. {unsold.map((u) => `${unsold.length > 1 ? `${u.symbol}: ` : ""}${u.why.replace(/\.$/, "")}.`).join(" ")} Press Sell everything again{practice ? "." : `, or sell ${unsold.length === 1 ? "it" : "them"} in Alpaca's paper dashboard.`}
              </span>
            </div>
          )}

          <div className="tl-result">
            <div className="row wrap" style={{ gap: 10, justifyContent: "space-between" }}>
              <h3 className="tl-h" style={{ margin: 0 }}>
                {practice ? "The practice account" : "The paper account"}
              </h3>
              <ActBtn id="bot-refresh" busy={busy} className="btn sm" onClick={() => void act("bot-refresh", { done: "The paper account answered." })} icon={<RefreshCw size={13} />}>
                Check the account
              </ActBtn>
            </div>
            {acct ? (
              <>
                <div className="tl-tiles">
                  <Tile
                    label="Worth"
                    value={usd(acct.equity)}
                    sub={
                      <>
                        pretend money · as of <When at={acct.at} />
                      </>
                    }
                  />
                  {since !== undefined && <Tile label="Since the bot started" value={signedPct(since)} sub={`it started with ${usd(bot.startEquity)}`} />}
                  <Tile label="Cash" value={usd(acct.cash)} sub={acct.cash < 0 ? "below zero: borrowed against what it holds" : "not invested"} />
                  <Tile label="Borrowing" value={acct.multiplier >= 2 ? "Allowed" : "Not allowed"} sub={practice ? "up to twice what it's worth" : "by Alpaca, for this account"} />
                </div>
                {acct.multiplier < 2 && (
                  <p className="small muted">
                    This paper account can&apos;t borrow. The bot will pay for short-term ideas out of the Core instead of on top of it, so its results will differ from the backtest, which borrows. A paper account with at least $2,000 in it can borrow:
                    you can reset its balance in Alpaca&apos;s dashboard.
                  </p>
                )}
              </>
            ) : (
              <p className="small muted">{bot.soldAll ? "Tap Check the account to see what it's worth now." : "Not looked at yet. Tap Check the account to see what it's worth and whether it can borrow."}</p>
            )}

            {pv && (
              <div className="stack" style={{ gap: 8 }}>
                <p className="small muted" style={{ margin: 0 }}>
                  {pv.started ? (
                    <>
                      Opened <When at={pv.startedAt} /> with {usd(pv.startCash)} of pretend money.{" "}
                    </>
                  ) : (
                    <>It opens with {usd(pv.startCash)} of pretend money, your starting money, the first time the bot sends an order. </>
                  )}
                  It works from any country and fills each order at Tiingo&apos;s real prices: an order for the open at the first minute&apos;s price, a stop order at the first minute that reaches it. Every buy and sell pays your cost, borrowed
                  money pays your interest each night, dividends are paid in and splits change the share count.
                </p>
                {pv.problem && (
                  <Check pass={false}>
                    The last look didn&apos;t get Tiingo&apos;s prices (<When at={pv.problem.at} />
                    ): {pv.problem.text} The account catches up at its next look, so no fill is missed.
                  </Check>
                )}
                {pv.notes.length > 0 && (
                  <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                    {pv.notes.map((n, i) => (
                      <li key={`${n.at}-${i}`}>
                        <When at={n.at} />: {n.text}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {(bot.startedAt || bot.holds.length > 0) && (
              <>
                <h3 className="tl-h">Holding now</h3>
                {bot.holds.length ? (
                  <div className="table-scroll">
                    <table className="table tl-table tl-cards">
                      <thead>
                        <tr>
                          <th>What</th>
                          <th className="tl-r">Shares</th>
                          <th className="tl-r">Bought at</th>
                          <th>Bought on</th>
                          <th className="tl-r">Stop order</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bot.holds.map((h) => (
                          <tr key={`${h.name}-${h.symbol}`}>
                            <td>
                              {h.name}
                              {!h.name.includes(h.symbol) && <span className="muted"> · {h.symbol}</span>}
                            </td>
                            <td className="tl-r" data-label="Shares">
                              {h.shares.toLocaleString("en-US")}
                            </td>
                            <td className="tl-r" data-label="Bought at">
                              {price(h.entryPrice)}
                            </td>
                            <td data-label="Bought on">{dayWords(h.entryDay)}</td>
                            <td className="tl-r" data-label="Stop order">
                              {h.stop === undefined ? "None" : h.stopOn ? price(h.stop) : `${price(h.stop)}, ${h.stopTried ? "not in place" : "not placed yet"}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="small muted">{unsold ? `Nothing on the bot's books. The paper account still holds ${listWords(unsold.map((u) => u.symbol))}, which the broker wouldn't sell.` : bot.soldAll ? "Nothing: everything was sold, or will be at the next open." : "Nothing: the account is in cash."}</p>
                )}
              </>
            )}

            {bot.pending && bot.pending.orders.length > 0 && (
              <>
                <h3 className="tl-h">Orders for the open on {dayWords(bot.pending.forDay)}</h3>
                <Orders orders={bot.pending.orders} />
                <p className="small muted">
                  Decided at the close on {dayWords(bot.pending.decidedOn)}. {bot.pending.settled ? "All of them are settled." : "The morning check settles them once the market has opened."}
                </p>
              </>
            )}

            {bot.startedAt && (
              <>
                <RunNote title="Last evening run" note={bot.lastEvening} none={bot.on ? `None yet. The first is ${bot.schedule.nextEveningWords}.` : noRuns} />
                <RunNote title="Last morning check" note={bot.lastMorning} none={bot.on ? `None yet. It runs after ${clockWords(MORNING_FROM_MIN)} New York time on market days.` : noRuns} />
                {bot.on && (
                  <div className="row wrap" style={{ gap: 8 }}>
                    <ActBtn id="bot-evening" busy={busy} className="btn sm" onClick={() => void runNow("evening")} icon={<Play size={13} />}>
                      Run tonight&apos;s run now
                    </ActBtn>
                    <ActBtn id="bot-morning" busy={busy} className="btn sm" onClick={() => void runNow("morning")} icon={<Play size={13} />}>
                      Run the morning check now
                    </ActBtn>
                    <span className="small muted" style={{ flex: 1, minWidth: 180 }}>
                      Both have their own times (step 11). These are for when one was missed. A run that has already been done isn&apos;t done twice.
                    </span>
                  </div>
                )}
                {last && (
                  <div className="tl-run">
                    <div className="tl-run-head">
                      <b>{last.title}</b>
                    </div>
                    {!last.report.ok && <Check pass={false}>{last.report.why ?? "It stopped before it finished."}</Check>}
                    {last.report.ok && last.report.why && <p className="small muted">{last.report.why}</p>}
                    {last.report.lines.length > 0 && <Lines lines={last.report.lines} />}
                  </div>
                )}
              </>
            )}

            {eq.length >= 2 && (
              <>
                <h3 className="tl-h">What the paper account has been worth</h3>
                <LineChart dates={eq.map((e) => e.day)} series={[{ name: "Paper account", values: eq.map((e) => e.value), tone: "main" }]} label="The paper account's value at each evening run's close" />
              </>
            )}

            <DryRun bot={bot} busy={busy} act={act} />

            {practice && (
              <Fold title="Start the practice account over">
                <p className="small muted">
                  Empties the practice account and opens it again with the starting money in your settings (Architecture tab). The bot&apos;s books and its history on this screen start over with it, and it will trade what the Proof steps
                  say now. The bot has to be off. The log is kept.
                </p>
                <div>
                  <ActBtn
                    id="practice-restart"
                    busy={busy}
                    disabled={bot.on}
                    onClick={() => {
                      if (confirm("Start the practice account over? Everything in it is cleared, and it opens again with the starting money in your settings. The bot's books and its history here are cleared too. The log is kept.")) void act("practice-restart", { done: (_b, said) => said ?? "The practice account started over." });
                    }}
                    icon={<RotateCw size={14} />}
                  >
                    Start the practice account over
                  </ActBtn>
                </div>
              </Fold>
            )}

            <Fold title="Start fresh">
              <p className="small muted">
                Clears the bot&apos;s books and its history on this screen, and takes whatever portfolio the Proof steps say now. The bot has to be off and the paper account empty first: use Sell everything in step 10, and if the market is closed, wait for
                the sales to go through at the next open.
              </p>
              <div>
                <ActBtn
                  id="bot-reset"
                  busy={busy}
                  disabled={bot.on}
                  onClick={() => {
                    if (confirm("Start fresh? The bot's books, its account history here and its pause are cleared, and it will trade what the Proof steps say now. The log is kept.")) void act("bot-reset", { done: "Started fresh. The bot's books are empty." });
                  }}
                  icon={<Eraser size={14} />}
                >
                  Start fresh
                </ActBtn>
              </div>
            </Fold>
          </div>

          {bot.checks && (
            <div className="tl-foot">
              <Fingerprint size={13} /> Fingerprint <span className="mono">{bot.checks.fp}</span>
              <span>
                · checks ran <When at={bot.checks.at} />
              </span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function ChecksBlock({ c, practice }: { c: NonNullable<BotView["checks"]>; practice: boolean }) {
  const a = c.account;
  const enough = c.days >= 60;
  return (
    <div className="tl-checklist">
      <div>
        <Check pass={c.paper && Boolean(a) && !a?.blocked}>
          {!c.paper
            ? "The account wasn't ready when the checks ran (no prices connected, or a real-money account's keys), so the bot won't run."
            : !a
              ? `${practice ? "The practice account" : "The paper account"} didn't answer.`
              : a.blocked
                ? "Alpaca has blocked trading on this paper account. Check it in Alpaca's dashboard."
                : `${practice ? "The practice account" : "The paper account"} answered, without any key being shown. It holds ${usd(a.equity)} of pretend money${a.canBorrow ? " and may borrow, as the backtest assumes." : ", and it can't borrow."}`}
        </Check>
        {a && !a.blocked && !a.canBorrow && <p className="tl-measured">Without borrowing, the bot pays for short-term ideas out of the Core, which the backtest doesn&apos;t do. Expect the two to drift apart.</p>}
      </div>
      <div>
        <Check pass={enough && c.same === c.days}>
          {!enough
            ? `Only ${c.days} evenings could be compared, and the check needs 60. Download more prices.`
            : c.same === c.days
              ? `On each of the last ${c.days} evenings, the bot would have ordered exactly what the backtest filled the next morning: the same funds, the same side, the same whole number of shares.`
              : `On ${c.days - c.same} of the last ${c.days} evenings, the bot's orders weren't what the backtest filled the next morning.`}
        </Check>
        <p className="tl-measured">
          {dayWords(c.from)} to {dayWords(c.to)} · {c.orders} order{c.orders === 1 ? "" : "s"} · sized on {usd(c.sizedOn)}
          {a ? ", what the paper account holds" : ""}
        </p>
        {c.off && (
          <p className="tl-measured">
            First difference, {dayWords(c.off.day)}: the bot would order {c.off.bot.map(orderWords).join("; ") || "nothing"}, and the backtest filled {c.off.backtest.map(orderWords).join("; ") || "nothing"}.{c.off.why ? ` ${c.off.why}` : ""}
          </p>
        )}
      </div>
      <Check pass={c.names.unique && c.names.repeat}>
        {c.names.unique && c.names.repeat
          ? `Asked twice about the same evening, it gives the same orders under the same names, and none of the ${c.names.count} names is used twice. The broker refuses a name it has seen, so a run that happens twice can't order twice.`
          : !c.names.repeat
            ? "Asked twice about the same evening, it gave different orders. A repeated run could order twice."
            : "Two orders came out with the same name, so the broker would refuse one of them."}
      </Check>
      <Check pass={c.whole}>{c.whole ? "Every order is for a whole number of shares, rounded down." : "An order came out for part of a share, which the broker won't take at the open."}</Check>
      <p className="tl-measured" style={{ marginLeft: 0 }}>
        The guide lists a third test, that an AI call expires. It belongs to the guide&apos;s optional AI layer, which isn&apos;t built here.
      </p>
      {c.rows.length > 0 && (
        <Fold title={`The ${c.rows.length === 1 ? "evening" : `${c.rows.length} newest evenings`} that had orders`}>
          <div className="table-scroll">
            <table className="table tl-table">
              <thead>
                <tr>
                  <th>Evening</th>
                  <th>The bot would order</th>
                  <th>The backtest filled the next morning</th>
                  <th>Same</th>
                </tr>
              </thead>
              <tbody>
                {c.rows.map((r) => (
                  <tr key={r.day}>
                    <td style={{ whiteSpace: "nowrap" }}>{dayWords(r.day)}</td>
                    <td>{r.bot.map(orderWords).join("; ") || "Nothing"}</td>
                    <td>{r.backtest.map(orderWords).join("; ") || "Nothing"}</td>
                    <td>{r.same ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
      )}
    </div>
  );
}

function DryRun({ bot, busy, act }: Ctx) {
  const [mode, setMode] = useState<"tonight" | "past">("tonight");
  const [whatIf, setWhatIf] = useState("");
  const [date, setDate] = useState("");
  const [report, setReport] = useState<DryReport | null>(null);
  const l = bot.limits;
  const choices: { id: string; label: string }[] = [
    { id: "", label: "As things are" },
    { id: "down3", label: `If the account had fallen just over ${l.dayBlockPct}% today` },
    { id: "down5", label: `If the account had fallen just over ${l.dayPausePct}% today` },
    { id: "deep", label: "If the account were further under its high than the worst fall in testing" },
    { id: "paused", label: "If the bot were paused" },
  ];

  async function go(e: FormEvent) {
    e.preventDefault();
    const r = await act("bot-dry", { extra: mode === "past" ? { date } : { whatIf } });
    if (r?.report) setReport(r.report as DryReport);
  }

  return (
    <Fold title="Dry run: see what it would do, with nothing sent">
      <p className="small muted">
        Works out an evening&apos;s orders and stops there. Tonight&apos;s uses the paper account as it stands and the newest prices. A past day uses the downloaded prices and shows what the backtest did the next morning, so the two can be compared. A
        past day only lines up orders: it doesn&apos;t score the rules, and it never changes them.
      </p>
      <form onSubmit={go} className="tl-form">
        <label className="field">
          <span>Which evening</span>
          <select className="input" value={mode} onChange={(e) => setMode(e.target.value === "past" ? "past" : "tonight")}>
            <option value="tonight">The newest close</option>
            <option value="past">A past day</option>
          </select>
        </label>
        {mode === "tonight" ? (
          <label className="field">
            <span>What if</span>
            <select className="input" value={whatIf} onChange={(e) => setWhatIf(e.target.value)}>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="field">
            <span>The day</span>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
        )}
        <div className="tl-span">
          <button type="submit" className="btn" disabled={busy !== null || (mode === "past" && !date)}>
            {busy === "bot-dry" ? <LoaderCircle size={15} className="spin" /> : <FlaskConical size={15} />} Try it
          </button>
        </div>
      </form>
      {report && (
        <div className="tl-run" id="dry-report">
          <div className="tl-run-head">
            <b>
              {report.day ? `The close on ${dayWords(report.day)}` : "Dry run"}
              {report.forDay ? `, for the open on ${dayWords(report.forDay)}` : ""}
            </b>
            <span className="badge outline">Nothing was sent</span>
          </div>
          {!report.ok && <Check pass={false}>{report.why ?? "A real run would stop here."}</Check>}
          <p className="small muted">{report.holds.length ? `Account: ${usd(report.equity)}. Holding: ${report.holds.join("; ")}.` : `Account: ${usd(report.equity)}, all of it in cash.`}</p>
          {report.lines.length > 0 && <Lines lines={report.lines} />}
          {report.orders && report.orders.length > 0 ? <Orders orders={report.orders} /> : <p className="small muted">It would order nothing.</p>}
          {report.backtest && (
            <Check pass={Boolean(report.same)}>
              {report.same
                ? `The backtest filled the same the next morning: ${report.backtest.map(orderWords).join("; ") || "nothing"}.`
                : `The backtest filled something else the next morning: ${report.backtest.map(orderWords).join("; ") || "nothing"}.`}
            </Check>
          )}
        </div>
      )}
    </Fold>
  );
}

// ── Step 10: the limits ───────────────────────────────────────

function LimitsCard({ bot, busy, act }: Ctx) {
  const l = bot.limits;
  const d = bot.drill;
  const tried = d && d.current;
  // The worst fall the backtest saw is only known once the portfolio step has run.
  const worst = l.worstDrop > 0 ? pct(l.worstDrop) : undefined;

  function sellAll() {
    if (!confirm("Sell everything? Every open order is cancelled, everything the paper account holds is sold (at the next open if the market is closed), and the bot is turned off.")) return;
    // In the server's words, which name anything the broker wouldn't sell.
    void act("bot-liquidate", { done: (_b, said) => said ?? "Every order was cancelled and everything is being sold. The bot is off." });
  }

  return (
    <section className="card tl-step" id="step-limits">
      <div className="tl-step-head">
        <div>
          <div className="tl-step-n">
            Step 10 <span>· guide prompt 8B</span>
          </div>
          <h2>Safety limits</h2>
        </div>
        {!d ? (
          <span className="badge outline">Not tried yet</span>
        ) : !tried ? (
          <span className="badge warm">Out of date</span>
        ) : d.pass ? (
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
        Lines the bot can&apos;t cross, set before it trades. A fall of more than {l.dayBlockPct}% in a day means no new short-term trades that night. A fall of more than {l.dayPausePct}% pauses the bot until you resume it. If the account sinks further
        under its high than the worst fall in testing{worst ? ` (${worst})` : ""}, it stops borrowing until half of that is won back. Through all of them the Core still switches, open trades still close and stop orders stay in place. You can also pause it, or sell
        everything, yourself.
      </p>

      {bot.lineup && (
        <>
          <div className="tl-tiles">
            <Tile label="New short-term trades" value={l.paused ? "Paused" : l.blockedToday ? "Held tonight" : "Allowed"} sub={l.paused ? "until you resume" : l.blockedToday ? "clears tomorrow" : "nothing is holding them back"} />
            <Tile label="The last day's change" value={l.dayChange === undefined ? "–" : signedPct(l.dayChange, 2)} sub={`held at −${l.dayBlockPct}%, paused at −${l.dayPausePct}%`} />
            <Tile label="Under its high" value={l.hwm > 0 ? pct(l.drawdown) : "–"} sub={l.hwm > 0 ? `its high is ${usd(l.hwm)}` : "no high yet"} />
            <Tile label="Borrowing" value={l.canBorrow === false ? "Not allowed" : l.borrowStopped ? "Off" : "On"} sub={l.canBorrow === false ? "this account can't borrow" : worst ? `turns off ${worst} under its high` : "turns off past the worst fall in testing"} />
          </div>

          {l.paused && (
            <div className="tl-check bad">
              <Pause size={16} />
              <span>
                Paused {l.paused.by === "limit" ? "by the daily limit" : "by you"} on <When at={l.paused.at} end /> {l.paused.by === "limit" ? `${l.paused.why} ` : ""}No new short-term trades and no new borrowing until you resume. The Core, open trades and stop orders carry on.
              </span>
            </div>
          )}
          {!l.paused && l.blockedToday && (
            <div className="tl-check bad">
              <TriangleAlert size={16} />
              <span>
                The account fell more than {l.dayBlockPct}% today, so there are no new short-term trades tonight. That clears tomorrow by itself.
              </span>
            </div>
          )}
          {l.borrowStopped && (
            <div className="tl-check bad">
              <TriangleAlert size={16} />
              <span>Borrowing is off: the account went further under its high than the worst fall in testing. Short-term ideas are paid for out of the Core until half of that fall is won back.</span>
            </div>
          )}

          <div className="row wrap" style={{ gap: 8 }}>
            {l.paused ? (
              <ActBtn id="bot-resume" busy={busy} className="btn primary" onClick={() => void act("bot-resume", { done: "Resumed. New short-term trades are allowed again from the next evening run." })} icon={<Play size={15} />}>
                Resume
              </ActBtn>
            ) : (
              <ActBtn id="bot-pause" busy={busy} onClick={() => void act("bot-pause", { done: (_b, said) => said ?? "Paused. No new short-term trades until you resume." })} icon={<Pause size={15} />}>
                Pause
              </ActBtn>
            )}
            <ActBtn id="bot-liquidate" busy={busy} className="btn danger" disabled={!bot.keys.ready || bot.keys.live} onClick={sellAll} icon={<OctagonAlert size={15} />}>
              Sell everything
            </ActBtn>
            <span className="small muted" style={{ flex: 1, minWidth: 180 }}>
              Pause holds back new short-term trades and new borrowing, and cancels the buys for them already queued for the next open. Sell everything cancels every order, sells what the paper account holds and turns the bot off.
            </span>
          </div>

          <div className="tl-result">
            <p className="small muted">
              The check for this step tries each limit by itself on a made-up evening where the Core wants to switch, one idea wants to buy and another wants to sell. It uses the bot&apos;s real decisions on pretend numbers, and nothing is sent anywhere.
            </p>
            <div>
              <ActBtn id="bot-drill" busy={busy} className={`btn ${tried && d.pass ? "" : "primary"}`} onClick={() => void act("bot-drill")} icon={d ? <RotateCw size={15} /> : <Play size={15} />}>
                {busy === "bot-drill" ? "Trying…" : d ? "Try each limit again" : "Try each limit"}
              </ActBtn>
            </div>
            {d && (
              <div className={`tl-checklist${tried ? "" : " tl-dim"}`}>
                {d.lines.map((x) => (
                  <div key={x.name}>
                    <Check pass={x.pass}>{x.name}</Check>
                    <p className="tl-measured">{x.saw}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
          {d && (
            <div className="tl-foot">
              <Fingerprint size={13} /> Fingerprint <span className="mono">{d.fp}</span>
              <span>
                · tried <When at={d.at} />
              </span>
            </div>
          )}
        </>
      )}
      {!bot.lineup && <p className="small muted">There&apos;s nothing to limit yet: the bot needs the portfolio from step 6 first.</p>}
    </section>
  );
}

// ── Step 11: the schedule and the alerts ──────────────────────

function ScheduleCard({ bot, busy, act, alerts }: Ctx & { alerts: SetupItem }) {
  const s = bot.schedule;
  const tg = bot.telegram;
  const arriving = s.checks.state === "on" || s.checks.state === "often";
  const missedAt = Date.parse(s.nextEvening) + (MISSED_FROM_MIN - EVENING_FROM_MIN) * 60_000;

  return (
    <section className="card tl-step" id="step-schedule">
      <div className="tl-step-head">
        <div>
          <div className="tl-step-n">
            Step 11 <span>· guide prompt 9</span>
          </div>
          <h2>Schedule and alerts</h2>
        </div>
        {arriving ? (
          <span className="badge good">
            <CircleCheck size={12} /> Runs by itself
          </span>
        ) : s.checks.state === "stopped" ? (
          <span className="badge hot">
            <CircleX size={12} /> Checks have stopped
          </span>
        ) : (
          <span className="badge warm">Only while the app is open</span>
        )}
      </div>
      <p className="muted tl-step-what">
        The guide keeps a computer awake to run the bot. Here the app&apos;s own hosting does it. While Rainmaker is open, it asks every five minutes whether a run is due. While it&apos;s closed, the background check asks every half hour. Either way
        the server decides, on New York time, and a run that has been done isn&apos;t done twice.
      </p>

      <div className="table-scroll">
        <table className="table tl-table">
          <thead>
            <tr>
              <th>What</th>
              <th>New York time</th>
              <th>Your time</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Evening run: tomorrow&apos;s orders</td>
              <td>From {clockWords(EVENING_FROM_MIN)}, market days</td>
              <td className="nowrap">
                <LocalTime at={s.nextEvening} />
              </td>
            </tr>
            <tr>
              <td>Morning check: fills and stop orders</td>
              <td>From {clockWords(MORNING_FROM_MIN)}, market days</td>
              <td className="nowrap">
                <LocalTime at={s.nextMorning} />
              </td>
            </tr>
            <tr>
              <td>Alert if the evening run hasn&apos;t finished</td>
              <td>{clockWords(MISSED_FROM_MIN)}</td>
              <td className="nowrap">
                <LocalTime at={missedAt} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        It&apos;s {s.nyTime} in New York now ({dayWords(s.nyDay)}). {!bot.on ? "The bot is off, so none of these happen until it's started." : arriving ? "The bot is on, so these happen by themselves." : "The bot is on, so these happen while Rainmaker is open."}
      </p>

      <div className="tl-result">
        <div className="tl-checklist">
          <div>
            <Check pass={arriving}>
              {arriving ? (
                <>
                  Background checks are arriving{s.checks.everyMin ? (s.checks.everyMin === 1 ? ", about every minute" : `, about every ${s.checks.everyMin} minutes`) : ""}. The last one came <When at={s.checks.lastAt} end /> The bot runs with the app closed.
                </>
              ) : s.checks.state === "stopped" ? (
                <>
                  Background checks were arriving and have stopped. The last one came <When at={s.checks.lastAt} end /> Until they&apos;re back, the bot only runs while Rainmaker is open.
                </>
              ) : (
                "No background check has arrived yet, so the bot only runs while Rainmaker is open on a phone or a computer."
              )}
            </Check>
            {!arriving && (
              <p className="tl-measured">
                <Link href="/setup#schedule" className="text-link">
                  Setup has the steps
                </Link>{" "}
                (Keep working while the app is closed). It&apos;s a free scheduler that calls the app every half hour.
              </p>
            )}
          </div>
          {tg.token && tg.chat && (
            <Check pass={!tg.lastError}>
              {tg.lastError ? (
                <>
                  The last alert didn&apos;t reach Telegram (<When at={tg.lastErrorAt} />
                  ): {tg.lastError}
                </>
              ) : tg.lastOkAt ? (
                <>
                  Alerts reach your Telegram. The last one was delivered <When at={tg.lastOkAt} end />
                </>
              ) : (
                "Telegram is connected. Send a test alert to see one arrive."
              )}
            </Check>
          )}
        </div>

        <div id="step-alerts" className="tl-anchor">
          <h3 className="tl-h">
            <BellRing size={14} /> Alerts on Telegram
          </h3>
          <Telegram bot={bot} busy={busy} act={act} alerts={alerts} />
        </div>

        <h3 className="tl-h">What the bot has done</h3>
        {bot.log.length ? (
          <ul className="tl-log">
            {bot.log.map((x) => (
              <li key={x.id}>
                <span className="small muted">
                  <When at={x.at} />
                </span>
                {x.lines && x.lines.length > 0 ? (
                  <details>
                    <summary>
                      {x.kind === "alert" && <TriangleAlert size={13} />} {x.text}
                    </summary>
                    <Lines lines={x.lines} />
                  </details>
                ) : (
                  <span>
                    {x.kind === "alert" && <TriangleAlert size={13} />} {x.text}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="small muted">Nothing yet. Every run, alert, pause and change is written here once the bot has started.</p>
        )}
      </div>
      <div className="tl-foot">
        <Fingerprint size={13} /> Fingerprint <span className="mono">{s.fp}</span>
        <span>· the times above, whether checks arrive, and whether alerts have somewhere to go</span>
      </div>
    </section>
  );
}

function Telegram({ bot, busy, act, alerts }: Ctx & { alerts: SetupItem }) {
  const tg = bot.telegram;
  if (!tg.token) {
    return (
      <>
        <p className="small muted">{alerts.why}</p>
        <ItemSteps item={alerts} />
      </>
    );
  }
  if (!tg.chat) {
    return (
      <>
        <ItemSteps item={alerts} fold />
        <p className="small muted">Your bot&apos;s token is saved. Now tell Rainmaker which chat is yours: get a code, send it to your bot in Telegram as a message, then tap Connect.</p>
        {tg.code && (
          <div className="tl-code" aria-live="polite">
            <span>Send this to your bot</span>
            <b>{tg.code}</b>
            <span>It works for 30 minutes.</span>
          </div>
        )}
        <div className="row wrap" style={{ gap: 8 }}>
          <ActBtn id="telegram-code" busy={busy} className={`btn ${tg.code ? "" : "primary"}`} onClick={() => void act("telegram-code")}>
            {tg.code ? "Get a new code" : "Get a code"}
          </ActBtn>
          {tg.code && (
            <ActBtn id="telegram-connect" busy={busy} className="btn primary" onClick={() => void act("telegram-connect", { done: "Connected. A first message is on its way to your Telegram." })} icon={<Send size={14} />}>
              Connect
            </ActBtn>
          )}
        </div>
      </>
    );
  }
  return (
    <>
      <p className="small muted">
        Connected{tg.name ? ` to ${tg.name}` : ""}. The bot sends what its evening run ordered, what the morning check found, and anything that stops it, pauses it or was missed.
        {tg.fromSettings ? " The chat was typed into your hosting's settings, so that's where it's changed." : ""}
      </p>
      <ItemSteps item={alerts} />
      <div className="row wrap" style={{ gap: 8 }}>
        <ActBtn id="telegram-test" busy={busy} onClick={() => void act("telegram-test", { done: "Sent. It should be in your Telegram now." })} icon={<Send size={14} />}>
          Send a test alert
        </ActBtn>
        {!tg.fromSettings && (
          <ActBtn
            id="telegram-forget"
            busy={busy}
            className="btn ghost"
            onClick={() => {
              if (confirm("Disconnect this Telegram chat? Alerts will show on this screen only until you connect one again.")) void act("telegram-forget", { done: "Disconnected." });
            }}
            icon={<Unplug size={14} />}
          >
            Disconnect
          </ActBtn>
        )}
      </div>
    </>
  );
}
