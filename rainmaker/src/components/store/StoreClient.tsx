"use client";

import { useEffect, type ReactNode } from "react";
import { useToast } from "@/components/client";
import type { StoreView } from "@/lib/store-view";
import { Assistant } from "./Assistant";
import { StoreCtx } from "./bus";
import { Checkout } from "./Checkout";

// The store's client root: shares the store data with buttons, the checkout
// sheet and the sales assistant. The assistant lives here, in the layout, so
// a conversation keeps going while the visitor moves between store pages.

export function StoreClient({ view, children }: { view: StoreView; children: ReactNode }) {
  const toast = useToast();
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const lead = q.get("lead");
    if (lead && /^lead_[a-z0-9]+$/.test(lead)) {
      try {
        sessionStorage.setItem("rm_lead", lead);
      } catch {
        /* private mode: the checkout still works, without the lead link */
      }
    }
    if (q.get("canceled")) toast("Checkout cancelled. Nothing was charged.");
  }, [toast]);

  // Anonymous visit count for the owner's dashboard: a random id that lives
  // only in this tab, checked in once a minute while the page is on screen.
  // No cookies; skipped when the browser asks not to be tracked.
  useEffect(() => {
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    if (nav.globalPrivacyControl || nav.doNotTrack === "1") return;
    let id = "";
    try {
      id = sessionStorage.getItem("rm_visit") ?? "";
    } catch {
      /* private mode: count this page view on its own */
    }
    if (!/^[a-z0-9]{12,32}$/.test(id)) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");
      try {
        sessionStorage.setItem("rm_visit", id);
      } catch {
        /* fine */
      }
    }
    const ping = () => {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/store/visit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }), keepalive: true }).catch(() => undefined);
    };
    ping();
    const timer = setInterval(ping, 60_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <StoreCtx.Provider value={view}>
      {children}
      <Checkout />
      {view.assistant && <Assistant variant="dock" />}
    </StoreCtx.Provider>
  );
}
