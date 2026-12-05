import { readBody, route, type IdParams } from "@/lib/http";
import { stopEnrollment } from "@/lib/mail/sequences";
import { listDrafts, updateDraft } from "@/lib/repo";
import type { Draft } from "@/lib/types";

export const PATCH = route(async (req: Request, { params }: IdParams) => {
  const id = (await params).id;
  const b = await readBody<Partial<Pick<Draft, "subject" | "body" | "to" | "status">>>(req);
  const patch: Partial<Pick<Draft, "subject" | "body" | "to" | "status">> = {};
  if (typeof b.subject === "string") patch.subject = b.subject;
  if (typeof b.body === "string") patch.body = b.body;
  if (typeof b.to === "string") patch.to = b.to;
  if (b.status === "discarded" || b.status === "pending") patch.status = b.status;
  const before = patch.status === "discarded" ? (await listDrafts()).find((d) => d.id === id) : undefined;
  const draft = await updateDraft(id, patch);
  // Discarding a follow-up stops the follow-ups to that person.
  if (before?.enrollmentId && before.status === "pending") await stopEnrollment(before.enrollmentId, "You discarded a follow-up").catch(() => undefined);
  return Response.json({ draft });
});
