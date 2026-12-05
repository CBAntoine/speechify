import { HttpError, readBody, route, type IdParams } from "@/lib/http";
import { listContacts } from "@/lib/mail/contacts";
import { deleteSequence, enroll, listEnrollments, saveSequence, type EnrollPerson } from "@/lib/mail/sequences";
import { mailState } from "@/lib/mail/store";
import { normEmail } from "@/lib/mail/text";
import { readDb } from "@/lib/store";

// One sequence: who's in it (GET), edit or pause (PATCH), delete (DELETE),
// and put people in it (POST): addresses, leads, or a whole list.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = route(async (_req: Request, { params }: IdParams) => {
  const id = (await params).id;
  const sequence = (await mailState()).sequences.find((s) => s.id === id);
  if (!sequence) throw new HttpError(404, "Sequence not found");
  return Response.json({ sequence, people: await listEnrollments(id) });
});

export const PATCH = route(async (req: Request, { params }: IdParams) => {
  const b = await readBody<{ name?: string; steps?: unknown; mode?: "auto" | "approve"; paused?: boolean }>(req);
  return Response.json({ sequence: await saveSequence({ id: (await params).id, ...b }, "user") });
});

export const DELETE = route(async (_req: Request, { params }: IdParams) => Response.json(await deleteSequence((await params).id)));

export const POST = route(async (req: Request, { params }: IdParams) => {
  const id = (await params).id;
  const b = await readBody<{ people?: EnrollPerson[]; leadIds?: string[]; list?: string; startAt?: string }>(req);
  const people: EnrollPerson[] = [...(b.people ?? [])];
  if (b.leadIds?.length) {
    const db = await readDb();
    for (const leadId of b.leadIds) {
      const lead = db.leads.find((l) => l.id === leadId);
      if (lead?.email) people.push({ email: normEmail(lead.email), name: lead.contactName, leadId: lead.id });
    }
  }
  if (b.list) {
    const { contacts } = await listContacts({ list: b.list, limit: 1000 });
    for (const c of contacts) people.push({ email: c.email, name: c.name, leadId: c.leadId });
  }
  if (!people.length) throw new HttpError(400, "Nobody to add: pick leads with an email address, a list, or type addresses");
  const r = await enroll(id, people, "user", b.startAt);
  return Response.json({ enrolled: r.enrolled.length, skipped: r.skipped });
});
