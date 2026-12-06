import "server-only";
import { HttpError } from "@/lib/http";
import { clipPrice, type ClipResolution } from "@/lib/faceless/plan";

// Moving clips from xAI's Grok Imagine. A clip is made in the background:
// start it, then ask how it's going until it's done, and download the MP4
// from the link Grok gives (the link only lasts a while, so the file is
// kept). Each clip is paid for by the second from the xAI account.

const API = "https://api.x.ai/v1";

export const VIDEO_MODEL = process.env.XAI_VIDEO_MODEL?.trim() || "grok-imagine-video-1.5-lite";
export const VIDEO_RESOLUTION: ClipResolution = (["480p", "720p", "1080p"] as const).find((r) => r === process.env.XAI_VIDEO_RESOLUTION?.trim()) ?? "720p";

export function xaiEnabled(): boolean {
  return Boolean(process.env.XAI_API_KEY?.trim());
}

/** What a second of clip costs with the model and size in use (the 720p Lite price when the model's price isn't known). */
export function clipRateNow(): number {
  return clipPrice(VIDEO_MODEL, VIDEO_RESOLUTION) ?? 0.03;
}

/** The most a video's clips may cost, if the owner set one (US dollars). */
export function budgetOverride(): number | undefined {
  const n = Number(process.env.XAI_VIDEO_BUDGET);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

type Json = Record<string, unknown>;

function detail(j: Json, text: string): string {
  const e = j.error;
  const m = typeof e === "string" ? e : e && typeof e === "object" && typeof (e as Json).message === "string" ? ((e as Json).message as string) : typeof j.message === "string" ? j.message : typeof j.detail === "string" ? j.detail : text;
  return String(m).replace(/\s+/g, " ").trim().slice(0, 240);
}

/** Grok's answer as a plain message. Its sign-in problems aren't Rainmaker's, so they come back as 502, not 401. */
function problem(status: number, j: Json, text: string): HttpError {
  const why = detail(j, text);
  if (status === 401) return new HttpError(502, "Grok didn't accept the key. Make a new key at console.x.ai and put it in place of the old one (Settings → Advanced in Rainmaker shows where).");
  if (status === 402 || (status === 403 && /credit|billing|balance|spending|limit/i.test(why))) return new HttpError(402, "Your xAI account is out of credits or reached its spending limit. Add credits at console.x.ai → Billing.");
  if (status === 403) return new HttpError(502, `Grok refused: ${why || "the key isn't allowed to make videos"}. Check the key's permissions at console.x.ai.`);
  if (status === 429) return new HttpError(429, "Grok is busy (too many clips at once). Try again in a minute.");
  if (status === 400 || status === 422) return new HttpError(422, `Grok didn't accept this clip${why ? `: ${why}` : ""}.`);
  return new HttpError(502, `Grok had a problem (${status})${why ? `: ${why}` : ""}. Try again in a minute.`);
}

/** Grok says there's no such thing (404). */
class Missing extends HttpError {}

async function xai(method: "GET" | "POST", path: string, body?: Json): Promise<Json> {
  const key = process.env.XAI_API_KEY?.trim();
  if (!key) throw new HttpError(503, "Animated clips need Grok (xAI), which isn't connected yet. Settings → Advanced in Rainmaker shows how.");
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new HttpError(502, "Couldn't reach Grok. Try again in a minute.");
  }
  const text = await res.text().catch(() => "");
  let j: Json = {};
  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    if (parsed && typeof parsed === "object") j = parsed as Json;
  } catch {
    // Not JSON: the text is the message.
  }
  if (!res.ok) {
    const p = problem(res.status, j, text);
    throw res.status === 404 ? new Missing(p.status, p.message) : p;
  }
  return j;
}

export interface ClipOrder {
  prompt: string;
  /** Whole seconds, 1 to 15. */
  seconds: number;
  aspect: "9:16" | "16:9";
}

