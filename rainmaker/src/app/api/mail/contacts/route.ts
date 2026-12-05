import { HttpError, readBody, route } from "@/lib/http";
import { addContacts, importContacts, listContacts, syncPipelineContacts, type ContactInput } from "@/lib/mail/contacts";
import { mailState } from "@/lib/mail/store";

// Contacts: the list (GET), and adding them: by hand, pasted or uploaded
// (CSV or one address per line), or from the pipeline and customers (POST).

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = route(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const [{ contacts, total }, { lists }] = await Promise.all([
    listContacts({ list: q.get("list") ?? undefined, search: q.get("q") ?? undefined, limit: Number(q.get("limit")) || 200 }),
    mailState(),
  ]);
  return Response.json({ contacts, total, lists });
});

export const POST = route(async (req: Request) => {
  const b = await readBody<{ contacts?: ContactInput[]; text?: string; list?: string; fromPipeline?: boolean }>(req);
  if (b.fromPipeline) return Response.json(await syncPipelineContacts());
  if (typeof b.text === "string") return Response.json(await importContacts(b.text, b.list));
  if (!Array.isArray(b.contacts) || !b.contacts.length) throw new HttpError(400, "Add at least one contact");
  const r = await addContacts(b.contacts, "manual", b.list);
  return Response.json({ added: r.added, updated: r.updated, skipped: r.skipped.length });
});
