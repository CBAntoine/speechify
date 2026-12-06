import "server-only";
import { googleConfigured, MailError, refreshAccess } from "@/lib/mail/google";
import { readBrief, update } from "@/lib/store";
import type { YouTubeAccount } from "@/lib/types";
import { contentRange, receivedBytes, youtubeProblem, type GoogleApiError, type YouTubeCode, type YouTubeMeta } from "./plan";

// The owner's YouTube channel, through Google's own API: the channel's name
// when it's connected, and a video sent to it in pieces ("resumable upload").
// The lasting key is kept sealed in the app's data, like Gmail's, and the
// hour-long key made from it never leaves this server.

const CHANNELS = "https://www.googleapis.com/youtube/v3/channels";
const UPLOAD = "https://www.googleapis.com/upload/youtube/v3/videos";

type Code = YouTubeCode | "not_connected" | "network";

/** What each kind of problem is as an HTTP answer. */
const STATUS: Record<Code, number> = {
  quota: 429,
  limit: 429,
  rate: 429,
  nochannel: 409,
  api_disabled: 403,
  permission: 403,
  reconnect: 409,
  not_connected: 409,
  invalid: 400,
  gone: 410,
  busy: 502,
  network: 502,
  error: 502,
};

export class YouTubeError extends Error {
  code: Code;
  status: number;
  constructor(message: string, code: Code = "error") {
    super(message);
    this.name = "YouTubeError";
    this.code = code;
    this.status = STATUS[code] ?? 502;
  }
}

const NOT_CONNECTED = "YouTube isn't connected yet. Connect it in Faceless videos.";

/** The connected channel. Read from the brief: every piece of a video asks, so it mustn't load the whole document. */
export async function youtubeAccount(): Promise<YouTubeAccount | undefined> {
  return (await readBrief()).youtube.account;
}

// Access keys last an hour; keep one per server instance.
type Cached = { token: string; exp: number; for: string };
const g = globalThis as { __rmYouTubeToken?: Cached };

export function primeYouTubeToken(sealed: string, token: string, expiresIn: number) {
  g.__rmYouTubeToken = { token, exp: Date.now() + (expiresIn - 120) * 1000, for: sealed };
}

export function forgetYouTubeToken() {
  g.__rmYouTubeToken = undefined;
}

async function markError(message: string | undefined) {
  await update((db) => {
    if (db.youtube?.account) db.youtube.account.error = message;
  });
}

export async function youtubeToken(): Promise<string> {
  const acc = await youtubeAccount();
  if (!acc || !googleConfigured()) throw new YouTubeError(NOT_CONNECTED, "not_connected");
  const c = g.__rmYouTubeToken;
  if (c && c.for === acc.token && c.exp > Date.now()) return c.token;
  let fresh: Awaited<ReturnType<typeof refreshAccess>>;
  try {
    fresh = await refreshAccess(acc.token, "youtube");
  } catch (err) {
    if (err instanceof MailError && err.code === "invalid_grant") {
      await markError(err.message);
      throw new YouTubeError(err.message, "reconnect");
    }
    throw new YouTubeError(err instanceof Error ? err.message : String(err), err instanceof MailError && err.code === "network" ? "network" : "error");
  }
  if (!fresh) {
    const text = "The Google keys changed since YouTube was connected. Connect YouTube again in Faceless videos.";
    await markError(text);
    throw new YouTubeError(text, "reconnect");
  }
  primeYouTubeToken(acc.token, fresh.accessToken, fresh.expiresIn);
  if (acc.error) await markError(undefined);
  return fresh.accessToken;
}

async function call(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    // "manual": YouTube answers a piece with 308 ("carry on"), which mustn't be followed like a redirect.
    return await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new YouTubeError("Couldn't reach YouTube. Check your connection and try again.", "network");
  }
}

