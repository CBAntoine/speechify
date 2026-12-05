// Small crypto helpers for mail: sealing the Gmail refresh token before it's
// stored, random tokens for links, and signatures for webhooks. Node's
// crypto only, so it's unit tested.

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function key(secret: string): Buffer {
  return createHash("sha256").update(`rainmaker-gmail-v1:${secret}`).digest();
}

const b64u = (b: Buffer) => b.toString("base64url");

/** AES-256-GCM with a key made from `secret` (the Google client secret). */
export function seal(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(secret), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${b64u(iv)}.${b64u(body)}.${b64u(c.getAuthTag())}`;
}

/** The sealed text, or null when it was sealed with another secret or changed. */
export function unseal(sealed: string, secret: string): string | null {
  const [v, iv, body, tag] = sealed.split(".");
  if (v !== "v1" || !iv || !body || !tag) return null;
  try {
    const d = createDecipheriv("aes-256-gcm", key(secret), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function randomToken(bytes = 12): string {
  return b64u(randomBytes(bytes));
}

/** The PKCE pair for Google sign-in. */
export function pkce(): { verifier: string; challenge: string } {
  const verifier = randomToken(48);
  return { verifier, challenge: b64u(createHash("sha256").update(verifier).digest()) };
}

export function hmacHex(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("hex");
}

export function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** "t=<seconds>,v1=<hex>" over "<seconds>.<body>", like Stripe's webhook signatures. */
export function signWebhook(secret: string, body: string, at = Math.floor(Date.now() / 1000)): string {
  return `t=${at},v1=${hmacHex(secret, `${at}.${body}`)}`;
}
