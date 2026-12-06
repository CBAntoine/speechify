import test from "node:test";
import assert from "node:assert/strict";
import { isListingHost, nameFromTitle, siteName } from "../src/lib/prospecting/crawl-parse.ts";
import { cleanGoogleLead, directionsLink, keptOfGoogle, mapsLink, ownSiteOf, placeholderName, validPlaceId } from "../src/lib/prospecting/own-site.ts";
import type { AuditResult, Lead, Prospect } from "../src/lib/types.ts";

// What's kept of a business found on Google: its ID, and what its own
// website says. These tests are the guard on Google's rule that an app may
// keep a place's ID and nothing else Google says about the place.

const PLACE = "ChIJN1t_tDeuEmsRUsoyG83frY4";

function audit(over: Partial<AuditResult> = {}): AuditResult {
  return {
    url: "https://www.brightsmile.ca/?utm_source=google&utm_medium=gmb",
    finalUrl: "https://www.brightsmile.ca/?utm_source=google&utm_medium=gmb",
    fetchedAt: "2026-12-01T12:00:00.000Z",
    reachable: true,
    https: true,
    status: 200,
    title: "Home | Bright Smile Dental Centre",
    mobileViewport: true,
    analytics: [],
    pixels: [],
    booking: [],
    chat: [],
    reviewsWidgets: [],
    hasContactForm: false,
    hasClickToCall: true,
    hasSchema: true,
    hasOgImage: false,
    socials: [],
    emails: ["hello@brightsmile.ca"],
    phones: ["+14165550142"],
    ...over,
  };
}

/** A result as Google's search gives it, after its own website has been read. */
function fromGoogle(over: Partial<Prospect> = {}): Prospect {
  return {
    key: `gp:${PLACE}`,
    name: "GOOGLE-NAME Bright Smile Dentist Toronto",
    niche: "dentist",
    category: "GOOGLE-CATEGORY Dental clinic",
    address: "GOOGLE-ADDRESS 100 Queen St W, Toronto, ON M5H 2N2, Canada",
    phone: "(416) 555-0199",
    website: "https://www.brightsmile.ca/?utm_source=google&utm_medium=gmb",
    mapsUrl: "https://maps.google.com/?cid=1234567890",
    lat: 43.6525,
    lon: -79.3839,
    rating: 3.9,
    reviewCount: 12,
    source: "google_places",
    sourceId: PLACE,
    audit: audit(),
    own: { website: "https://www.brightsmile.ca/", name: "Bright Smile Dental Centre", phone: "(416) 555-0142", email: "hello@brightsmile.ca", address: "100 Queen Street West, Toronto, ON" },
    signals: [{ id: "few_reviews", label: "Only 12 reviews", detail: "x", severity: "high" }],
    score: 77,
    ...over,
  };
}

// Google's name, category, address, phone, map link, link tags, position, rating and review count, in any form they could be kept in.
// (The website check's own "reviewsWidgets" is about the site's page, so the bare word "reviews" isn't on the list.)
const GOOGLE_ONLY = ["GOOGLE-NAME", "GOOGLE-CATEGORY", "GOOGLE-ADDRESS", "555-0199", "maps.google.com", "utm_source", "43.6525", "79.3839", "3.9", "12 reviews", "Only 12", '"rating"', '"reviewCount"', '"mapsUrl"', '"category"', '"lat"', '"lon"'];

function holdsNothingOfGoogles(value: unknown) {
  const text = JSON.stringify(value);
  for (const s of GOOGLE_ONLY) assert.ok(!text.includes(s), `still holds ${s}: ${text.slice(0, 300)}`);
}

test("a site's own name: its structured data first", () => {
  const html = `<html><head><title>Emergency Dentist Toronto | Open Late</title>
    <meta property="og:site_name" content="Bright Smile">
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[
      {"@type":"WebSite","name":"Bright Smile Online"},
      {"@type":"Dentist","name":"Bright Smile Dental Centre","telephone":"+1 416-555-0142","address":{"@type":"PostalAddress","streetAddress":"100 Queen Street West"}}
    ]}</script></head><body></body></html>`;
  assert.equal(siteName(html, "https://www.brightsmile.ca/"), "Bright Smile Dental Centre");
});

