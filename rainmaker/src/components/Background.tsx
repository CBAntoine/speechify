"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";

// Two small things the whole app shares about working while it's closed:
// whether an outside scheduler is waking it (so screens can say when a
// scheduled email really goes out), and the owner's time zone, which the
// morning jobs go by.

const Ctx = createContext(false);

/** Wraps the app: `on` when checks are arriving while it's closed (Setup → Keep working while the app is closed). */
export function ClosedWork({ on, children }: { on: boolean; children: ReactNode }) {
  return <Ctx.Provider value={on}>{children}</Ctx.Provider>;
}

/** True when emails and the morning jobs go out with the app closed. */
export function useClosedWork(): boolean {
  return useContext(Ctx);
}

/**
 * Tells the server which time zone this device is in when it differs from
 * the one saved, so "8 in the morning" means the owner's morning. It follows
 * the device the app was last opened on.
 */
export function TimeZoneSync({ saved }: { saved?: string }) {
  useEffect(() => {
    let zone: string | undefined;
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      zone = undefined;
    }
    if (!zone || zone === saved) return;
    void fetch("/api/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ timeZone: zone }) }).catch(() => undefined);
  }, [saved]);
  return null;
}
