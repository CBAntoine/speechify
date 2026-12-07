"use client";

import { useEffect } from "react";

/**
 * While the app is open and in view, ask the Trading lab's paper bot every
 * five minutes whether its evening run or morning check is due. The server
 * decides, on New York time, and does nothing when neither is. With the app
 * closed, the background check does the same job (Setup → Keep working
 * while the app is closed).
 */
export function TradingHeartbeat() {
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/trading", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "tick" }) }).catch(() => undefined);
    };
    const first = setTimeout(ping, 9_000);
    const every = setInterval(ping, 300_000);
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
