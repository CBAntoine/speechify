import { assertNamed, HttpError, route, type IdParams } from "@/lib/http";
import { findContactEmail } from "@/lib/prospecting/find-email";
import { addActivity, getLead, updateLead } from "@/lib/repo";

// Find the email address to write to this business: its website first, then
// (with Firecrawl connected) pages built with JavaScript and a web search.
// The best address is saved on the lead when it has none.

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const POST = route(async (_req: Request, { params }: IdParams) => {
  const lead = await getLead((await params).id);
  if (!lead) throw new HttpError(404, "Lead not found");
  assertNamed(lead);
  const r = await findContactEmail({ website: lead.website, name: lead.name, city: lead.city, deadline: Date.now() + 100_000 });
  let saved = lead;
  if (!lead.email && r.best) {
    saved = await updateLead(lead.id, { email: r.best });
    await addActivity({ kind: "lead", text: `Found ${lead.name}'s email (${r.emails[0]?.where ?? "their website"})`, leadId: lead.id });
  }
  return Response.json({ lead: saved, emails: r.emails, best: r.best ?? null, looked: r.looked, note: r.note ?? null, saved: saved !== lead });
});
