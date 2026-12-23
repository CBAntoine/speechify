/** The quick answers about the game, for their page and for the guide. */
import basicsJson from "@data/basics.json";
import { locationById } from "./data";
import type { Basic, BasicsFile } from "./types";

export { BASICS_PAGE } from "./basics.ts";

export const BASICS = basicsJson as BasicsFile;

/** Where an answer is on the map: "airports-and-airstrips/1" is one place out of that set. */
export const spotsOf = (x: Basic): { href: string; name: string }[] =>
  (x.pins ?? []).flatMap((pin) => {
    const [id, n] = pin.split("/");
    const l = locationById(id);
    if (!l) return [];
    const one = n === undefined ? undefined : l.points?.[Number(n)];
    return [{ href: `/locations/${id}`, name: one?.name ?? l.name.replace(/:.*/, "") }];
  });
