import { HttpError, readBody, route, type IdParams } from "@/lib/http";
import { sendDraft } from "@/lib/mail/actions";
import { advanceEnrollment } from "@/lib/mail/store";
import { listDrafts, updateDraft } from "@/lib/repo";
import { siteUrl } from "@/lib/site";
import { readDb } from "@/lib/store";

// Approve and send. Email goes out from the owner's Gmail when it's
// connected (now, or at sendAt); everything else, and email without Gmail,
// is marked sent after the owner sends it themselves.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const POST = route(async (req: Request, { params }: IdParams) => {
  const id = (await params).id;
  const b = await readBody<{ manual?: boolean; to?: string; subject?: string; body?: string; sendAt?: string }>(req);
  const draft = (await listDrafts()).find((d) => d.id === id);
  if (!draft) throw new HttpError(404, "Draft not found");
  if (draft.status === "sent") throw new HttpError(409, "Already sent");
  const account = (await readDb()).mail?.account;
  const gmail = Boolean(account && !account.error);

  if (b.manual || draft.channel !== "email" || !gmail) {
    const subject = (b.subject ?? draft.subject ?? "").trim();
    const done = await updateDraft(id, {
      to: (b.to ?? draft.to ?? "").trim(),
      subject,
      body: (b.body ?? draft.body).trim(),
      status: "sent",
      sentAt: new Date().toISOString(),
      sentVia: "manual",
    });
    // A follow-up sent by hand still moves its sequence on.
    if (draft.enrollmentId) await advanceEnrollment({ enrollmentId: draft.enrollmentId, subject }).catch(() => undefined);
    return Response.json({ draft: done });
  }

  const r = await sendDraft(id, { to: b.to, subject: b.subject, body: b.body, sendAt: b.sendAt }, "user", { base: siteUrl(req) });
  return Response.json({ draft: r.draft, message: { id: r.message.id, status: r.message.status, sendAt: r.message.sendAt } });
});
