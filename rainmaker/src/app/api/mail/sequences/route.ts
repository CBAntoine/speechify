import { readBody, route } from "@/lib/http";
import { saveSequence } from "@/lib/mail/sequences";
import { mailState } from "@/lib/mail/store";

// Follow-up sequences: a few emails on a timer that stop when someone replies.

export const dynamic = "force-dynamic";

export const GET = route(async () => Response.json({ sequences: (await mailState()).sequences }));

export const POST = route(async (req: Request) => {
  const b = await readBody<{ name?: string; steps?: unknown; mode?: "auto" | "approve" }>(req);
  return Response.json({ sequence: await saveSequence({ name: b.name, steps: b.steps, mode: b.mode }, "user") });
});
