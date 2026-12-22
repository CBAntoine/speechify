import realJson from "@data/real-life.json";
import { placeByName } from "./data";
import { normalize } from "./find.ts";
import { REAL_NAMES } from "./real-names.ts";
import type { PlaceFocus } from "./map-store";
import type { MapLocation, RealPlace, RegionId } from "./types";

/** Real places in Florida that the game borrows, at their real coordinates. */
export const REAL_PLACES = realJson as RealPlace[];

/** The page that lists them all. */
export const REAL_PAGE = "/gta-6-real-life-locations";

const byId = new Map(REAL_PLACES.map((p) => [p.id, p]));
export const realById = (id: string | null | undefined): RealPlace | undefined => (id ? byId.get(id) : undefined);

const plain = (name: string) => normalize(name).replace(/^the /, "");
const twins = new Map(REAL_PLACES.map((p) => [plain(p.inGame), p]));
const areas = new Map(REAL_NAMES.map(([game, real]) => [plain(game), real]));

/** What an in-game place is in real life. A town is its real town; `place` is the pin that shows it best. */
export function realTwin(name: string | null | undefined): { text: string; place?: RealPlace } | null {
  const n = plain(name ?? "");
  const place = twins.get(n);
  const text = areas.get(n) ?? (place && realLabel(place));
  return text ? { text, place } : null;
}
/** The building a find is in or at. Being somewhere in a town isn't enough: that would point at one house in it. */
export const realTwinOf = (l: Pick<MapLocation, "name" | "place">) =>
  realTwin(l.name) ?? (l.place && placeByName(l.place)?.type === "landmark" ? realTwin(l.place) : null);

/** "Colony Hotel, Miami Beach", or just "Dock Street, Cedar Key" when the name already says where. */
export const realLabel = (p: RealPlace) => (plain(p.real).includes(plain(p.city)) ? p.real : `${p.real}, ${p.city}`);

/** How sure we are that the two are the same place. */
export const REAL_CONFIDENCE: Record<RealPlace["confidence"], { label: string; help: string }> = {
  confirmed: { label: "Clear match", help: "Several outlets agree, or it's unmistakable in the finished game." },
  reported: { label: "Likely match", help: "One outlet or a trailer comparison says so. Close, but not settled." },
  theory: { label: "Our guess", help: "Our own comparison. Nobody else has confirmed it." },
};

/** A real place by its real name: "the Clevelander", "Seven Mile Bridge". */
export const realByName = (name: string): RealPlace | undefined => {
  const n = plain(name);
  return REAL_PLACES.find((p) => [p.real, ...(p.says ?? [])].some((x) => plain(x) === n));
};

/** The real places behind one region of the game. */
export const realInRegion = (region: RegionId) => REAL_PLACES.filter((p) => placeByName(p.inGame)?.region === region);

/** The areas in page order, and what stands there in the game. */
export const REAL_AREAS: { name: string; inGame: string }[] = [
  { name: "Miami Beach", inGame: "Vice Beach" },
  { name: "Miami", inGame: "Vice City" },
  { name: "The Keys", inGame: "The Leonida Keys" },
  { name: "South Florida", inGame: "Hamlet, Grassrivers, Ambrosia and Leonard County" },
  { name: "Central Florida", inGame: "Parts of Capri, Port Gellhorn and Emerald Springs" },
  { name: "The Gulf coast", inGame: "Capri, Belpoint and Watson Bay" },
  { name: "The Panhandle", inGame: "Port Gellhorn" },
];

const query = (p: RealPlace) => p.maps ?? [p.real, p.address, p.city, "FL"].filter(Boolean).join(", ").replace(/ \(.*?\)/g, "");
/** Google Maps, looking at the place itself: photos, hours and reviews. */
export const googleUrl = (p: RealPlace) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query(p))}`;
/** Standing in the street outside it. */
export const streetViewUrl = (p: RealPlace) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${encodeURIComponent(`${p.lat},${p.lng}`)}`;

/** A real place as something the game map can fly to and explain. */
export const realFocus = (p: RealPlace): PlaceFocus => ({
  name: p.real,
  label: `${p.city}, Florida`,
  lng: p.lng,
  lat: p.lat,
  kind: "real",
  bbox: null,
  region: null,
  nearby: [],
  realId: p.id,
});