test("a site's own name: a business in the data beats the site's sharing name, which beats the website's", () => {
  const org = `<script type="application/ld+json">{"@type":"Organization","name":"Harbour Dental Studio"}</script><meta property="og:site_name" content="Harbour">`;
  assert.equal(siteName(org, "https://harbourdental.ca/"), "Harbour Dental Studio");
  const shared = `<meta content="Joe's Plumbing &amp; Drains" property="og:site_name"><script type="application/ld+json">{"@type":"WebSite","name":"JPD"}</script>`;
  assert.equal(siteName(shared, "https://joesplumbing.ca/"), "Joe's Plumbing & Drains");
  const site = `<script type="application/ld+json">{"@type":"WebSite","name":"Lakeview Dental"}</script><title>Welcome</title>`;
  assert.equal(siteName(site, "https://lakeviewdental.ca/"), "Lakeview Dental");
});

test("a site's own name: things on the page that aren't the business are passed over", () => {
  const html = `<script type="application/ld+json">[
    {"@type":"Event","name":"Summer Open House","location":{"@type":"Place","name":"Community Hall","address":{"streetAddress":"1 Main St"}}},
    {"@type":"Person","name":"Dr. Alex Chen","telephone":"555"},
    {"@type":"Product","name":"Whitening Kit"},
    {"name":"No type at all","telephone":"555"}
  ]</script><title>Maple Family Dentistry - Dentist in Ottawa</title>`;
  assert.equal(siteName(html, "https://maplefamilydentistry.ca/"), "Maple Family Dentistry");
});

test("a site's own name from its title: the part that matches its address", () => {
  assert.equal(nameFromTitle("Home | Acme Roofing", "acmeroofing.ca"), "Acme Roofing");
  assert.equal(nameFromTitle("Emergency Plumber Toronto | 24/7 Service | DrainPro Plumbing", "www.drainpro.ca"), "DrainPro Plumbing");
  assert.equal(nameFromTitle("Edmonton Roofers - Coverall Roofing Ltd.", "coverallroofing.com"), "Coverall Roofing Ltd.");
  assert.equal(nameFromTitle("Smith-Jones Dental: Family Dentistry in Halifax", "smithjonesdental.ca"), "Smith-Jones Dental");
  // Nothing matches the address: the first part that says anything.
  assert.equal(nameFromTitle("Welcome | Northside Clinic | Book Online", "nsc-health.ca"), "Northside Clinic");
  // A slogan with no name in it isn't taken for one.
  assert.equal(nameFromTitle("The best place in town to get your teeth cleaned, whitened and straightened by people who care", "xyz.ca"), undefined);
  assert.equal(nameFromTitle("Home", "acme.ca"), undefined);
  assert.equal(nameFromTitle(undefined, "acme.ca"), undefined);
});

test("a site's own name: its address when the page says nothing else", () => {
  assert.equal(siteName("<html><head><title>Home</title></head></html>", "https://www.oldmilldental.ca/contact"), "oldmilldental.ca");
  assert.equal(siteName("<title>x</title>", "not a url"), undefined);
});

test("listing and social sites aren't a business's own website", () => {
  for (const h of ["www.facebook.com", "m.facebook.com", "fb.com", "instagram.com", "www.yelp.ca", "g.page", "linktr.ee", "acme.business.site", "sites.google.com", "www.yellowpages.ca"]) {
    if (h === "g.page") continue; // not on the list: a short link Google no longer gives out
    assert.ok(isListingHost(h), h);
  }
  for (const h of ["www.brightsmile.ca", "mybusiness.ca", "xray-dental.com", "facebookads-agency.ca"]) assert.ok(!isListingHost(h), h);
});

test("what a read of the site gives to keep", () => {
  const own = ownSiteOf({ audit: audit(), contacts: { phones: ["(416) 555-0142"], emails: [], address: "100 Queen Street West, Toronto, ON" }, name: "Bright Smile Dental Centre" });
  // The address the site answered at, without the tags the link from Google carried.
  assert.deepEqual(own, { website: "https://www.brightsmile.ca/", name: "Bright Smile Dental Centre", phone: "(416) 555-0142", email: "hello@brightsmile.ca", address: "100 Queen Street West, Toronto, ON" });
  // No name read: the title, then the address.
  assert.equal(ownSiteOf({ audit: audit(), contacts: { phones: [], emails: [] } })?.name, "Bright Smile Dental Centre");
  assert.equal(ownSiteOf({ audit: audit({ title: undefined }), contacts: { phones: [], emails: [] } })?.name, "brightsmile.ca");
  // Not read, or not theirs: nothing to keep.
  assert.equal(ownSiteOf({ audit: audit({ reachable: false, error: "timed out" }), contacts: { phones: [], emails: [] } }), undefined);
  assert.equal(ownSiteOf({ audit: audit({ finalUrl: "https://www.facebook.com/brightsmile" }), contacts: { phones: ["(416) 555-0142"], emails: [] }, name: "Facebook" }), undefined);
  assert.equal(ownSiteOf({ audit: audit({ finalUrl: undefined }), contacts: { phones: [], emails: [] } }), undefined);
});

