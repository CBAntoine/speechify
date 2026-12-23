/**
 * Short links for maps we prepare for somebody. The map sits on our site as a locked file;
 * the key is after the # in the link, a part browsers never send, so only people with the
 * link can open it. scripts/lock-map.mjs makes the files, PreviewMap opens them.
 *
 * Pure on purpose (no aliases, no DOM) so Node's test runner can load it.
 */
const SHORT = /^([a-z0-9]{8})\.([\w-]{22})$/;

export const lockedFile = (id: string) => `/p/${id}.bin`;

/** The two halves of a short link, or null if the text after the # is something else. */
export function readShort(hash: string): { id: string; key: string } | null {
  const m = SHORT.exec(hash);
  return m ? { id: m[1], key: m[2] } : null;
}

const toText = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const toBytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/**
 * Locks a packed map. The file is safe to publish; `key` isn't stored anywhere.
 * Give it the two halves of a link you've already sent, and that link opens the new map.
 */
export async function lock(packed: string, same?: { id: string; key: string } | null): Promise<{ id: string; key: string; file: Uint8Array }> {
  const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
  const raw = same ? toBytes(same.key) : random(16);
  const iv = random(12);
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, toBytes(packed)));
  const file = new Uint8Array(iv.length + locked.length);
  file.set(iv);
  file.set(locked, iv.length);
  const id = same?.id ?? [...random(8)].map((b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
  return { id, key: toText(raw), file };
}

/** The packed map again, or null for a wrong key or a damaged file. */
export async function unlock(file: ArrayBuffer | Uint8Array<ArrayBuffer>, key: string): Promise<string | null> {
  try {
    const bytes = new Uint8Array(file);
    const opener = await crypto.subtle.importKey("raw", toBytes(key), "AES-GCM", false, ["decrypt"]);
    return toText(new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, opener, bytes.slice(12))));
  } catch {
    return null;
  }
}
