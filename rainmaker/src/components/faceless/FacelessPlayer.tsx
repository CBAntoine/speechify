"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, LoaderCircle, Pause, Play, RotateCcw, Share2, Volume2, VolumeX, X } from "lucide-react";
import type { FacelessVideo } from "@/lib/types";
import { sceneAt } from "@/lib/faceless/plan";
import { canRenderFrames, renderVideo, saveFile } from "@/components/motion/export";
import { CAPTION_FONT, DecodedClips, drawFrame, frameOf, LiveClips, loadMedia, Pictures, renderMix, scheduleMix, timeline, type SceneMedia, type Timeline } from "./render";

// The faceless video, live: a preview that plays with its voice and music,
// and the finished MP4, rendered here on the device frame by frame.

const mm = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

function previewSize(v: Pick<FacelessVideo, "length">) {
  const dpr = typeof window === "undefined" ? 1 : Math.min(2, window.devicePixelRatio || 1);
  return v.length === "short" ? { w: Math.round(360 * dpr), h: Math.round(640 * dpr) } : { w: Math.round(640 * dpr), h: Math.round(360 * dpr) };
}

export function fileName(title: string, ext: string) {
  return `${title.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 60) || "faceless-video"}.${ext}`;
}

type Loaded = { media: SceneMedia[]; tl: Timeline };

/** The still shown before playing: the end of the first caption, so its words are on screen. */
const posterTime = (tl: Timeline) => {
  const c = tl.chunks[0]?.[0];
  return Math.min(c ? c.e : 1.5, tl.total / 2);
};

