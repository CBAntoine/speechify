import { LOCATIONS, isPlaced } from "./data";
import { haversineM, type LngLat } from "./geo-utils";

/** Ids of the finds around a point, nearest first. */
export function pinsNear(p: LngLat, km = 12): string[] {
  return LOCATIONS.filter(isPlaced)
    .map((l) => ({ id: l.id, d: haversineM(p, [l.lng, l.lat]) }))
    .filter((x) => x.d <= km * 1000)
    .sort((a, b) => a.d - b.d)
    .map((x) => x.id);
}
