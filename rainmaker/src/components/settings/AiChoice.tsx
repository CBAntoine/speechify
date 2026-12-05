"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { api, useToast } from "@/components/client";
import { Switch } from "@/components/ui";
import type { AiStatus, BrainChoice } from "@/lib/brain-words";
import { blockedClause, blockedLink, blockedSentence } from "@/lib/claude/blocked";

/**
 * Settings: Claude or the owner's ElevenLabs agent does the AI work. With
 * Claude picked, the ElevenLabs agent also steps in while Claude can't work
 * (out of credits, key refused), unless the owner turns that off here.
 */
export function AiChoice({ initial }: { initial: AiStatus }) {
  const router = useRouter();
  const toast = useToast();
  const [ai, setAi] = useState(initial);
  const [busy, setBusy] = useState<BrainChoice | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);

  async function pick(use: BrainChoice) {
    if (use === ai.use || busy) return;
    setBusy(use);
    try {
      setAi(await api<AiStatus>("/api/brain", { method: "PUT", json: { use } }));
      toast(use === "elevenlabs" ? "Your ElevenLabs agent does the AI work now" : "Claude does the AI work now");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(null);
    }
  }

  /** Asks Claude for one word, so the owner knows at once whether it's back. */
  async function check() {
    if (checking) return;
    setChecking(true);
    try {
      const next = await api<AiStatus>("/api/brain", { method: "POST" });
      setAi(next);
      if (!next.down) toast("Claude is working again, so it does the AI work");
      else toast(`${blockedSentence(next.down.why)}${next.covering ? " Your ElevenLabs agent keeps doing the AI work." : ""}`, "error");
      router.refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setChecking(false);
    }
  }

  async function setBackup(backup: boolean) {
    if (saving) return;
    setSaving(true);
    const before = ai;
    setAi({ ...ai, backup });
    try {
      setAi(await api<AiStatus>("/api/brain", { method: "PUT", json: { backup } }));
      toast(backup ? "Your ElevenLabs agent steps in when Claude can't work" : "Your ElevenLabs agent won't step in for Claude");
      router.refresh();
    } catch (err) {
      setAi(before);
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setSaving(false);
    }
  }

  const missing = ai.brain === "none";
  const fix = ai.down ? blockedLink(ai.down.why) : null;
  return (
    <section className="card" id="ai">
      <div className="card-head">
        <h2>Who does the AI work</h2>
      </div>
      <div className="card-body stack" style={{ gap: 10 }}>
        <div className="muted small">Writing video scripts, emails and ads, and running your Agents and the daily Autopilot.</div>
        <div className="seg" role="group" aria-label="Who does the AI work">
          {(["claude", "elevenlabs"] as const).map((use) => (
            <button key={use} type="button" aria-pressed={ai.use === use} onClick={() => void pick(use)} disabled={busy !== null}>
              {busy === use && <LoaderCircle size={13} className="spin" style={{ marginRight: 5, verticalAlign: -2 }} />}
              {use === "claude" ? "Claude" : "Your ElevenLabs agent"}
            </button>
          ))}
        </div>
        {busy === "elevenlabs" ? (
          <div className="muted small">Setting up your ElevenLabs agent. The first time takes up to a minute.</div>
        ) : ai.use === "elevenlabs" ? (
          <div className="muted small">
            Your ElevenLabs agent writes and runs your Agents, using your ElevenLabs credits instead of Claude&apos;s. Claude&apos;s web research is off while this is on, so searches use the free
            sources only.
          </div>
        ) : ai.down ? null : (
          <div className="muted small">Claude writes and runs your Agents, using your Claude credits. It can also research businesses on the web.</div>
        )}
        {ai.down && fix && (
          <div className={ai.covering ? "tip" : "tip warn"} role="status" data-claude-down={ai.down.why}>
            <span className="stack" style={{ gap: 8 }}>
              {ai.covering ? (
                <span>
                  <b>{blockedClause(ai.down.why)}, so your ElevenLabs agent is doing the AI work for now.</b> It uses your ElevenLabs credits, and Claude&apos;s web research is off meanwhile. Claude
                  takes the work back by itself once it can. To keep your ElevenLabs agent for good, pick it above.
                </span>
              ) : (
                <span>
                  <b>{blockedClause(ai.down.why)}, so AI jobs can&apos;t run.</b>{" "}
                  {ai.elevenlabs ? "Fix it with the link below, or switch on the take-over underneath so your ElevenLabs agent does them." : "Fix it with the link below, or connect ElevenLabs so your agent can take over."}
                </span>
              )}
              <span className="row wrap" style={{ gap: 8 }}>
                <button type="button" className="btn sm" onClick={() => void check()} disabled={checking}>
                  {checking ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />} {checking ? "Checking…" : "Check Claude again"}
                </button>
                {fix.href.startsWith("/") ? (
                  <Link href={fix.href} className="btn sm ghost">
                    {fix.label}
                  </Link>
                ) : (
                  <a href={fix.href} target="_blank" rel="noreferrer" className="btn sm ghost">
                    {fix.label}
                  </a>
                )}
              </span>
            </span>
          </div>
        )}
        {ai.use === "claude" && (
          <Switch
            checked={ai.backup && ai.elevenlabs}
            onChange={(v) => void setBackup(v)}
            disabled={saving || !ai.elevenlabs}
            label="Let my ElevenLabs agent step in when Claude can't work"
            hint={
              ai.elevenlabs
                ? "If Claude runs out of credits or its key stops working, your ElevenLabs agent does the job instead, using your ElevenLabs credits."
                : "Needs ElevenLabs connected. Then, if Claude runs out of credits, your ElevenLabs agent does the job instead."
            }
          />
        )}
        {missing && (
          <div className="small" style={{ color: "var(--warm)" }}>
            {ai.use === "elevenlabs" ? "ElevenLabs" : "Claude"} isn&apos;t connected, so the app uses its templates for now.{" "}
            <Link href={ai.use === "elevenlabs" ? "/setup#voice" : "/setup#claude"} className="text-link">
              Connect it
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
