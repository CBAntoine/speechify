// Faceless videos in the browser: load each scene's picture (or clip), voice
// and word timings; lay the scenes end to end; draw any moment of the video
// (a slow zoom on each picture or the scene's moving clip, a short
// crossfade, captions a few words at a time with the spoken word lit up);
// and mix the narration with soft music made in code. The preview and the
// MP4 use the same drawing, so what plays is what's saved.

import type { FacelessVideo } from "@/lib/types";
import { captionChunks, clipRate, clipTime, estimateSeconds, FADE, sceneAt, sceneStarts, SIZES, TAIL, type Chunk, type Word } from "@/lib/faceless/plan";

export const asset = (id: string) => `/api/assets/${id}`;

// What's made and what's left is worked out the same way on the server (the daily video).
export { mediaStatus, voiceOf } from "@/lib/faceless/plan";

// ── Loading ──────────────────────────────────────────────────────────

export interface SceneMedia {
  /** The stored picture file, decoded on demand. */
  picture?: Blob;
  /** The scene's moving clip (animated videos): played from the server in the preview, decoded on the device for the MP4. */
  clip?: { url: string; seconds: number };
  voice?: AudioBuffer;
  /** Word timings, from the voice or (before there's a voice) spread evenly. */
  words: Word[];
  seconds: number;
  /** Something this scene has on the server didn't arrive here (a dropped connection, say): a file made now would have a gap. */
  missing?: "voice" | "picture";
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Words spread evenly over a guess at how long the narration runs: captions before there's a voice. */
export function guessWords(narration: string): { words: Word[]; seconds: number } {
  const list = narration.split(/\s+/).filter(Boolean);
  const seconds = estimateSeconds(narration);
  const weights = list.map((w) => 0.6 + w.length * 0.12 + (/[.!?,;:]$/.test(w) ? 0.5 : 0));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  let t = 0;
  const words = list.map((w, i) => {
    const d = (weights[i] / sum) * seconds;
    const word = { w, s: t, e: t + d * 0.92 };
    t += d;
    return word;
  });
  return { words, seconds };
}

async function fetchOk(url: string, signal?: AbortSignal): Promise<Response | undefined> {
  // Two goes: a phone's connection drops for a second often enough.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { credentials: "same-origin", signal });
      if (res.ok) return res;
      // Deleted: asking again won't bring it back.
      if (res.status === 404 || res.status === 410) return undefined;
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") throw err;
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 700));
  }
  return undefined;
}

/** What didn't load, in plain words ("" when everything did). */
export function missingText(media: SceneMedia[]): string {
  const gaps = media.flatMap((m, i) => (m.missing ? [{ n: i + 1, what: m.missing }] : []));
  if (!gaps.length) return "";
  if (gaps.length === 1) return `Scene ${gaps[0].n}'s ${gaps[0].what} didn't load.`;
  return `${gaps.length} scenes didn't load fully (scenes ${gaps
    .slice(0, 6)
    .map((g) => g.n)
    .join(", ")}${gaps.length > 6 ? "…" : ""}).`;
}

/**
 * Everything the video needs from the server, in the shape the drawing and
 * the mix use. Voices are decoded with `audio` (the preview's context, or
 * the export's offline one).
 */
export async function loadMedia(v: FacelessVideo, audio: BaseAudioContext, opts: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void } = {}): Promise<SceneMedia[]> {
  let done = 0;
  return mapLimit(v.scenes, 4, async (s) => {
    const [picture, voice, timing] = await Promise.all([
      s.image ? fetchOk(asset(s.image.assetId), opts.signal).then((r) => r?.blob()) : undefined,
      s.voice ? fetchOk(asset(s.voice.assetId), opts.signal).then(async (r) => (r ? audio.decodeAudioData(await r.arrayBuffer()).catch(() => undefined) : undefined)) : undefined,
      s.voice ? fetchOk(asset(s.voice.timingId), opts.signal).then((r) => (r ? (r.json() as Promise<unknown>).catch(() => undefined) : undefined)) : undefined,
    ]);
    let words: Word[] = [];
    let seconds = 0;
    if (voice && Array.isArray(timing)) {
      words = (timing as unknown[])
        .filter((x): x is [string, number, number] => Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "number" && typeof x[2] === "number")
        .map(([w, a, b]) => ({ w, s: a, e: b }));
      seconds = Math.max(voice.duration, s.voice?.seconds ?? 0);
    }
    if (!voice || !words.length) {
      const g = guessWords(s.narration);
      words = g.words;
      seconds = voice ? voice.duration : g.seconds;
    }
    opts.onProgress?.(++done, v.scenes.length);
    // The scene has a voice (or picture) on the server and it didn't get here. An empty list of timings is fine: some voices come without.
    const missing = s.voice && (!voice || !Array.isArray(timing)) ? ("voice" as const) : s.image && (v.visuals === "ai" || v.visuals === "stock") && !picture ? ("picture" as const) : undefined;
    return { picture: picture ?? undefined, clip: v.visuals === "animated" && s.clip ? { url: asset(s.clip.assetId), seconds: s.clip.seconds } : undefined, voice, words, seconds, missing };
  });
}

