/** The named places, unpacked. Big: pages import it on the server, the map only loads it when it's needed (named-places.ts). */
import raw from "@data/gazetteer.json";
import { PLACES } from "./data";
import { createGazetteer, type RawGazetteer } from "./gazetteer.ts";

export const GAZETTEER = createGazetteer(raw as unknown as RawGazetteer, PLACES);
