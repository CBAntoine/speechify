"use client";

/** Progress measured against every find on the map. Pulls in the full list: for the map, not the guide pages. */
import { LOCATIONS } from "./data";
import { pointKey } from "./point-key.ts";
import { decodeFound } from "./progress-code.ts";
import { knowSet, progress } from "./progress";
import type { MapLocation } from "./types";

for (const l of LOCATIONS) knowSet(l.id, l.points?.length ?? 0);

/** Everything that can be ticked off, items of sets included. */
const allKeys = () => LOCATIONS.flatMap((l) => [l.id, ...(l.points ?? []).map((_, i) => pointKey(l.id, i))]);

/** Reads a progress code. Returns how many finds it holds that aren't here yet, or null if it's not valid. */
export function peekProgress(code: string): { ids: string[]; fresh: number } | null {
  const ids = decodeFound(code, allKeys());
  if (!ids) return null;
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
