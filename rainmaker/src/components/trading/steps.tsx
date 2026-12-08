"use client";

import { useState } from "react";
import { LoaderCircle, LockKeyhole } from "lucide-react";
import { api, useToast } from "@/components/client";
import type { Stats } from "@/lib/trading/engine";
import type { Asked, ChecksStep, CoreStep, Curve, FunnelStep, LabView, PortfolioStep, RepickStep, StudyStep } from "@/lib/trading/lab";
import type { Repick } from "@/lib/trading/repick";
import { BREAKOUT, DIP_BUY, ruleParts } from "@/lib/trading/signals";
import { KEEPS_DAYS, KEEPS_MIN, SNAPS_DAYS, SNAPS_MIN } from "@/lib/trading/study";
import { BITCOIN, CASH, type Settings } from "@/lib/trading/types";
import { dayWords, GATE_WORDS, ideaWords, listWords, pct, quarterWords, ratio, signedPct, usd } from "@/lib/trading/words";
import { FunnelBars, Heatmap, LineChart, Spark, Tile, type LineSeries } from "./charts";
import { Check, Fold, LockedNote, StatTiles, When } from "./parts";

// What each research step shows once it has run: its table or chart, the
// lines of its check, and anything worth folding away underneath.

const lines = (c: Curve, main: string, ref: string): LineSeries[] => [{ name: main, values: c.v, tone: "main" }, ...(c.ref ? [{ name: ref, values: c.ref, tone: "ref" as const }] : [])];

