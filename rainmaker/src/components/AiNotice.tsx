"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { JOB_DONE } from "@/components/client";
import type { AiStatus } from "@/lib/brain-words";
import { blockedClause } from "@/lib/claude/blocked";

/**
 * One line across the top while Claude can't work (out of credits, key
 * refused): who is doing the AI work instead, or that nothing is. It links to
 * Settings, where the owner can check Claude again or keep their ElevenLabs
 * agent for good. It looks again on each screen change, after each job and
 * when the app comes back into view, so it shows up right after the job that
 * found the problem and goes once Claude is back.
 */
export function AiNotice({ initial }: { initial: AiStatus }) {
  const path = usePathname();
  const [ai, setAi] = useState(initial);

  useEffect(() => {
    let live = true;
    let asked = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      const mine = ++asked;
      fetch("/api/brain")
        .then((r) => (r.ok ? (r.json() as Promise<AiStatus>) : null))
        .then((next) => {
          // Only the newest answer counts.
          if (live && mine === asked && next && typeof next.covering === "boolean") setAi(next);
        })
        .catch(() => undefined);
    };
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(look, 300);
    };
    const back = () => {
      if (document.visibilityState === "visible") soon();
    };
    look();
    window.addEventListener(JOB_DONE, soon);
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      clearTimeout(timer);
      window.removeEventListener(JOB_DONE, soon);
      document.removeEventListener("visibilitychange", back);
    };
  }, [path]);

  if (!ai.down || path === "/settings") return null;
  return (
    <Link href="/settings#ai" className={ai.covering ? "ai-notice" : "storage-warning"} data-ai-notice={ai.covering ? "covering" : "down"}>
      {ai.covering
        ? `${blockedClause(ai.down.why)}, so your ElevenLabs agent is doing the AI work for now. See your options →`
        : `${blockedClause(ai.down.why)}, so AI jobs can't run. See how to fix it →`}
    </Link>
  );
}
