import { integrations } from "@/lib/config";
import { buildAppState } from "@/lib/copilot/state";
import { emailSnapshot } from "@/lib/mail/overview";
import { route } from "@/lib/http";
import { siteUrl } from "@/lib/site";
import { readDb } from "@/lib/store";

// The copilot's live snapshot of the app (signed-in owner only).

export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const path = new URL(req.url).searchParams.get("path") ?? undefined;
  const [db, email] = await Promise.all([readDb(), emailSnapshot().catch(() => undefined)]);
  return Response.json(buildAppState(db, integrations(), { baseUrl: siteUrl(req), path, email }));
});
