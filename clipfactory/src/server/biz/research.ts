import { compactNum, median, type Creator } from "../../lib/biz.ts";
import type { StyleGuide, StyleSample, Workspace } from "../../lib/manager.ts";
import { claudeEnabled, claudeStyle, describeError } from "../pipeline/claude.ts";
import { ytDataReady, ytSearchShorts, ytVideos, type YtVideo } from "./ytdata.ts";

// What's winning in a niche right now: the most-viewed Shorts-length videos
// about it from the last 30 days (YouTube search, by view count), read for
// their hooks, titles and lengths. Only titles and numbers are read; nobody
// else's video is downloaded.

const DAY = 86400_000;

export function styleQueryOf(ws: Workspace, creators: Creator[]): string {
  if (ws.styleQuery?.trim()) return ws.styleQuery.trim();
  const names = ws.creatorIds.map((id) => creators.find((c) => c.id === id)?.name).filter((n): n is string => Boolean(n));
  const base = [...new Set([ws.niche, ...names.slice(0, 2)].map((s) => s.trim()).filter(Boolean))].join(" ");
  return /\bclips?\b/i.test(base) ? base : `${base} clips`;
}

const sampleOf = (v: YtVideo): StyleSample => ({ id: v.id, title: v.title, channel: v.channelTitle, views: v.views ?? 0, durationSec: v.durationSec, publishedAt: v.publishedAt, url: `https://www.youtube.com/shorts/${v.id}` });

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return 0;
  const k = (s.length - 1) * q;
  return s[Math.floor(k)] + (s[Math.ceil(k)] - s[Math.floor(k)]) * (k - Math.floor(k));
};

/** A style guide from the numbers alone (no Claude): length window, title habits, top titles. */
export function styleFromStats(query: string, sample: StyleSample[], now = Date.now()): StyleGuide {
  const top = sample.slice(0, Math.max(5, Math.ceil(sample.length / 2)));
  const lens = top.map((s) => s.durationSec);
  let lo = Math.round(quantile(lens, 0.25));
  let hi = Math.round(quantile(lens, 0.75));
  lo = Math.max(8, Math.min(lo, 80));
  hi = Math.max(lo + 8, Math.min(hi, 90));
  const share = (re: RegExp) => top.filter((s) => re.test(s.title)).length / top.length;
  const habits: [number, string][] = [
    [share(/\?/), "Ask the question the clip answers"],
    [share(/^\s*\d|\b\d{2,}\b/), "Put a number up front (a count, a price, a time)"],
    [share(/\b[A-Z]{3,}\b/), "Shout one word in caps"],
    [share(/\b(pov|when|how|why|this|he|she|they)\b/i), "Start mid-situation (POV, When…, This…)"],
    [share(/["“”]/), "Quote the line that lands"],
    [share(/\p{Extended_Pictographic}/u), "End the title on an emoji"],
    [share(/\b(never|insane|crazy|impossible|first|last|only|every)\b/i), "Promise something extreme"],
  ];
  const hookPatterns = habits
    .filter(([s]) => s >= 0.2)
    .sort((a, b) => b[0] - a[0])
    .slice(0, 5)
    .map(([s, t]) => `${t} (${Math.round(s * 100)}% of the top clips)`);
  const med = median(lens);
  return {
    researchedAt: now,
    query,
    engine: "stats",
    sample,
    hookPatterns: hookPatterns.length ? hookPatterns : ["Open on the payoff or the reaction, then show the build-up"],
    titleFormulas: top.slice(0, 3).map((s) => `Like "${s.title}" (${compactNum(s.views)} views)`),
    lengthSec: [lo, hi],
    pacing: med < 25 ? "One beat: the payoff lands in the first 3 seconds and the clip ends right after it." : med < 45 ? "A quick setup, the payoff by 10 to 15 seconds, then out." : "A short story: hook in the first 2 seconds, a cut every 2 to 3 seconds, payoff in the last third.",
    captionStyle: "pop",
    coldOpen: true,
    notes: `From the titles, views and lengths of the ${sample.length} most-viewed short videos about "${query}" in the last 30 days (median ${compactNum(Math.round(median(sample.map((s) => s.views))))} views). Caption style and cold open follow the usual practice for short-form; add a Claude key for a closer read.`,
  };
}

/** Research a workspace's niche and write its style guide. */
export async function researchStyle(ws: Workspace, creators: Creator[], now = Date.now()): Promise<{ style: StyleGuide; note?: string }> {
  if (!ytDataReady()) throw new Error("Style research reads YouTube: add a YouTube API key under Sources or connect your channel.");
  const query = styleQueryOf(ws, creators);
  const ids = await ytSearchShorts(query, 30, 50);
  const vids = (await ytVideos(ids)).filter((v) => v.live === "none" && v.durationSec > 0 && v.durationSec <= 180).sort((a, b) => (b.views ?? 0) - (a.views ?? 0)).slice(0, 30);
  if (vids.length < 5) throw new Error(`Only ${vids.length} short videos about "${query}" from the last 30 days. Try a broader search phrase for this workspace.`);
  const sample = vids.map(sampleOf);
  const stats = styleFromStats(query, sample, now);
  if (!claudeEnabled()) return { style: stats };
  try {
    const { style: s } = await claudeStyle({ niche: ws.niche, query, sample: sample.map((x) => ({ title: x.title, channel: x.channel, views: x.views, durationSec: x.durationSec, ageDays: Math.max(0, Math.round((now - Date.parse(x.publishedAt)) / DAY)) })) });
    const lo = Math.max(5, Math.min(170, Math.round(s.minSec)));
    const hi = Math.max(lo + 5, Math.min(180, Math.round(s.maxSec)));
    return {
      style: {
        researchedAt: now,
        query,
        engine: "claude",
        sample,
        hookPatterns: s.hookPatterns.map((h) => h.trim()).filter(Boolean).slice(0, 6),
        titleFormulas: s.titleFormulas.map((h) => h.trim()).filter(Boolean).slice(0, 5),
        lengthSec: [lo, hi],
        pacing: s.pacing.trim(),
        captionStyle: s.captionStyle,
        coldOpen: s.coldOpen,
        notes: s.notes.trim(),
      },
    };
  } catch (err) {
    return { style: stats, note: `Claude couldn't write the guide (${describeError(err)}); used the numbers alone.` };
  }
}
