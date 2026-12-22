/**
 * Packs a list of found secrets into a short code that fits in a link, so progress
 * can move between devices with no account and no database.
 *
 * Each id becomes a 4-character hash (24 bits). Codes keep working when pins are
 * added, removed or reordered; an id we no longer have is simply skipped.
 *
 * Pure on purpose, so Node's test runner can load it as is.
 */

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

/** Ids from `known` that the code marks as found. Null when the code isn't one of ours. */
export function decodeFound(code: string, known: Iterable<string>): string[] | null {
  if (!code || code.length % 4 || code.length > 8000 || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
  const marked = new Set<string>();
  for (let i = 0; i < code.length; i += 4) marked.add(code.slice(i, i + 4));
  return [...known].filter((id) => marked.has(shortHash(id)));
}
