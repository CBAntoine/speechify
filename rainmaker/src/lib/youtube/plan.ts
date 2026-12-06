// Posting a finished video to the owner's YouTube channel: what's sent with
// the file, how the file travels in pieces, and plain words for whatever
// YouTube says back. No server imports, so it's unit tested.

import { descriptionWithCredits } from "../faceless/plan.ts";
import type { FacelessScene, FacelessVideo, YouTubePrivacy } from "../types.ts";

/** What Google is asked for: putting videos on the channel, and reading the channel's name. */
export const YT_UPLOAD_SCOPE = "https://www.googleapis.com/auth/youtube.upload";
export const YT_READ_SCOPE = "https://www.googleapis.com/auth/youtube.readonly";
export const YT_SCOPES: readonly string[] = [YT_UPLOAD_SCOPE, YT_READ_SCOPE];

/** YouTube takes a file in pieces whose size is a multiple of this (all but the last piece). */
export const GRAIN = 256 * 1024;
/** One piece, 4 MB: the hosting takes at most 4.5 MB in a single request. */
export const PIECE = 16 * GRAIN;
/** The largest file posted from here. A long video is a few hundred megabytes. */
export const MAX_FILE = 2 * 1024 * 1024 * 1024;
/** YouTube's limit for a title, in characters. */
export const TITLE_MAX = 100;
/** YouTube's limit for a description is 5,000 bytes; this leaves a little room. */
export const DESCRIPTION_MAX_BYTES = 4900;

export const PRIVACY: Record<YouTubePrivacy, { label: string; hint: string }> = {
  public: { label: "Public", hint: "Anyone can find and watch it." },
  unlisted: { label: "Unlisted", hint: "Only people you give the link to can watch it." },
  private: { label: "Private", hint: "Only you can watch it, until you change that in YouTube Studio." },
};

export const isPrivacy = (p: unknown): p is YouTubePrivacy => p === "public" || p === "unlisted" || p === "private";
export const PRIVACY_IDS: readonly YouTubePrivacy[] = ["public", "unlisted", "private"];

/** What the screens may know about the connection: never the key. */
export interface YouTubeView {
  /** The app has Google keys, so the owner can sign in. */
  keys: boolean;
  channel?: { id: string; title: string; handle?: string };
  /** Google stopped accepting the key: connect again. */
  error?: string;
  privacy: YouTubePrivacy;
  madeForKids: boolean;
}

/** Where the owner is sent to connect a channel; `back` is the video they were on. */
export const connectHref = (back?: string) => `/api/mail/google/start?for=youtube${back ? `&back=${encodeURIComponent(back)}` : ""}`;

/**
 * Scenes that could pass for real footage or real photos: YouTube asks to
 * be told about those ("altered or synthetic content"). Animation that's
 * plainly animation, stock photos and bold text don't need it.
 */
export function looksReal(v: Pick<FacelessVideo, "visuals" | "style">): boolean {
  return v.visuals === "ai" || (v.visuals === "animated" && v.style === "lifelike");
}

export interface PostOptions {
  privacy: YouTubePrivacy;
  madeForKids: boolean;
  /** Tell YouTube the video has realistic altered or synthetic scenes. */
  synthetic: boolean;
}

/** The options a video is posted with when the owner hasn't changed any. */
export function defaultPost(v: Pick<FacelessVideo, "visuals" | "style">, saved?: { privacy?: YouTubePrivacy; madeForKids?: boolean }): PostOptions {
  return { privacy: isPrivacy(saved?.privacy) ? saved.privacy : "public", madeForKids: Boolean(saved?.madeForKids), synthetic: looksReal(v) };
}

// YouTube refuses angle brackets in a title, a description or a tag.
const noAngles = (s: string) => s.replace(/[<>]/g, " ");
const utf8 = new TextEncoder();
const bytes = (s: string) => utf8.encode(s).length;

/** Cut to at most `max` bytes without splitting a character. */
export function cutBytes(text: string, max: number): string {
  if (bytes(text) <= max) return text;
  let out = "";
  let used = 0;
  for (const ch of text) {
    const n = bytes(ch);
    if (used + n > max) break;
    out += ch;
    used += n;
  }
  return out.trimEnd();
}

export function youtubeTitle(title: string): string {
  let t = noAngles(title).replace(/\s+/g, " ").trim();
  // 100 characters as YouTube counts them; an emoji counts as two.
  while (t.length > TITLE_MAX) t = [...t].slice(0, -1).join("");
  return t.trim() || "Untitled video";
}