// ── Timeline ─────────────────────────────────────────────────────────

export interface Timeline {
  starts: number[];
  /** How long each scene is on screen (its narration, plus the pause after it). */
  spans: number[];
  seconds: number[];
  total: number;
  chunks: Chunk[][];
}

export function timeline(media: SceneMedia[]): Timeline {
  const seconds = media.map((m) => Math.max(0.5, m.seconds));
  const { starts, total } = sceneStarts(seconds);
  const spans = starts.map((s, i) => (i + 1 < starts.length ? starts[i + 1] - s : total - s));
  return { starts, spans, seconds, total, chunks: media.map((m) => captionChunks(m.words)) };
}

// ── Pictures, a few at a time ────────────────────────────────────────

/**
 * Decoded pictures for the scenes around the playhead. A long video has
 * dozens of full-size pictures, too many to hold decoded at once on a
 * phone, so only the current scene and its neighbours are kept.
 */
export class Pictures {
  private cache = new Map<number, ImageBitmap>();
  private pending = new Map<number, Promise<ImageBitmap | undefined>>();
  constructor(
    private media: SceneMedia[],
    private maxSide: number,
    /** Keep every picture once loaded (the small preview); otherwise only those around the playhead. */
    private keepAll = false
  ) {}

  get(i: number): ImageBitmap | undefined {
    return this.cache.get(i);
  }

  load(i: number): Promise<ImageBitmap | undefined> {
    const have = this.cache.get(i);
    if (have) return Promise.resolve(have);
    const blob = this.media[i]?.picture;
    if (!blob) return Promise.resolve(undefined);
    let p = this.pending.get(i);
    if (!p) {
      p = createImageBitmap(blob)
        .then(async (full) => {
          const scale = Math.min(1, this.maxSide / Math.max(full.width, full.height));
          if (scale >= 1) return full;
          const small = await createImageBitmap(full, { resizeWidth: Math.round(full.width * scale), resizeHeight: Math.round(full.height * scale), resizeQuality: "high" });
          full.close();
          return small;
        })
        .then((bmp) => {
          this.pending.delete(i);
          this.cache.set(i, bmp);
          return bmp;
        })
        .catch(() => {
          this.pending.delete(i);
          return undefined;
        });
      this.pending.set(i, p);
    }
    return p;
  }

  /** Have scene i (and the one before it, for the crossfade) ready; start on the next; let go of the rest. */
  async around(i: number, keep = 1): Promise<void> {
    if (!this.keepAll) {
      for (const k of [...this.cache.keys()]) {
        if (k < i - keep || k > i + keep + 1) {
          this.cache.get(k)?.close();
          this.cache.delete(k);
        }
      }
    }
    void this.load(i + 1);
    await Promise.all([this.load(i), i > 0 ? this.load(i - 1) : undefined]);
  }

  close() {
    this.cache.forEach((b) => b.close());
    this.cache.clear();
  }
}

// ── Clips, for animated videos ──────────────────────────────────────

/** A moment of a scene's clip, ready to draw. */
export interface ClipFrame {
  image: CanvasImageSource;
  w: number;
  h: number;
}

export interface ClipFrames {
  /** Scene i's clip at the moment being drawn, once it's ready. */
  frame(i: number): ClipFrame | undefined;
}

