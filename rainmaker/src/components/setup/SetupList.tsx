"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowUpRight, Check, ChevronDown, CircleDashed, Info, LoaderCircle, MinusCircle, TriangleAlert } from "lucide-react";
import { api, CopyButton, useToast } from "@/components/client";
import { stepProgress, TICK_WORDS, type SetupItem, type SetupStep } from "@/lib/setup";

// The Setup screen: what's still to do (with plain steps and copy buttons),
// what was skipped, and what's done. Each step shows whether Rainmaker has
// seen it done, with a green tick and a line saying what it saw.

export function SetupList({ items }: { items: SetupItem[] }) {
  const todo = items.filter((i) => !i.done && !i.skipped);
  const skipped = items.filter((i) => !i.done && i.skipped);
  const done = items.filter((i) => i.done);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <TickKey />
      {todo.map((i) => (
        <ItemCard key={i.id} item={i} />
      ))}
      {skipped.map((i) => (
        <ItemCard key={i.id} item={i} />
      ))}
      {done.length > 0 && (
        <section className="card">
          <div className="card-head">
            <h2>Done</h2>
            <span className="faint small">
              {done.length} of {items.length}
            </span>
          </div>
          <div className="list">
            {done.map((i) => (
              <div key={i.id} id={i.id} className="list-item setup-done">
                <span className="setup-mark ok" aria-hidden>
                  <Check size={14} />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="row between" style={{ gap: 8, alignItems: "flex-start" }}>
                    <b>{i.title}</b>
                    <span className="badge good">{i.status}</span>
                  </span>
                  <div className="faint small">{i.why}</div>
                  <ItemSteps item={i} />
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function ItemCard({ item: i }: { item: SetupItem }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function skip(on: boolean) {
    setBusy(true);
    try {
      await api("/api/setup", { method: "POST", json: { id: i.id, skip: on } });
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id={i.id} className={`card setup-item ${i.skipped ? "skipped" : ""}`}>
      <div className="setup-head">
        <span className={`setup-mark ${i.skipped ? "skip" : "todo"}`} aria-hidden>
          {i.skipped ? <MinusCircle size={15} /> : <CircleDashed size={15} />}
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="row between" style={{ gap: 8, alignItems: "flex-start" }}>
            <b className="setup-title">{i.title}</b>
            <span className={`badge ${i.skipped ? "outline" : "warm"}`}>{i.skipped ? "Skipped" : i.status}</span>
          </span>
          <span className="muted small setup-why">
            {i.why}
            {i.optional ? " Optional." : ""}
          </span>
        </span>
      </div>
      {!i.skipped && <ItemSteps item={i} />}
      {(i.action || i.optional) && (
        <div className="row wrap setup-actions">
          {i.action && !i.skipped && (
            <Link className="btn sm primary" href={i.action.href}>
              {i.action.label}
            </Link>
          )}
          {i.optional &&
            (i.skipped ? (
              <button className="btn sm" onClick={() => void skip(false)} disabled={busy}>
                {busy && <LoaderCircle size={14} className="spin" />} Set it up anyway
              </button>
            ) : (
              <button className="btn sm ghost" onClick={() => void skip(true)} disabled={busy}>
                {busy && <LoaderCircle size={14} className="spin" />} Skip for now
              </button>
            ))}
        </div>
      )}
    </section>
  );
}

/** What a green tick means: once on each screen that shows these steps. */
export function TickKey() {
  return (
    <p className="setup-key">
      <span className="setup-num tick" aria-hidden>
        <Check size={12} strokeWidth={3} />
      </span>
      <span>{TICK_WORDS}</span>
    </p>
  );
}

/**
 * An item's steps. While some are left: how many Rainmaker has seen done, then
 * every step. Once it's done (or `fold`): folded into one line saying so, which
 * opens to show each step with its tick.
 */
export function ItemSteps({ item, fold }: { item: Pick<SetupItem, "done" | "steps">; fold?: boolean }) {
  if (!item.steps.length) return null;
  const { done, total } = stepProgress(item.steps);
  if (!item.done && !fold) {
    return (
      <>
        {done > 0 && total > 1 && <StepProgress done={done} total={total} />}
        <SetupSteps steps={item.steps} />
      </>
    );
  }
  const all = done === total;
  return (
    <details className={`setup-fold ${all ? "all" : ""}`}>
      <summary>
        {all ? (
          <span className="setup-num tick" aria-hidden>
            <Check size={12} strokeWidth={3} />
          </span>
        ) : (
          <span className="setup-bar" aria-hidden>
            <span style={{ width: `${Math.round((done / total) * 100)}%` }} />
          </span>
        )}
        {all ? (total === 1 ? "Done, and seen by Rainmaker" : `All ${total} steps done, as Rainmaker saw them`) : `${done} of ${total} steps done`}
        <ChevronDown size={15} className="chev" aria-hidden />
      </summary>
      <SetupSteps steps={item.steps} />
    </details>
  );
}

function StepProgress({ done, total }: { done: number; total: number }) {
  return (
    <div className="setup-progress">
      <span className="setup-bar" aria-hidden>
        <span style={{ width: `${Math.round((done / total) * 100)}%` }} />
      </span>
      <span>
        {done} of {total} steps done
      </span>
    </div>
  );
}

/**
 * Steps in order. A step Rainmaker has seen done shows a green tick where its
 * number was, and what it saw underneath; the next one to do stands out.
 * Notes and warnings sit between them without a number.
 */
export function SetupSteps({ steps }: { steps: SetupStep[] }) {
  if (!steps.length) return null;
  const next = steps.findIndex((s) => !s.kind && !s.done);
  let n = 0;
  return (
    <ol className="setup-steps">
      {steps.map((s, k) => {
        const num = s.kind ? 0 : ++n;
        const state = s.kind ?? (s.done ? "done" : k === next ? "next" : "todo");
        return (
          <li key={k} className={`setup-step ${state}`}>
            <span className={`setup-num ${s.done ? "tick" : ""}`} aria-hidden>
              {s.kind === "warning" ? <TriangleAlert size={15} /> : s.kind === "note" ? <Info size={15} /> : s.done ? <Check size={12} strokeWidth={3} /> : num}
            </span>
            <Step step={s} label={s.kind ? "" : s.done ? `Step ${num}, done: ` : `Step ${num}: `} />
          </li>
        );
      })}
    </ol>
  );
}

function Step({ step: s, label }: { step: SetupStep; label: string }) {
  const external = s.link && !s.link.href.startsWith("/");
  return (
    <div className="setup-step-body">
      <span className="setup-step-text">
        {label && <span className="setup-sr">{label}</span>}
        {s.text}
      </span>
      {s.seen && (
        <span className={`setup-seen ${s.done ? "ok" : "warn"}`}>
          {s.done ? "Seen: " : ""}
          {s.seen}
        </span>
      )}
      {!s.done && (s.link || s.copy) && (
        <span className="row wrap" style={{ gap: 6 }}>
          {s.link &&
            (external ? (
              <a className="btn sm" href={s.link.href} target="_blank" rel="noopener">
                {s.link.label} <ArrowUpRight size={14} />
              </a>
            ) : (
              <Link className="btn sm" href={s.link.href}>
                {s.link.label}
              </Link>
            ))}
          {s.copy && <CopyButton text={s.copy.value} label={s.copy.label} />}
        </span>
      )}
    </div>
  );
}
