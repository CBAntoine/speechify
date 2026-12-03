"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowUpRight, Check, CircleDashed, LoaderCircle, MinusCircle } from "lucide-react";
import { api, CopyButton, useToast } from "@/components/client";
import { randomCode, type SetupItem, type SetupStep } from "@/lib/setup";

// The Setup screen: what's still to do (with plain steps and copy buttons),
// what was skipped, and what's done.

export function SetupList({ items }: { items: SetupItem[] }) {
  const todo = items.filter((i) => !i.done && !i.skipped);
  const skipped = items.filter((i) => !i.done && i.skipped);
  const done = items.filter((i) => i.done);
  return (
    <div className="stack" style={{ gap: 14 }}>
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
                  <b>{i.title}</b>
                  <div className="faint small">{i.why}</div>
                </span>
                <span className="badge good">{i.status}</span>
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
      {!i.skipped && <SetupSteps steps={i.steps} />}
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

/** Numbered steps with their buttons; also used by Settings → Advanced. */
export function SetupSteps({ steps }: { steps: SetupStep[] }) {
  if (!steps.length) return null;
  return (
    <ol className="setup-steps">
      {steps.map((s, k) => (
        <li key={k}>
          <Step step={s} />
        </li>
      ))}
    </ol>
  );
}

function Step({ step: s }: { step: SetupStep }) {
  const external = s.link && !s.link.href.startsWith("/");
  return (
    <div className="stack" style={{ gap: 8 }}>
      <span>{s.text}</span>
      {s.code && <SecretCode />}
      {(s.link || s.copy) && (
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

/** A random code made in this browser, for the owner to paste into Vercel. The app never needs to see it. */
function SecretCode() {
  const [code, setCode] = useState("");
  useEffect(() => setCode(randomCode(crypto.getRandomValues(new Uint8Array(24)))), []);
  return (
    <span className="copy-field">
      <input className="input mono" readOnly value={code} aria-label="Secret code" onFocus={(e) => e.currentTarget.select()} />
      <CopyButton text={code} label="Copy code" />
    </span>
  );
}
