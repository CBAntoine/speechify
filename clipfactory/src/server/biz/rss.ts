import { campaignOpen, type Creator, type Vod } from "../../lib/biz.ts";
import { biz, bizLog, mutate } from "./store.ts";
import { ytDataReady, ytVideos } from "./ytdata.ts";

// New uploads the moment they're out. Every few minutes the autopilot reads
// each creator's upload feed (every YouTube channel has one: free, no API
// quota) and clips anything new straight away instead of waiting for the next
// scan. Any RSS or Atom feed works too (a podcast's video feed, a Rumble or
// Odysee channel…): set it on the creator.

export interface FeedItem {
  id: string;
  title: string;
  url: string;
  publishedAt?: string;
  /** A YouTube Short (nothing to clip from). */
  short?: boolean;
}

const FEED_ROOT = () => process.env.CF_YOUTUBE_FEED_URL || "https://www.youtube.com";

/** The feed to watch for a creator: theirs if set, else YouTube's own for the channel. */
export function feedUrlOf(c: Creator): string | undefined {
  if (c.rssUrl) return c.rssUrl;
  if (c.platform === "youtube" && c.platformId && /^UC[\w-]{22}$/.test(c.platformId)) return `${FEED_ROOT()}/feeds/videos.xml?channel_id=${c.platformId}`;
  return undefined;
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&")
    .trim();
}

function tag(block: string, name: string): string | undefined {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return m ? decode(m[1]) : undefined;
}

/** The entry's web link: Atom <link rel="alternate" href>, else RSS <link>text</link>. */
function linkOf(block: string): string | undefined {
  const links = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)].map((m) => m[1]);
  for (const attrs of links) {
    const href = /\bhref="([^"]+)"/i.exec(attrs)?.[1];
    const rel = /\brel="([^"]+)"/i.exec(attrs)?.[1];
    if (href && (!rel || rel === "alternate")) return decode(href);
  }
  return tag(block, "link");
}

/** Items of an Atom (YouTube) or RSS 2.0 feed, newest first. */
export function parseFeed(xml: string): FeedItem[] {
  const blocks = xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  const out: FeedItem[] = [];
  for (const b of blocks) {
    const ytId = tag(b, "yt:videoId");
    const link = linkOf(b);
    const video = /<enclosure\b[^>]*?url="([^"]+)"[^>]*?type="video\//i.exec(b)?.[1] ?? /<media:content\b[^>]*?url="([^"]+)"[^>]*?medium="video"/i.exec(b)?.[1];
    const url = ytId ? `https://www.youtube.com/watch?v=${ytId}` : (link ?? (video ? decode(video) : undefined));
    if (!url) continue;
    const when = tag(b, "published") ?? tag(b, "pubDate") ?? tag(b, "updated") ?? tag(b, "dc:date");
    const t = when ? Date.parse(when) : NaN;
    out.push({
      id: ytId ?? tag(b, "guid") ?? tag(b, "id") ?? url,
      title: tag(b, "title") ?? url,
      url,
      publishedAt: Number.isFinite(t) ? new Date(t).toISOString() : undefined,
      short: Boolean(link && /youtube\.com\/shorts\//i.test(link)),
    });
  }
  return out.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
}

/** May the autopilot clip this creator on its own: switched on, and a joined campaign or their say-so. */
export function mayAutoClip(c: Creator): boolean {
  if (!c.autopilot || c.permission === "denied") return false;
  if (c.permission === "allowed") return true;
  return biz().campaigns.some((k) => campaignOpen(k) && k.creatorIds.includes(c.id));
}

async function fetchFeed(url: string): Promise<FeedItem[]> {
  const res = await fetch(url, { headers: { Accept: "application/atom+xml, application/rss+xml, application/xml;q=0.9, */*;q=0.5", "User-Agent": "ClipFactory/1.0 (feed reader)" }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`feed answered ${res.status}`);
  return parseFeed(await res.text());
}

// Last error per creator, so a broken feed is reported once, not every few minutes.
const g = globalThis as unknown as { __cfFeedErrors?: Map<string, string> };
const lastError = (g.__cfFeedErrors ??= new Map());

export interface PollResult {
  checked: number;
  started: number;
  /** New uploads waiting (still live, or the daily limit was reached). */
  waiting: string[];
}

/**
 * Read every watched feed and hand the newest unclipped upload of each
 * creator to start(), up to room of them. Streams still live wait for the
 * next poll; Shorts and videos too short to clip are skipped.
 */
export async function pollFeeds(opts: { room: number; maxAgeHours: number; start: (c: Creator, vod: Vod) => void; now?: number }): Promise<PollResult> {
  const now = opts.now ?? Date.now();
  const res: PollResult = { checked: 0, started: 0, waiting: [] };
  const creators = biz().creators.filter((c) => mayAutoClip(c) && feedUrlOf(c));
  for (const c of creators) {
    const url = feedUrlOf(c)!;
    let items: FeedItem[];
    try {
      items = await fetchFeed(url);
      res.checked++;
      lastError.delete(c.id);
    } catch (err) {
      const msg = (err as Error).message;
      if (lastError.get(c.id) !== msg) bizLog(`Couldn't read ${c.name}'s upload feed: ${msg}`, "warn");
      lastError.set(c.id, msg);
      continue;
    }
    const seen = new Set(biz().creators.find((x) => x.id === c.id)?.seenVods ?? []);
    const fresh = items.filter((i) => !seen.has(i.id) && !i.short && (!i.publishedAt || now - Date.parse(i.publishedAt) <= opts.maxAgeHours * 3600_000));
    const item = fresh[0];
    if (!item) continue;
    if (res.started >= opts.room) {
      res.waiting.push(`${c.name}: ${item.title}`);
      continue;
    }
    let vod: Vod = { id: item.id, url: item.url, title: item.title, startedAt: item.publishedAt ?? new Date(now).toISOString(), durationSec: 0 };
    // On YouTube, check it's finished and long enough (1 quota unit).
    if (c.platform === "youtube" && !c.rssUrl && ytDataReady()) {
      const v = (await ytVideos([item.id]).catch(() => []))[0];
      if (v) {
        if (v.live !== "none") {
          res.waiting.push(`${c.name}: ${item.title} (still live)`);
          continue;
        }
        if (v.durationSec > 0 && v.durationSec < 240) {
          // Too short to cut shorts from: remember it so it isn't checked again.
          skipped(c.id, item.id);
          continue;
        }
        vod = { ...vod, startedAt: v.startedAt ?? v.publishedAt ?? vod.startedAt, durationSec: v.durationSec, views: v.views, thumbnail: v.thumbnail };
      }
    }
    opts.start(c, vod);
    res.started++;
  }
  return res;
}

/** Remember a feed item that isn't worth clipping. */
function skipped(creatorId: string, itemId: string) {
  mutate((d) => {
    const c = d.creators.find((x) => x.id === creatorId);
    if (c) c.seenVods = [itemId, ...(c.seenVods ?? []).filter((v) => v !== itemId)].slice(0, 100);
  });
}
