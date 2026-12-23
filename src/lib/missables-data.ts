/** What each chapter closes for good, for its page, the map and the guide. */
import missablesJson from "@data/missables.json";
import { missOf as find } from "./missables.ts";
import type { MissableChapter, MissablesFile } from "./types";

export { MISSABLES_PAGE, missKey, missKeys } from "./missables.ts";

export const MISSABLES = missablesJson as MissablesFile;

/** The chapter that closes a find, when all of it goes. For the "Missable" badge. */
export const missableIn = (id: string): MissableChapter | undefined => find(MISSABLES, id)?.chapter ?? MISSABLES.chapters.find((c) => c.items.some((x) => x.also?.includes(id)));