async function problem(res: Response, during: "post" | "connect" = "post"): Promise<YouTubeError> {
  const data = (await res.json().catch(() => ({}))) as GoogleApiError;
  const p = youtubeProblem(res.status, data, during);
  return new YouTubeError(p.text, p.code);
}

/** Right after Google says yes: which channel this is, using the fresh key. */
export async function describeChannel(token: string): Promise<{ channelId: string; channelTitle: string; handle?: string }> {
  const res = await call(`${CHANNELS}?part=snippet&mine=true`, { headers: { authorization: `Bearer ${token}` } }, 20_000);
  if (!res.ok) throw await problem(res, "connect");
  const data = (await res.json().catch(() => ({}))) as { items?: { id?: string; snippet?: { title?: string; customUrl?: string } }[] };
  const ch = data.items?.[0];
  if (!ch?.id) throw new YouTubeError(youtubeProblem(403, { error: { errors: [{ reason: "youtubeSignupRequired" }] } }, "connect").text, "nochannel");
  const handle = ch.snippet?.customUrl?.trim();
  return { channelId: ch.id, channelTitle: (ch.snippet?.title ?? "").trim().slice(0, 120) || "Your channel", handle: handle?.startsWith("@") ? handle.slice(0, 60) : undefined };
}

/**
 * Tell YouTube a video is coming: its title, description and settings, how
 * big the file is and what kind. YouTube answers with a private address the
 * file is then sent to, piece by piece.
 */
export async function startUpload(meta: YouTubeMeta, size: number, type: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    const token = await youtubeToken();
    const res = await call(
      `${UPLOAD}?uploadType=resumable&part=snippet,status`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8", "x-upload-content-length": String(size), "x-upload-content-type": type },
        body: JSON.stringify(meta),
      },
      30_000
    );
    // The hour-long key may have just run out: make a new one and ask once more.
    if (res.status === 401 && attempt === 0) {
      forgetYouTubeToken();
      continue;
    }
    if (res.ok) {
      const uri = res.headers.get("location") ?? "";
      // Only ever send a video (and the key) to Google.
      if (!/^https:\/\/([a-z0-9-]+\.)*googleapis\.com\//i.test(uri)) throw new YouTubeError("YouTube didn't say where to send the video. Try again.", "error");
      return uri;
    }
    const err = await problem(res);
    if (err.code === "reconnect") await markError(err.message);
    throw err;
  }
}

export interface PostedVideo {
  id: string;
  channelTitle?: string;
  privacy?: string;
}

/** After a piece: how much of the file YouTube has now, or the finished video. */
export type Progress = { done: false; sent: number } | { done: true; video: PostedVideo };

async function progress(res: Response): Promise<Progress> {
  if (res.status === 308) return { done: false, sent: receivedBytes(res.headers.get("range")) };
  if (res.status === 200 || res.status === 201) {
    const v = (await res.json().catch(() => ({}))) as { id?: string; snippet?: { channelTitle?: string }; status?: { privacyStatus?: string } };
    if (!v.id) throw new YouTubeError("YouTube took the file but didn't say which video it became. Look for it in YouTube Studio before posting again.", "error");
    return { done: true, video: { id: v.id, channelTitle: v.snippet?.channelTitle, privacy: v.status?.privacyStatus } };
  }
  throw await problem(res);
}

/** Send one piece of the file on to YouTube. */
export async function sendPiece(uri: string, at: number, body: Uint8Array<ArrayBuffer>, size: number, type: string): Promise<Progress> {
  const token = await youtubeToken();
  const res = await call(uri, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": type, "content-range": contentRange(at, body.length, size) }, body }, 120_000);
  return progress(res);
}

/** Ask YouTube how much of the file it has, to carry on after a dropped connection. */
export async function uploadStatus(uri: string, size: number): Promise<Progress> {
  const token = await youtubeToken();
  const res = await call(uri, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-range": `bytes */${size}`, "content-length": "0" } }, 30_000);
  return progress(res);
}
