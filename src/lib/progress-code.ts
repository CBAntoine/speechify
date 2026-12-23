/**
 * Packs a list of found secrets into a short code that fits in a link, so progress
 * can move between devices with no account and no database.
 *
 * Each id becomes a 4-character hash (24 bits). Codes keep working when pins are
 * added, removed or reordered; an id we no longer have is simply skipped.
 *
 * Pure on purpose, so Node's test runner can load it as is.
 */

import { pointKey } from "./point-key.ts";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** FNV-1a folded to 24 bits, written as four URL-safe characters. */
export function shortHash(id: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h = (h ^ (h >>> 24)) & 0xffffff;
  return ALPHABET[(h >>> 18) & 63] + ALPHABET[(h >>> 12) & 63] + ALPHABET[(h >>> 6) & 63] + ALPHABET[h & 63];
}

export function encodeFound(ids: Iterable<string>): string {
  return [...new Set([...ids].map(shortHash))].sort().join("");
}

const itemsOf = (set: string, n: number) => Array.from({ length: n }, (_, i) => pointKey(set, i));

/** A finished set travels as one tick instead of a hundred, so everything still fits in a link. */
export function packSets(found: ReadonlySet<string>, sizes: ReadonlyMap<string, number>): string[] {
  const whole = new Set([...sizes].filter(([set, n]) => n > 0 && found.has(set) && itemsOf(set, n).every((k) => found.has(k))).map(([set]) => set));
  return [...found].filter((id) => !id.includes("/") || !whole.has(id.split("/")[0]));
}
/** And back: a set that arrives without any of its items was finished. */
export function unpackSets(ids: readonly string[], sizes: ReadonlyMap<string, number>): string[] {
  const out = new Set(ids);
  const started = new Set(ids.filter((id) => id.includes("/")).map((id) => id.split("/")[0]));
  for (const [set, n] of sizes) if (out.has(set) && !started.has(set)) for (const k of itemsOf(set, n)) out.add(k);
  return [...out];
}

/** Ids from `known` that the code marks as found. Null when the code isn't one of ours. */
export function decodeFound(code: string, known: Iterable<string>): string[] | null {
  if (!code || code.length % 4 || code.length > 12000 || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
  const marked = new Set<string>();
  for (let i = 0; i < code.length; i += 4) marked.add(code.slice(i, i + 4));
  return [...known].filter((id) => marked.has(shortHash(id)));
}
