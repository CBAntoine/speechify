import "server-only";
import { notConnected } from "@/lib/setup";
import { readBrief, update } from "@/lib/store";
import { randomToken, seal, unseal } from "./seal";
import { upgradeMailState, type MailAccount } from "./types";

// The owner's Gmail, through Google's own API: sign-in with Google (OAuth,
// in "Personal" mode so it needs no review by Google), then sending and
// reading mail with the refresh token Rainmaker keeps sealed in its data.

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify";
const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const UPLOAD = "https://gmail.googleapis.com/upload/gmail/v1/users/me";

export class MailError extends Error {
  code: string;
  status?: number;
  constructor(message: string, code = "error", status?: number) {
    super(message);
    this.name = "MailError";
    this.code = code;
    this.status = status;
  }
}

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

const clientId = () => (process.env.GOOGLE_CLIENT_ID ?? "").trim();
const clientSecret = () => (process.env.GOOGLE_CLIENT_SECRET ?? "").trim();

export function callbackUrl(base: string): string {
  return `${base.replace(/\/+$/, "")}/api/mail/google/callback`;
}

/** Which Google connection a sign-in or a key is for. They share the app's Google keys and its return address. */
export type GoogleService = "gmail" | "youtube";

/**
 * Where the owner is sent to say yes. `scope` is what's asked for (Gmail by
 * default). `separate`: ask for exactly that and nothing granted before, so
 * the key that comes back is good for this one service only.
 */
export function authUrl(o: { base: string; state: string; challenge: string; hint?: string; scope?: string; separate?: boolean }): string {
  const u = new URL(AUTH);
  u.searchParams.set("client_id", clientId());
  u.searchParams.set("redirect_uri", callbackUrl(o.base));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", o.scope ?? GMAIL_SCOPE);
  // A refresh token, every time, so Rainmaker keeps working after today.
  u.searchParams.set("access_type", "offline");
  u.searchParams.set("prompt", "consent");
  if (!o.separate) u.searchParams.set("include_granted_scopes", "true");
  u.searchParams.set("state", o.state);
  u.searchParams.set("code_challenge", o.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  if (o.hint) u.searchParams.set("login_hint", o.hint);
  return u.toString();
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

function tokenErrorText(d: TokenResponse, service: GoogleService): string {
  switch (d.error) {
    case "invalid_grant":
      return service === "youtube"
        ? "Google says the YouTube connection was removed or has expired. Connect YouTube again in Faceless videos."
        : "Google says the Gmail connection was removed or has expired. Connect Gmail again in Email.";
    case "invalid_client":
    case "unauthorized_client":
      return "Google didn't accept this app's Google keys. Check the client ID and secret in Setup → Email.";
    case "redirect_uri_mismatch":
      return "The return address in Google doesn't match this app. Setup → Email shows the exact address to add.";
    default:
      return `Google sign-in failed${d.error_description ? `: ${d.error_description}` : d.error ? ` (${d.error})` : ""}`;
  }
}

async function tokenRequest(body: Record<string, string>, service: GoogleService = "gmail"): Promise<TokenResponse> {
  let res: Response;
  try {
    res = await fetch(TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body), signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new MailError("Couldn't reach Google. Try again in a moment.", "network");
  }
  const data = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !data.access_token) throw new MailError(tokenErrorText(data, service), data.error === "invalid_grant" ? "invalid_grant" : "token", res.status);
  return data;
}

export async function exchangeCode(code: string, verifier: string, base: string, service: GoogleService = "gmail"): Promise<{ refreshToken?: string; accessToken: string; expiresIn: number; scope: string }> {
  const t = await tokenRequest({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId(), client_secret: clientSecret(), redirect_uri: callbackUrl(base) }, service);
  return { refreshToken: t.refresh_token, accessToken: t.access_token!, expiresIn: t.expires_in ?? 3600, scope: t.scope ?? "" };
}

/**
 * A fresh hour-long key from a sealed lasting one. Null when it was sealed
 * with other Google keys (they were changed since), so it can't be opened.
 */
export async function refreshAccess(sealed: string, service: GoogleService): Promise<{ accessToken: string; expiresIn: number } | null> {
  const refresh = unseal(sealed, clientSecret());
  if (!refresh) return null;
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh, client_id: clientId(), client_secret: clientSecret() }, service);
  return { accessToken: t.access_token!, expiresIn: t.expires_in ?? 3600 };
}

/** Seal a short secret with this app's Google keys, the way the lasting key is sealed, and open it again. */
export function sealSecret(plain: string): string {
  return seal(plain, clientSecret());
}
export function openSecret(sealed: string): string | null {
  return unseal(sealed, clientSecret());
}

// Access tokens last an hour; keep one per server instance.
type Cached = { token: string; exp: number; for: string };
const g = globalThis as { __rmGmailToken?: Cached };

