import { HttpError, readBody, route, type IdParams } from "@/lib/http";
import { broadcastAudience, cancelBroadcast, deleteBroadcast, pace, saveBroadcast, startBroadcast, testBroadcast } from "@/lib/mail/broadcasts";
import { mailState } from "@/lib/mail/store";
import { siteUrl } from "@/lib/site";

// One newsletter: how many it reaches and how long that takes (GET), edit
// (PATCH), delete (DELETE), and send, test or stop it (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = route(async (_req: Request, { params }: IdParams) => {
  const id = (await params).id;
  const broadcast = (await mailState()).broadcasts.find((b) => b.id === id);
  if (!broadcast) throw new HttpError(404, "Newsletter not found");
  const reach = (await broadcastAudience(broadcast.list)).length;
  return Response.json({ broadcast, reach, pace: await pace(reach) });
});

export const PATCH = route(async (req: Request, { params }: IdParams) => {
  const b = await readBody<{ name?: string; subject?: string; body?: string; list?: string }>(req);
  return Response.json({ broadcast: await saveBroadcast({ id: (await params).id, ...b }, "user") });
});

export const DELETE = route(async (_req: Request, { params }: IdParams) => {
  await deleteBroadcast((await params).id);
  return Response.json({ ok: true });
});

export const POST = route(async (req: Request, { params }: IdParams) => {
  const id = (await params).id;
  const b = await readBody<{ action?: string; sendAt?: string; to?: string }>(req);
  if (b.action === "send") return Response.json({ broadcast: await startBroadcast(id, b.sendAt) });
  if (b.action === "cancel") return Response.json({ broadcast: await cancelBroadcast(id) });
  if (b.action === "test") {
    const m = await testBroadcast(id, b.to, siteUrl(req));
    return Response.json({ sentTo: m.toEmail, status: m.status });
  }
  throw new HttpError(400, "action is send, test or cancel");
});