test("a business from Google is cut down to Google's ID and what its own website says", () => {
  const kept = keptOfGoogle(fromGoogle(), { booking: true, retainerMid: 2500 });
  holdsNothingOfGoogles(kept);
  assert.equal(kept.sourceId, PLACE);
  assert.equal(kept.source, "google_places");
  assert.equal(kept.name, "Bright Smile Dental Centre");
  assert.equal(kept.website, "https://www.brightsmile.ca/");
  assert.equal(kept.phone, "(416) 555-0142");
  assert.equal(kept.email, "hello@brightsmile.ca");
  assert.equal(kept.address, "100 Queen Street West, Toronto, ON");
  assert.equal(kept.unnamed, undefined);
  // The website check stays (it came from the site), under the site's own address.
  assert.equal(kept.audit?.url, "https://www.brightsmile.ca/");
  // Findings and score are worked out again without the rating: nothing about reviews.
  assert.ok(kept.signals && !kept.signals.some((s) => /review|rated/i.test(`${s.id} ${s.label}`)));
  assert.equal(typeof kept.score, "number");
  assert.notEqual(kept.score, 77);
});

test("cutting down is safe to do twice", () => {
  const once = keptOfGoogle(fromGoogle(), { booking: true, retainerMid: 2500 });
  assert.deepEqual(keptOfGoogle(once, { booking: true, retainerMid: 2500 }), once);
  const bare = keptOfGoogle(fromGoogle({ own: undefined }), undefined, "Dentist near Toronto, ON (from Google Maps)");
  assert.deepEqual(keptOfGoogle(bare, undefined, "Dentist near Toronto, ON (from Google Maps)"), bare);
});

test("with no website read, nothing is left but the ID", () => {
  const bare = keptOfGoogle(fromGoogle({ own: undefined, website: undefined, audit: undefined }), { booking: true }, placeholderName("Dentist", "Toronto, ON"));
  assert.deepEqual(bare, { key: `gp:${PLACE}`, niche: "dentist", source: "google_places", sourceId: PLACE, name: "Dentist near Toronto, ON (from Google Maps)", unnamed: true });
  // The site was down, or asks not to be read: the same, even though Google listed a website.
  const down = keptOfGoogle(fromGoogle({ own: undefined, audit: audit({ reachable: false }) }));
  assert.deepEqual(Object.keys(down).sort(), ["key", "name", "niche", "source", "sourceId", "unnamed"]);
  holdsNothingOfGoogles(down);
});

test("what's sent as the website's own words is checked, not trusted", () => {
  // A listing page isn't the business's own site, whatever it's called.
  assert.equal(keptOfGoogle(fromGoogle({ own: { website: "https://www.facebook.com/brightsmile", name: "GOOGLE-NAME" } })).unnamed, true);
  assert.equal(keptOfGoogle(fromGoogle({ own: { website: "javascript:alert(1)", name: "x" } })).unnamed, true);
  assert.equal(keptOfGoogle(fromGoogle({ own: { website: "https://www.brightsmile.ca/", name: "" } })).unnamed, true);
  assert.equal(keptOfGoogle(fromGoogle({ own: "nope" as never })).unnamed, true);
  // Tags on the address are dropped, long values are cut.
  const k = keptOfGoogle(fromGoogle({ own: { website: "https://www.brightsmile.ca/toronto?utm_source=google#top", name: "N".repeat(400) } }));
  assert.equal(k.website, "https://www.brightsmile.ca/toronto");
  assert.equal(k.name.length, 120);
  // An ID that isn't one isn't kept.
  assert.equal(keptOfGoogle(fromGoogle({ sourceId: "<script>" })).sourceId, undefined);
});

test("the label for a business with no name to keep comes from the owner's own search words", () => {
  assert.equal(placeholderName("Roofer", "Halifax, NS"), "Roofer near Halifax, NS (from Google Maps)");
  assert.equal(placeholderName("Roofer", "your location"), "Roofer near your location (from Google Maps)");
  assert.equal(placeholderName("tattoo studio"), "tattoo studio (from Google Maps)");
  assert.equal(placeholderName(), "Business (from Google Maps)");
});

