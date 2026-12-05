import { HttpError, readBody, route, type IdParams } from "@/lib/http";
import { cancelEmail } from "@/lib/mail/actions";
import { deliver, reschedule } from "@/lib/mail/send";
import { getMessage, K } from "@/lib/mail/store";
import type { MailEvent } from "@/lib/mail/types";
import { listRecs } from "@/lib/records";
import { siteUrl } from "@/lib/site";

// One email: what happened to it (GET), move or send a scheduled one now
// (PATCH), cancel it (DELETE).

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = route(async (_req: Request, { params }: IdParams) => {
  const id = (await params).id;
  const m = await getMessage(id);
  if (!m) throw new HttpError(404, "Email not found");
  const events = await listRecs<MailEvent>(K.event, { match: { messageId: id }, limit: 100 });
  const { token: _token, ...message } = m;
  return Response.json({ message, events });
});

export const PATCH = route(async (req: Request, { params }: IdParams) => {
  const id = (await params).id;
  const b = await readBody<{ sendAt?: string; sendNow?: boolean }>(req);
  if (b.sendNow) {
    const m = await deliver(id, { base: siteUrl(req) });
    return Response.json({ message: { ...m, token: undefined } });
  }
  if (!b.sendAt) throw new HttpError(400, "Say when to send it");
  const m = await reschedule(id, b.sendAt);
  return Response.json({ message: { ...m, token: undefined } });
});

export const DELETE = route(async (_req: Request, { params }: IdParams) => {
  const m = await cancelEmail((await params).id);
  return Response.json({ message: { ...m, token: undefined } });
});