/** The scenes on screen at time t: the current one, and the one fading out at its start. */
function onScreen(tl: Timeline, t: number): number[] {
  const i = sceneAt(tl.starts, t);
  return i > 0 && t - tl.starts[i] < FADE ? [i - 1, i] : [i];
}

/**
 * The preview's clips: a hidden, muted video player for each scene near the
 * playhead, streamed from the server and kept in step with the voice. The
 * canvas draws whichever frame it's showing.
 */
export class LiveClips implements ClipFrames {
  private els = new Map<number, HTMLVideoElement>();
  constructor(
    private media: SceneMedia[],
    private tl: Timeline,
    /** A clip has a new frame to show while the preview is paused (it loaded, or finished seeking). */
    private onFrame: () => void
  ) {}

  private el(i: number): HTMLVideoElement | undefined {
    const c = this.media[i]?.clip;
    if (!c) return undefined;
    let v = this.els.get(i);
    if (!v) {
      v = document.createElement("video");
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.src = c.url;
      v.addEventListener("loadeddata", this.onFrame);
      v.addEventListener("seeked", this.onFrame);
      this.els.set(i, v);
    }
    return v;
  }

  frame(i: number): ClipFrame | undefined {
    const v = this.els.get(i);
    return v && v.readyState >= 2 && v.videoWidth ? { image: v, w: v.videoWidth, h: v.videoHeight } : undefined;
  }

  /** Line the clips up with time t: playing in step with the voice, or paused on the right frame. */
  sync(t: number, playing: boolean) {
    const { starts, spans } = this.tl;
    if (!starts.length) return;
    const on = onScreen(this.tl, t);
    for (const k of on) {
      const v = this.el(k);
      const c = this.media[k]?.clip;
      if (!v || !c) continue;
      const len = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : c.seconds;
      const want = clipTime(t - starts[k], spans[k], len);
      if (playing && want < len - 0.06) {
        const rate = clipRate(spans[k], len);
        if (Math.abs(v.playbackRate - rate) > 0.01) v.playbackRate = rate;
        if (v.paused) {
          if (Math.abs(v.currentTime - want) > 0.05) v.currentTime = want;
          void v.play().catch(() => undefined);
        } else if (!v.seeking && Math.abs(v.currentTime - want) > 0.3) v.currentTime = want;
      } else {
        // Paused, or past the clip's end: hold the right frame.
        if (!v.paused) v.pause();
        if (!v.seeking && Math.abs(v.currentTime - want) > 0.04) v.currentTime = want;
      }
    }
    // Load the next scene's clip ahead; pause the rest, and let go of those far away.
    const i = on[on.length - 1];
    this.el(i + 1);
    for (const [k, v] of this.els) {
      if (on.includes(k)) continue;
      if (!v.paused) v.pause();
      if (k < i - 1 || k > i + 2) {
        this.release(v);
        this.els.delete(k);
      }
    }
  }

  /** Stop them all (the preview paused). */
  pause() {
    this.els.forEach((v) => v.pause());
  }

  private release(v: HTMLVideoElement) {
    v.removeEventListener("loadeddata", this.onFrame);
    v.removeEventListener("seeked", this.onFrame);
    v.pause();
    v.removeAttribute("src");
    v.load();
  }

  close() {
    this.els.forEach((v) => this.release(v));
    this.els.clear();
  }
}

/** A stored file in full, fetched a piece at a time (the host sends at most 4.5 MB in one answer). */
export async function fetchWhole(url: string, signal?: AbortSignal): Promise<Blob> {
  const parts: Blob[] = [];
  let at = 0;
  let size = Number.POSITIVE_INFINITY;
  let type = "";
  while (at < size) {
    const res = await fetch(url, { credentials: "same-origin", signal, headers: { range: `bytes=${at}-` } });
    if (res.status === 200) return res.blob();
    if (res.status === 416 && parts.length) break;
    if (res.status !== 206) throw new Error(`Couldn't download a clip (${res.status}).`);
    const total = Number(res.headers.get("content-range")?.split("/")[1]);
    if (Number.isFinite(total)) size = total;
    type ||= res.headers.get("content-type") ?? "";
    const b = await res.blob();
    if (!b.size) break;
    parts.push(b);
    at += b.size;
  }
  return new Blob(parts, { type: type || "video/mp4" });
}

