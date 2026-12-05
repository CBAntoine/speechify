"use client";

import { useEffect } from "react";

/**
 * While the app is open and in view, ask the server about once a minute to
 * send what's due (scheduled emails, follow-ups, newsletters) and read new
 * replies. The server skips a check that comes too soon after the last one,
 * so several open tabs don't add up.
 */
export function MailHeartbeat() {
  useEffect(() => {
    const ping = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/mail/tick", { method: "POST" }).catch(() => undefined);
    };
    const first = setTimeout(ping, 4_000);
    const every = setInterval(ping, 60_000);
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
