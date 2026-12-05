import { HttpError, readBody, route } from "@/lib/http";
import { K, stopEnrollments, suppress, unsuppress } from "@/lib/mail/store";
import { isEmail, normEmail } from "@/lib/mail/text";
import type { MailSuppression } from "@/lib/mail/types";
import { listRecs } from "@/lib/records";

// The do-not-email list: who unsubscribed, bounced, asked to stop, or was
// added by hand. Rainmaker never emails them (receipts excepted, unless the
// address bounced).

export const dynamic = "force-dynamic";

export const GET = route(async () => Response.json({ suppressions: await listRecs<MailSuppression>(K.supp, { limit: 2000 }) }));

export const POST = route(async (req: Request) => {
  const b = await readBody<{ email?: string; note?: string }>(req);
  const email = normEmail(b.email);
  if (!isEmail(email)) throw new HttpError(400, "That isn't an email address");
  await suppress(email, "manual", b.note?.slice(0, 200));
  await stopEnrollments(email, "Added to the do-not-email list");
  return Response.json({ ok: true });
});

export const DELETE = route(async (req: Request) => {
  const email = normEmail(new URL(req.url).searchParams.get("email") ?? "");
  if (!isEmail(email)) throw new HttpError(400, "Which address?");
  await unsuppress(email);
  return Response.json({ ok: true });
});
