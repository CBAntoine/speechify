import { after } from "next/server";
import { backgroundAuthorized, backgroundCheck } from "@/lib/background/check";
import { siteUrl, siteUrlStatic } from "@/lib/site";

// The address an outside scheduler calls every half hour so Rainmaker keeps
// working while the app is closed (lib/background/check.ts). It answers at
// once and does the work afterwards: schedulers hang up after 30 seconds,
// and switch a job off when it fails too many times in a row. The answer
// says nothing about the app; what happened shows in Setup and in Email.

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!backgroundAuthorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const base = siteUrlStatic() ?? siteUrl(req);
  after(() =>
    backgroundCheck({ base, budgetMs: 270_000 }).then(
      () => undefined,
      (err) => console.error("[rainmaker] background check", err)
    )
  );
  return Response.json({ ok: true });
}

export const POST = GET;