export function youtubeDescription(description: string, scenes: Pick<FacelessScene, "image">[]): string {
  const body = noAngles(description).trim();
  const whole = noAngles(descriptionWithCredits(description, scenes));
  if (bytes(whole) <= DESCRIPTION_MAX_BYTES) return whole;
  // Too long: shorten the words and keep the photographers' credit at the end.
  const credit = whole.slice(body.length);
  return `${cutBytes(body, Math.max(0, DESCRIPTION_MAX_BYTES - bytes(credit)))}${credit}`;
}

/** YouTube allows 500 characters of tags in all, counting a comma between each and quotes around any with a space. */
export function youtubeTags(tags: string[]): string[] {
  const out: string[] = [];
  let used = 0;
  for (const raw of tags) {
    const t = noAngles(String(raw ?? "")).replace(/[,"]/g, " ").replace(/^#+/, "").replace(/\s+/g, " ").trim();
    if (!t || t.length > 60 || out.some((x) => x.toLowerCase() === t.toLowerCase())) continue;
    const cost = t.length + (t.includes(" ") ? 2 : 0) + (out.length ? 1 : 0);
    if (used + cost > 450) break;
    out.push(t);
    used += cost;
  }
  return out;
}

export interface YouTubeMeta {
  snippet: { title: string; description: string; tags: string[]; categoryId: string };
  status: { privacyStatus: YouTubePrivacy; selfDeclaredMadeForKids: boolean; containsSyntheticMedia: boolean };
}

/** What goes to YouTube with the file. Category 22 is "People & Blogs", YouTube's own default. */
export function youtubeMeta(v: Pick<FacelessVideo, "title" | "description" | "tags" | "scenes">, o: PostOptions): YouTubeMeta {
  return {
    snippet: { title: youtubeTitle(v.title), description: youtubeDescription(v.description, v.scenes), tags: youtubeTags(v.tags), categoryId: "22" },
    status: { privacyStatus: o.privacy, selfDeclaredMadeForKids: o.madeForKids, containsSyntheticMedia: o.synthetic },
  };
}

/** Where a posted video can be watched. A vertical video of a minute or so plays as a Short. */
export function watchUrl(youtubeId: string, length: FacelessVideo["length"]): string {
  const id = encodeURIComponent(youtubeId);
  return length === "short" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
}

export const studioUrl = (youtubeId: string) => `https://studio.youtube.com/video/${encodeURIComponent(youtubeId)}/edit`;

// ── The file, in pieces ─────────────────────────────────────

/** The kind of file to tell YouTube it's getting. */
export function uploadType(type: unknown): string {
  const t = typeof type === "string" ? type.split(";")[0].trim().toLowerCase() : "";
  return /^video\/[a-z0-9.+-]{2,30}$/.test(t) ? t : "application/octet-stream";
}

/** Why a file can't be posted, or nothing when it can. */
export function fileProblem(size: unknown): string | undefined {
  if (typeof size !== "number" || !Number.isInteger(size) || size <= 0) return "There's no video file to post. Make the video again.";
  if (size > MAX_FILE) return `This file is ${(size / 1e9).toFixed(1)} GB, more than Rainmaker posts in one go (2 GB). Save it and upload it in YouTube Studio.`;
  return undefined;
}

/** How many pieces a file travels in. */
export const pieces = (size: number) => Math.max(1, Math.ceil(size / PIECE));

/**
 * Whether one piece may be sent on: it starts inside the file, fits in one
 * request, doesn't run past the end, and is a size YouTube takes (a multiple
 * of 256 KB, unless it's the last).
 */
export function pieceProblem(at: number, length: number, size: number): string | undefined {
  if (!Number.isInteger(at) || at < 0 || at >= size) return "That piece doesn't start inside the file.";
  if (!Number.isInteger(length) || length <= 0) return "That piece is empty.";
  if (length > PIECE) return "That piece is too big to send on.";
  if (at + length > size) return "That piece runs past the end of the file.";
  if (length % GRAIN !== 0 && at + length !== size) return "Only the last piece may be an odd size.";
  return undefined;
}

export const contentRange = (at: number, length: number, size: number) => `bytes ${at}-${at + length - 1}/${size}`;

/** How much of the file YouTube has, from the Range header of its "carry on" answer ("bytes=0-4194303"). */
export function receivedBytes(range: string | null | undefined): number {
  const m = /bytes=(\d+)-(\d+)/.exec(range ?? "");
  return m ? Number(m[2]) + 1 : 0;
}

// ── What YouTube says back, in plain words ──────────────────

export interface GoogleApiError {
  error?: { code?: number; message?: string; status?: string; errors?: { reason?: string; message?: string; domain?: string }[] };
}

export type YouTubeCode = "quota" | "limit" | "nochannel" | "api_disabled" | "permission" | "reconnect" | "invalid" | "rate" | "gone" | "busy" | "error";

export function youtubeProblem(status: number, data: GoogleApiError | undefined, during: "post" | "connect" = "post"): { text: string; code: YouTubeCode } {
  const e = data?.error ?? {};
  const reason = e.errors?.[0]?.reason ?? e.status ?? "";
  const msg = (e.message ?? "").replace(/<[^>]*>/g, "").trim();
  const all = `${reason} ${msg}`;
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(all) || /has not been used in project|it is disabled/i.test(msg))
    return { text: "YouTube Data API v3 is switched off in your Google Cloud project. Settings → Advanced in Rainmaker has the link to switch it on.", code: "api_disabled" };
  if (/youtubeSignupRequired/i.test(all))
    return { text: "This Google account has no YouTube channel yet. Open YouTube, tap your picture, choose Create a channel, then connect again.", code: "nochannel" };
  if (/uploadLimitExceeded/i.test(all)) return { text: "YouTube says this channel has posted as many videos as it allows for now. Try again tomorrow.", code: "limit" };
  if (/quotaExceeded|dailyLimitExceeded/i.test(all)) return { text: "YouTube's daily allowance for this app is used up. It starts again at midnight Pacific time, so post it tomorrow.", code: "quota" };
  if (/rateLimitExceeded|userRateLimitExceeded|RESOURCE_EXHAUSTED/i.test(all) || status === 429) return { text: "YouTube asked Rainmaker to slow down. Try again in a minute.", code: "rate" };
  if (status === 401 || /authError|UNAUTHENTICATED|invalid credentials/i.test(all))
    return { text: "Google stopped accepting the YouTube connection. Connect YouTube again in Faceless videos.", code: "reconnect" };
  if (/insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|PERMISSION_DENIED|forbidden/i.test(all) || status === 403)
    return { text: "YouTube didn't allow that. Connect YouTube again and tick every box Google shows.", code: "permission" };
  if (during === "post" && (status === 404 || status === 410)) return { text: "YouTube closed this upload before it finished. Post it again and it starts over.", code: "gone" };
  if (/invalidTitle/i.test(all)) return { text: "YouTube didn't accept the title. Shorten it or take out unusual symbols, then post again.", code: "invalid" };
  if (/invalidDescription/i.test(all)) return { text: "YouTube didn't accept the description. Shorten it or take out unusual symbols, then post again.", code: "invalid" };
  if (/invalidTags/i.test(all)) return { text: "YouTube didn't accept the tags. Remove a few, then post again.", code: "invalid" };
  if (status === 400) return { text: `YouTube didn't accept the video's details${msg ? `: ${msg}` : "."}`, code: "invalid" };
  if (status >= 500) return { text: "YouTube had a problem on its side. Try again in a moment.", code: "busy" };
  return { text: `YouTube error ${status}${msg ? `: ${msg}` : ""}`, code: "error" };
}

/** What the screen shows after Google sends the owner back (the ?youtube= in the address). */
export function connectResult(result: string | null | undefined, why?: string | null): { ok: boolean; text: string } | undefined {
  switch (result) {
    case "connected":
      return { ok: true, text: "YouTube is connected. Videos can be posted straight from here." };
    case "denied":
      return { ok: false, text: "Google wasn't given permission, so YouTube isn't connected. Tap Connect YouTube to try again." };
    case "expired":
      return { ok: false, text: "That sign-in took too long or was opened twice. Tap Connect YouTube to start again." };
    case "norefresh":
      return { ok: false, text: "Google didn't hand over a lasting key. Tap Connect YouTube again and choose Allow." };
    case "scope":
      return { ok: false, text: "Google showed boxes to tick and one was left empty. Tap Connect YouTube again and tick every box." };
    case "api_disabled":
      return { ok: false, text: "YouTube Data API v3 is switched off in your Google Cloud project. Settings → Advanced has the link to switch it on; then connect again." };
    case "nochannel":
      return { ok: false, text: "That Google account has no YouTube channel yet. Open YouTube, tap your picture, choose Create a channel, then connect again." };
    case "failed":
      return { ok: false, text: `YouTube couldn't be connected${why ? `: ${why}` : ". Try again in a moment."}` };
    default:
      return undefined;
  }
}