/** One clip, decoded frame by frame in order (WebCodecs, through mediabunny). */
class ClipReader {
  private cur?: { canvas: HTMLCanvasElement | OffscreenCanvas; timestamp: number };
  private next?: { canvas: HTMLCanvasElement | OffscreenCanvas; timestamp: number } | null;
  private constructor(
    private input: { dispose(): void },
    private it: AsyncGenerator<{ canvas: HTMLCanvasElement | OffscreenCanvas; timestamp: number }, void, unknown>,
    readonly duration: number
  ) {}

  static async open(blob: Blob): Promise<ClipReader> {
    const mb = await import("mediabunny");
    const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error("This device can't read the clip.");
      const duration = await track.computeDuration();
      return new ClipReader(input, new mb.CanvasSink(track).canvases(), duration);
    } catch (err) {
      input.dispose();
      throw err;
    }
  }

  /** The frame showing at time t (the last one starting at or before it). Times only go forward. */
  async at(t: number): Promise<ClipFrame | undefined> {
    if (this.next === undefined) this.next = (await this.it.next()).value ?? null;
    while (this.next && (!this.cur || this.next.timestamp <= t + 1e-4)) {
      this.cur = this.next;
      this.next = (await this.it.next()).value ?? null;
    }
    const c = this.cur?.canvas;
    return c ? { image: c, w: c.width, h: c.height } : undefined;
  }

  close() {
    void this.it.return(undefined).catch(() => undefined);
    this.input.dispose();
  }
}

/**
 * The MP4's clips: each scene's clip downloaded and decoded on the device,
 * frame by frame in step with the frames being saved. Only the clips on
 * screen are open; the next one downloads ahead.
 */
export class DecodedClips implements ClipFrames {
  private readers = new Map<number, ClipReader>();
  private files = new Map<number, Promise<Blob | undefined>>();
  private shown = new Map<number, ClipFrame>();
  /** Scenes whose clip couldn't be read here: they show a plain moving background instead. */
  readonly failed = new Set<number>();
  constructor(
    private media: SceneMedia[],
    private tl: Timeline,
    private signal?: AbortSignal
  ) {}

  private file(i: number): Promise<Blob | undefined> {
    const c = this.media[i]?.clip;
    if (!c) return Promise.resolve(undefined);
    let p = this.files.get(i);
    if (!p) {
      p = fetchWhole(c.url, this.signal).catch((err) => {
        if (this.signal?.aborted) throw err;
        return undefined;
      });
      this.files.set(i, p);
    }
    return p;
  }

  /** Have the clips' frames for time t ready (call before drawing t; times only go forward). */
  async prepare(t: number): Promise<void> {
    const on = onScreen(this.tl, t);
    const i = on[on.length - 1];
    for (const [k, r] of this.readers) {
      if (on.includes(k)) continue;
      r.close();
      this.readers.delete(k);
      this.shown.delete(k);
    }
    for (const k of this.files.keys()) if (k < on[0] || k > i + 1) this.files.delete(k);
    void this.file(i + 1);
    for (const k of on) {
      const c = this.media[k]?.clip;
      if (!c || this.failed.has(k)) continue;
      let r = this.readers.get(k);
      if (!r) {
        const blob = await this.file(k);
        r = blob ? await ClipReader.open(blob).catch(() => undefined) : undefined;
        if (!r) {
          this.failed.add(k);
          continue;
        }
        this.readers.set(k, r);
      }
      const f = await r.at(clipTime(t - this.tl.starts[k], this.tl.spans[k], r.duration || c.seconds)).catch(() => undefined);
      if (f) this.shown.set(k, f);
      else if (!this.shown.has(k)) this.failed.add(k);
    }
  }

  frame(i: number): ClipFrame | undefined {
    return this.shown.get(i);
  }

  close() {
    this.readers.forEach((r) => r.close());
    this.readers.clear();
    this.shown.clear();
    this.files.clear();
  }
}

// ── Drawing ──────────────────────────────────────────────────────────

const CAPTION = "#ffffff";
const LIT = "#ffd84d";
export const CAPTION_FONT = '"Geist Variable", "Inter Variable", system-ui, sans-serif';

