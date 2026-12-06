// The key in the address an outside scheduler calls to wake Rainmaker while
// the app is closed. It's made from the database's own secret address, so
// there's nothing for the owner to add to the hosting, and the app can tell
// a real call from a stranger's without asking (and waking) the database.
// Node's crypto only, so it's unit tested.

import { createHmac, timingSafeEqual } from "node:crypto";

/** The key for this deployment, or undefined when it has no database to make one from. */
export function backgroundKey(databaseUrl: string | undefined): string | undefined {
  if (!databaseUrl) return undefined;
  return createHmac("sha256", databaseUrl).update("rainmaker:background-check:v1").digest("base64url").slice(0, 32);
}

/** The key a call came with: "Authorization: Bearer …" or ?key=… in the address. */
export function givenKey(req: { headers: { get(name: string): string | null }; url: string }): string {
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  try {
    return new URL(req.url).searchParams.get("key") ?? "";
  } catch {
    return "";
  }
}

/** True when `given` is one of the keys that let a call in. Every key is compared, in the same time whichever matches. */
export function keyAccepted(given: string, keys: (string | undefined)[]): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  let ok = false;
  for (const k of keys) {
    if (!k) continue;
    const b = Buffer.from(k);
    if (a.length === b.length && timingSafeEqual(a, b)) ok = true;
  }
  return ok;
}

/**
 * The address a scheduler calls, without the site in front. `pass`: the
 * host's own pass for automated callers (Vercel's Protection Bypass for
 * Automation), which gets a call past its bot check when one is set.
 */
export function backgroundPath(key: string, pass?: string): string {
  return `/api/cron/tick?key=${encodeURIComponent(key)}${pass ? `&x-vercel-protection-bypass=${encodeURIComponent(pass)}` : ""}`;
}
