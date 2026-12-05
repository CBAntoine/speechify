import "server-only";
import { fcMap, fcScrape, fcSearch, firecrawlEnabled } from "@/lib/firecrawl";
import { normalizeUrl } from "@/lib/net";
import { distinctiveWords } from "./crawl-parse";
import { crawlSite, robotsAllowed } from "./crawler";
import { contactPages, emailsIn, mentionsBusiness, rankEmails, type FoundEmail } from "./find-email-parse";

// Finding the email address to write to a business: its own website first
// (Rainmaker's crawler, free), then, with Firecrawl connected, the pages the
// crawler can't read (built with JavaScript) and a web search.

export interface EmailSearch {
  emails: FoundEmail[];
  /** The address to use: the first one that needs no check. */
  best?: string;
  /** What was looked at, in words. */
  looked: string[];
  usedFirecrawl: boolean;
  note?: string;
}

export async function findContactEmail(input: { website?: string; name?: string; city?: string; deadline?: number }): Promise<EmailSearch> {
  const deadline = input.deadline ?? Date.now() + 75_000;
  const left = () => deadline - Date.now();
  const site = normalizeUrl(input.website);
  const found: { email: string; where: string; ownSite: boolean }[] = [];
  const looked: string[] = [];
  let usedFirecrawl = false;
  let note: string | undefined;
  const done = () => rankEmails(found, site).some((e) => !e.check);

  // 1. Their website, read by Rainmaker's own crawler (homepage and contact page).
  if (site) {
    const crawl = await crawlSite(site);
    looked.push("their website");
    if (crawl.audit.robotsBlocked) note = "Their website asks automated visitors not to read it, so Rainmaker didn't.";
    for (const email of crawl.contacts.emails) found.push({ email, where: "their website", ownSite: true });
  }

  // 2. With Firecrawl: the pages a browser sees (sites built with JavaScript), contact page first.
  const firecrawl = firecrawlEnabled();
  if (site && firecrawl && !done() && !note && left() > 20_000 && (await robotsAllowed(site))) {
    usedFirecrawl = true;
    try {
      const home = await fcScrape(site, { links: true, timeoutMs: Math.min(30_000, left() - 5_000) });
      looked.push("their website as a browser shows it");
      for (const email of emailsIn(`${home.markdown ?? ""}\n${(home.links ?? []).join("\n")}`)) found.push({ email, where: "their website", ownSite: true });
      if (!done() && left() > 15_000) {
        let pages = contactPages(home.links ?? [], site);
        if (!pages.length) pages = contactPages(await fcMap(site, { search: "contact", limit: 20, timeoutMs: 15_000 }).catch(() => []), site);
        for (const page of pages) {
          if (done() || left() < 12_000 || !(await robotsAllowed(page))) break;
          const p = await fcScrape(page, { links: true, timeoutMs: Math.min(25_000, left() - 5_000) }).catch(() => undefined);
          if (!p) continue;
          looked.push(/contact/i.test(page) ? "their contact page" : "their about page");
          for (const email of emailsIn(`${p.markdown ?? ""}\n${(p.links ?? []).join("\n")}`)) found.push({ email, where: /contact/i.test(page) ? "their contact page" : "their website", ownSite: true });
        }
      }
    } catch (err) {
      note ??= err instanceof Error ? err.message : String(err);
    }
  }

  // 3. With Firecrawl: a web search for the business's email.
  if (input.name && firecrawl && !done() && left() > 15_000) {
    usedFirecrawl = true;
    const words = distinctiveWords(input.name);
    try {
      const hits = await fcSearch(`"${input.name}" ${input.city ?? ""} email contact`.trim(), { limit: 4, read: true, timeoutMs: Math.min(45_000, left() - 3_000) });
      looked.push("a web search");
      for (const h of hits) {
        const text = `${h.title}\n${h.description}\n${h.markdown ?? ""}`;
        // A page about some other business doesn't count.
        if (!mentionsBusiness(text, words.length ? words : [input.name])) continue;
        let where = "a web search";
        try {
          where = new URL(h.url).hostname.replace(/^www\./, "");
        } catch {
          // keep the words
        }
        const ownSite = Boolean(site && where && site.includes(where));
        for (const email of emailsIn(text)) found.push({ email, where, ownSite });
      }
    } catch (err) {
      note ??= err instanceof Error ? err.message : String(err);
    }
  }

  const emails = rankEmails(found, site);
  if (!emails.length && !site && !firecrawl) note ??= "They have no website on file, and finding an email any other way needs Firecrawl (Settings → Advanced).";
  else if (!emails.length && !firecrawl) note ??= "Nothing on their website. Connecting Firecrawl (Settings → Advanced) lets Rainmaker read sites built with JavaScript and search the web too.";
  return { emails, best: emails.find((e) => !e.check)?.email, looked, usedFirecrawl, note };
}
