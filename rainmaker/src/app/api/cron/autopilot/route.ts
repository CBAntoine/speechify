import { AutopilotBusy, runAutopilot } from "@/lib/autopilot/run";
import { backgroundAuthorized, noteAutopilotDay } from "@/lib/background/check";
import { localClock } from "@/lib/background/plan";
import { siteUrl, siteUrlStatic } from "@/lib/site";
import { readBrief } from "@/lib/store";

// An Autopilot run, started now and waited for. Vercel Cron calls it once a
// day with "Authorization: Bearer $CRON_SECRET" when that setting exists
// (see vercel.json). Without it, the background check (/api/cron/tick)
// starts the morning run instead, and the two never both run on one day.

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!backgroundAuthorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await noteAutopilotDay(localClock(Date.now(), (await readBrief()).timeZone).day).catch(() => undefined);
    const run = await runAutopilot("cron", { base: siteUrlStatic() ?? siteUrl(req), budgetMs: 250_000 });
    return Response.json({ ok: true, status: run.status, counts: run.counts });
  } catch (err) {
    if (err instanceof AutopilotBusy) return Response.json({ ok: true, skipped: "already running" });
    console.error("[rainmaker] cron autopilot", err);
    return Response.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
