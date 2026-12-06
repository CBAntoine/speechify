import "server-only";
import type { Niche } from "@/lib/niches";
import { expandPlace } from "@/lib/regions";
import type { Prospect } from "@/lib/types";
import { notConnected } from "@/lib/setup";

// Google Places API (New): Text Search to find businesses, Place Details to
// look one up again by its ID. Needs GOOGLE_PLACES_API_KEY with the
// "Places API (New)" enabled.
//
// What comes back here is Google's, and Google's terms let an app keep only
// the place ID. So these results are for showing on screen (with the
// "Google Maps" credit) and for finding the business's own website; what gets
// saved or handed to an agent goes through ./own-site.ts first.

const FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.rating",
  "places.userRatingCount",
  "places.location",
  "places.googleMapsUri",
  "places.businessStatus",
  "places.primaryTypeDisplayName",
  "nextPageToken",
].join(",");

type PlacesResponse = {
  places?: {
    id: string;
    displayName?: { text: string };
    formattedAddress?: string;
    nationalPhoneNumber?: string;
    websiteUri?: string;
    rating?: number;
    userRatingCount?: number;
    location?: { latitude: number; longitude: number };
    googleMapsUri?: string;
    businessStatus?: string;
    primaryTypeDisplayName?: { text: string };
  }[];
  nextPageToken?: string;
  error?: { message?: string };
};

export function placesEnabled(): boolean {
  return Boolean(process.env.GOOGLE_PLACES_API_KEY);
}

/** What Google says about a place right now. For the screen only: never saved. */
export interface LivePlace {
  name?: string;
  address?: string;
  phone?: string;
  website?: string;
  rating?: number;
  reviews?: number;
  mapsUrl?: string;
  closed?: "for now" | "for good";
}

const DETAIL_FIELDS = ["id", "displayName", "formattedAddress", "nationalPhoneNumber", "websiteUri", "rating", "userRatingCount", "googleMapsUri", "businessStatus"].join(",");

/** Look a place up again by the ID that was kept. Null when Google no longer lists it. */
export async function placeDetails(placeId: string): Promise<LivePlace | null> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) throw new Error(notConnected("places"));
  const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
    headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": DETAIL_FIELDS },
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  const data = (await res.json().catch(() => ({}))) as NonNullable<PlacesResponse["places"]>[number] & { error?: { message?: string; status?: string } };
  if (res.status === 404 || data.error?.status === "NOT_FOUND") return null;
  if (!res.ok) throw new Error(`Google Maps lookup failed: ${data.error?.message ?? `HTTP ${res.status}`}`);
  return {
    name: data.displayName?.text,
    address: data.formattedAddress,
    phone: data.nationalPhoneNumber,
    website: data.websiteUri,
    rating: data.rating,
    reviews: data.userRatingCount,
    mapsUrl: data.googleMapsUri,
    closed: data.businessStatus === "CLOSED_PERMANENTLY" ? "for good" : data.businessStatus === "CLOSED_TEMPORARILY" ? "for now" : undefined,
  };
}

export async function searchPlaces(params: {
  niche: Niche;
  location: string;
  limit: number;
  /** Search around a point (the phone's location) instead of a named place. */
  near?: { lat: number; lon: number; radiusKm: number };
}): Promise<Prospect[]> {
  const key = process.env.GOOGLE_PLACES_API_KEY;
  if (!key) throw new Error(notConnected("places"));
  // "London, ON" → "London, Ontario, Canada", with Canada as the region, so
  // Google doesn't pick another country's London.
  const place = expandPlace(params.location);
  const out: Prospect[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 3 && out.length < params.limit; page++) {
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": FIELDS,
      },
      body: JSON.stringify({
        textQuery: params.near ? params.niche.query : `${params.niche.query} in ${place.query}`,
        pageSize: 20,
        ...(place.countryCode && !params.near ? { regionCode: place.countryCode.toUpperCase() } : {}),
        ...(params.near
          ? { locationBias: { circle: { center: { latitude: params.near.lat, longitude: params.near.lon }, radius: Math.min(50_000, params.near.radiusKm * 1000) } } }
          : {}),
        ...(pageToken ? { pageToken } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json()) as PlacesResponse;
    if (!res.ok) throw new Error(`Google Places search failed: ${data.error?.message ?? `HTTP ${res.status}`}`);
    for (const p of data.places ?? []) {
      if (p.businessStatus === "CLOSED_PERMANENTLY") continue;
      out.push({
        key: `gp:${p.id}`,
        name: p.displayName?.text ?? "Unnamed business",
        niche: params.niche.id,
        category: p.primaryTypeDisplayName?.text,
        address: p.formattedAddress,
        phone: p.nationalPhoneNumber,
        website: p.websiteUri,
        mapsUrl: p.googleMapsUri,
        lat: p.location?.latitude,
        lon: p.location?.longitude,
        rating: p.rating,
        reviewCount: p.userRatingCount ?? 0,
        source: "google_places",
        sourceId: p.id,
      });
    }
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }
  return out.slice(0, params.limit);
}
