/** The real places as a talking map of their own, for the page that lists them. */
import { REAL_PLACES, googleUrl } from "./real-life";
import type { TalkingMap } from "./tour-map";
import type { RealPlace } from "./types";

/** "The Rusty Anchor is this bar under a new name", with the in-game name put first when the text leaves it out. */
const lineOf = (p: RealPlace) => (p.match.includes(p.inGame.replace(/^The /, "")) ? p.match : `In the game it's ${p.inGame}. ${p.match}`);

export const REAL_MAP: TalkingMap = {
  slug: "gta-6-real-life",
  name: "GTA 6 in real life",
  town: "Florida",
  travel: "driving",
  start: ["Where is the Ocean View Hotel?", "What can I see in the Keys?", "Plan me a day in Miami Beach", "What is Ambrosia?"],
  places: REAL_PLACES.map((p) => ({
    id: p.id,
    name: p.real,
    says: [...new Set([p.inGame, p.inGame.replace(/^The /, ""), ...(p.says ?? [])])].filter((n) => n !== p.real),
    kind: p.kind,
    address: [p.address, p.city].filter(Boolean).join(", "),
    line: lineOf(p),
    tags: [p.city.toLowerCase(), "gta", "game", "vice city"],
    area: p.area,
    link: { label: "Photos and hours", url: googleUrl(p) },
    lng: p.lng,
    lat: p.lat,
  })),
};