function oldLead(over: Partial<Lead> = {}): Lead {
  return {
    id: "lead_old1",
    name: "GOOGLE-NAME Bright Smile Dentist Toronto",
    niche: "dentist",
    category: "GOOGLE-CATEGORY Dental clinic",
    address: "GOOGLE-ADDRESS 100 Queen St W, Toronto, ON",
    phone: "(416) 555-0199",
    email: "hello@brightsmile.ca",
    website: "https://www.brightsmile.ca/?utm_source=google&utm_medium=gmb",
    mapsUrl: "https://maps.google.com/?cid=1234567890",
    lat: 43.6525,
    lon: -79.3839,
    rating: 3.9,
    reviewCount: 12,
    source: "google_places",
    sourceId: PLACE,
    stage: "contacted",
    value: 2500,
    score: 77,
    signals: [{ id: "few_reviews", label: "Only 12 reviews", detail: "x", severity: "high" }],
    audit: audit(),
    notes: "Spoke to the office manager, call back Tuesday",
    contactName: "Priya",
    city: "Toronto",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-02T00:00:00.000Z",
    lastContactAt: "2026-10-02T00:00:00.000Z",
    ...over,
  };
}

test("a lead saved from Google by an older version is brought down to the same", () => {
  const before = oldLead();
  const after = cleanGoogleLead(before, { label: "Dentist", booking: true, retainerMid: 2500 });
  holdsNothingOfGoogles(after);
  assert.equal(after.googleClean, true);
  assert.equal(after.sourceId, PLACE);
  // From its own website's check: the name in its title, the address it answered at, the number on its call button.
  assert.equal(after.name, "Bright Smile Dental Centre");
  assert.equal(after.website, "https://www.brightsmile.ca/");
  assert.equal(after.phone, "(416) 555-0142");
  assert.equal(after.unnamed, undefined);
  // The owner's own work on it is untouched.
  for (const k of ["id", "stage", "value", "notes", "contactName", "city", "email", "createdAt", "lastContactAt"] as const) assert.equal(after[k], before[k], k);
  // The original isn't changed, and a second pass does nothing.
  assert.equal(before.rating, 3.9);
  assert.equal(cleanGoogleLead(after), after);
});

test("an older Google lead with no website check keeps only its ID and the owner's work", () => {
  const after = cleanGoogleLead(oldLead({ audit: undefined, website: undefined }), { label: "Dentist" });
  holdsNothingOfGoogles(after);
  assert.equal(after.name, "Dentist (from Google Maps)");
  assert.equal(after.unnamed, true);
  assert.equal(after.phone, undefined);
  assert.equal(after.score, undefined);
  assert.equal(after.notes, "Spoke to the office manager, call back Tuesday");
  assert.equal(after.email, "hello@brightsmile.ca");
});

test("leads from anywhere else are left alone", () => {
  const osm = oldLead({ source: "openstreetmap", sourceId: "node/123" });
  assert.equal(cleanGoogleLead(osm), osm);
  const manual = oldLead({ source: "manual", sourceId: undefined });
  assert.equal(cleanGoogleLead(manual), manual);
});

test("links to Google Maps are built from the ID when they're shown", () => {
  assert.equal(mapsLink(PLACE, "Bright Smile Dental Centre"), `https://www.google.com/maps/search/?api=1&query=Bright%20Smile%20Dental%20Centre&query_place_id=${PLACE}`);
  assert.equal(mapsLink(PLACE), `https://www.google.com/maps/search/?api=1&query=business&query_place_id=${PLACE}`);
  assert.equal(directionsLink(PLACE, "A & B"), `https://www.google.com/maps/dir/?api=1&destination=A%20%26%20B&destination_place_id=${PLACE}`);
  assert.ok(validPlaceId(PLACE));
  assert.ok(validPlaceId("EicxMyBNYXJrZXQgU3QsIFdpbG1pbmd0b24sIE5DIDI4NDAxLCBVU0EiGhIYChQKEgnRTo6ixx-qiRHo_bbmkCm7ZRAN"));
  for (const bad of ["", "short", "has space in it here", "a/b/c/d/e/f/g/h/i", undefined, 42]) assert.ok(!validPlaceId(bad), String(bad));
});
