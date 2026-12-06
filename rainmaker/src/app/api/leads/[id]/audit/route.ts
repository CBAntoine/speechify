import { crawlSite } from "@/lib/prospecting/crawler";
import { ownSiteOf } from "@/lib/prospecting/own-site";
import { deriveSignals, scoreProspect } from "@/lib/prospecting/score";
import { getNiche } from "@/lib/niches";
import { getLead, updateLead } from "@/lib/repo";
import { HttpError, readBody, route, type IdParams } from "@/lib/http";

export const maxDuration = 60;

export const POST = route(async (req: Request, { params }: IdParams) => {
  const lead = await getLead((await params).id);
  if (!lead) throw new HttpError(404, "Lead not found");
  const b = await readBody<{ url?: string }>(req).catch(() => ({ url: undefined }));
  const url = b.url?.trim() || lead.website;
  const niche = getNiche(lead.niche);
  // Saved from Google with no website read: all that's kept is its ID, so there's nothing to work findings out from.
  if (!url && lead.source === "google_places") return Response.json({ lead });
  if (!url) {
    const base = { phone: lead.phone, rating: lead.rating, reviewCount: lead.reviewCount, booking: niche?.booking, retainerMid: niche?.retainerMid, source: lead.source };
    const signals = deriveSignals(base);
    return Response.json({ lead: await updateLead(lead.id, { signals, score: scoreProspect(base, signals) }) });
  }
  const read = await crawlSite(url);
  const audit = read.audit;
  // Saved from Google without a name, and now its own website could be read: the site says what it's called.
  const own = lead.unnamed ? ownSiteOf(read) : undefined;
  const base = { website: url, phone: lead.phone, rating: lead.rating, reviewCount: lead.reviewCount, booking: niche?.booking, retainerMid: niche?.retainerMid, audit, source: lead.source };
  const signals = deriveSignals(base);
  const updated = await updateLead(lead.id, {
    website: own?.website ?? url,
    audit,
    signals,
    score: scoreProspect(base, signals),
    email: lead.email ?? audit.emails[0],
    ...(own ? { name: own.name, phone: lead.phone ?? own.phone } : {}),
  });
  return Response.json({ lead: updated });
});
