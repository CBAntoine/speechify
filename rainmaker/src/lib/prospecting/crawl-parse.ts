// Rainmaker's own crawler: pure helpers, unit tested. The crawler only visits
// businesses' own websites (a homepage, sometimes the contact page), says who
// it is in its User-Agent, and follows each site's robots.txt.

import { nameKey } from "./opendata-parse.ts";

/** The token our robots.txt rules are read for (from our User-Agent). */
export const ROBOTS_AGENT = "rainmakeraudit";

/**
 * Does robots.txt let `agent` fetch `path`? Standard reading: the group for
 * our agent if there is one, else "*"; the longest matching rule wins, and
 * Allow wins a tie. `*` and `$` work as in Google's spec.
 */
export function robotsAllows(robotsTxt: string, path: string, agent = ROBOTS_AGENT): boolean {
  type Rule = { allow: boolean; pattern: string };
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const raw of robotsTxt.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      lastWasAgent = false;
      if (value) current.rules.push({ allow: key === "allow", pattern: value });
    } else {
      lastWasAgent = false;
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.toLowerCase().includes(a)));
  const rules = (mine.length ? mine : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  let best: Rule | undefined;
  for (const r of rules) {
    // `*` matches anything; a trailing `$` anchors the end; all else is literal.
    const anchored = r.pattern.endsWith("$");
    const body = (anchored ? r.pattern.slice(0, -1) : r.pattern).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    if (!new RegExp(`^${body}${anchored ? "$" : ""}`).test(path)) continue;
    if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}

/** "(780) 555-0101" for North American numbers; others as written. */
export function formatPhone(raw: string): string | undefined {
  const digits = raw.replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (ten.length === 10 && /^[2-9]\d{2}[2-9]/.test(ten)) return `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`;
  return digits.length >= 7 && digits.length <= 15 ? raw.trim() : undefined;
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&#64;|&commat;/g, "@")
    .replace(/&#46;|&period;/g, ".")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)));

/** Visible text: scripts, styles and tags removed. */
export function pageText(html: string): string {
  return decode(
    html
      .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

const JUNK_EMAIL = /(example\.(com|org)|sentry|wixpress|godaddy|domain\.com|yourdomain|email\.com|\.(png|jpe?g|gif|webp|svg)$)/i;

export interface Contacts {
  phones: string[];
  emails: string[];
  /** The contact page, same site, when the page links to one. */
  contactUrl?: string;
  /** Street address from the page's structured data. */
  address?: string;
}

/** Phone numbers, emails, the contact page link and the address on a page. */
export function extractContacts(html: string, pageUrl: string): Contacts {
  const phones = new Set<string>();
  const emails = new Set<string>();
  let address: string | undefined;

  for (const m of html.matchAll(/href=["']tel:([^"']+)["']/gi)) {
    const p = formatPhone(decodeURIComponent(m[1]));
    if (p) phones.add(p);
  }
  for (const m of html.matchAll(/mailto:([^"'?\s>]+)/gi)) {
    const e = decodeURIComponent(m[1]).toLowerCase();
    if (/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) && !JUNK_EMAIL.test(e)) emails.add(e);
  }

  // Structured data (schema.org LocalBusiness and friends).
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const stack: unknown[] = [data];
    while (stack.length) {
      const node = stack.pop();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) {
        stack.push(...node);
        continue;
      }
      const o = node as Record<string, unknown>;
      if (typeof o.telephone === "string") {
        const p = formatPhone(o.telephone);
        if (p) phones.add(p);
      }
      if (typeof o.email === "string" && /@/.test(o.email) && !JUNK_EMAIL.test(o.email)) emails.add(o.email.replace(/^mailto:/i, "").toLowerCase());
      const a = o.address as Record<string, unknown> | undefined;
      if (!address && a && typeof a === "object" && typeof a.streetAddress === "string") {
        address = [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode].filter((x) => typeof x === "string" && x).join(", ");
      }
      for (const v of Object.values(o)) if (v && typeof v === "object") stack.push(v);
    }
  }

  // Numbers and addresses written in the page text.
  const text = pageText(html);
  for (const m of text.matchAll(/(?:\+?1[\s.-]?)?\(?\b([2-9]\d{2})\)?[\s.-]?([2-9]\d{2})[\s.-]?(\d{4})\b/g)) {
    if (phones.size >= 5) break;
    phones.add(`(${m[1]}) ${m[2]}-${m[3]}`);
  }
  for (const m of text.matchAll(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g)) {
    if (emails.size >= 5) break;
    const e = m[0].toLowerCase();
    if (!JUNK_EMAIL.test(e)) emails.add(e);
  }

  let contactUrl: string | undefined;
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (!/contact/i.test(m[1]) && !/contact/i.test(m[2].replace(/<[^>]+>/g, ""))) continue;
    try {
      const u = new URL(m[1], pageUrl);
      if (u.host === new URL(pageUrl).host && /^https?:$/.test(u.protocol)) {
        contactUrl = u.toString();
        break;
      }
    } catch {
      // not a URL
    }
  }

  return { phones: [...phones].slice(0, 5), emails: [...emails].slice(0, 5), contactUrl, address };
}

// Listing and social sites: a page there is a source, not the business's own website.
const LISTING_HOST =
  /(^|\.)(yelp|yellowpages|homestars|facebook|fb|instagram|linkedin|twitter|x|tiktok|youtube|google|goo|bbb|houzz|angi|angieslist|homeadvisor|thumbtack|411|canpages|n49|cylex|manta|foursquare|tripadvisor|mapquest|bing|nextdoor|trustedpros|ratemds|opencare|realtor|kijiji|craigslist|linktr)\.[a-z.]+$/i;

/** Is this host a listing or social site (Yelp, Facebook, a Google page) and not a business's own? */
export function isListingHost(host: string): boolean {
  return LISTING_HOST.test(host) || /(^|\.)business\.site$/i.test(host);
}

// ── The name a site gives itself ──────────────────────────────

// What a page says when it has no name to give.
const NOT_A_NAME = /^(home|home ?page|welcome|index|untitled|main|start|accueil|contact( us)?|about( us)?|services|my ?site|site|website|blog|coming soon|just another wordpress site|page not found|404\b.*)$/i;

function tidyName(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const t = decode(raw.replace(/<[^>]+>/g, " "))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&[lg]t;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length < 2 || t.length > 80 || NOT_A_NAME.test(t) || /^https?:\/\//i.test(t)) return undefined;
  return t;
}

function metaContent(html: string, attr: "property" | "name", key: string): string | undefined {
  const k = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const value = `(?:"([^"]*)"|'([^']*)')`;
  const m =
    new RegExp(`<meta[^>]+${attr}=["']${k}["'][^>]*?content=${value}`, "i").exec(html) ??
    new RegExp(`<meta[^>]+content=${value}[^>]*?${attr}=["']${k}["']`, "i").exec(html);
  return m ? (m[1] ?? m[2]) : undefined;
}

/**
 * A business's name from its page title: "Home | Acme Roofing" and
 * "Edmonton Roofers - Acme Roofing Ltd." both give the part that matches the
 * site's own address (acmeroofing.ca), else the first part that says anything.
 */
export function nameFromTitle(title: string | undefined, host: string): string | undefined {
  if (!title) return undefined;
  const parts = title
    .split(/\s+[-–—·•»]\s+|\s*\|\s*|\s*:\s+/)
    .map(tidyName)
    .filter((s): s is string => Boolean(s));
  if (!parts.length) return undefined;
  const label = host.replace(/^www\./, "").split(".")[0].toLowerCase().replace(/[^a-z0-9]/g, "");
  const match = (s: string) =>
    nameKey(s)
      .split(" ")
      .filter((w) => w.length >= 3 && label.includes(w))
      .reduce((n, w) => n + w.length, 0);
  let best = parts[0];
  let bestScore = match(best);
  for (const p of parts.slice(1)) {
    const s = match(p);
    if (s > bestScore) {
      best = p;
      bestScore = s;
    }
  }
  // A long sentence that doesn't match the address is a slogan, not a name.
  return bestScore === 0 && best.length > 60 ? undefined : best;
}

// Things with a name on a page that aren't the business itself.
const NOT_THE_BUSINESS =
  /^(Place|Event|Person|Review|Product|Offer|Article|NewsArticle|BlogPosting|BreadcrumbList|ListItem|ImageObject|VideoObject|WebPage|FAQPage|Question|Answer|PostalAddress|Service|Brand|Rating|AggregateRating|SearchAction|ContactPoint|GeoCoordinates|OpeningHoursSpecification|City|State|Country|AdministrativeArea|SiteNavigationElement)$/i;

/**
 * What a website calls the business it belongs to: its structured data
 * (schema.org) first, then the site name it gives for sharing, then its page
 * title, then its address. Nothing here comes from a listing elsewhere.
 */
export function siteName(html: string, pageUrl: string): string | undefined {
  let host: string;
  try {
    host = new URL(pageUrl).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
  // rank 3: a business with a phone or address; 2: a business; 1: the website itself.
  let found: { name: string; rank: number } | undefined;
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1].trim());
    } catch {
      continue;
    }
    const stack: unknown[] = [data];
    while (stack.length) {
      const node = stack.shift();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node)) {
        stack.push(...node);
        continue;
      }
      const o = node as Record<string, unknown>;
      for (const v of Object.values(o)) if (v && typeof v === "object") stack.push(v);
      const types = (Array.isArray(o["@type"]) ? o["@type"] : [o["@type"]]).filter((t): t is string => typeof t === "string");
      const name = tidyName(o.name);
      if (!name || !types.length) continue;
      let rank = 0;
      if (types.some((t) => /^WebSite$/i.test(t))) rank = 1;
      else if (types.some((t) => !NOT_THE_BUSINESS.test(t))) rank = typeof o.telephone === "string" || (o.address && typeof o.address === "object") ? 3 : 2;
      if (rank > (found?.rank ?? 0)) found = { name, rank };
    }
  }
  if (found && found.rank >= 2) return found.name;
  const shared = tidyName(metaContent(html, "property", "og:site_name"));
  if (shared) return shared;
  if (found) return found.name;
  const app = tidyName(metaContent(html, "name", "application-name"));
  if (app) return app;
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  return nameFromTitle(title, host) ?? host;
}

