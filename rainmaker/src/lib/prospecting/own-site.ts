// What's kept of a business found on Google.
//
// Google's terms let an app keep a place's ID, and nothing else Google says
// about the place: not its name, address, phone, website link, map link,
// position, rating or review count. So a business found on Google is saved
// as that ID plus what its OWN website says about it, read by Rainmaker's
// crawler. Anything of Google's is fetched fresh, by ID, when it's shown, and
// never stored, logged or handed to an agent.
// Pure helpers, unit tested.

import type { AuditResult, Lead, OwnSite, Prospect } from "../types.ts";
import { formatPhone, isListingHost, nameFromTitle, type Contacts } from "./crawl-parse.ts";
import { deriveSignals, scoreProspect } from "./score.ts";

/** A Google place ID, as Google writes them. */
export function validPlaceId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{10,300}$/.test(id);
}

/**
 * The address a site answered at, without what the link to it carried
 * (tracking tags), or nothing when it isn't a business's own site.
 */
function ownAddress(raw: string | undefined): string | undefined {
  try {
    const u = new URL(raw ?? "");
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".") || isListingHost(u.hostname)) return undefined;
    return `${u.origin}${u.pathname}`;
  } catch {
    return undefined;
  }
}

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./, "");

/**
 * What a read of a business's own website gives to keep, or nothing when the
 * site wasn't read or isn't theirs (a Facebook page, a listing site).
 */
export function ownSiteOf(read: { audit: AuditResult; contacts: Pick<Contacts, "phones" | "emails" | "address">; name?: string }): OwnSite | undefined {
  const a = read.audit;
  if (!a.reachable) return undefined;
  const website = ownAddress(a.finalUrl);
  if (!website) return undefined;
  const host = hostOf(website);
  return {
    website,
    name: read.name?.trim() || nameFromTitle(a.title, host) || host,
    phone: read.contacts.phones[0],
    email: read.contacts.emails[0] ?? a.emails[0],
    address: read.contacts.address,
  };
}

function validOwn(own: unknown): OwnSite | undefined {
  if (!own || typeof own !== "object") return undefined;
  const o = own as Partial<OwnSite>;
  const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const website = ownAddress(text(o.website, 500));
  const name = text(o.name, 120);
  if (!website || !name) return undefined;
  return { website, name, phone: text(o.phone, 40), email: text(o.email, 160), address: text(o.address, 240) };
}

/**
 * The name a business is saved under when it has none of its own to keep,
 * made from the owner's own search words ("Roofer near Halifax, NS").
 */
export function placeholderName(what?: string, where?: string): string {
  return `${what?.trim() || "Business"}${where?.trim() ? ` near ${where.trim()}` : ""} (from Google Maps)`;
}

/**
 * A business found on Google, cut down to what may be saved or passed on:
 * Google's ID, and what the business's own website says. Its Google name,
 * address, phone, website link, map link, position, category, rating and
 * review count are dropped, with anything worked out from them (the findings
 * and the score are worked out again from the website alone). With no
 * website read, only the ID is left, under `placeholder`. Applying it twice
 * changes nothing.
 */
export function keptOfGoogle(p: Prospect, niche?: { booking?: boolean; retainerMid?: number }, placeholder = placeholderName()): Prospect {
  const base = {
    key: p.key,
    niche: p.niche,
    source: p.source,
    sourceId: validPlaceId(p.sourceId) ? p.sourceId : undefined,
    ...(p.savedLeadId ? { savedLeadId: p.savedLeadId } : {}),
  };
  const own = validOwn(p.own);
  if (!own) return { ...base, name: placeholder, unnamed: true };
  // The website check came from the site itself; the address it's filed under loses the tags Google's link carried.
  const audit = p.audit?.reachable ? { ...p.audit, url: own.website, finalUrl: own.website } : undefined;
  const input = { website: own.website, phone: own.phone, source: p.source, booking: niche?.booking, retainerMid: niche?.retainerMid, audit };
  const signals = deriveSignals(input);
  return { ...base, name: own.name, website: own.website, phone: own.phone, email: own.email, address: own.address, own, audit, signals, score: scoreProspect(input, signals) };
}

/**
 * A lead saved from Google by an older version, brought down to what a new
 * one keeps. What its website check found stays (that came from the
 * business's own site); the rest of what Google gave goes. The owner's own
 * work on it (stage, notes, email, contact, city, drafts) is untouched.
 */
export function cleanGoogleLead(lead: Lead, niche?: { label?: string; booking?: boolean; retainerMid?: number }): Lead {
  if (lead.source !== "google_places" || lead.googleClean) return lead;
  const audit = lead.audit?.reachable ? lead.audit : undefined;
  const website = ownAddress(audit?.finalUrl);
  const host = website ? hostOf(website) : "";
  const phone = audit?.phones[0] ? formatPhone(audit.phones[0]) : undefined;
  const own: OwnSite | undefined = audit && website ? { website, name: nameFromTitle(audit.title, host) ?? host, phone } : undefined;
  const kept = keptOfGoogle({ key: `gp:${lead.sourceId ?? lead.id}`, name: "", niche: lead.niche, source: lead.source, sourceId: lead.sourceId, own, audit }, niche, placeholderName(niche?.label));
  const out: Lead = {
    ...lead,
    name: kept.name,
    website: kept.website,
    phone: kept.phone,
    address: undefined,
    sourceId: kept.sourceId,
    audit: kept.audit,
    signals: kept.signals,
    score: kept.score,
    googleClean: true,
  };
  if (kept.unnamed) out.unnamed = true;
  for (const k of ["category", "mapsUrl", "lat", "lon", "rating", "reviewCount"] as const) delete out[k];
  return out;
}

/** Said when something is asked for a lead that was saved without a name. */
export const NEEDS_NAME =
  "This lead was saved from Google Maps without a name, so there's nothing to write to yet. Open it in your pipeline, see who it is under On Google Maps, type a name for it and tap Save details.";

/** A business's page on Google Maps, from its ID. Built when it's shown: the link itself isn't saved. */
export function mapsLink(placeId: string, label?: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label?.trim() || "business")}&query_place_id=${encodeURIComponent(placeId)}`;
}

/** Directions to it in Google Maps, from its ID. */
export function directionsLink(placeId: string, label?: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(label?.trim() || "business")}&destination_place_id=${encodeURIComponent(placeId)}`;
}
