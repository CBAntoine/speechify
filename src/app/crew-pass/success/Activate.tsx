"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SITE } from "@/lib/site";

export default function Activate({ sessionId }: { sessionId: string }) {
  const [state, setState] = useState<"working" | "ok" | "error">(sessionId ? "working" : "error");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState(sessionId ? "" : "This page needs a checkout session. Did you arrive from Stripe?");

  useEffect(() => {
    if (!sessionId) return;
    let tries = 0;
    const go = async () => {
      const res = await fetch("/api/crew-pass/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId }),
      }).catch(() => null);
      const data = await res?.json().catch(() => null);
      if (res?.ok) {
        setLink(data?.link ?? "");
        return setState("ok");
      }
      // Payment confirmation can lag a few seconds behind the redirect.
      if (++tries < 4 && res?.status === 400 && /confirm/i.test(data?.message ?? "")) {
        window.setTimeout(go, 2500);
        return;
      }
      setMsg(data?.message || "We couldn't activate your pass. Contact support with your receipt.");
      setState("error");
    };
    void go();
  }, [sessionId]);

  return (
    <div style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 20, alignItems: "center" }}>
      {state === "working" && (
        <p className="page__lede" style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <span className="spinner" /> Confirming your payment…
        </p>
      )}
      {state === "ok" && (
        <>
          <p className="page__lede">
            You&apos;re in. Ads are off, and your live chats, longer hunts and map looks are ready. Thanks for keeping {SITE.name}{" "}
            independent.
          </p>
          {link && (
            <div className="device-link">
              <p>
                <strong>Save this link.</strong> It unlocks your pass on your other devices. Keep it to yourself.
              </p>
              <div className="device-link__row">
                <input readOnly value={link} aria-label="Private link for your other devices" onFocus={(e) => e.currentTarget.select()} />
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(link)
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false))
                  }
                >
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}
          <Link className="btn btn--sunset" href="/?guide=1#map">
            Back to the map
          </Link>
        </>
      )}
      {state === "error" && <p className="voice-notice voice-notice--error">{msg}</p>}
    </div>
  );
}
