"use client";

/** Progress measured against every find on the map. Pulls in the full list: for the map, not the guide pages. */
import { LOCATIONS } from "./data";
import { goalKeys } from "./goal-logic.ts";
import { GOALS } from "./goals";
import { MISSABLES, missKeys } from "./missables-data";
import { pointKey } from "./point-key.ts";
import { decodeFound, unpackSets } from "./progress-code.ts";
import { knowSet, progress } from "./progress";
import type { MapLocation } from "./types";

const SIZES = new Map(LOCATIONS.map((l) => [l.id, l.points?.length ?? 0]));
for (const [id, items] of SIZES) knowSet(id, items);

/** Everything that can be ticked off: finds, items of sets, and the lines of the 100%, trophy and missable lists. */
const allKeys = () => [...LOCATIONS.flatMap((l) => [l.id, ...(l.points ?? []).map((_, i) => pointKey(l.id, i))]), ...goalKeys(GOALS), ...missKeys(MISSABLES)];

/** Reads a progress code. Returns how many ticks it holds that aren't here yet, or null if it's not valid. */
export function peekProgress(code: string): { ids: string[]; fresh: number } | null {
  const marked = decodeFound(code, allKeys());
  if (!marked) return null;
  const ids = unpackSets(marked, SIZES);
  const have = progress.get().found;
  return { ids, fresh: ids.filter((id) => !have.has(id)).length };
}

export interface Tally {
  found: number;
  total: number;
  pct: number;
}
const tallyOf = (found: number, total: number): Tally => ({ found, total, pct: total ? Math.round((found / total) * 100) : 0 });
export const overall = (found: ReadonlySet<string>) => tallyOf(LOCATIONS.filter((l) => found.has(l.id)).length, LOCATIONS.length);
/** How many items of a set are ticked, e.g. 12 of 20 murals. */
export const setTally = (l: MapLocation, found: ReadonlySet<string>): Tally | null =>
  l.points?.length ? tallyOf(l.points.filter((_, i) => found.has(pointKey(l.id, i))).length, l.points.length) : null;
