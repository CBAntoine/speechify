import { readBody, route } from "@/lib/http";
import { saveBroadcast } from "@/lib/mail/broadcasts";
import { mailState } from "@/lib/mail/store";

// Newsletters: one email to everyone on a list.

export const dynamic = "force-dynamic";

export const GET = route(async () => Response.json({ broadcasts: (await mailState()).broadcasts }));

export const POST = route(async (req: Request) => {
  const b = await readBody<{ name?: string; subject?: string; body?: string; list?: string }>(req);
  return Response.json({ broadcast: await saveBroadcast(b, "user") });
});
