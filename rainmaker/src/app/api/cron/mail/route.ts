import { timingSafeEqual } from "node:crypto";
import { mailTick } from "@/lib/mail/tick";
import { siteUrl, siteUrlStatic } from "@/lib/site";

// The mail check for an outside scheduler (cron-job.org, for example), so
// scheduled emails, follow-ups and replies keep moving while the app is
// closed. Call it every few minutes with "Authorization: Bearer
// $CRON_SECRET" or ?key=$CRON_SECRET.

export const maxDuration = 60;
export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : (new URL(req.url).searchParams.get("key") ?? "");
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) return Response.json({ error: "The background check isn't set up yet: see Setup in Rainmaker" }, { status: 401 });
  if (!authorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const r = await mailTick({ base: siteUrlStatic() ?? siteUrl(req), force: true, budgetMs: 45_000 });
    return Response.json({ ok: true, ...r });
  } catch (err) {
    console.error("[rainmaker] cron mail", err);
    return Response.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export const POST = GET;
