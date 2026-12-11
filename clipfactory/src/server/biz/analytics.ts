import { accessToken, hasScope, isConnected } from "../youtube.ts";

// Retention for your own YouTube Shorts, from the YouTube Analytics API: how
// much of each short people watch, and how many views were "engaged" (didn't
// swipe away in the first seconds). Needs the yt-analytics.readonly
// permission, asked for when you connect YouTube (reconnect once if you
// connected before it was added). YouTube's numbers lag a day or two.

const API = () => process.env.CF_YT_ANALYTICS_URL || "https://youtubeanalytics.googleapis.com/v2";
export const ANALYTICS_SCOPE = "yt-analytics.readonly";

export interface YtRetention {
  views: number;
  engagedViews?: number;
  avgViewSec?: number;
  /** 0–100+ (YouTube reports a percentage; over 100 means people rewatch). */
  avgViewPct?: number;
  likes?: number;
  comments?: number;
  shares?: number;
}

export function ytAnalyticsReady(): boolean {
  return isConnected() && hasScope(ANALYTICS_SCOPE);
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

async function report(metrics: string[], ids: string[], since: number): Promise<{ columnHeaders?: { name: string }[]; rows?: (string | number)[][] }> {
  const u = new URL(`${API()}/reports`);
  u.searchParams.set("ids", "channel==MINE");
  u.searchParams.set("startDate", day(since));
  u.searchParams.set("endDate", day(Date.now()));
  u.searchParams.set("metrics", metrics.join(","));
  u.searchParams.set("dimensions", "video");
  u.searchParams.set("filters", `video==${ids.join(",")}`);
  u.searchParams.set("sort", "-views");
  u.searchParams.set("maxResults", "200");
  const send = async (force: boolean) => fetch(u, { headers: { Authorization: `Bearer ${await accessToken(force)}` }, signal: AbortSignal.timeout(30000) });
  let res = await send(false);
  if (res.status === 401) res = await send(true);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new AnalyticsError(body.error?.message ?? `YouTube Analytics answered ${res.status}`, res.status);
  }
  return (await res.json()) as { columnHeaders?: { name: string }[]; rows?: (string | number)[][] };
}

export class AnalyticsError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const FULL = ["views", "engagedViews", "averageViewDuration", "averageViewPercentage", "likes", "comments", "shares"];

/** Retention per video ID for your own videos, from `since` (ms) to today. */
export async function ytRetention(ids: string[], since: number): Promise<Map<string, YtRetention>> {
  const out = new Map<string, YtRetention>();
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    let r;
    try {
      r = await report(FULL, chunk, since);
    } catch (err) {
      // Older API versions don't know engaged views: ask without it.
      if (!(err instanceof AnalyticsError) || err.status !== 400) throw err;
      r = await report(FULL.filter((m) => m !== "engagedViews"), chunk, since);
    }
    const cols = (r.columnHeaders ?? []).map((c) => c.name);
    const at = (row: (string | number)[], name: string) => {
      const k = cols.indexOf(name);
      return k < 0 || row[k] === undefined || row[k] === null ? undefined : Number(row[k]);
    };
    for (const row of r.rows ?? []) {
      const id = String(row[cols.indexOf("video")]);
      out.set(id, {
        views: at(row, "views") ?? 0,
        engagedViews: at(row, "engagedViews"),
        avgViewSec: at(row, "averageViewDuration"),
        avgViewPct: at(row, "averageViewPercentage"),
        likes: at(row, "likes"),
        comments: at(row, "comments"),
        shares: at(row, "shares"),
      });
    }
  }
  return out;
}
