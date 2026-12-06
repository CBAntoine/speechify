import { placeDetails, placesEnabled } from "@/lib/prospecting/places";
import { validPlaceId } from "@/lib/prospecting/own-site";
import { getLead } from "@/lib/repo";
import { notConnected } from "@/lib/setup";
import { HttpError, route, type IdParams } from "@/lib/http";

// What Google says, right now, about a lead that was found on Google. Looked
// up by the ID that was kept, shown on the owner's screen with Google's
// credit, and never saved: Google's terms let an app keep the ID and nothing
// else.
export const dynamic = "force-dynamic";

export const GET = route(async (_req: Request, { params }: IdParams) => {
  const lead = await getLead((await params).id);
  if (!lead) throw new HttpError(404, "Lead not found");
  if (lead.source !== "google_places" || !validPlaceId(lead.sourceId)) throw new HttpError(404, "This lead didn't come from Google Maps");
  if (!placesEnabled()) throw new HttpError(409, notConnected("places"));
  let place;
  try {
    place = await placeDetails(lead.sourceId);
  } catch (err) {
    throw new HttpError(502, err instanceof Error ? err.message : "Google Maps didn't answer");
  }
  return Response.json({ place }, { headers: { "cache-control": "no-store" } });
});