// Words that say what a business does or where; a match needs the rest.
const GENERIC = new Set(
  (
    "and of the for a an roofing roofers roofer roof plumbing plumber plumbers heating cooling air conditioning hvac " +
    "mechanical services service solutions systems contracting contractors contractor construction renovations renovation " +
    "home homes group company enterprises enterprise pro pros professional professionals experts expert repair repairs " +
    "dental dentistry clinic centre center care health wellness studio salon spa fitness gym law legal realty real estate " +
    "auto automotive cleaning landscaping lawn pest control veterinary animal hospital physiotherapy accounting tax " +
    "canada ontario alberta quebec bc toronto vancouver calgary edmonton ottawa london city north south east west"
  ).split(" "),
);

/** The words in a business name that set it apart ("Coverall" in "Coverall Roofing Ltd."). */
export function distinctiveWords(name: string): string[] {
  return nameKey(name)
    .split(" ")
    .filter((w) => w.length >= 2 && !GENERIC.has(w));
}

/** Guesses at a business's own domain, best first, from its name. */
export function domainCandidates(name: string, tlds: string[] = ["ca", "com"]): string[] {
  const words = nameKey(name).split(" ").filter(Boolean);
  if (!words.length || !distinctiveWords(name).length) return [];
  const joined = words.join("");
  const firstTwo = words.slice(0, 2).join("");
  const hyphen = words.join("-");
  const noAnd = words.filter((w) => w !== "and").join("");
  // "Peakflow Plumbing and Drains" often lives at peakflowplumbing.ca, or at
  // peakflow.ca when the distinctive part is long enough to be its own name.
  const distinct = distinctiveWords(name).join("");
  const slugs = [...new Set([joined, firstTwo, hyphen, noAnd, ...(distinct.length >= 6 ? [distinct] : [])])].filter(
    (s) => s.length >= 5 && s.length <= 40
  );
  return slugs.flatMap((s) => tlds.map((t) => `${s}.${t}`)).slice(0, 8);
}

