// Picking a business's contact email out of page text: the pure parts of
// lib/prospecting/find-email.ts, kept apart so tests can run them.

const JUNK =
  /(^|[.@])(example\.(com|org|net)|sentry(-next)?\.(io|wixpress\.com)|wixpress\.com|godaddy\.com|domain\.com|yourdomain\.\w+|youremail\.\w+|email\.com|test\.com|sample\.com|mysite\.com|yoursite\.com)$|\.(png|jpe?g|gif|webp|svg|css|js|ico)$/i;

/** Addresses that never reach the owner: robots, legal, hiring, billing. */
const NOT_THE_OWNER =
  /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|abuse|privacy|webmaster|hostmaster|unsubscribe|bounces?|dmarc|spam|security|legal|press|media|careers?|jobs?|hr|recruit(ing|ment)?|billing|accounts?|accountspayable|invoices?|ap|ar|wordpress|admin@wordpress)@/i;

/** Big free email services: a small business often uses one of these. */
export const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.ca", "live.com", "live.ca", "msn.com", "yahoo.com", "yahoo.ca",
  "icloud.com", "me.com", "mac.com", "aol.com", "protonmail.com", "proton.me", "gmx.com", "zoho.com",
  "shaw.ca", "telus.net", "rogers.com", "sympatico.ca", "bell.net", "videotron.ca", "cogeco.ca", "eastlink.ca", "sasktel.net", "mts.net",
]);

const TWO_PART_SUFFIX = /^(co|com|org|net|gov|ac|edu)\.[a-z]{2}$/;

/** "www.shop.acme.co.uk" → "acme.co.uk"; "https://www.acme.ca/x" → "acme.ca". */
export function registrable(hostOrUrl: string | undefined): string | undefined {
  if (!hostOrUrl) return undefined;
  let host = hostOrUrl.trim().toLowerCase();
  try {
    if (/^https?:\/\//.test(host)) host = new URL(host).hostname;
  } catch {
    return undefined;
  }
  host = host.replace(/^www\./, "").replace(/\.$/, "").split("/")[0].split(":")[0];
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2) return undefined;
  const lastTwo = parts.slice(-2).join(".");
  return parts.length >= 3 && TWO_PART_SUFFIX.test(lastTwo) ? parts.slice(-3).join(".") : lastTwo;
}

/** Every email address in some text, including "info [at] acme [dot] ca". */
export function emailsIn(text: string): string[] {
  const plain = text
    .replace(/\s*[[({]\s*at\s*[\])}]\s*/gi, "@")
    .replace(/\s*[[({]\s*dot\s*[\])}]\s*/gi, ".")
    .replace(/mailto:/gi, " ");
  const out = new Set<string>();
  for (const m of plain.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}/g)) {
    let e = m[0].toLowerCase().replace(/^[._%+-]+/, "").replace(/\.+$/, "");
    try {
      e = decodeURIComponent(e);
    } catch {
      // keep as is
    }
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) || JUNK.test(e) || /\.\./.test(e)) continue;
    out.add(e);
    if (out.size >= 40) break;
  }
  return [...out];
}

export interface FoundEmail {
  email: string;
  /** Where it was found, in words: "their website", "their contact page", "yelp.ca". */
  where: string;
  /** On the business's own domain. */
  theirDomain: boolean;
  /** Found somewhere other than their own site: check it's theirs before sending. */
  check?: boolean;
}

const ROLE_ORDER = ["info", "contact", "hello", "office", "admin", "service", "sales", "booking", "bookings", "appointments", "reception", "team", "inquiries", "enquiries"];

/**
 * Keep the addresses that reach the business, best first: their own domain,
 * then a free email service found on their own site. Addresses on other
 * domains (the web designer, a directory) are dropped once a better one exists.
 */
export function rankEmails(found: { email: string; where: string; ownSite: boolean }[], website?: string): FoundEmail[] {
  const site = registrable(website);
  const seen = new Map<string, FoundEmail & { score: number; role: number }>();
  for (const f of found) {
    const email = f.email.toLowerCase();
    if (NOT_THE_OWNER.test(email) || JUNK.test(email)) continue;
    const domain = registrable(email.split("@")[1]);
    const theirDomain = Boolean(site && domain === site);
    const free = FREE_MAIL.has(email.split("@")[1] ?? "");
    // Somewhere else, on a domain that isn't theirs or a free service: someone else's address.
    if (!f.ownSite && !theirDomain && !free) continue;
    const score = theirDomain ? 3 : free && f.ownSite ? 2 : free ? 1 : 0;
    const local = email.split("@")[0];
    const r = ROLE_ORDER.indexOf(local);
    const role = r === -1 ? ROLE_ORDER.length : r;
    const prev = seen.get(email);
    if (prev && prev.score >= score) continue;
    // Not on their own site, or on someone else's domain (the web designer's): check before sending.
    const check = !f.ownSite || (!theirDomain && !free);
    seen.set(email, { email, where: f.where, theirDomain, check: check || undefined, score, role });
  }
  let list = [...seen.values()];
  const best = Math.max(0, ...list.map((x) => x.score));
  if (best >= 2) list = list.filter((x) => x.score >= 2);
  return list
    .sort((a, b) => b.score - a.score || a.role - b.role || a.email.localeCompare(b.email))
    .slice(0, 5)
    .map(({ email, where, theirDomain, check }) => ({ email, where, theirDomain, ...(check ? { check } : {}) }));
}

/** Pages on a site worth reading for an address: contact first, then about. */
export function contactPages(links: string[], website: string, max = 2): string[] {
  let host: string;
  try {
    host = new URL(website).hostname.replace(/^www\./, "");
  } catch {
    return [];
  }
  const score = (u: URL) => (/contact/i.test(u.pathname) ? 0 : /about|team|location|find-us|reach/i.test(u.pathname) ? 1 : 9);
  const pages = new Map<string, number>();
  for (const raw of links) {
    let u: URL;
    try {
      u = new URL(raw, website);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== host) continue;
    const s = score(u);
    if (s > 1) continue;
    u.hash = "";
    pages.set(u.toString(), Math.min(s, pages.get(u.toString()) ?? 9));
  }
  return [...pages.entries()].sort((a, b) => a[1] - b[1] || a[0].length - b[0].length).slice(0, max).map(([u]) => u);
}

/** Whether a search result is about this business: a distinctive word of its name appears. */
export function mentionsBusiness(text: string, words: string[]): boolean {
  if (!words.length) return false;
  const t = text.toLowerCase();
  return words.some((w) => w.length >= 3 && t.includes(w.toLowerCase()));
}
