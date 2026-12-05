import { after } from "next/server";
import { route } from "@/lib/http";
import { mailTick } from "@/lib/mail/tick";
import { siteUrl } from "@/lib/site";

// The app pings this about once a minute while it's open: it sends what's
// scheduled, moves follow-ups and newsletters along and reads new replies,
// after answering, so the app never waits for it.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = route(async (req: Request) => {
  const base = siteUrl(req);
  const force = new URL(req.url).searchParams.get("now") === "1";
  if (force) return Response.json(await mailTick({ base, force: true, budgetMs: 40_000 }));
  after(() => mailTick({ base, budgetMs: 40_000 }).then(() => undefined, () => undefined));
  return Response.json({ ok: true });
});
