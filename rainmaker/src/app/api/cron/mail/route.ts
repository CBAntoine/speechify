import { backgroundAuthorized } from "@/lib/background/check";
import { mailTick } from "@/lib/mail/tick";
import { siteUrl, siteUrlStatic } from "@/lib/site";

// The mail check alone, waited for, with what it did in the answer. The
// address schedulers are given is /api/cron/tick, which answers at once and
// also starts the morning jobs; this one is for calling by hand. Let in by
// the same keys ("Authorization: Bearer …" or ?key=…).

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!backgroundAuthorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const r = await mailTick({ base: siteUrlStatic() ?? siteUrl(req), force: true, budgetMs: 45_000 });
    return Response.json({ ok: true, ...r });
  } catch (err) {
    console.error("[rainmaker] cron mail", err);
    return Response.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}

export const POST = GET;
