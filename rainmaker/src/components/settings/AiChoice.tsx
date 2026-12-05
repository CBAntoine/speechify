"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { api, useToast } from "@/components/client";
import type { AiStatus, BrainChoice } from "@/lib/brain-words";

/** Settings: Claude or the owner's ElevenLabs agent does the AI work. */
export function AiChoice({ initial }: { initial: AiStatus }) {
  const router = useRouter();
  const toast = useToast();
  const [ai, setAi] = useState(initial);
  const [busy, setBusy] = useState<BrainChoice | null>(null);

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

  const missing = ai.brain === "none";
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
        ) : (
          <div className="muted small">Claude writes and runs your Agents, using your Claude credits. It can also research businesses on the web.</div>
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
