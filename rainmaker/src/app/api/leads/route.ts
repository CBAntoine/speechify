import { createLead, listLeads, saveProspects } from "@/lib/repo";
import { readOwnSites } from "@/lib/prospecting/search";
import { HttpError, readBody, route } from "@/lib/http";
import type { Lead, Prospect } from "@/lib/types";

// Saving results from Google may read a few websites first (see below).
export const maxDuration = 60;

const words = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : undefined);

export const GET = route(async () => Response.json({ leads: await listLeads() }));

export const POST = route(async (req: Request) => {
  const b = await readBody<{ prospects?: Prospect[]; what?: string; where?: string; lead?: Partial<Lead> & { name?: string } }>(req);
  if (Array.isArray(b.prospects)) {
    const list = b.prospects.slice(0, 100).filter((p) => p && typeof p === "object" && typeof p.key === "string");
    // A business found on Google is saved as what its own website says, so read
    // the sites the search didn't get to. What Google said about it isn't kept.
    await readOwnSites(list, Date.now() + 25_000);
    const res = await saveProspects(list, { createdBy: "user", what: words(b.what), where: words(b.where) });
    return Response.json(res);
  }
  if (b.lead?.name?.trim()) {
    const lead = await createLead({ ...b.lead, name: b.lead.name.trim() });
    return Response.json({ lead });
  }
  throw new HttpError(400, "Send prospects or a lead with a name");
});
