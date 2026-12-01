"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RefreshCw, X } from "lucide-react";
import { BUILD, onReturn } from "@/lib/build";

// What happens each time the app comes back to the screen. An installed phone
// app is reopened far more often than it is restarted, so this is where it
// catches up.
//
//  - Normally it pulls fresh data from the server and keeps the page as it is.
//  - If a newer version has been deployed since this page loaded, it needs the
//    new code too: new menu entries, and parts that load on demand, whose old
//    files are gone. So the page reloads.
//  - Unless the page is in use: something typed, a job running, a panel open.
//    Then the reload is offered instead of taken, so nothing half-done is
//    lost. (Asking for fresh data isn't an option here: Next.js does a full
//    page load by itself when it sees that the builds differ.)

/** Things on screen that mean "don't reload under me": spinners, export progress, open dialogs and drawers, the Copilot panel. */
const IN_USE = '.spin, [role="progressbar"], [aria-modal="true"], .copilot-panel';

function inUse(typed: boolean): boolean {
  if (typed || document.querySelector(IN_USE)) return true;
  return [...document.querySelectorAll<HTMLMediaElement>("audio, video")].some((m) => !m.paused && !m.ended);
}

/** The build the server is running now; undefined when it can't be reached in time. */
async function liveBuild(): Promise<unknown> {
  try {
    const res = await fetch("/api/version", { cache: "no-store", signal: AbortSignal.timeout(4000) });
    return res.ok ? ((await res.json()) as { build?: unknown }).build : undefined;
  } catch {
    return undefined;
  }
}

/** The live build this tab has already reloaded for: a reload is tried once per build (see onReturn). */
const TRIED = "rm_reloaded_for";

function triedFor(): string | null {
  try {
    return sessionStorage.getItem(TRIED);
  } catch {
    return null;
  }
}

function reloadFor(live: string) {
  try {
    sessionStorage.setItem(TRIED, live);
  } catch {
    // No session storage (private mode on some browsers): the reload still happens.
  }
  window.location.reload();
}

export function AppSync() {
  const router = useRouter();
  const path = usePathname();
  /** The newer build on offer, while the "New version ready" pill is showing. */
  const [offer, setOffer] = useState<string | null>(null);
  const typed = useRef(false);

  // Typing marks a screen as in use until the owner moves to another one.
  useEffect(() => {
    typed.current = false;
  }, [path]);
  useEffect(() => {
    const onInput = () => {
      typed.current = true;
    };
    document.addEventListener("input", onInput, true);
    return () => document.removeEventListener("input", onInput, true);
  }, []);

  useEffect(() => {
    let asking = false;
    async function onVisible() {
      if (document.visibilityState !== "visible" || asking) return;
      asking = true;
      try {
        const live = BUILD ? await liveBuild() : undefined;
        const action = onReturn(BUILD, live, inUse(typed.current), triedFor());
        if (action === "reload") reloadFor(String(live));
        else if (action === "offer") setOffer(String(live));
        else router.refresh();
      } finally {
        asking = false;
      }
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router]);

  if (!offer) return null;
  return (
    <div className="update-note" role="status">
      <span>New version ready</span>
      <button type="button" className="update-go" onClick={() => reloadFor(offer)}>
        <RefreshCw size={14} /> Refresh
      </button>
      <button type="button" className="update-later" onClick={() => setOffer(null)} aria-label="Later">
        <X size={15} />
      </button>
    </div>
  );
}