export function sealRefreshToken(refresh: string): string {
  return seal(refresh, clientSecret());
}

export function primeAccessToken(sealed: string, token: string, expiresIn: number) {
  g.__rmGmailToken = { token, exp: Date.now() + (expiresIn - 120) * 1000, for: sealed };
}

export async function markAccountError(message: string | undefined) {
  await update((db) => {
    db.mail = upgradeMailState(db.mail);
    if (db.mail.account) db.mail.account.error = message;
  });
}

/** The connected Gmail. Read from the brief: every Gmail call asks, so it mustn't load the whole document. */
export async function connectedAccount(): Promise<MailAccount | undefined> {
  return (await readBrief()).mail.account;
}

export async function accessToken(): Promise<string> {
  const acc = await connectedAccount();
  if (!acc) throw new MailError(notConnected("email"), "not_connected");
  if (!googleConfigured()) throw new MailError(notConnected("email"), "not_configured");
  const c = g.__rmGmailToken;
  if (c && c.for === acc.token && c.exp > Date.now()) return c.token;
  const refresh = unseal(acc.token, clientSecret());
  if (!refresh) {
    await markAccountError("The Google keys changed since Gmail was connected. Connect Gmail again in Email.");
    throw new MailError("The Google keys changed since Gmail was connected. Connect Gmail again in Email.", "reconnect");
  }
  try {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh, client_id: clientId(), client_secret: clientSecret() });
    primeAccessToken(acc.token, t.access_token!, t.expires_in ?? 3600);
    if (acc.error) await markAccountError(undefined);
    return t.access_token!;
  } catch (err) {
    if (err instanceof MailError && err.code === "invalid_grant") await markAccountError(err.message);
    throw err;
  }
}

interface GoogleApiError {
  error?: { code?: number; message?: string; status?: string; errors?: { reason?: string; message?: string }[] };
}

function gmailErrorText(status: number, data: GoogleApiError): { text: string; code: string } {
  const e = data.error ?? {};
  const reason = e.errors?.[0]?.reason ?? e.status ?? "";
  const msg = e.message ?? "";
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(`${reason} ${msg}`) || /has not been used|is disabled/i.test(msg))
    return { text: "The Gmail API is switched off in your Google Cloud project. Setup → Email has the link to switch it on.", code: "api_disabled" };
  if (/dailyLimitExceeded|quotaExceeded/i.test(reason) || /sending limit|daily user sending/i.test(msg)) return { text: "Gmail's daily sending limit was reached. Email goes out again tomorrow.", code: "gmail_limit" };
  if (/rateLimitExceeded|userRateLimitExceeded|RESOURCE_EXHAUSTED/i.test(reason) || status === 429) return { text: "Gmail asked Rainmaker to slow down. It tries again in a minute.", code: "rate" };
  if (/insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|PERMISSION_DENIED/i.test(reason) || status === 403)
    return { text: "Gmail didn't allow that. Connect Gmail again in Email and tick every box Google shows.", code: "permission" };
  if (status === 404) return { text: "Gmail couldn't find that message or conversation.", code: "not_found" };
  if (status === 400) return { text: `Gmail didn't accept the email${msg ? `: ${msg}` : ""}`, code: "invalid" };
  return { text: `Gmail error ${status}${msg ? `: ${msg}` : ""}`, code: "error" };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Call Gmail's API. Retries a refused token once (it may have just
 * expired), and a "slow down" or server error twice, except for sending,
 * where a retry after a server error could send the email twice.
 */