const PARKED =
  /(domain (name )?(is )?for sale|buy this domain|this domain (may be|is) (for sale|available)|parked (free|domain)|domain parking|hugedomains|sedoparking|sedo\.com|afternic|dan\.com|godaddy\.com\/domainsearch|future home of|coming soon|under construction|account suspended|default web site page|it works!|index of \/)/i;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Whole words, so "mt" doesn't match inside another word.
const hasWord = (haystack: string, w: string) => new RegExp(`\\b${escapeRe(w.toLowerCase())}\\b`).test(haystack);

/**
 * Is this page the business's own site (and not a parked or placeholder
 * page)? It must name the business, and mention one of `places` (its city or
 * province) when given, so a same-name business elsewhere doesn't count. A
 * matching phone number is enough on its own.
 */
export function pageIsBusiness(html: string, name: string, opts: { phone?: string; places?: string[] } = {}): boolean {
  const text = pageText(html);
  if (text.length < 200 || PARKED.test(text.slice(0, 4000))) return false;
  const lower = text.toLowerCase();
  const words = distinctiveWords(name);
  const places = (opts.places ?? []).filter(Boolean);
  if (words.length && words.every((w) => hasWord(lower, w)) && (!places.length || places.some((p) => hasWord(lower, p)))) return true;
  const digits = opts.phone?.replace(/\D/g, "").slice(-10);
  return !!digits && digits.length === 10 && text.replace(/\D/g, "").includes(digits);
}
