import { HttpError, readBody, route, type IdParams } from "@/lib/http";
import { markThread, replyToThread } from "@/lib/mail/actions";
import { getThread } from "@/lib/mail/store";
import type { MailAttachmentRef } from "@/lib/mail/types";
import { siteUrl } from "@/lib/site";

// One conversation: read it (GET), reply (POST), mark it answered (PATCH).

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = route(async (_req: Request, { params }: IdParams) => {
  const t = await getThread((await params).id);
  if (!t) throw new HttpError(404, "Conversation not found");
  return Response.json({ thread: t });
});

export const POST = route(async (req: Request, { params }: IdParams) => {
  const b = await readBody<{ text?: string; sendAt?: string; attachments?: MailAttachmentRef[]; cc?: string[] }>(req);
  const message = await replyToThread((await params).id, { text: b.text ?? "", sendAt: b.sendAt, attachments: b.attachments, cc: b.cc }, "user", siteUrl(req));
  return Response.json({ message: { ...message, token: undefined } });
});

export const PATCH = route(async (req: Request, { params }: IdParams) => {
  const b = await readBody<{ status?: string }>(req);
  if (b.status !== "new" && b.status !== "handled") throw new HttpError(400, "status is new or handled");
  return Response.json({ thread: await markThread((await params).id, b.status) });
});