export async function gmailFetch<T>(path: string, init: { method?: string; body?: string; headers?: Record<string, string>; upload?: boolean; timeoutMs?: number; send?: boolean } = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const token = await accessToken();
    let res: Response;
    try {
      res = await fetch(`${init.upload ? UPLOAD : API}${path}`, {
        method: init.method ?? "GET",
        body: init.body,
        headers: { authorization: `Bearer ${token}`, ...(init.body && !init.upload ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(init.timeoutMs ?? 25_000),
      });
    } catch {
      if (!init.send && attempt < 2) {
        await sleep(700 * (attempt + 1));
        continue;
      }
      throw new MailError(init.send ? "Couldn't reach Gmail, so the email may not have gone out. Check Gmail's Sent folder before trying again." : "Couldn't reach Gmail. Try again in a moment.", "network");
    }
    if (res.status === 401 && attempt === 0) {
      g.__rmGmailToken = undefined;
      continue;
    }
    if ((res.status === 429 || (res.status >= 500 && !init.send)) && attempt < 2) {
      await sleep(900 * (attempt + 1));
      continue;
    }
    if (res.status === 204) return undefined as T;
    const data = (await res.json().catch(() => ({}))) as T & GoogleApiError;
    if (!res.ok) {
      const { text, code } = gmailErrorText(res.status, data);
      throw new MailError(text, code, res.status);
    }
    return data;
  }
}

// ── Gmail calls ──────────────────────────────────────────────

export interface GmailSent {
  id: string;
  threadId: string;
  labelIds?: string[];
}

/** Send a raw RFC 5322 email (up to 35 MB), optionally into a conversation. */
export async function sendRaw(raw: string, threadId?: string): Promise<GmailSent> {
  const boundary = `rm_part_${randomToken(9)}`;
  const body = [
    `--${boundary}`,
    "Content-Type: application/json; charset=UTF-8",
    "",
    JSON.stringify(threadId ? { threadId } : {}),
    `--${boundary}`,
    "Content-Type: message/rfc822",
    "",
    raw,
    `--${boundary}--`,
    "",
  ].join("\r\n");
  return gmailFetch<GmailSent>("/messages/send?uploadType=multipart", {
    method: "POST",
    upload: true,
    send: true,
    body,
    headers: { "content-type": `multipart/related; boundary=${boundary}` },
    timeoutMs: 90_000,
  });
}

/**
 * Right after Google says yes: the Gmail address, where its history starts,
 * and its "Send mail as" addresses, using the fresh access token.
 */
export async function describeAccount(token: string): Promise<{ email: string; historyId: string; sendAs: SendAs[] }> {
  const get = async <T>(path: string): Promise<T> => {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new MailError("Couldn't reach Gmail. Try again in a moment.", "network");
    }
    const data = (await res.json().catch(() => ({}))) as T & GoogleApiError;
    if (!res.ok) {
      const { text, code } = gmailErrorText(res.status, data);
      throw new MailError(text, code, res.status);
    }
    return data;
  };
  const profile = await get<{ emailAddress?: string; historyId?: string }>("/profile");
  if (!profile.emailAddress) throw new MailError("Gmail didn't say which address this is. Try connecting again.", "invalid");
  const sendAs = await get<{ sendAs?: SendAs[] }>("/settings/sendAs").then((r) => r.sendAs ?? [], () => [] as SendAs[]);
  return { email: profile.emailAddress.toLowerCase(), historyId: profile.historyId ?? "", sendAs };
}

export function getProfile(): Promise<{ emailAddress: string; historyId: string }> {
  return gmailFetch("/profile");
}

export interface SendAs {
  sendAsEmail: string;
  displayName?: string;
  replyToAddress?: string;
  signature?: string;
  isPrimary?: boolean;
  isDefault?: boolean;
  verificationStatus?: string;
}

export async function listSendAs(): Promise<SendAs[]> {
  return (await gmailFetch<{ sendAs?: SendAs[] }>("/settings/sendAs")).sendAs ?? [];
}

export interface HistoryPage {
  history?: { id: string; messagesAdded?: { message: { id: string; threadId: string; labelIds?: string[] } }[] }[];
  nextPageToken?: string;
  historyId?: string;
}

export function listHistory(startHistoryId: string, pageToken?: string): Promise<HistoryPage> {
  const q = new URLSearchParams({ startHistoryId, historyTypes: "messageAdded", maxResults: "500" });
  if (pageToken) q.set("pageToken", pageToken);
  return gmailFetch(`/history?${q}`);
}

export function listMessages(query: string, max = 100, pageToken?: string): Promise<{ messages?: { id: string; threadId: string }[]; nextPageToken?: string }> {
  const q = new URLSearchParams({ q: query, maxResults: String(max) });
  if (pageToken) q.set("pageToken", pageToken);
  return gmailFetch(`/messages?${q}`);
}

export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  historyId?: string;
  payload?: import("./text").GmailPart;
}

export function getMessage(id: string, format: "full" | "metadata" = "full", headers: string[] = []): Promise<GmailMessage> {
  const q = new URLSearchParams({ format });
  for (const h of headers) q.append("metadataHeaders", h);
  return gmailFetch(`/messages/${encodeURIComponent(id)}?${q}`);
}

export async function ensureLabel(name: string): Promise<string> {
  const list = await gmailFetch<{ labels?: { id: string; name: string }[] }>("/labels");
  const found = list.labels?.find((l) => l.name.toLowerCase() === name.toLowerCase());
  if (found) return found.id;
  const made = await gmailFetch<{ id: string }>("/labels", { method: "POST", body: JSON.stringify({ name, labelListVisibility: "labelShow", messageListVisibility: "show" }) });
  return made.id;
}

export function labelMessage(id: string, add: string[], remove: string[] = []): Promise<unknown> {
  return gmailFetch(`/messages/${encodeURIComponent(id)}/modify`, { method: "POST", body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove }) });
}

/** Ask Google to forget the connection (best effort). */
export async function revokeToken(sealed: string): Promise<void> {
  const refresh = unseal(sealed, clientSecret());
  if (!refresh) return;
  await fetch(`${REVOKE}?token=${encodeURIComponent(refresh)}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
}
