"use client";

import { useEffect } from "react";

/**
 * While the app is open and in view, nudge the daily video along every
 * minute and a half: the server starts today's when it's due, or carries on
 * with the one being made, and does nothing otherwise. With the app closed,
 * the background check does the same job (Setup → Keep working while the
 * app is closed).
 */
export function DailyHeartbeat() {
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/faceless/daily", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "tick" }) }).catch(() => undefined);
    };
    const first = setTimeout(ping, 6_000);
    const every = setInterval(ping, 90_000);
    const onShow = () => document.visibilityState === "visible" && ping();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearTimeout(first);
      clearInterval(every);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);
  return null;
}