/** Start a clip. Returns Grok's id for it: ask clipStatus about it until it's done. */
export async function startClip(o: ClipOrder): Promise<string> {
  const j = await xai("POST", "/videos/generations", {
    model: VIDEO_MODEL,
    prompt: o.prompt.slice(0, 1800),
    duration: Math.min(15, Math.max(1, Math.round(o.seconds))),
    aspect_ratio: o.aspect,
    resolution: VIDEO_RESOLUTION,
  });
  const id = typeof j.request_id === "string" ? j.request_id : typeof j.id === "string" ? j.id : "";
  if (!id) throw new HttpError(502, "Grok didn't say which clip it started. Try again.");
  return id;
}

export type ClipStatus =
  | { state: "pending"; progress?: number }
  | { state: "done"; url: string; seconds?: number; cost?: number }
  | { state: "blocked"; cost?: number }
  | { state: "failed"; why: string; cost?: number }
  /** Made, and paid for, but not collected in time: Grok no longer keeps it. */
  | { state: "expired"; cost?: number }
  /** Grok has no clip under this id (it forgets them after a while). */
  | { state: "unknown" };

/** How a clip is going. */
export async function clipStatus(requestId: string): Promise<ClipStatus> {
  if (!/^[\w-]{1,200}$/.test(requestId)) throw new HttpError(400, "That isn't a Grok clip id.");
  let j: Json;
  try {
    j = await xai("GET", `/videos/${encodeURIComponent(requestId)}`);
  } catch (err) {
    if (err instanceof Missing) return { state: "unknown" };
    throw err;
  }
  const status = String(j.status ?? "").toLowerCase();
  const usage = (j.usage && typeof j.usage === "object" ? j.usage : {}) as Json;
  const ticks = Number(usage.cost_in_usd_ticks);
  // xAI counts money in ticks: 10 billion to the dollar.
  const cost = Number.isFinite(ticks) && ticks > 0 ? ticks / 1e10 : undefined;
  const video = (j.video && typeof j.video === "object" ? j.video : {}) as Json;
  if (status === "done") {
    if (video.respect_moderation === false) return { state: "blocked", cost };
    const url = typeof video.url === "string" ? video.url : "";
    if (!url) return { state: "failed", why: "Grok finished but didn't give the clip.", cost };
    const seconds = Number(video.duration);
    return { state: "done", url, seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : undefined, cost };
  }
  if (status === "failed" || status === "error") return { state: "failed", why: detail(j, "") || "Grok couldn't make this clip.", cost };
  if (status === "expired") return { state: "expired", cost };
  const p = Number(j.progress);
  return { state: "pending", progress: Number.isFinite(p) ? p : undefined };
}

/** Clips are short MP4s; anything far bigger isn't one. */
const MAX_CLIP_BYTES = 24 * 1024 * 1024;

/** Download a finished clip from the link Grok gave. */
export async function downloadClip(url: string): Promise<Buffer> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new HttpError(502, "Grok gave a broken link for the clip.");
  }
  if (u.protocol !== "https:") throw new HttpError(502, "Grok gave an unsafe link for the clip.");
  // The link is a plain file link: the key is never sent with it.
  const res = await fetch(u, { signal: AbortSignal.timeout(90_000) }).catch(() => undefined);
  // The link only lasts a while. Once it has run out the file can't be had any more (410 says so to the caller).
  if (res && (res.status === 403 || res.status === 404 || res.status === 410)) throw new HttpError(410, "Grok no longer has this clip's file.");
  if (!res?.ok) throw new HttpError(502, `Couldn't download the clip from Grok${res ? ` (${res.status})` : ""}. Try again.`);
  const size = Number(res.headers.get("content-length"));
  if (size > MAX_CLIP_BYTES) throw new HttpError(502, `Grok's clip is too big to keep (${Math.round(size / 1e6)} MB).`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_CLIP_BYTES) throw new HttpError(502, `Grok's clip is too big to keep (${Math.round(bytes.length / 1e6)} MB).`);
  // An MP4 says "ftyp" near the start.
  if (bytes.length < 1000 || bytes.subarray(4, 8).toString("latin1") !== "ftyp") throw new HttpError(502, "What Grok sent isn't a video file. Try again.");
  return bytes;
}