export interface DrawInput {
  video: Pick<FacelessVideo, "length" | "visuals" | "scenes">;
  tl: Timeline;
  pictures: Pictures;
  clips?: ClipFrames;
}

const ease = (x: number) => x * x * (3 - 2 * x);

/** A scene's picture, slowly zooming, panning a little the other way each scene. */
function drawPicture(g: CanvasRenderingContext2D, bmp: ImageBitmap, W: number, H: number, i: number, p: number) {
  const zoomIn = i % 2 === 0;
  const z = zoomIn ? 1.06 + 0.1 * p : 1.16 - 0.1 * p;
  const pan = (i % 4 < 2 ? 1 : -1) * (p - 0.5) * 0.04;
  const cover = Math.max(W / bmp.width, H / bmp.height) * z;
  const w = bmp.width * cover;
  const h = bmp.height * cover;
  g.drawImage(bmp, (W - w) / 2 + pan * W, (H - h) / 2, w, h);
}

/** A clip frame filling the canvas (cropped, never stretched). */
function drawCover(g: CanvasRenderingContext2D, f: ClipFrame, W: number, H: number) {
  const s = Math.max(W / f.w, H / f.h);
  const w = f.w * s;
  const h = f.h * s;
  g.drawImage(f.image, (W - w) / 2, (H - h) / 2, w, h);
}

const HUES = [222, 262, 12, 168, 32, 290, 196];

