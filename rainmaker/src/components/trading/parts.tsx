"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CircleCheck, CircleX, Fingerprint, LoaderCircle, LockKeyhole, Play, RotateCw } from "lucide-react";
import type { Stats } from "@/lib/trading/engine";
import type { Locked, StepState } from "@/lib/trading/lab";
import { dayWords, pct, ratio, signedPct, usd } from "@/lib/trading/words";
import { Tile } from "./charts";

// The pieces every step of the Trading lab is built from: the card with
// its Run button, the pass/fail line of its check, its fingerprint, and the
// four figures a tested strategy is judged on.

/**
 * A saved time, in the owner's own time zone (filled in once the page is on their device).
 * `end` closes the sentence after it, without a second full stop when the time already ends in one ("7:40 a.m.").
 */
export function When({ at, end }: { at?: string; end?: boolean }) {
  const [text, setText] = useState("");
  useEffect(() => {
    setText(at ? new Date(at).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  }, [at]);
  return (
    <>
      {text}
      {end && !text.endsWith(".") ? "." : ""}
    </>
  );
}

export function StatePill({ st }: { st: StepState }) {
  if (st.state === "blocked") return <span className="badge outline">Waiting</span>;
  if (st.state === "ready") return <span className="badge outline">Not run yet</span>;
  if (st.state === "stale") return <span className="badge warm">Out of date</span>;
  return st.pass ? (
    <span className="badge good">
      <CircleCheck size={12} /> Passed its check
    </span>
  ) : (
    <span className="badge hot">
      <CircleX size={12} /> Didn&apos;t pass
    </span>
  );
}

export function StepCard({
  n,
  title,
  guide,
  what,
  st,
  busy,
  locked,
  onRun,
  runWord = "Run this step",
  children,
}: {
  n: string;
  title: string;
  /** Where it is in the guide: "prompt 3". */
  guide: string;
  what: ReactNode;
  st: StepState;
  /** This step is running. */
  busy: boolean;
  /** Something else is running, so nothing can be started. */
  locked: boolean;
  onRun: () => void;
  runWord?: string;
  children?: ReactNode;
}) {
  const ran = st.state === "done" || st.state === "stale";
  return (
    <section className="card tl-step" id={`step-${st.id}`}>
      <div className="tl-step-head">
        <div>
          <div className="tl-step-n">
            Step {n} <span>· guide {guide}</span>
          </div>
          <h2>{title}</h2>
        </div>
        <StatePill st={st} />
      </div>
      <p className="muted tl-step-what">{what}</p>
      <div className="row wrap" style={{ gap: 10 }}>
        <button type="button" className={`btn ${st.state === "done" ? "" : "primary"}`} disabled={!st.canRun || busy || locked} onClick={onRun}>
          {busy ? <LoaderCircle size={15} className="spin" /> : ran ? <RotateCw size={15} /> : <Play size={15} />}
          {busy ? "Working…" : ran ? "Run again" : runWord}
        </button>
        {st.why && (
          <span className="small muted" style={{ flex: 1, minWidth: 180 }}>
            {st.why}
          </span>
        )}
      </div>
      {ran && <div className={`tl-result${st.state === "stale" || busy ? " dim" : ""}`}>{children}</div>}
      {ran && st.fp && (
        <div className="tl-foot">
          <Fingerprint size={13} /> Fingerprint <span className="mono">{st.fp}</span>
          <span>
            · ran <When at={st.at} />
          </span>
        </div>
      )}
    </section>
  );
}

/** One line of a step's check: a tick or a cross, and what was checked. */
export function Check({ pass, children }: { pass: boolean; children: ReactNode }) {
  return (
    <div className={`tl-check ${pass ? "ok" : "bad"}`}>
      {pass ? <CircleCheck size={16} /> : <CircleX size={16} />}
      <span>{children}</span>
    </div>
  );
}

/** The four figures a tested strategy is judged on. */
export function StatTiles({ stats, trades = "Trades" }: { stats: Stats; trades?: string }) {
  const whole = stats.years >= 0.5;
  return (
    <div className="tl-tiles">
      <Tile label={whole ? "Return a year" : "Return so far"} value={signedPct(stats.perYear)} sub={whole ? `${signedPct(stats.ret)} over ${stats.years.toFixed(1)} years` : `over ${Math.round(stats.years * 12)} months`} />
      <Tile label="Worst fall" value={pct(-stats.maxDd)} sub="from a high to the low after it" />
      <Tile label="Return for drawdown" value={ratio(stats.rd)} sub="return a year ÷ worst fall" />
      <Tile label={trades} value={String(stats.trades)} sub={stats.trades ? `${stats.wins} made money` : undefined} />
    </div>
  );
}

/** When a strategy had its one run on the locked test days. */
export function LockedNote({ locked }: { locked: Locked }) {
  return (
    <p className="small muted tl-locked">
      <LockKeyhole size={13} />
      <span>
        {locked.reused ? (
          <>
            The locked days had already been used for this on <When at={locked.at} />: this is that saved result, not a new run.
          </>
        ) : (
          <>
            Its one run on the locked days ({dayWords(locked.from)} to {dayWords(locked.to)}) was on <When at={locked.at} end /> It&apos;s in the ledger now, and running this step again shows this same result.
          </>
        )}
        {locked.changed?.from && (
          <>
            {" "}
            It covered {dayWords(locked.from)} to {dayWords(locked.to)}, the locked days as they were set when it ran. Moving their first day doesn&apos;t give a strategy a second run.
          </>
        )}
        {locked.changed?.money && (
          <>
            {" "}
            It ran with {usd(locked.money.capital)} and a cost of {locked.money.costPct}% on each buy and each sell, your settings at the time. A locked run isn&apos;t repeated when those change.
          </>
        )}
      </span>
    </p>
  );
}

/** A part of a step that most people don't need open. */
export function Fold({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <details className="tl-fold">
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
}
