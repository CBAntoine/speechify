"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Globe, LoaderCircle, MapPin, Phone, Star } from "lucide-react";
import { api } from "@/components/client";
import { mapsLink } from "@/lib/prospecting/own-site";
import { deriveSignals } from "@/lib/prospecting/score";
import type { LivePlace } from "@/lib/prospecting/places";
import type { Lead } from "@/lib/types";

/**
 * Google's credit, the way its rules ask for it beside anything it supplied
 * when no Google map is on screen: the words "Google Maps", unchanged and
 * untranslated.
 */
export function GoogleMapsCredit() {
  return (
    <span className="gmaps-credit" translate="no">
      Google Maps
    </span>
  );
}

/** The line Google's terms ask an app to show where its listings appear. */
export function GoogleTerms() {
  return (
    <>
      Google&apos;s{" "}
      <a href="https://maps.google.com/help/terms_maps/" target="_blank" rel="noreferrer">
        terms
      </a>{" "}
      and{" "}
      <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
        privacy policy
      </a>{" "}
      apply to them.
    </>
  );
}

type Live = { status: "idle" | "loading" | "shown" | "gone" | "error"; place?: LivePlace; error?: string };

// What a rating says about a business, worked out on the spot (it isn't saved either).
const REVIEW_FINDINGS = new Set(["few_reviews", "low_rating", "established"]);

/**
 * What Google says about a lead that was found on Google, looked up fresh by
 * the ID that was kept. Nothing here is saved: Google's terms let an app keep
 * the ID and nothing else. A lead saved without a name loads it straight
 * away (it's how you see who it is); others load it when asked, since each
 * look-up counts against Google's free monthly allowance.
 */
export function GoogleListing({ lead }: { lead: Lead }) {
  const [live, setLive] = useState<Live>({ status: "idle" });
  const id = lead.id;
  const auto = Boolean(lead.unnamed);

  const load = useCallback(async () => {
    setLive({ status: "loading" });
    try {
      const res = await api<{ place: LivePlace | null }>(`/api/leads/${id}/google`);
      setLive(res.place ? { status: "shown", place: res.place } : { status: "gone" });
    } catch (e) {
      setLive({ status: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }, [id]);

  const google = lead.source === "google_places" && Boolean(lead.sourceId);
  useEffect(() => {
    setLive({ status: "idle" });
    if (auto && google) void load();
  }, [id, auto, google, load]);

  if (!google || !lead.sourceId) return null;
  const place = live.place;
  const findings = place ? deriveSignals({ website: "-", rating: place.rating, reviewCount: place.reviews }).filter((s) => REVIEW_FINDINGS.has(s.id)) : [];
  const link = place?.mapsUrl ?? mapsLink(lead.sourceId, lead.unnamed ? undefined : lead.name);

  return (
    <section className="stack" style={{ gap: 10 }} data-google-listing>
      <div className="row between">
        <div className="section-title" style={{ margin: 0 }}>
          On Google Maps
        </div>
        <GoogleMapsCredit />
      </div>
      {live.status === "shown" && place && (
        <div className="card" style={{ padding: 14 }}>
          <div className="stack" style={{ gap: 8 }}>
            {place.name && <b style={{ fontSize: 15 }}>{place.name}</b>}
            {place.closed && <div style={{ color: "var(--hot)" }} className="small">Google says it&apos;s closed {place.closed}.</div>}
            <div className="meta-line">
              {place.rating !== undefined && (
                <span>
                  <Star size={12} fill="currentColor" style={{ color: "var(--warm)" }} /> {place.rating.toFixed(1)} ({place.reviews ?? 0} reviews)
                </span>
              )}
              {place.phone && (
                <a href={`tel:${place.phone.replace(/[^\d+]/g, "")}`} style={{ color: "var(--brand-ink)" }}>
                  <Phone size={12} /> {place.phone}
                </a>
              )}
              {place.website ? (
                <a href={place.website} target="_blank" rel="noreferrer" style={{ color: "var(--brand-ink)" }}>
                  <Globe size={12} /> {place.website.replace(/^https?:\/\/(www\.)?/, "").replace(/[/?#].*$/, "")}
                </a>
              ) : (
                <span style={{ color: "var(--hot)" }}>
                  <Globe size={12} /> No website on its listing
                </span>
              )}
            </div>
            {place.address && (
              <div className="muted small" style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
                <MapPin size={12} style={{ flexShrink: 0, marginTop: 4 }} />
                <span>{place.address}</span>
              </div>
            )}
            {findings.map((s) => (
              <div key={s.id} className="small">
                <b>{s.label}.</b> <span className="muted">{s.detail}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {live.status === "gone" && <div className="tip neutral">Google no longer lists a business under the ID Rainmaker kept for this one.</div>}
      {live.status === "error" && <div className="tip warn">{live.error}</div>}
      <div className="faint small">
        {live.status === "shown"
          ? "Straight from Google just now, and not saved: Google lets an app keep a business's ID and nothing else about it."
          : lead.unnamed
            ? "Its name and phone come straight from Google each time you open it. Google lets an app keep a business's ID and nothing else about it."
            : "Its rating, reviews and phone as Google has them now. They aren't saved: Google lets an app keep a business's ID and nothing else about it."}
      </div>
      <div className="row wrap">
        {live.status !== "shown" && (
          <button className="btn sm" onClick={() => void load()} disabled={live.status === "loading"}>
            {live.status === "loading" ? <LoaderCircle size={14} className="spin" /> : <Star size={14} />}{" "}
            {live.status === "loading" ? "Asking Google…" : live.status === "error" || live.status === "gone" ? "Try again" : "Show its Google listing"}
          </button>
        )}
        <a className="btn sm" href={link} target="_blank" rel="noreferrer">
          <MapPin size={13} /> Open in Google Maps <ExternalLink size={12} />
        </a>
      </div>
    </section>
  );
}