export function FacelessPlayer({ video, hold, onSaved }: { video: FacelessVideo; hold: boolean; onSaved?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loaded = useRef<Loaded | null>(null);
  const pics = useRef<Pictures | null>(null);
  const clips = useRef<LiveClips | null>(null);
  const videoRef = useRef(video);
  const decoder = useRef<OfflineAudioContext | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const out = useRef<GainNode | null>(null);
  const stopMix = useRef<(() => void) | null>(null);
  const raf = useRef(0);
  // t: where playback is; drawn: the moment on screen now (the poster before playing).
  const clock = useRef({ base: 0, t: 0, shown: -1, drawn: 0 });
  const playingRef = useRef(false);
  const [ready, setReady] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState<{ done: number; total: number } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [muted, setMuted] = useState(false);
  const [job, setJob] = useState<{ phase: string; progress: number; abort: AbortController } | null>(null);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState<File | null>(null);
  videoRef.current = video;

  const size = useMemo(() => previewSize(video), [video]);
  // Reload the media when what's on screen or heard changes (not for title edits).
  const sig = useMemo(
    () => JSON.stringify([video.visuals, video.scenes.map((s) => [s.id, s.voice?.assetId ?? s.narration, s.image?.assetId ?? "", s.clip?.assetId ?? ""])]),
    [video.visuals, video.scenes]
  );

  const draw = useCallback((time: number) => {
    const c = canvasRef.current;
    const l = loaded.current;
    const p = pics.current;
    if (!c || !l || !p) return;
    const g = c.getContext("2d");
    if (!g) return;
    clock.current.drawn = time;
    const live = clips.current;
    if (videoRef.current.visuals === "animated" && live) {
      // Clips play in their own hidden players; a paused preview redraws when one has its frame.
      live.sync(time, playingRef.current);
      drawFrame(g, { video: videoRef.current, tl: l.tl, pictures: p, clips: live }, time);
      return;
    }
    const i = sceneAt(l.tl.starts, time);
    const missing = videoRef.current.visuals !== "text" && [i, i - 1].some((k) => k >= 0 && l.media[k]?.picture && !p.get(k));
    if (missing) {
      // Draw now with what's here, and again once the pictures arrive.
      void p.around(i).then(() => {
        if (!playingRef.current && loaded.current === l) drawFrame(g, { video: videoRef.current, tl: l.tl, pictures: p }, clock.current.drawn);
      });
    } else void p.around(i);
    drawFrame(g, { video: videoRef.current, tl: l.tl, pictures: p }, time);
  }, []);

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    stopMix.current?.();
    stopMix.current = null;
    clips.current?.pause();
    playingRef.current = false;
    setPlaying(false);
  }, []);

  // Load the pictures, voices and timings.
  useEffect(() => {
    if (hold) return;
    const abort = new AbortController();
    stop();
    decoder.current ??= new OfflineAudioContext(1, 1, 44100);
    setLoading({ done: 0, total: videoRef.current.scenes.length });
    loadMedia(videoRef.current, decoder.current, { signal: abort.signal, onProgress: (done, total) => setLoading({ done, total }) })
      .then(async (media) => {
        await document.fonts?.load(`800 48px ${CAPTION_FONT}`).catch(() => undefined);
        if (abort.signal.aborted) return;
        const next = { media, tl: timeline(media) };
        pics.current?.close();
        pics.current = new Pictures(media, Math.max(size.w, size.h), true);
        clips.current?.close();
        clips.current = media.some((m) => m.clip)
          ? new LiveClips(media, next.tl, () => {
              if (!playingRef.current && loaded.current === next) draw(clock.current.drawn);
            })
          : null;
        loaded.current = next;
        clock.current.t = Math.min(clock.current.t, next.tl.total);
        setT(clock.current.t);
        setReady(next);
        setLoading(null);
        draw(clock.current.t || posterTime(next.tl));
      })
      .catch((err) => {
        if (abort.signal.aborted) return;
        setLoading(null);
        setNote(`Couldn't load the preview: ${msg(err)}`);
      });
    return () => abort.abort();
  }, [sig, hold, size, stop, draw]);

  // Text edits (big words) redraw straight away.
  useEffect(() => {
    if (!playingRef.current) draw(clock.current.drawn);
  }, [video, draw]);

  useEffect(
    () => () => {
      stop();
      pics.current?.close();
      clips.current?.close();
      void audioCtx.current?.close().catch(() => undefined);
    },
    [stop]
  );
  useEffect(() => {
    if (out.current) out.current.gain.value = muted ? 0 : 1;
  }, [muted]);

  const play = useCallback(
    async (from?: number) => {
      const l = loaded.current;
      if (!l) return;
      stop();
      const start = from ?? (clock.current.t >= l.tl.total - 0.05 ? 0 : clock.current.t);
      if (!audioCtx.current) {
        audioCtx.current = new AudioContext();
        out.current = audioCtx.current.createGain();
        out.current.connect(audioCtx.current.destination);
        out.current.gain.value = muted ? 0 : 1;
      }
      const ctx = audioCtx.current;
      await ctx.resume().catch(() => undefined);
      const when = ctx.currentTime + 0.06;
      stopMix.current = scheduleMix(ctx, out.current!, { media: l.media, tl: l.tl, music: videoRef.current.music }, start, when);
      clock.current.base = when - start;
      playingRef.current = true;
      setPlaying(true);
      const step = () => {
        const now = Math.max(start, ctx.currentTime - clock.current.base);
        clock.current.t = Math.min(now, l.tl.total);
        draw(clock.current.t);
        if (Math.abs(clock.current.t - clock.current.shown) >= 0.25) {
          clock.current.shown = clock.current.t;
          setT(clock.current.t);
        }
        if (now >= l.tl.total) {
          setT(l.tl.total);
          stop();
          return;
        }
        raf.current = requestAnimationFrame(step);
      };
      raf.current = requestAnimationFrame(step);
    },
    [draw, muted, stop]
  );

  const seek = (time: number) => {
    const l = loaded.current;
    if (!l) return;
    stop();
    clock.current.t = Math.max(0, Math.min(l.tl.total, time));
    setT(clock.current.t);
    draw(clock.current.t);
  };

  async function save() {
    const l = loaded.current;
    if (!l || job) return;
    stop();
    const v = videoRef.current;
    const frame = frameOf(v);
    const abort = new AbortController();
    setNote("");
    setSaved(null);
    setJob({ phase: "Getting ready…", progress: 0, abort });
    let wake: WakeLockSentinel | undefined;
    try {
      wake = await navigator.wakeLock?.request("screen");
    } catch {
      // The screen may sleep; keeping it on is a nicety.
    }
    const big = new Pictures(l.media, Math.max(frame.w, frame.h), false);
    // Animated: the clips are decoded here frame by frame (or, on a browser
    // that records in real time, played like the preview).
    const animated = v.visuals === "animated" && l.media.some((m) => m.clip);
    const realtime = !canRenderFrames();
    const decoded = animated && !realtime ? new DecodedClips(l.media, l.tl, abort.signal) : null;
    const played = animated && realtime ? new LiveClips(l.media, l.tl, () => undefined) : null;
    try {
      await document.fonts?.load(`800 64px ${CAPTION_FONT}`).catch(() => undefined);
      setJob((j) => j && { ...j, phase: "Mixing the sound…" });
      const mix = await renderMix({ media: l.media, tl: l.tl, music: v.music }, v.length === "long" ? 1 : 2);
      const canvas = document.createElement("canvas");
      canvas.width = frame.w;
      canvas.height = frame.h;
      const g = canvas.getContext("2d", { alpha: false });
      if (!g) throw new Error("This browser can't draw the video.");
      const input = { video: v, tl: l.tl, pictures: big, clips: decoded ?? played ?? undefined };
      setJob((j) => j && { ...j, phase: "Making the video" });
      let shown = 0;
      const result = await renderVideo({
        width: frame.w,
        height: frame.h,
        fps: 30,
        total: l.tl.total,
        prepare: async (time) => {
          await Promise.all([big.around(sceneAt(l.tl.starts, time)), decoded?.prepare(time)]);
        },
        frame: (time) => {
          played?.sync(time, true);
          drawFrame(g, input, time);
          return canvas;
        },
        audio: mix,
        bitrate: v.length === "long" ? 6_000_000 : undefined,
        lowMemory: v.length === "long",
        signal: abort.signal,
        onProgress: (p) => {
          if (p - shown >= 0.005 || p >= 1) {
            shown = p;
            setJob((j) => j && { ...j, progress: p });
          }
        },
      });
      const name = fileName(v.title, result.ext);
      saveFile(result.blob, name);
      const file = new File([result.blob], name, { type: result.blob.type });
      if (navigator.canShare?.({ files: [file] })) setSaved(file);
      const size = result.blob.size >= 1e9 ? `${(result.blob.size / 1e9).toFixed(2)} GB` : `${(result.blob.size / 1e6).toFixed(1)} MB`;
      const unread = decoded?.failed.size ? ` ${decoded.failed.size === 1 ? "One scene's clip" : `${decoded.failed.size} scenes' clips`} couldn't be read on this device, so ${decoded.failed.size === 1 ? "it shows" : "they show"} a plain moving background.` : "";
      setNote(
        (result.realtime
          ? `Saved ${name} (${size}). This browser recorded it in real time, so it took as long as the video.`
          : `Saved ${name} (${size}) to your downloads.${result.video === "avc" ? "" : " This device has no H.264 encoder, so a few players may not open it; YouTube will."}`) + unread
      );
      onSaved?.();
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) setNote(`Couldn't make the video: ${msg(err)}`);
    } finally {
      big.close();
      decoded?.close();
      played?.close();
      void wake?.release().catch(() => undefined);
      setJob(null);
      draw(clock.current.drawn);
    }
  }

  async function share() {
    if (!saved) return;
    try {
      await navigator.share({ files: [saved], title: videoRef.current.title });
    } catch {
      // Closed the share sheet.
    }
  }

  const total = ready?.tl.total ?? 0;
  const current = ready ? sceneAt(ready.tl.starts, t) : 0;

  return (
    <div className={`mplayer ${video.length === "short" ? "vertical" : ""}`}>
      <div className="mplayer-frame" style={{ aspectRatio: video.length === "short" ? "9 / 16" : "16 / 9" }}>
        <canvas ref={canvasRef} width={size.w} height={size.h} aria-label={`Preview of ${video.title}`} />
        {loading && (
          <div className="mplayer-over">
            <LoaderCircle size={16} className="spin" /> Loading scene {loading.done} of {loading.total}…
          </div>
        )}
        {hold && !loading && <div className="mplayer-over">The preview updates when the voice and {video.visuals === "animated" ? "clips" : "pictures"} are done.</div>}
        {ready && !playing && !job && !loading && !hold && (
          <button type="button" className="vplayer-big" onClick={() => void play()} aria-label="Play">
            {t >= total - 0.05 ? <RotateCcw size={28} /> : <Play size={30} />}
          </button>
        )}
        {job && (
          <div className="mplayer-over">
            <LoaderCircle size={16} className="spin" /> {job.phase}
            {job.phase === "Making the video" ? ` ${Math.round(job.progress * 100)}%` : ""}
            <span className="faint small">Keep this screen open.</span>
          </div>
        )}
      </div>
      <div className="mplayer-bar">
        <button type="button" className="btn sm ghost icon" onClick={() => (playing ? stop() : void play())} disabled={!ready || Boolean(job) || hold} aria-label={playing ? "Pause" : "Play"}>
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button type="button" className="btn sm ghost icon" onClick={() => void play(0)} disabled={!ready || Boolean(job) || hold} aria-label="Play from the start">
          <RotateCcw size={15} />
        </button>
        <button type="button" className="btn sm ghost icon" onClick={() => setMuted((m) => !m)} aria-label={muted ? "Unmute" : "Mute"}>
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
        <input
          className="mplayer-scrub"
          type="range"
          min={0}
          max={total || 1}
          step={0.01}
          value={Math.min(t, total)}
          onChange={(e) => seek(Number(e.target.value))}
          disabled={!ready || Boolean(job) || hold}
          aria-label="Time"
        />
        <span className="faint small mono">
          {mm(Math.min(t, total))} / {mm(total)}
        </span>
      </div>
      {ready && ready.tl.starts.length > 1 && ready.tl.starts.length <= 40 && (
        <div className="mplayer-shots" role="group" aria-label="Jump to a scene">
          {ready.tl.starts.map((s, i) => (
            <button key={i} type="button" className={i === current ? "on" : ""} onClick={() => seek(s + 0.4)} disabled={Boolean(job) || hold}>
              {i + 1}
            </button>
          ))}
        </div>
      )}
      <div className="stack" style={{ gap: 6 }}>
        <div className="row wrap" style={{ gap: 6 }}>
          <button type="button" className="btn primary" onClick={() => void save()} disabled={!ready || Boolean(job) || hold}>
            {job ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />} Save the video (MP4)
          </button>
          {saved && (
            <button type="button" className="btn" onClick={() => void share()}>
              <Share2 size={15} /> Share to YouTube…
            </button>
          )}
          {job && (
            <button type="button" className="btn ghost" onClick={() => job.abort.abort()}>
              <X size={15} /> Cancel
            </button>
          )}
        </div>
        {job?.phase === "Making the video" && (
          <div className="mprogress" role="progressbar" aria-valuenow={Math.round(job.progress * 100)} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${job.progress * 100}%` }} />
          </div>
        )}
        <span className="faint small">
          {note ||
            (video.length === "long"
              ? "Made here on your device at 1080p, 30 frames a second. A long video takes a few minutes: keep the screen on."
              : "Made here on your device at 1080 × 1920, 30 frames a second, with the voice and music mixed in.")}
        </span>
      </div>
    </div>
  );
}
