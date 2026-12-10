"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AdventureArt } from "./art.tsx";
import { ADVENTURES, AGE_RANGES, EMPTY_NOTEBOOK, LIMITS, parseNotebook, type Adventure, type Notebook } from "@/lib/notebook.ts";
import { PLANS, formatPrice, type PlanId } from "@/lib/plans.ts";
import { loadDraft, saveNotebook } from "@/lib/storage.ts";

type PassInfo = {
  payments: boolean;
  voice: boolean;
  testCodes: boolean;
  pass: { plan: PlanId; planName: string; calls: number; callsLeft: number; test: boolean } | null;
};

export function NotebookForm({ initialPlan }: { initialPlan: PlanId }) {
  const router = useRouter();
  const [nb, setNb] = useState<Notebook>(EMPTY_NOTEBOOK);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [guardian, setGuardian] = useState(false);
  const [plan, setPlan] = useState<PlanId>(initialPlan);
  const [info, setInfo] = useState<PassInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "good" | "info"; text: string } | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [code, setCode] = useState("");

  useEffect(() => {
    setNb(loadDraft());
    refreshPass();
  }, []);

  function refreshPass() {
    fetch("/api/pass", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: PassInfo) => setInfo(d))
      .catch(() => setInfo(null));
  }

  const hasCalls = Boolean(info?.pass && info.pass.callsLeft > 0);

  function set<K extends keyof Notebook>(key: K, value: Notebook[K]) {
    setNb((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: "" }));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const parsed = parseNotebook(nb);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      document.getElementById(`f-${Object.keys(parsed.errors)[0]}`)?.focus();
      return;
    }
    if (!guardian) {
      setErrors({ guardian: "Please confirm you're the parent or guardian." });
      return;
    }
    saveNotebook(parsed.notebook);
    if (hasCalls) {
      router.push("/call");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, guardian: true }),
      });
      const data = (await res.json()) as { ok: boolean; url?: string; message?: string; error?: string };
      if (data.ok && data.url) {
        window.location.assign(data.url);
        return;
      }
      setMessage({ tone: "error", text: data.message || "Something went wrong. Please try again." });
      if (data.error === "payments_off" && info?.testCodes) setShowCode(true);
    } catch {
      setMessage({ tone: "error", text: "We couldn't reach the North Pole. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function redeem(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/pass/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json()) as { ok: boolean; message?: string };
      if (data.ok) {
        setShowCode(false);
        setCode("");
        setMessage({ tone: "good", text: "Code accepted: you have a test pass for today." });
        refreshPass();
      } else setMessage({ tone: "error", text: data.message || "That code didn't work." });
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) =>
    errors[k] ? (
      <span className="field-error" id={`e-${k}`} role="alert">
        {errors[k]}
      </span>
    ) : null;

  return (
    <>
      <form onSubmit={onSubmit} noValidate style={{ display: "grid", gap: "1rem" }}>
        <div className="card fields">
          <div className="field">
            <label htmlFor="f-childName">Child&apos;s nickname</label>
            <input
              id="f-childName"
              className="input"
              value={nb.childName}
              maxLength={LIMITS.childName}
              autoComplete="off"
              autoCapitalize="words"
              placeholder="Sam"
              aria-invalid={Boolean(errors.childName)}
              aria-describedby={errors.childName ? "e-childName" : "h-childName"}
              onChange={(e) => set("childName", e.target.value)}
            />
            {err("childName") ?? (
              <span className="hint" id="h-childName">
                First name or nickname only, the way Santa should say it.
              </span>
            )}
          </div>
          <div className="field-row">
            <label htmlFor="f-ageRange" className="label">
              Age range
            </label>
            <select id="f-ageRange" className="select" value={nb.ageRange} onChange={(e) => set("ageRange", e.target.value as Notebook["ageRange"])}>
              {Object.entries(AGE_RANGES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="f-proudMoment">A proud moment</label>
            <input
              id="f-proudMoment"
              className="input"
              value={nb.proudMoment}
              maxLength={LIMITS.proudMoment}
              placeholder="Helping a friend"
              aria-describedby="h-proudMoment"
              onChange={(e) => set("proudMoment", e.target.value)}
            />
            {err("proudMoment") ?? (
              <span className="hint" id="h-proudMoment">
                Something kind or brave from this year. Santa will tell them the elves noticed.
              </span>
            )}
          </div>
        </div>

        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: "0.75rem" }}>
          <legend className="section-title" style={{ width: "100%" }}>
            Choose an adventure
          </legend>
          <div className="adventures">
            {(Object.keys(ADVENTURES) as Adventure[]).map((key) => (
              <label key={key} className="adventure">
                <input type="radio" name="adventure" value={key} checked={nb.adventure === key} onChange={() => set("adventure", key)} />
                <AdventureArt kind={key} />
                <span>{ADVENTURES[key].title}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <details className="card more">
          <summary>More for Santa&apos;s notebook (optional)</summary>
          <div className="fields">
            <div className="field">
              <label htmlFor="f-extraDetails">Little details Santa can mention</label>
              <textarea
                id="f-extraDetails"
                className="textarea"
                value={nb.extraDetails}
                maxLength={LIMITS.extraDetails}
                placeholder="A dog called Biscuit, a baby sister, loves dinosaurs"
                onChange={(e) => set("extraDetails", e.target.value)}
              />
              <span className="hint">Pets, siblings, favourite things. No last names, places or schools, please.</span>
            </div>
            <div className="field">
              <label htmlFor="f-avoidTopics">Please don&apos;t mention</label>
              <input
                id="f-avoidTopics"
                className="input"
                value={nb.avoidTopics}
                maxLength={LIMITS.avoidTopics}
                placeholder="e.g. Grandpa is in hospital"
                onChange={(e) => set("avoidTopics", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="f-giftHint">A gift Santa may hint at</label>
              <input
                id="f-giftHint"
                className="input"
                value={nb.giftHint}
                maxLength={LIMITS.giftHint}
                placeholder="e.g. a red bike"
                onChange={(e) => set("giftHint", e.target.value)}
              />
              <span className="hint">Santa may say the elves are working on something like it. He never promises gifts.</span>
            </div>
            <div className="field">
              <span className="label">Call language</span>
              <div className="segmented">
                <label>
                  <input type="radio" name="language" checked={nb.language === "en"} onChange={() => set("language", "en")} /> English
                </label>
                <label>
                  <input type="radio" name="language" checked={nb.language === "fr"} onChange={() => set("language", "fr")} /> Français
                </label>
              </div>
            </div>
            <div className="field">
              <span className="label">If your child asks &quot;Are you a robot?&quot;</span>
              <div style={{ display: "grid", gap: "0.5rem" }}>
                <label className="choice">
                  <input type="radio" name="aiStyle" checked={nb.aiStyle === "magic"} onChange={() => set("aiStyle", "magic")} />
                  <span>
                    <strong>Keep the magic.</strong> Santa says they&apos;re talking through the elves&apos; magic North Pole telephone, a very clever machine. He
                    never claims to be a human.
                  </span>
                </label>
                <label className="choice">
                  <input type="radio" name="aiStyle" checked={nb.aiStyle === "direct"} onChange={() => set("aiStyle", "direct")} />
                  <span>
                    <strong>Tell them plainly.</strong> Santa explains he&apos;s a pretend Santa voice made with clever computers.
                  </span>
                </label>
              </div>
            </div>
          </div>
        </details>

        {!hasCalls ? (
          <div className="field">
            <span className="label" style={{ textAlign: "center" }}>
              Your call
            </span>
            <div className="plan-pick">
              {(Object.keys(PLANS) as PlanId[]).map((id) => (
                <label key={id}>
                  <input type="radio" name="plan" checked={plan === id} onChange={() => setPlan(id)} />
                  <strong>{PLANS[id].short}</strong>
                  <span className="amt">{formatPrice(PLANS[id].priceCents)}</span>
                  <small>
                    {PLANS[id].calls} call{PLANS[id].calls > 1 ? "s" : ""} · 5 minutes each
                  </small>
                </label>
              ))}
            </div>
          </div>
        ) : (
          <p className="notice good">
            You have {info?.pass?.callsLeft} Santa call{info?.pass?.callsLeft === 1 ? "" : "s"} ready{info?.pass?.test ? " (test pass)" : ""}.
          </p>
        )}

        <div className="card consent">
          <label className="choice">
            <input
              type="checkbox"
              checked={guardian}
              aria-describedby="consent-text"
              onChange={(e) => {
                setGuardian(e.target.checked);
                if (errors.guardian) setErrors((p) => ({ ...p, guardian: "" }));
              }}
            />
            <span>I am the parent or guardian</span>
          </label>
          <p id="consent-text">
            I&apos;m 18 or older and I&apos;ll stay nearby during the call. I understand Santa is an AI voice, and I agree to the{" "}
            <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>: the notebook goes to our voice provider only to run the call, no audio is
            kept, and transcripts are deleted within 7 days.
          </p>
          {err("guardian")}
        </div>

        {message ? <p className={`notice ${message.tone === "info" ? "" : message.tone}`}>{message.text}</p> : null}

        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "One moment…" : "Continue to call"} <span className="arrow">→</span>
        </button>
        {!hasCalls && info?.payments ? (
          <p className="fineprint">Secure checkout with Stripe · {formatPrice(PLANS[plan].priceCents)}</p>
        ) : null}
      </form>

      {info?.testCodes && !hasCalls ? (
        showCode ? (
          <form className="code-form" onSubmit={redeem}>
            <input className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Test code" aria-label="Test code" autoComplete="off" />
            <button className="btn btn-secondary" type="submit" disabled={busy || !code.trim()}>
              Use code
            </button>
          </form>
        ) : (
          <button type="button" className="btn-link" style={{ fontSize: "0.95rem", justifySelf: "center" }} onClick={() => setShowCode(true)}>
            Have a test code?
          </button>
        )
      ) : null}
    </>
  );
}
