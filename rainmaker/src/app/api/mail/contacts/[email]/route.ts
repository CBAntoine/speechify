import { HttpError, readBody, route } from "@/lib/http";
import { deleteContact, editContact } from "@/lib/mail/contacts";
import { getContact, getSuppression, K } from "@/lib/mail/store";
import type { MailContact, MailMessage } from "@/lib/mail/types";
import { listRecs } from "@/lib/records";

// One contact: their emails and status (GET), edit (PATCH), remove (DELETE).

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ email: string }> };
const emailOf = async (params: Params["params"]) => decodeURIComponent((await params).email).trim().toLowerCase();

export const GET = route(async (_req: Request, { params }: Params) => {
  const email = await emailOf(params);
  const contact = await getContact(email);
  if (!contact) throw new HttpError(404, "Contact not found");
  const [messages, suppression] = await Promise.all([listRecs<MailMessage>(K.msg, { match: { toEmail: email }, limit: 50 }), getSuppression(email)]);
  return Response.json({
    contact,
    suppression: suppression ?? null,
    messages: messages.map(({ text, html: _h, token: _t, ...m }) => ({ ...m, preview: text.slice(0, 160) })),
  });
});

export const PATCH = route(async (req: Request, { params }: Params) => {
  const b = await readBody<Partial<Pick<MailContact, "name" | "company" | "phone" | "lists" | "props">>>(req);
  return Response.json({ contact: await editContact(await emailOf(params), b) });
});

export const DELETE = route(async (_req: Request, { params }: Params) => {
  await deleteContact(await emailOf(params));
  return Response.json({ ok: true });
});
