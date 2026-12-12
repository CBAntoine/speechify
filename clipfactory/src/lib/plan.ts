// The clipping manager's seven steps, from finding campaigns to tuning, with
// where each one stands and what to do next. The dashboard shows them; the
// MCP server hands them to Claude.

import type { BizView } from "./biz.ts";

export interface PlanStep {
  n: number;
  title: string;
  done: boolean;
  state: string;
  next?: string;
}

export function ago(t?: number, now = Date.now()): string {
  if (!t) return "never";
  const s = Math.round((now - t) / 1000);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

type PlanInput = Pick<BizView, "campaigns" | "accounts" | "accountsReady" | "workspaces" | "creators" | "posts" | "audit" | "picks" | "autopilot" | "status" | "earnings" | "setup">;

export function planSteps(v: PlanInput, now = Date.now()): PlanStep[] {
  const joined = v.campaigns.filter((k) => k.joined !== false);
  const candidates = v.campaigns.filter((k) => k.joined === false);
  const applied = candidates.filter((k) => k.appliedAt);
  const ready = v.accounts.filter((a) => v.accountsReady[a.id] && !a.error);
  const researched = v.workspaces.filter((w) => w.style);
  const watched = v.creators.filter((c) => c.autopilot && (c.rssUrl || c.platform === "youtube"));
  const posted = v.posts.filter((p) => p.status === "posted");
  const withRetention = posted.filter((p) => p.metrics?.avgViewPct !== undefined || p.metrics?.skipRate !== undefined);
  const decisions = v.workspaces.flatMap((w) => w.tuning?.decisions ?? []).length;
  const gaps = v.audit.filter((f) => f.level === "gap").length;
  const bars = [...new Set(v.workspaces.map((w) => w.minScore))];
  const toSubmit = v.earnings.submit.filter((x) => !x.missed).length;
  return [
    {
      n: 1,
      title: "Find campaigns",
      done: v.campaigns.length > 0,
      state: v.campaigns.length ? `${v.campaigns.length} on file, ${v.picks.filter((p) => p.priority === "prioritize").length} worth prioritizing` : "None yet",
      next: v.campaigns.length ? undefined : "Paste a campaign's brief under Campaigns (Read a brief).",
    },
    {
      n: 2,
      title: "Accounts & workspaces",
      done: v.workspaces.length > 0 && gaps === 0,
      state: `${ready.length} account${ready.length === 1 ? "" : "s"} ready, ${v.workspaces.length} workspace${v.workspaces.length === 1 ? "" : "s"}${gaps ? `, ${gaps} gap${gaps === 1 ? "" : "s"}` : ""}`,
      next: !ready.length ? "Connect YouTube, TikTok or Instagram under Accounts." : !v.workspaces.length ? "Make a workspace per niche (suggestions in the audit)." : gaps ? "See the audit for what's missing." : undefined,
    },
    {
      n: 3,
      title: "Apply & join",
      done: joined.length > 0,
      state: `${joined.length} joined${candidates.length ? `, ${applied.length} of ${candidates.length} candidates applied to` : ""}`,
      next: candidates.length > applied.length ? "Apply on the campaign's page, then mark it Applied, and Joined once accepted." : !joined.length ? "Join a campaign: its creators are only clipped once you have." : undefined,
    },
    {
      n: 4,
      title: "Research the style",
      done: v.workspaces.length > 0 && researched.length === v.workspaces.length,
      state: v.workspaces.length ? `${researched.length} of ${v.workspaces.length} workspaces researched` : "Needs a workspace",
      next: v.workspaces.length > researched.length ? "Press Research style on each workspace." : undefined,
    },
    {
      n: 5,
      title: "Clip new uploads",
      done: v.autopilot.enabled && v.autopilot.rssEveryMin > 0 && watched.length > 0,
      state: `${watched.length} creator feed${watched.length === 1 ? "" : "s"} watched every ${v.autopilot.rssEveryMin || "—"} min, last read ${ago(v.status.lastRssAt, now)}; posting score ≥ ${bars.length ? bars.join("/") : v.autopilot.minScore}`,
      next: !v.autopilot.enabled ? "Turn the autopilot on." : !watched.length ? "Switch on Autopilot for the creators to clip (YouTube creators are watched by feed)." : undefined,
    },
    {
      n: 6,
      title: "Post & submit",
      done: posted.length > 0,
      state: `${posted.length} posted, ${toSubmit} to submit`,
      next: toSubmit ? "Submit the links in Earnings to each campaign (no campaign site takes them from apps)." : undefined,
    },
    {
      n: 7,
      title: "Learn & tune",
      done: decisions > 0,
      state: `${withRetention.length} of ${posted.length} posts with retention, ${decisions} tuning change${decisions === 1 ? "" : "s"}; stats ${ago(v.status.lastStatsAt, now)}`,
      next: !v.setup.youtubeAnalytics && v.accounts.some((a) => a.platform === "youtube") ? "Reconnect YouTube once to allow analytics (retention)." : posted.length < 6 ? "The tuner starts after about 6 posts with a day of views each." : undefined,
    },
  ];
}
