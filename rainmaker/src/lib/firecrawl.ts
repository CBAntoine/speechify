import "server-only";

// Firecrawl (firecrawl.dev): reads web pages the way a browser shows them,
// and searches the web. Rainmaker uses it, when the owner adds a key, to
// find contact emails on sites its own crawler can't read, and for web
// research when Claude's isn't available. Each page read is one credit.

const API = "https://api.firecrawl.dev/v2";

export function firecrawlEnabled(): boolean {
  return Boolean(process.env.FIRECRAWL_API_KEY?.trim());
}

export class FirecrawlError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "FirecrawlError";
    this.status = status;
  }
}

async function call<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  const key = process.env.FIRECRAWL_API_KEY?.trim();
  if (!key) throw new FirecrawlError("Firecrawl isn't connected yet. Settings → Advanced in Rainmaker shows how.", 0);
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new FirecrawlError(timedOut ? "Firecrawl took too long to answer" : "Couldn't reach Firecrawl", 0);
  }
  const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string } & T;
  if (res.ok && data.success !== false) return data;
  const why =
    res.status === 401 || res.status === 403
      ? "Firecrawl didn't accept the key. Check it in Settings → Advanced."
      : res.status === 402
        ? "Firecrawl is out of credits. Add more on firecrawl.dev."
        : res.status === 429
          ? "Firecrawl is busy. Try again in a minute."
          : `Firecrawl couldn't do it${data.error ? `: ${String(data.error).slice(0, 200)}` : ""}`;
  throw new FirecrawlError(why, res.status);
}

export interface FcPage {
  url: string;
  title?: string;
  markdown?: string;
  links?: string[];
}

/** Read one page: its words as Markdown, and its links. */
export async function fcScrape(url: string, opts: { links?: boolean; mainOnly?: boolean; timeoutMs?: number } = {}): Promise<FcPage> {
  const timeout = opts.timeoutMs ?? 30_000;
  const r = await call<{ data?: { markdown?: string; links?: string[]; metadata?: { title?: string; url?: string; sourceURL?: string } } }>(
    "/scrape",
    { url, formats: opts.links ? ["markdown", "links"] : ["markdown"], onlyMainContent: opts.mainOnly ?? false, timeout: timeout - 2_000, blockAds: true, removeBase64Images: true },
    timeout
  );
  const d = r.data ?? {};
  return { url: d.metadata?.url ?? d.metadata?.sourceURL ?? url, title: d.metadata?.title, markdown: d.markdown, links: d.links };
}

export interface FcResult {
  url: string;
  title: string;
  description: string;
  markdown?: string;
}

/** Search the web; with `read`, each result's page comes back as Markdown too (a credit per page). */
export async function fcSearch(query: string, opts: { limit?: number; read?: boolean; country?: string; timeoutMs?: number } = {}): Promise<FcResult[]> {
  const timeout = opts.timeoutMs ?? 45_000;
  const r = await call<{ data?: { web?: { url?: string; title?: string; description?: string; markdown?: string }[] } | { url?: string; title?: string; description?: string; markdown?: string }[] }>(
    "/search",
    {
      query: query.slice(0, 400),
      limit: Math.max(1, Math.min(10, opts.limit ?? 5)),
      sources: [{ type: "web" }],
      ...(opts.country ? { country: opts.country } : {}),
      timeout: timeout - 2_000,
      ...(opts.read ? { scrapeOptions: { formats: ["markdown"], onlyMainContent: true, blockAds: true, removeBase64Images: true } } : {}),
    },
    timeout
  );
  const list = Array.isArray(r.data) ? r.data : (r.data?.web ?? []);
  return list
    .filter((x) => typeof x.url === "string" && /^https?:\/\//.test(x.url))
    .map((x) => ({ url: x.url as string, title: x.title ?? "", description: x.description ?? "", markdown: x.markdown }));
}

/** The pages of a site, optionally the ones matching a word ("contact"). */
export async function fcMap(url: string, opts: { search?: string; limit?: number; timeoutMs?: number } = {}): Promise<string[]> {
  const timeout = opts.timeoutMs ?? 20_000;
  const r = await call<{ links?: (string | { url?: string })[] }>("/map", { url, ...(opts.search ? { search: opts.search } : {}), limit: Math.min(100, opts.limit ?? 30) }, timeout);
  return (r.links ?? []).map((l) => (typeof l === "string" ? l : l.url)).filter((u): u is string => typeof u === "string");
}

/** Web research without Claude: search, read the top pages, hand back the excerpts. */
export async function fcResearch(question: string): Promise<{ results: { title: string; url: string; excerpt: string }[] }> {
  const hits = await fcSearch(question, { limit: 4, read: true });
  return {
    results: hits.map((h) => ({
      title: h.title,
      url: h.url,
      excerpt: (h.markdown?.trim() ? h.markdown : h.description).replace(/\n{3,}/g, "\n\n").slice(0, 3_000),
    })),
  };
}