/** Bold text scenes (and scenes still without a picture): a slowly moving gradient. */
function drawBackdrop(g: CanvasRenderingContext2D, W: number, H: number, i: number, t: number) {
  const hue = HUES[i % HUES.length];
  const a = t * 0.15 + i;
  const grad = g.createLinearGradient(W * (0.5 + 0.5 * Math.cos(a)), 0, W * (0.5 - 0.5 * Math.cos(a)), H);
  grad.addColorStop(0, `hsl(${hue} 55% 16%)`);
  grad.addColorStop(1, `hsl(${(hue + 40) % 360} 60% 9%)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * (0.5 + 0.25 * Math.sin(a * 0.7)), H * 0.4, 0, W * 0.5, H * 0.4, Math.max(W, H) * 0.7);
  glow.addColorStop(0, `hsla(${hue} 80% 55% / 0.28)`);
  glow.addColorStop(1, "hsla(0 0% 0% / 0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);
}

function drawScene(g: CanvasRenderingContext2D, d: DrawInput, W: number, H: number, i: number, t: number) {
  if (d.video.visuals === "animated") {
    const f = d.clips?.frame(i);
    if (f) drawCover(g, f, W, H);
    else drawBackdrop(g, W, H, i, t);
    return;
  }
  const local = t - d.tl.starts[i];
  const p = Math.min(1, Math.max(0, local / (d.tl.spans[i] + FADE)));
  const bmp = d.video.visuals === "text" ? undefined : d.pictures.get(i);
  if (bmp) drawPicture(g, bmp, W, H, i, ease(p));
  else drawBackdrop(g, W, H, i, t);
}

/** Lines of words that fit the width, for the big words of a text scene. */
function wrap(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${w}` : w;
    if (line && g.measureText(next).width > max) {
      out.push(line);
      line = w;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

function drawBigWords(g: CanvasRenderingContext2D, text: string, W: number, H: number, local: number) {
  const vertical = H > W;
  let size = Math.round((vertical ? W : H) * (vertical ? 0.12 : 0.1));
  g.font = `800 ${size}px ${CAPTION_FONT}`;
  let lines = wrap(g, text.toUpperCase(), W * 0.84);
  while (lines.length > 4 && size > 24) {
    size = Math.round(size * 0.85);
    g.font = `800 ${size}px ${CAPTION_FONT}`;
    lines = wrap(g, text.toUpperCase(), W * 0.84);
  }
  const k = Math.min(1, local / 0.3);
  g.save();
  g.globalAlpha = ease(k);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#ffffff";
  g.shadowColor = "rgba(0,0,0,0.45)";
  g.shadowBlur = size * 0.25;
  const top = H * (vertical ? 0.36 : 0.4) - ((lines.length - 1) * size * 1.08) / 2 + (1 - ease(k)) * size * 0.3;
  lines.forEach((l, n) => g.fillText(l, W / 2, top + n * size * 1.08));
  g.restore();
}

/** The caption on screen at a moment: a few words, the spoken one lit up. */
function drawCaption(g: CanvasRenderingContext2D, chunks: Chunk[], local: number, W: number, H: number) {
  let c = -1;
  for (let k = 0; k < chunks.length; k++) {
    if (chunks[k].s <= local + 0.02) c = k;
    else break;
  }
  if (c < 0) return;
  const chunk = chunks[c];
  const next = chunks[c + 1];
  if (!next && local > chunk.e + 0.6) return;
  const vertical = H > W;
  let size = Math.round(vertical ? W * 0.078 : H * 0.066);
  const measure = () => {
    g.font = `800 ${size}px ${CAPTION_FONT}`;
    const space = g.measureText(" ").width;
    const widths = chunk.words.map((w) => g.measureText(w.w).width);
    return { space, widths, total: widths.reduce((a, b) => a + b, 0) + space * (chunk.words.length - 1) };
  };
  let m = measure();
  if (m.total > W * 0.88) {
    size = Math.max(12, Math.floor((size * W * 0.88) / m.total));
    m = measure();
  }
  const { space, widths, total } = m;
  // A small pop as each new caption appears.
  const age = local - chunk.s;
  const pop = age < 0.09 ? 0.9 + 0.1 * ease(Math.max(0, age) / 0.09) : 1;
  const y = H * (vertical ? 0.66 : 0.84);
  g.save();
  g.translate(W / 2, y);
  g.scale(pop, pop);
  g.textBaseline = "middle";
  g.lineJoin = "round";
  g.lineWidth = Math.max(3, size * 0.16);
  g.strokeStyle = "rgba(0,0,0,0.92)";
  g.shadowColor = "rgba(0,0,0,0.55)";
  g.shadowBlur = size * 0.2;
  let x = -total / 2;
  chunk.words.forEach((w, k) => {
    g.strokeText(w.w, x, 0);
    x += widths[k] + space;
  });
  g.shadowBlur = 0;
  x = -total / 2;
  chunk.words.forEach((w, k) => {
    // The word being said: from its start until the next word starts.
    const after = chunk.words[k + 1];
    const lit = local >= w.s - 0.02 && (!after || local < after.s - 0.02);
    g.fillStyle = lit ? LIT : CAPTION;
    g.fillText(w.w, x, 0);
    x += widths[k] + space;
  });
  g.restore();
}

/** Draw the video at time t onto a canvas of any size. */
export function drawFrame(g: CanvasRenderingContext2D, d: DrawInput, t: number) {
  const W = g.canvas.width;
  const H = g.canvas.height;
  const { tl } = d;
  if (!tl.starts.length) {
    g.fillStyle = "#0d0d0d";
    g.fillRect(0, 0, W, H);
    return;
  }
  const i = sceneAt(tl.starts, t);
  const local = t - tl.starts[i];
  g.save();
  g.fillStyle = "#000";
  g.fillRect(0, 0, W, H);
  // Crossfade from the scene before.
  if (i > 0 && local < FADE) {
    drawScene(g, d, W, H, i - 1, t);
    g.globalAlpha = ease(local / FADE);
  }
  drawScene(g, d, W, H, i, t);
  g.globalAlpha = 1;
  // Shade the bottom so captions read on any picture.
  const vertical = H > W;
  const shade = g.createLinearGradient(0, H * (vertical ? 0.45 : 0.55), 0, H);
  shade.addColorStop(0, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
  const scene = d.video.scenes[i];
  if (d.video.visuals === "text" && scene?.visual) drawBigWords(g, scene.visual, W, H, local);
  drawCaption(g, tl.chunks[i] ?? [], local, W, H);
  // Fade out at the very end.
  const left = tl.total - t;
  if (left < TAIL) {
    g.globalAlpha = 1 - Math.max(0, left) / TAIL;
    g.fillStyle = "#000";
    g.fillRect(0, 0, W, H);
  }
  g.restore();
}

/** The size the finished video is saved at. */
export const frameOf = (v: Pick<FacelessVideo, "length">) => ({ w: SIZES[v.length].w, h: SIZES[v.length].h });

// ── Sound ────────────────────────────────────────────────────────────

/** A slow, soft chord progression made in code: Am, F, C, G. */
const CHORDS = [
  [57, 60, 64],
  [53, 57, 60],
  [48, 52, 55],
  [55, 59, 62],
];
const CHORD_SECONDS = 8;
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export interface MixPlan {
  media: SceneMedia[];
  tl: Timeline;
  music: "pad" | "none";
}

/**
 * Schedule the narration and music from plan time `from`, playing at
 * context time `when`. Returns a function that stops it (for the preview).
 */
export function scheduleMix(ctx: BaseAudioContext, dest: AudioNode, plan: MixPlan, from: number, when: number): () => void {
  const at = (t: number) => when + (t - from);
  const nodes: AudioScheduledSourceNode[] = [];
  const master = ctx.createDynamicsCompressor();
  master.threshold.value = -16;
  master.ratio.value = 3;
  master.attack.value = 0.01;
  master.release.value = 0.25;
  master.connect(dest);
  // Narration.
  const voice = ctx.createGain();
  voice.gain.value = 1;
  voice.connect(master);
  plan.media.forEach((m, i) => {
    if (!m.voice) return;
    const start = plan.tl.starts[i];
    const end = start + m.voice.duration;
    if (end <= from) return;
    const src = ctx.createBufferSource();
    src.buffer = m.voice;
    src.connect(voice);
    const offset = Math.max(0, from - start);
    src.start(Math.max(when, at(start)), offset);
    nodes.push(src);
  });
  // Music, low under the voice.
  if (plan.music === "pad") {
    const bus = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1100;
    lp.Q.value = 0.4;
    bus.connect(lp);
    lp.connect(master);
    const total = plan.tl.total;
    const level = 0.05;
    bus.gain.setValueAtTime(0, when);
    bus.gain.linearRampToValueAtTime(level, when + Math.min(1.5, Math.max(0.05, total - from)));
    const fadeAt = Math.max(when + 0.1, at(total - 2));
    bus.gain.setValueAtTime(level, fadeAt);
    bus.gain.linearRampToValueAtTime(0, Math.max(fadeAt + 0.05, at(total)));
    const first = Math.floor(from / CHORD_SECONDS);
    for (let c = first; c * CHORD_SECONDS < total; c++) {
      const cs = c * CHORD_SECONDS;
      const ce = Math.min(total, cs + CHORD_SECONDS + 1.5);
      const chord = CHORDS[c % CHORDS.length];
      const env = ctx.createGain();
      env.connect(bus);
      const s0 = Math.max(when, at(cs));
      env.gain.setValueAtTime(0, s0);
      env.gain.linearRampToValueAtTime(1, s0 + 2);
      env.gain.setValueAtTime(1, Math.max(s0 + 2, at(ce) - 2));
      env.gain.linearRampToValueAtTime(0, Math.max(s0 + 2.05, at(ce)));
      for (const note of [chord[0] - 12, ...chord]) {
        for (const detune of [-6, 6]) {
          const o = ctx.createOscillator();
          o.type = note < chord[0] ? "sine" : "triangle";
          o.frequency.value = hz(note);
          o.detune.value = detune;
          const g = ctx.createGain();
          g.gain.value = note < chord[0] ? 0.5 : 0.22;
          o.connect(g);
          g.connect(env);
          o.start(s0);
          o.stop(Math.max(s0 + 0.1, at(ce) + 0.05));
          nodes.push(o);
        }
      }
    }
  }
  return () => {
    for (const n of nodes) {
      try {
        n.stop();
      } catch {
        // already stopped
      }
    }
    try {
      master.disconnect();
    } catch {
      // already disconnected
    }
  };
}

/** The whole mix as one buffer, for the video file. Long videos are mixed in mono to save memory. */
export async function renderMix(plan: MixPlan, channels: 1 | 2): Promise<AudioBuffer> {
  const sampleRate = 44100;
  const ctx = new OfflineAudioContext({ numberOfChannels: channels, length: Math.max(1, Math.ceil(plan.tl.total * sampleRate)), sampleRate });
  scheduleMix(ctx, ctx.destination, plan, 0, 0);
  return ctx.startRendering();
}