/** Two results side by side on the three figures that matter. */
function Compare({ rows }: { rows: { name: string; stats: Stats }[] }) {
  return (
    <div className="table-scroll">
      <table className="table tl-table">
        <thead>
          <tr>
            <th />
            <th className="tl-r">Return a year</th>
            <th className="tl-r">Worst fall</th>
            <th className="tl-r">Return for drawdown</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td className="tl-r">{signedPct(r.stats.perYear)}</td>
              <td className="tl-r">{pct(-r.stats.maxDd)}</td>
              <td className="tl-r">{ratio(r.stats.rd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Step 2a: prices ───────────────────────────────────────────

export function PricesBody({ data }: { data: NonNullable<LabView["data"]> }) {
  const days = Math.max(0, ...data.symbols.map((s) => s.days));
  return (
    <>
      <div className="tl-tiles">
        <Tile label="Tickers with prices" value={String(data.symbols.length)} sub={data.missing.length ? `${data.missing.length} came back empty` : "every one on your list"} />
        <Tile label="Market days" value={days.toLocaleString("en-US")} sub={`from ${dayWords(data.symbols.map((s) => s.first).sort()[0])}`} />
        <Tile label="Newest day" value={dayWords(data.to)} sub={data.ageDays <= 1 ? "up to date" : `${data.ageDays} days ago`} />
        <Tile label="Source" value={data.feed === "tiingo" ? "Tiingo" : data.feed === "sip" ? "Alpaca: every US exchange" : "Alpaca: one exchange (IEX)"} sub="daily prices, adjusted for splits and dividends" />
      </div>
      <Check pass={data.pass}>
        {data.pass
          ? "Every ticker on your list came back with prices up to the newest day."
          : [data.missing.length ? `No prices came back for ${listWords(data.missing)}.` : "", data.stopped?.length ? `The prices for ${listWords(data.stopped.map((x) => x.symbol))} stop early.` : ""].filter(Boolean).join(" ")}
      </Check>
      {data.notes.length > 0 && (
        <ul className="tl-notes">
          {data.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <Fold title="Every ticker's first and last day">
        <div className="table-scroll">
          <table className="table tl-table">
            <thead>
              <tr>
                <th>Ticker</th>
                <th>First day</th>
                <th>Last day</th>
                <th className="tl-r">Days</th>
              </tr>
            </thead>
            <tbody>
              {data.symbols.map((s) => (
                <tr key={s.symbol}>
                  <td>{s.symbol}</td>
                  <td>{dayWords(s.first)}</td>
                  <td>{dayWords(s.last)}</td>
                  <td className="tl-r">{s.days.toLocaleString("en-US")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Fold>
    </>
  );
}

// ── Step 2b: the asset study ──────────────────────────────────

export function StudyBody({ step, settings }: { step: StudyStep; settings: Settings }) {
  const t = step.study.tickers;
  const keeps = t.filter((x) => x.keepsGoing.label).length;
  const snaps = t.filter((x) => x.snapsBack.label).length;
  return (
    <>
      <div className="tl-tiles">
        <Tile label="Keep going" value={String(keeps)} sub={`of ${t.length}: they carry on after a new high`} />
        <Tile label="Snap back" value={String(snaps)} sub={`of ${t.length}: they bounce after a sharp drop`} />
        <Tile label="Training days" value={Math.max(0, ...t.map((x) => x.days)).toLocaleString("en-US")} sub={`${dayWords(step.study.from)} to ${dayWords(step.study.to)}`} />
      </div>

      <h3 className="tl-h">How each fund behaves</h3>
      <div className="table-scroll">
        <table className="table tl-table">
          <thead>
            <tr>
              <th>Fund</th>
              <th>Label</th>
              <th className="tl-r">After a new high: next {KEEPS_DAYS} days</th>
              <th className="tl-r">After a sharp drop: next {SNAPS_DAYS} days</th>
              <th className="tl-r">A year above its average</th>
              <th className="tl-r">A year below it</th>
              <th className="tl-r">Trend gap</th>
              <th className="tl-r">Calm day</th>
              <th className="tl-r">Jumpy day</th>
            </tr>
          </thead>
          <tbody>
            {t.map((x) => (
              <tr key={x.symbol}>
                <td>
                  <b>{x.symbol}</b>
                  {x.symbol === BITCOIN && <div className="faint small">studied, not traded</div>}
                </td>
                <td>
                  <span className="row wrap" style={{ gap: 4 }}>
                    {x.keepsGoing.label && <span className="badge brand">Keeps going</span>}
                    {x.snapsBack.label && <span className="badge teal">Snaps back</span>}
                    {!x.keepsGoing.label && !x.snapsBack.label && <span className="faint">neither</span>}
                  </span>
                </td>
                <td className="tl-r">
                  {signedPct(x.keepsGoing.avg, 2)}
                  <div className="faint small">
                    usual {signedPct(x.keepsGoing.usual, 2)} · {x.keepsGoing.signals} times
                  </div>
                </td>
                <td className="tl-r">
                  {signedPct(x.snapsBack.avg, 2)}
                  <div className="faint small">
                    usual {signedPct(x.snapsBack.usual, 2)} · {x.snapsBack.signals} times
                  </div>
                </td>
                <td className="tl-r">{signedPct(x.trend.up)}</td>
                <td className="tl-r">{signedPct(x.trend.down)}</td>
                <td className="tl-r">
                  <b>{signedPct(x.trend.gap)}</b>
                </td>
                <td className="tl-r">{pct(x.moves.calm, 2)}</td>
                <td className="tl-r">{pct(x.moves.jumpy, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="tl-h">How closely they move together</h3>
      <Heatmap symbols={step.study.corr.symbols} m={step.study.corr.m} />

      <Check pass={step.sealed}>
        {step.sealed ? `Training days only: the study came out identical with every price after ${dayWords(settings.trainTo)} cut off.` : "The study changed when later prices were cut off, so something in it is using days after training."}
      </Check>

      <Fold title="How these are measured">
        <ul className="tl-notes">
          <li>
            <b>Keeps going</b> (the guide&apos;s momentum label): a close above every close of the 50 days before, while above the 200-day average. Bought at the next open and held {KEEPS_DAYS} days. The label needs at least {KEEPS_MIN} such times, a gain on average, and a bigger gain
            than any {KEEPS_DAYS} days usually gave. Times closer together than {KEEPS_DAYS} days count once.
          </li>
          <li>
            <b>Snaps back</b> (mean reversion): a sharp drop while above the 200-day average, measured as a 2-day RSI under 10. Bought at the next open and held {SNAPS_DAYS} days. The label needs at least {SNAPS_MIN} such times, a gain on average, and more than usual.
          </li>
          <li>
            <b>Trend gap</b>: what a year of days that began above the 200-day average returned, less what a year of days that began below it returned. A big gap means stepping aside below the average would have helped.
          </li>
          <li>
            <b>Calm and jumpy days</b>: a day is jumpy when the last 20 days&apos; moves have been bigger than their own middle value over the past year. The figures are the typical size of a day&apos;s move in each.
          </li>
          <li>
            <b>Moving together</b>: how closely two funds&apos; daily moves line up over the training days, from +1 (always together) through 0 (unrelated) to −1 (always opposite).
          </li>
          <li>The course doesn&apos;t publish its exact cut-offs, so these are this app&apos;s own. The later steps use the same ones.</li>
        </ul>
      </Fold>
    </>
  );
}

// ── Step 3: the backtest's honesty checks ─────────────────────

export function ChecksBody({ step }: { step: ChecksStep }) {
  return (
    <div className="tl-checklist">
      {step.synthetic.map((c) => (
        <div key={c.id}>
          <Check pass={c.pass}>
            <b>{c.name}.</b> {c.what}
          </Check>
          <div className="tl-measured">
            Measured: {c.measured}. Expected: {c.expected}.
          </div>
        </div>
      ))}
      {step.guards.map((g) => (
        <div key={`${g.name}${g.symbol}`}>
          <Check pass={g.result.pass}>
            <b>
              No peeking, {g.symbol}. {g.name}.
            </b>{" "}
            Worked out again with every price after a random date cut off: nothing before the cut may change.
          </Check>
          <div className="tl-measured">{g.result.pass ? `Measured: ${g.result.checked} random dates, nothing changed.` : (g.result.detail ?? `Changed at ${g.result.failedAt ?? "the first date tried"}.`)}</div>
        </div>
      ))}
      <div>
        <Check pass={step.replay.pass}>
          <b>The whole backtest, replayed on {step.replay.symbol}.</b> A trend switch, a Dip Buy and a Breakout run together, then again with the future cut off: the account&apos;s value has to match on every day.
        </Check>
        <div className="tl-measured">{step.replay.pass ? `Measured: ${step.replay.cuts} cut-off dates, the same value every day.` : (step.replay.detail ?? "The values didn't match.")}</div>
      </div>
    </div>
  );
}

// ── Step 4: the Core ──────────────────────────────────────────

export function CoreBody({ step }: { step: CoreStep }) {
  const p = step.pick;
  const safe = p.spec.safe === CASH ? "cash" : p.spec.safe;
  return (
    <>
      <p className="tl-rule">
        Hold <b>{p.spec.engine}</b> while it closes above its 200-day average. Hold <b>{safe}</b> while it doesn&apos;t. Decided at each day&apos;s close, traded at the next day&apos;s open.
      </p>
      <div className="grid-2">
        <div>
          <h3 className="tl-h">Growth fund (the guide&apos;s Engine)</h3>
          <div className="table-scroll">
            <table className="table tl-table">
              <thead>
                <tr>
                  <th>Fund</th>
                  <th className="tl-r">Above</th>
                  <th className="tl-r">Below</th>
                  <th className="tl-r">Trend gap</th>
                </tr>
              </thead>
              <tbody>
                {p.engines.map((e) => (
                  <tr key={e.symbol}>
                    <td>
                      <b>{e.symbol}</b> {e.symbol === p.spec.engine && <span className="badge brand">Picked</span>}
                    </td>
                    <td className="tl-r">{signedPct(e.up)}</td>
                    <td className="tl-r">{signedPct(e.down)}</td>
                    <td className="tl-r">{signedPct(e.gap)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted">The one with the biggest trend gap: stepping aside below its average would have helped it most.</p>
        </div>
        <div>
          <h3 className="tl-h">Safe fund</h3>
          <div className="table-scroll">
            <table className="table tl-table">
              <thead>
                <tr>
                  <th>Fund</th>
                  <th className="tl-r">On {p.spec.engine}&apos;s down days, a year</th>
                  <th className="tl-r">Moves with {p.spec.engine}</th>
                </tr>
              </thead>
              <tbody>
                {p.safes.map((x) => (
                  <tr key={x.symbol}>
                    <td>
                      <b>{x.symbol}</b> {x.symbol === p.spec.safe ? <span className="badge brand">Picked</span> : !x.ok && <span className="faint small">{x.downYear === null || x.corr === null ? "not enough prices" : x.corr >= 0.5 ? "moves with it too closely" : "lost money on those days"}</span>}
                    </td>
                    <td className="tl-r">{signedPct(x.downYear)}</td>
                    <td className="tl-r">{ratio(x.corr)}</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <b>Cash</b> {p.spec.safe === CASH && <span className="badge brand">Picked</span>}
                  </td>
                  <td className="tl-r">{signedPct(0)}</td>
                  <td className="tl-r">{ratio(0)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="small muted">The best earner on the growth fund&apos;s down days that moves with it less than 0.5. Cash, when none beat doing nothing.</p>
        </div>
      </div>

      <h3 className="tl-h">On the training days</h3>
      <StatTiles stats={p.train} trades="Switches" />
      <LineChart dates={step.train.d} series={lines(step.train, "The Core", `Just holding ${p.spec.engine}`)} label="The Core's value over the training days" />
      <div className="table-scroll">
        <table className="table tl-table">
          <thead>
            <tr>
              <th>The same idea, changed a little</th>
              <th className="tl-r">Return a year</th>
              <th className="tl-r">Return for drawdown</th>
              <th>Made money</th>
            </tr>
          </thead>
          <tbody>
            {[...p.neighbors, p.doubleCost].map((n) => (
              <tr key={n.name}>
                <td>{n.name === "At double the cost" ? n.name : `Switch on the ${n.name}`}</td>
                <td className="tl-r">{signedPct(n.stats.perYear)}</td>
                <td className="tl-r">{ratio(n.stats.rd)}</td>
                <td>{n.pass ? "Yes" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Check pass={p.train.ret > 0}>Made money after costs on the training days.</Check>
      <Check pass={p.neighbors.every((n) => n.pass)}>Its close relatives made money too, so it isn&apos;t down to one lucky number.</Check>
      <Check pass={p.doubleCost.pass}>Still made money with the cost of trading doubled.</Check>

      <h3 className="tl-h">On the locked test days</h3>
      {step.locked ? (
        <>
          <StatTiles stats={step.locked.stats} trades="Switches" />
          {step.locked.curve && <LineChart dates={step.locked.curve.d} series={lines(step.locked.curve, "The Core", `Just holding ${p.spec.engine}`)} label="The Core's value over the locked test days" />}
          <Check pass={step.locked.pass}>{step.locked.pass ? "Made money on days it had never seen." : "Lost money on days it had never seen."}</Check>
          <LockedNote locked={step.locked} />
        </>
      ) : (
        <p className="small muted">Not run. The Core has to pass all three training checks before it gets its one look at the locked days.</p>
      )}
    </>
  );
}

// ── Step 5: the short-term funnel ─────────────────────────────

export function FunnelBody({ step, settings }: { step: FunnelStep; settings: Settings }) {
  const start = step.counts[0]?.left ?? 0;
  const rows = step.counts.map((c, k) => ({
    label: GATE_WORDS[c.gate].name,
    value: c.left,
    tip: k === 0 ? `${start} ideas to begin with: ${start / 2} funds, each tried with the Dip Buy and the Breakout.` : `${step.counts[k - 1].left - c.left} stopped here, ${c.left} went on.`,
  }));
  const through = step.ideas.filter((i) => !i.failed && i.locked);
  return (
    <>
      <FunnelBars rows={rows} />
      <p className="tl-rule">
        {through.length ? `${through.length} of ${start} ideas got through all six gates.` : `None of the ${start} ideas got through all six gates. That's a real answer: the portfolio will be the Core alone.`}
      </p>
      <Check pass={step.pass}>
        {step.pass
          ? `The funnel adds up, and nothing peeked: each gate let through no more than the one before it, and all ${step.sealed?.checked ?? 0} ideas that were tested gave exactly the same training figures with every price after the training days cut off.`
          : step.sealed && !step.sealed.same
            ? `${step.sealed.first ?? "An idea"} gave different training figures once every price after the training days was cut off, so the funnel is using days it shouldn't.`
            : "The funnel's counts don't add up, so its result can't be trusted."}
      </Check>

      {through.length > 0 && (
        <>
          <h3 className="tl-h">The ones that got through</h3>
          <div className="tl-legend">
            <span>
              <i className="tl-key t-ref" />
              training days
            </span>
            <span>
              <i className="tl-key t-main" />
              locked test days
            </span>
          </div>
          <div className="tl-tiles wide">
            {through.map((i) => {
              const end = i.curve?.v[i.curve.v.length - 1] ?? settings.capital;
              // The locked run started from the money it was run with, which may not be today's setting.
              const began = i.locked?.money?.capital ?? settings.capital;
              return (
                <Tile key={i.key} label={i.name} value={signedPct(i.train?.ret)} sub={`training · locked test ${signedPct(i.locked?.stats.ret)}`}>
                  {i.curve && (
                    <Spark
                      parts={[
                        { values: i.curve.v, tone: "ref" },
                        { values: (i.locked?.curve?.v ?? []).map((v) => (v * end) / began), tone: "main" },
                      ]}
                    />
                  )}
                </Tile>
              );
            })}
          </div>
          <p className="small muted">Each one by itself with the whole account, so they can be compared. In the portfolio an idea gets a fifth of the account.</p>
        </>
      )}

      <Fold title={`All ${step.ideas.length} ideas, and where each one stopped`}>
        <div className="table-scroll">
          <table className="table tl-table">
            <thead>
              <tr>
                <th>Idea</th>
                <th>Result</th>
                <th className="tl-r">Training return</th>
                <th className="tl-r">Trades</th>
                <th className="tl-r">Winners ÷ losers</th>
                <th className="tl-r">Locked test</th>
              </tr>
            </thead>
            <tbody>
              {step.ideas.map((i) => (
                <tr key={i.key}>
                  <td>{i.name}</td>
                  <td>{i.failed ? <span className="muted">{GATE_WORDS[i.failed].failed}</span> : <span className="badge good">Through every gate</span>}</td>
                  <td className="tl-r">{i.train ? signedPct(i.train.ret) : "–"}</td>
                  <td className="tl-r">{i.train ? i.train.trades : "–"}</td>
                  <td className="tl-r">{!i.train || !i.train.trades ? "–" : i.train.profitFactor === null ? "no losers" : ratio(i.train.profitFactor)}</td>
                  <td className="tl-r">{i.locked ? signedPct(i.locked.stats.ret) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Fold>
      <Fold title="The two rules, in the guide's seven parts">
        <div className="grid-2">
          {[
            { name: "Dip Buy", rule: DIP_BUY },
            { name: "Breakout", rule: BREAKOUT },
          ].map((r) => (
            <div key={r.name}>
              <h3 className="tl-h">{r.name}</h3>
              <dl className="tl-parts">
                {ruleParts("One fund", r.rule).map((x) => (
                  <div key={x.part}>
                    <dt>{x.part}</dt>
                    <dd>{x.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </Fold>
    </>
  );
}

// ── Step 6: the portfolio ─────────────────────────────────────

export function PortfolioBody({ step, live }: { step: PortfolioStep; live?: LabView["lineup"] }) {
  const l = step.lineup;
  const a = step.assembly;
  const safe = l.core.safe === CASH ? "cash" : l.core.safe;
  const differs = live && live.fp !== l.fp;
  return (
    <>
      <div className="tl-lineup">
        <div>
          <span className="badge brand">Core</span>
          <span>
            <b>{l.core.engine}</b> above its 200-day average, <b>{safe}</b> below it. The whole account.
          </span>
        </div>
        {l.sleeves.map((s) => (
          <div key={s.key}>
            <span className="badge teal">Idea</span>
            <span>
              <b>{s.name}</b>. {l.slotPct}% of the account{l.volHalf ? `, ${l.slotPct / 2}% on jumpy days` : ""}, bought with borrowed money on top of the Core.
            </span>
          </div>
        ))}
      </div>
      {step.coreOnly && <p className="small muted">No short-term idea made the Core better on the training days, so the portfolio is the Core alone.</p>}
      {step.fellBack && <p className="small muted">With the ideas added, the portfolio lost money on the locked test days. The Core passed its own locked test, so the lineup falls back to the Core alone and the ideas wait on the bench.</p>}
      {differs && <p className="small muted">The paper bot is already trading an earlier lineup. This result doesn&apos;t change it: once the bot is running, the lineup only changes through its own logged rules.</p>}

      <h3 className="tl-h">How it was built, one idea at a time</h3>
      <div className="table-scroll">
        <table className="table tl-table">
          <thead>
            <tr>
              <th>Step</th>
              <th className="tl-r">Return a year</th>
              <th className="tl-r">Worst fall</th>
              <th className="tl-r">Return for drawdown</th>
            </tr>
          </thead>
          <tbody>
            {a.steps.map((st, k) => (
              <tr key={k}>
                <td>{k === 0 ? "The Core alone" : st.added ? `Add ${ideaWords(st.added)}` : "Nothing else made it better"}</td>
                <td className="tl-r">{signedPct(st.stats.perYear)}</td>
                <td className="tl-r">{pct(-st.stats.maxDd)}</td>
                <td className="tl-r">{ratio(st.stats.rd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">
        Out of {step.candidates} {step.candidates === 1 ? "idea" : "ideas"} that got through the funnel. At each step the idea that lifts return for drawdown the most is added, up to three, never two on one fund and never two that move together.
        {a.volTest && ` Half size on jumpy days scored ${ratio(a.volTest.half.rd)} against ${ratio(a.volTest.full.rd)} at full size, so it's ${a.volHalf ? "on" : "off"}.`}
      </p>
      {a.steps.some((st) => st.tried.length > 0) && (
        <Fold title="Everything that was tried at each step">
          {a.steps.map((st, k) =>
            st.tried.length ? (
              <div key={k}>
                <h3 className="tl-h">{st.added ? `When ${ideaWords(st.added)} was added` : "After that"}</h3>
                <ul className="tl-notes">
                  {st.tried.map((x) => (
                    <li key={x.key}>
                      {ideaWords(x.key)}: {x.skipped ?? `would have scored ${ratio(x.rd)}`}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null
          )}
        </Fold>
      )}

      <h3 className="tl-h">On the training days</h3>
      <Compare
        rows={[
          { name: "The portfolio", stats: step.train.stats },
          { name: "The Core alone", stats: step.train.core },
        ]}
      />
      <LineChart dates={step.train.curve.d} series={lines(step.train.curve, "The portfolio", "The Core alone")} label="The portfolio's value over the training days" />

      {step.locked && !step.coreOnly && (
        <>
          <h3 className="tl-h">On the locked test days</h3>
          <StatTiles stats={step.locked.stats} trades="Idea trades" />
          {step.locked.curve && <LineChart dates={step.locked.curve.d} series={lines(step.locked.curve, "The portfolio", "The Core alone")} label="The portfolio's value over the locked test days" />}
          <p className="small muted">
            Read this one with care: it isn&apos;t a first look. Each part has already had its own run on these days (the Core in step 4, each idea at the funnel&apos;s sixth gate) and only parts that passed are here. What this adds is how they did together, with each idea on a fifth of the account.
          </p>
          <LockedNote locked={step.locked} />
        </>
      )}
      <Check pass={step.pass}>
        {step.fellBack
          ? "The Core alone made money on the locked test days; the full portfolio didn't."
          : step.coreOnly
            ? "The Core made money on the locked test days (its own run, above)."
            : step.locked?.pass
              ? "The portfolio made money on the locked test days."
              : "The portfolio lost money on the locked test days."}
      </Check>
      <p className="small muted">
        Worst fall in testing: {pct(-l.worstDrop)} for the whole portfolio, {pct(-l.coreWorstDd)} for the Core by itself. The paper bot&apos;s safety limits are set from these.
      </p>

      {l.bench.length > 0 && (
        <Fold title={`The bench: ${l.bench.length} more ${l.bench.length === 1 ? "idea" : "ideas"} that passed every gate`}>
          <div className="table-scroll">
            <table className="table tl-table">
              <thead>
                <tr>
                  <th>Idea</th>
                  <th className="tl-r">Return for drawdown</th>
                  <th className="tl-r">Worst fall</th>
                  <th className="tl-r">Trades a year</th>
                </tr>
              </thead>
              <tbody>
                {l.bench.map((b) => (
                  <tr key={b.key}>
                    <td>{b.name}</td>
                    <td className="tl-r">{ratio(b.rd)}</td>
                    <td className="tl-r">{pct(-b.worstDd)}</td>
                    <td className="tl-r">{b.tradesPerYear.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
      )}
    </>
  );
}

// ── Step 7: the quarterly repick ──────────────────────────────

export function RepickBody({ step, onView }: { step: RepickStep; onView: (v: LabView) => void }) {
  return (
    <>
      <Compare
        rows={[
          { name: "Repicking every quarter", stats: step.withRepicks },
          { name: "The Core alone", stats: step.coreOnly },
        ]}
      />
      <LineChart dates={step.curve.d} series={lines(step.curve, "Repicking every quarter", "The Core alone")} label={`Quarterly repicks from ${dayWords(step.from)} to ${dayWords(step.to)}`} />
      <p className="small muted">
        {step.better
          ? "Repicking the ideas each quarter scored better than leaving the Core alone over these quarters."
          : "Repicking the ideas each quarter didn't beat leaving the Core alone over these quarters. Worth knowing before any swap is approved."}{" "}
        Ideas that lost their place were sold at the next open; new ones waited for their next signal.
      </p>
      <div className="table-scroll">
        <table className="table tl-table">
          <thead>
            <tr>
              <th>At the end of</th>
              <th>Decided on</th>
              <th>Ideas that got a place for the next quarter</th>
            </tr>
          </thead>
          <tbody>
            {step.quarters.map((q) => (
              <tr key={q.quarter}>
                <td>{quarterWords(q.quarter)}</td>
                <td>{dayWords(q.decided)}</td>
                <td>{q.picks.length ? listWords(q.picks.map(ideaWords)) : <span className="faint">none: the Core alone</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Check pass={step.proof.same}>
        {step.proof.same
          ? `No peeking: the repick of ${dayWords(step.proof.date)} chose exactly the same ideas with every later price cut off.`
          : `The repick of ${dayWords(step.proof.date)} chose differently once later prices were cut off, so it's using days it shouldn't.`}
      </Check>
      {step.skipped > 0 && (
        <p className="small muted">
          {step.skipped} earlier {step.skipped === 1 ? "quarter-end was" : "quarter-ends were"} left out: a repick looks back three years, and the prices don&apos;t go back far enough for {step.skipped === 1 ? "it" : "them"}.
        </p>
      )}
      <p className="small muted">
        This replay covers days the locked test also covers, so it&apos;s kept in the ledger and run once for each new quarter-end and each list of funds{step.reused ? ": this is the result saved on " : ". Run on "}
        <When at={step.ranAt} end />
        {step.moneyChanged && step.money && ` It ran with ${usd(step.money.capital)} and a cost of ${step.money.costPct}% on each buy and each sell, your settings at the time.`}
      </p>
      <RepickTry latest={step.to} onView={onView} />
    </>
  );
}

/** The repick as of any date the owner picks. */
function RepickTry({ latest, onView }: { latest: string; onView: (v: LabView) => void }) {
  const toast = useToast();
  const [date, setDate] = useState(latest);
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<Repick | null>(null);
  const [rec, setRec] = useState<Asked["recorded"]>();
  const go = async () => {
    setBusy(true);
    try {
      const out = await api<Asked & { view: LabView }>("/api/trading", { method: "POST", json: { action: "repick-at", date } });
      setR(out.repick);
      setRec(out.recorded);
      // The ledger at the bottom of the screen may have a new line.
      onView(out.view);
    } catch (err) {
      toast(err instanceof Error ? err.message : "That didn't work.", "error");
    } finally {
      setBusy(false);
    }
  };
  const through = r?.ideas.filter((i) => !i.failed) ?? [];
  return (
    <Fold title="Repick as of any date">
      <p className="small muted">Which ideas would get the three places on a given day, from prices up to that day and nothing after. This is what the quarterly review runs.</p>
      <div className="row wrap" style={{ gap: 8, alignItems: "flex-end" }}>
        <label className="field" style={{ maxWidth: 200 }}>
          <span>As of</span>
          <input className="input" type="date" value={date} max={latest} onChange={(e) => setDate(e.target.value)} />
        </label>
        <button type="button" className="btn" onClick={() => void go()} disabled={busy || !date}>
          {busy && <LoaderCircle size={15} className="spin" />} Repick
        </button>
      </div>
      {r && (
        <>
          <p className="small" style={{ marginTop: 10 }}>
            As of <b>{dayWords(r.date)}</b>: {r.picks.length ? listWords(r.picks.map(ideaWords)) : "no idea earns a place, so the Core alone"}.
          </p>
          <p className="small muted">
            Found on {dayWords(r.pickFrom)} to {dayWords(r.pickTo)}, then checked on {dayWords(r.checkFrom)} to {dayWords(r.checkTo)}.
          </p>
          {rec && (
            <p className="small muted tl-locked">
              <LockKeyhole size={13} />
              <span>
                {rec.reused ? (
                  <>
                    This day was asked for before, on <When at={rec.at} />: this is that saved answer, not a new one.
                  </>
                ) : (
                  "Its recent year falls on the locked test days, so it's in the ledger now. Asking again for this day shows this same answer."
                )}
                {rec.moneyChanged && " It was worked out with your money settings at the time."}
              </span>
            </p>
          )}
          {through.length > 0 && (
            <div className="table-scroll">
              <table className="table tl-table">
                <thead>
                  <tr>
                    <th>Idea</th>
                    <th className="tl-r">Recent year: return for drawdown</th>
                    <th className="tl-r">Recent return</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {[...through]
                    .sort((x, y) => (y.recent?.rd ?? 0) - (x.recent?.rd ?? 0))
                    .map((i) => (
                      <tr key={i.key}>
                        <td>{ideaWords(i.key)}</td>
                        <td className="tl-r">{ratio(i.recent?.rd)}</td>
                        <td className="tl-r">{signedPct(i.recent?.ret)}</td>
                        <td>{i.chosen ? <span className="badge good">Gets a place</span> : <span className="muted">{i.skipped ?? "passed over"}</span>}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Fold>
  );
}

// ── The ledger ────────────────────────────────────────────────

export function LedgerCard({ ledger, asks }: { ledger: LabView["ledger"]; asks: LabView["asks"] }) {
  return (
    <section className="card tl-step">
      <div className="tl-step-head">
        <div>
          <div className="tl-step-n">House rule</div>
          <h2>The locked-test ledger</h2>
        </div>
        <span className="badge outline">
          {ledger.length} {ledger.length === 1 ? "use" : "uses"}
        </span>
      </div>
      <p className="muted tl-step-what">The locked test days are used once for each strategy. Every use is written here the moment it happens, and running a step again shows what&apos;s written here instead of testing a second time.</p>
      {ledger.length === 0 ? (
        <p className="small muted">Nothing has used the locked days yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="table tl-table tl-cards">
            <thead>
              <tr>
                <th>Strategy</th>
                <th>Used on</th>
                <th>Days covered</th>
                <th className="tl-r">Return</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((e) => (
                <tr key={e.key}>
                  <td>{e.name}</td>
                  <td data-label="Used on">
                    <When at={e.at} />
                  </td>
                  <td data-label="Days covered">
                    {dayWords(e.from)} to {dayWords(e.to)}
                  </td>
                  <td className="tl-r" data-label="Return">
                    {signedPct(e.stats.ret)}
                  </td>
                  <td data-label="Result">{e.what === "walk" ? (e.pass ? "No peeking" : "Peeked") : e.pass ? "Made money" : "Lost money"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {asks.length > 0 && (
        <>
          <h3 className="tl-h">Repicks asked for</h3>
          <p className="small muted">
            A repick reads its most recent year by design, and from the first locked day on that year is made of locked days. So each one is written here the first time it&apos;s asked for, and asking again for the same day shows the saved answer.
          </p>
          <div className="table-scroll">
            <table className="table tl-table tl-cards">
              <thead>
                <tr>
                  <th>As of</th>
                  <th>Asked on</th>
                  <th>Recent year it read</th>
                  <th>Ideas that got a place</th>
                </tr>
              </thead>
              <tbody>
                {asks.map((a) => (
                  <tr key={a.key}>
                    <td data-label="As of">{dayWords(a.date)}</td>
                    <td data-label="Asked on">
                      <When at={a.at} />
                    </td>
                    <td data-label="Recent year it read">
                      {dayWords(a.from)} to {dayWords(a.to)}
                    </td>
                    <td data-label="Ideas that got a place">{a.picks.length ? listWords(a.picks.map(ideaWords)) : <span className="faint">none: the Core alone</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
