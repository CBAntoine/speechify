"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Check, ChevronDown, CircleAlert, Film, ImageIcon, LoaderCircle, Mic, Play, Plus, RefreshCw, Sparkles, Trash2, Wand2, X } from "lucide-react";
import { api, CopyButton, useToast } from "@/components/client";
import { NeedsSetup } from "@/components/NeedsSetup";
import { Switch } from "@/components/ui";
import type { FacelessFormat, FacelessScene, FacelessVideo } from "@/lib/types";
import { clipLength, clipNeed, clipsEstimate, descriptionWithCredits, STYLES, usd, VISUALS } from "@/lib/faceless/plan";
import type { YouTubeView } from "@/lib/youtube/plan";
import { FacelessPlayer, type PlayerHandle, type PlayerStatus } from "./FacelessPlayer";
import { asset, mediaStatus, voiceOf } from "./render";
import { writer, type Ready, type Voice } from "./FacelessStudio";
import { YouTubePost } from "./YouTubePost";

// One faceless video: the preview and the MP4, posting it to YouTube,
// making its voice and pictures (or animated clips) scene by scene, the
// script to edit, and the title, description and tags YouTube gets.

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** For an animated video, a scene's "picture" is its clip. `again` asks for a new one in place of an up-to-date one. */
/** `again`: a new clip even though the scene has one. `resume`: only collect a clip Grok is already making (never order one). */
type Job = { sceneId: string; what: "voice" | "picture"; again?: boolean; resume?: boolean };
const jobKey = (j: Job) => `${j.sceneId}:${j.what}`;

type ClipReply = { scene: FacelessScene; pending: boolean; progress?: number; note?: string; spent: number };

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    });
  });

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    })
  );
}

const VISUAL_LABEL = { animated: "What moves on screen", ai: "Picture", stock: "Photo search", text: "Big words on screen" } as const;

export function VideoEditor({
  video: initial,
  format,
  ready,
  voices,
  defaultVoice,
  youtube,
  onYouTube,
  autoPost,
  onChange,
  onDelete,
  onBack,
}: {
  video: FacelessVideo;
  format?: FacelessFormat;
  ready: Ready;
  voices: Voice[] | null;
  defaultVoice: string;
  /** The YouTube connection, and what to do when its settings change. */
  youtube: YouTubeView;
  onYouTube: (v: YouTubeView) => void;
  /** Opened to be posted straight away (from Today). */
  autoPost: boolean;
  onChange: (v: FacelessVideo) => void;
  onDelete: () => void;
  onBack: () => void;
}) {
  const toast = useToast();
  const [video, setVideo] = useState(initial);
  const [drafts, setDrafts] = useState<Record<string, { narration?: string; visual?: string }>>({});
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState("");
  const [making, setMaking] = useState<{ done: number; total: number; abort: AbortController } | null>(null);
  const [working, setWorking] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [meta, setMeta] = useState({ title: initial.title, description: initial.description, tags: initial.tags.join(", "), look: initial.look ?? "" });
  const [peek, setPeek] = useState("");
  const [waitNote, setWaitNote] = useState("");
  const [player, setPlayer] = useState<PlayerStatus>({ ready: false });
  const playerRef = useRef<PlayerHandle>(null);
  const latest = useRef(video);
  latest.current = video;

  useEffect(() => onChange(video), [video, onChange]);

  const status = mediaStatus(video, defaultVoice);
  const voiceName = (id: string) => voices?.find((v) => v.voiceId === id)?.name;
  const locked = Boolean(making) || saving;
  const dirty = Object.keys(drafts).length > 0;

  /** Save the script as it stands, with any unsaved edits. */
  async function saveScript(scenes?: { id?: string; narration: string; visual: string }[]): Promise<FacelessVideo | undefined> {
    const v = latest.current;
    const list = scenes ?? v.scenes.map((s) => ({ id: s.id, narration: drafts[s.id]?.narration ?? s.narration, visual: drafts[s.id]?.visual ?? s.visual }));
    setSaving(true);
    try {
      const r = await api<{ video: FacelessVideo }>(`/api/faceless/videos/${v.id}`, { method: "PATCH", json: { scenes: list } });
      setVideo(r.video);
      setDrafts({});
      return r.video;
    } catch (err) {
      toast(msg(err), "error");
      return undefined;
    } finally {
      setSaving(false);
    }
  }

  async function saveMeta(p: Partial<Pick<FacelessVideo, "title" | "description" | "tags" | "music" | "voiceId" | "look">> | { voiceId: string | null }): Promise<boolean> {
    try {
      const r = await api<{ video: FacelessVideo }>(`/api/faceless/videos/${latest.current.id}`, { method: "PATCH", json: p });
      setVideo((v) => ({ ...r.video, scenes: v.scenes }));
      return true;
    } catch (err) {
      toast(msg(err), "error");
      return false;
    }
  }

  /** Before posting: save anything typed and not yet saved, since YouTube gets the title, description and tags as saved. */
  async function flush(): Promise<{ ok: boolean; ready: boolean }> {
    let v = latest.current;
    if (dirty) {
      const saved = await saveScript();
      if (!saved) return { ok: false, ready: false };
      v = saved;
    }
    const p: Partial<Pick<FacelessVideo, "title" | "description" | "tags">> = {};
    if (meta.title.trim() && meta.title !== v.title) p.title = meta.title;
    if (meta.description !== v.description) p.description = meta.description;
    if (meta.tags !== v.tags.join(", ")) p.tags = meta.tags.split(",");
    if (Object.keys(p).length && !(await saveMeta(p))) return { ok: false, ready: false };
    return { ok: true, ready: mediaStatus(v, defaultVoice).ready };
  }

  const blurScene = () => {
    if (dirty && !locked) void saveScript();
  };

  async function makeMedia(only?: Job[]) {
    let v = latest.current;
    if (dirty) {
      const saved = await saveScript();
      if (!saved) return;
      v = saved;
    }
    const animated = v.visuals === "animated";
    const st = mediaStatus(v, defaultVoice);
    const all: Job[] = only ?? [...st.needsVoice.map((s) => ({ sceneId: s.id, what: "voice" as const })), ...st.needsPicture.map((s) => ({ sceneId: s.id, what: "picture" as const }))];
    // Without a Grok key, an animated video can still get its voice.
    const jobs = animated && !ready.grok ? all.filter((j) => j.what === "voice") : all;
    if (!jobs.length) return;
    const abort = new AbortController();
    setMaking({ done: 0, total: jobs.length, abort });
    setWaitNote("");
    let failures = 0;
    let first = "";
    const begin = (j: Job) => setWorking((w) => new Set(w).add(jobKey(j)));
    const end = (j: Job, scene?: FacelessScene, err?: unknown) => {
      if (scene) {
        setVideo((cur) => ({ ...cur, scenes: cur.scenes.map((s) => (s.id === j.sceneId ? (j.what === "voice" ? { ...s, voice: scene.voice } : { ...s, image: scene.image, clip: scene.clip, clipJob: scene.clipJob }) : s)) }));
        setFailed((f) => {
          const n = { ...f };
          delete n[jobKey(j)];
          return n;
        });
      } else if (err !== undefined && !abort.signal.aborted) {
        failures++;
        first ||= msg(err);
        setFailed((f) => ({ ...f, [jobKey(j)]: msg(err) }));
      }
      setWorking((w) => {
        const n = new Set(w);
        n.delete(jobKey(j));
        return n;
      });
      setMaking((m) => m && { ...m, done: m.done + 1 });
    };
    const run = async (j: Job) => {
      if (abort.signal.aborted || failures >= 3) return;
      begin(j);
      try {
        const r = await api<{ scene: FacelessScene }>(`/api/faceless/videos/${v.id}/scenes/${j.sceneId}`, { method: "POST", json: { make: j.what }, signal: abort.signal });
        end(j, r.scene);
      } catch (err) {
        end(j, undefined, err);
      }
    };
    const clip = (j: Job, body: { wait: number; again?: boolean }) =>
      api<ClipReply>(`/api/faceless/videos/${v.id}/scenes/${j.sceneId}`, { method: "POST", json: { make: "clip", resume: j.resume, ...body }, signal: abort.signal }).then((r) => {
        // Keep the scene's clip and the one being made in step with the server.
        setVideo((cur) => ({ ...cur, clipSpend: r.spent, scenes: cur.scenes.map((s) => (s.id === j.sceneId ? { ...s, clip: r.scene.clip, clipJob: r.scene.clipJob } : s)) }));
        return r;
      });
    // After a problem the server has usually given the clip up; it says so again when the video is next opened.
    const forget = (j: Job) => setVideo((cur) => ({ ...cur, scenes: cur.scenes.map((s) => (s.id === j.sceneId ? { ...s, clipJob: undefined } : s)) }));
    if (animated) {
      // The voice first: each clip is made as long as its scene's narration.
      await mapLimit(jobs.filter((j) => j.what === "voice"), 3, run);
      // Then start every clip (Grok makes them at the same time) and collect them as they finish.
      const waiting: Job[] = [];
      await mapLimit(jobs.filter((j) => j.what === "picture"), 4, async (j) => {
        if (abort.signal.aborted || failures >= 3) return;
        begin(j);
        try {
          const r = await clip(j, { wait: 0, again: j.again });
          if (r.pending) waiting.push(j);
          else end(j, r.scene);
        } catch (err) {
          if (!abort.signal.aborted) forget(j);
          end(j, undefined, err);
        }
      });
      const until = Date.now() + 25 * 60_000;
      await mapLimit(waiting, 6, async (j) => {
        try {
          for (;;) {
            if (abort.signal.aborted) return end(j);
            if (Date.now() > until) throw new Error("Grok is taking a long time with this clip. Open this video again later to collect it (it won't be paid for twice).");
            const asked = Date.now();
            const r = await clip(j, { wait: 25 });
            if (!r.pending) return end(j, r.scene);
            if (r.note) {
              setWaitNote(r.note);
              await pause(8000, abort.signal);
            } else if (Date.now() - asked < 3000) await pause(3000, abort.signal);
          }
        } catch (err) {
          if (!abort.signal.aborted && !(err instanceof Error && /taking a long time/.test(err.message))) forget(j);
          end(j, undefined, err);
        }
      });
    } else {
      await Promise.all([mapLimit(jobs.filter((j) => j.what === "voice"), 3, run), mapLimit(jobs.filter((j) => j.what === "picture"), v.visuals === "stock" ? 3 : 2, run)]);
    }
    setMaking(null);
    setWaitNote("");
    const kind = animated ? "clips" : "pictures";
    if (abort.signal.aborted) toast(animated ? "Stopped. What was made is kept; clips Grok had started are collected next time." : "Stopped. What was made is kept.");
    else if (failures >= 3) toast(`Stopped after a few problems: ${first}`, "error");
    else if (first) toast(first, "error");
    else if (!only) toast(`${v.visuals === "text" || jobs.length < all.length ? "The voice is" : `The voice and ${kind} are`} ready. Play the preview, then save the video.`);
  }

  // Clips Grok was still making when this video was last closed (or the screen was reloaded): collect them now. Nothing new is ordered.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !ready.grok || initial.visuals !== "animated") return;
    resumed.current = true;
    const coming = initial.scenes.filter((s) => s.clipJob && s.clipJob.from === s.visual);
    if (coming.length) void makeMedia(coming.map((s) => ({ sceneId: s.id, what: "picture", resume: true })));
    // Once, when the video opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function dropClips() {
    if (!window.confirm("Delete this video's clips to free up space? The script and voice stay, but saving the video again means paying Grok to make the clips again.")) return;
    setBusy("clips");
    try {
      const r = await api<{ video: FacelessVideo }>(`/api/faceless/videos/${video.id}`, { method: "POST", json: { action: "drop-clips" } });
      setVideo(r.video);
      toast("Clips deleted.");
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setBusy("");
    }
  }

  async function reword() {
    setBusy("reword");
    try {
      const r = await api<{ video: FacelessVideo }>(`/api/faceless/videos/${video.id}`, { method: "POST", json: { action: "reword" } });
      setVideo(r.video);
      setDrafts({});
      toast(r.video.copied.length ? "Some wording still matches. Edit those lines by hand." : "Reworded. The script is all original now.", r.video.copied.length ? "error" : "ok");
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setBusy("");
    }
  }

  async function removeVideo() {
    if (!window.confirm(`Delete this video, its voice and its ${video.visuals === "animated" ? "clips" : "pictures"}? This can't be undone.`)) return;
    setBusy("delete");
    try {
      await api(`/api/faceless/videos/${video.id}`, { method: "DELETE" });
      onDelete();
    } catch (err) {
      toast(msg(err), "error");
      setBusy("");
    }
  }

  const sceneList = (change: (list: { id?: string; narration: string; visual: string }[]) => void) => {
    const list = video.scenes.map((s) => ({ id: s.id, narration: drafts[s.id]?.narration ?? s.narration, visual: drafts[s.id]?.visual ?? s.visual }));
    change(list);
    void saveScript(list);
  };

  const description = descriptionWithCredits(video.description, video.scenes);
  const usesStock = video.scenes.some((s) => s.image?.source === "stock");
  const minutes = Math.round(video.scenes.reduce((a, s) => a + (s.voice?.seconds ?? s.narration.split(/\s+/).length / 2.6), 0));
  const needs = status.needsVoice.length + status.needsPicture.length;
  const textOnly = video.visuals === "text";
  const animated = video.visuals === "animated";
  const longVisual = animated || video.visuals === "ai";
  const started = status.voiced > 0 || (!textOnly && status.pictured > 0);
  // Animated: what the clips still to make would cost, and what's been spent.
  const sceneSeconds = (s: FacelessScene) => s.voice?.seconds ?? s.narration.split(/\s+/).length / 2.6;
  const clipCost = (s: FacelessScene) => {
    const last = video.scenes[video.scenes.length - 1]?.id === s.id;
    return clipLength(clipNeed(sceneSeconds(s), last)) * ready.clipRate;
  };
  const toMake = animated ? status.needsPicture.reduce((a, s) => a + clipCost(s), 0) : 0;
  const whole = animated ? clipsEstimate(video.scenes.map(sceneSeconds), ready.clipRate) : undefined;
  const spent = video.clipSpend ?? 0;
  const clipMb = video.scenes.reduce((a, s) => a + (s.clip?.bytes ?? 0), 0) / 1e6;
  const ytOn = Boolean(youtube.channel) && !youtube.error;
  // Posting by hand: what to copy, and what to answer when YouTube asks.
  const byHand = (
    <>
      <div className="row wrap" style={{ gap: 6 }}>
        <CopyButton text={video.title} label="Copy title" />
        <CopyButton text={description} label="Copy description" />
        <CopyButton text={video.tags.join(", ")} label="Copy tags" />
        <a className="btn sm" href="https://studio.youtube.com" target="_blank" rel="noopener">
          YouTube Studio <ArrowUpRight size={14} />
        </a>
      </div>
      <ol className="setup-steps">
        <li>Save the video above, then upload it in the YouTube app (tap +, then Upload a video), or in YouTube Studio on a computer.</li>
        <li>Paste the title, description and tags.</li>
        {video.visuals === "ai" && <li>When YouTube asks whether the video has altered or synthetic content, answer Yes if the AI pictures look like real photos of real places or events.</li>}
        {animated && (
          <li>
            {video.style === "lifelike"
              ? "When YouTube asks whether the video has altered or synthetic content, answer Yes: the lifelike clips look like real footage."
              : "Animation that clearly isn't real footage doesn't need YouTube's altered or synthetic content label; answer No unless a clip could pass for real footage."}
          </li>
        )}
      </ol>
    </>
  );

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <button type="button" className="btn sm ghost" onClick={onBack}>
          <ArrowLeft size={15} /> All videos
        </button>
        <span className="faint small">
          {video.length === "short" ? "Short" : "Long"} · {video.scenes.length} scenes · {VISUALS[video.visuals].label} · {format?.name ?? "Classic explainer"}
        </span>
      </div>

      <div className="fedit">
        <div className="fedit-side">
          <FacelessPlayer ref={playerRef} onStatus={setPlayer} video={video} hold={Boolean(making) || saving} />
        </div>

        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          <YouTubePost
            video={video}
            yt={youtube}
            onYt={onYouTube}
            mediaReady={status.ready}
            locked={locked}
            player={player}
            makeFile={(o) => playerRef.current?.makeFile(o) ?? Promise.reject(new Error("The preview is still loading. Try again in a moment."))}
            cancelMake={() => playerRef.current?.cancel()}
            flush={flush}
            onPosted={(posted) => setVideo((v) => ({ ...v, posted }))}
            auto={autoPost}
          />
          <section className="card">
            <div className="card-head">
              <h2>{textOnly ? "Voice" : animated ? "Voice and clips" : "Voice and pictures"}</h2>
              <span className={`badge ${status.ready ? "good" : "warm"}`}>{status.ready ? "Ready" : `${needs} to make`}</span>
            </div>
            <div className="card-body stack" style={{ gap: 10 }}>
              <div className="fmeters">
                <span>
                  <Mic size={14} /> Voice {status.voiced} of {video.scenes.length}
                </span>
                {video.visuals !== "text" && (
                  <span>
                    {animated ? <Film size={14} /> : <ImageIcon size={14} />} {animated ? "Clips" : "Pictures"} {status.pictured} of {video.scenes.length}
                  </span>
                )}
                {animated && spent > 0 && <span>Spent {usd(spent)}</span>}
              </div>
              {!ready.voice ? (
                <NeedsSetup what="elevenlabs" block>
                  The voice{video.visuals === "ai" ? " and the AI pictures need" : " needs"} ElevenLabs.
                </NeedsSetup>
              ) : video.visuals === "stock" && !ready.stock ? (
                <NeedsSetup what="pexels" block>
                  Stock photos need a free Pexels key.
                </NeedsSetup>
              ) : animated && !ready.grok ? (
                <NeedsSetup what="grok" block>
                  The animated clips need Grok (xAI). Until it's connected, only the voice is made.
                </NeedsSetup>
              ) : null}
              <div className="row wrap" style={{ gap: 6 }}>
                {making ? (
                  <button type="button" className="btn" onClick={() => making.abort.abort()}>
                    <X size={15} /> Stop
                  </button>
                ) : (
                  <button type="button" className="btn primary" onClick={() => void makeMedia()} disabled={status.ready || !ready.voice || saving}>
                    <Wand2 size={15} /> {started ? "Make the rest" : textOnly ? "Make the voice" : animated ? "Make voice and clips" : "Make voice and pictures"}
                  </button>
                )}
                <label className="field" style={{ minWidth: 180, flex: "1 1 180px" }}>
                  <select
                    className="input select"
                    value={video.voiceId ?? ""}
                    disabled={locked || !ready.voice}
                    onChange={(e) => {
                      const id = e.target.value || null;
                      setVideo((v) => ({ ...v, voiceId: id ?? undefined }));
                      void saveMeta({ voiceId: id });
                    }}
                    aria-label="Voice"
                  >
                    <option value="">Voice: {voiceName(defaultVoice) ?? "default"}</option>
                    {(voices ?? [])
                      .filter((x) => x.voiceId !== defaultVoice)
                      .map((x) => (
                        <option key={x.voiceId} value={x.voiceId}>
                          Voice: {x.name}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              {making && (
                <div className="stack" style={{ gap: 6 }}>
                  <div className="progress" role="progressbar" aria-valuenow={Math.round((making.done / making.total) * 100)} aria-valuemin={0} aria-valuemax={100}>
                    <div style={{ width: `${(making.done / making.total) * 100}%` }} />
                  </div>
                  <span className="faint small">
                    {making.done} of {making.total} done.{" "}
                    {animated
                      ? waitNote || "Grok makes the clips at the same time; each takes a minute or two."
                      : video.visuals === "ai"
                        ? "AI pictures take up to a minute each, a few at a time."
                        : "A few at a time."}{" "}
                    Keep this screen open; the script is locked until it's done.
                  </span>
                </div>
              )}
              {!making && (
                <span className="faint small">
                  {video.daily && video.posted && !started ? `This daily video's voice and ${animated ? "clips" : "pictures"} were cleared a couple of days after it was posted, to save space. Making them again costs the same as the first time. ` : ""}
                  {animated
                    ? status.needsPicture.length
                      ? `${status.needsPicture.length} clip${status.needsPicture.length === 1 ? "" : "s"} to make: about ${usd(toMake)} from your xAI account (the whole video's clips: about ${usd(whole?.dollars ?? 0)}). Voice from your ElevenLabs credits.`
                      : `All ${video.scenes.length} clips are made${spent > 0 ? `; they cost ${usd(spent)}` : ""}. Voice from your ElevenLabs credits.`
                    : video.visuals === "ai"
                    ? `About ${video.scenes.length} AI pictures and ${minutes > 1 ? `${minutes} minutes` : "a minute"} of voice, from your ElevenLabs credits.`
                    : video.visuals === "stock"
                      ? `Voice from your ElevenLabs credits; photos are free from Pexels.`
                      : `Voice from your ElevenLabs credits; the bold text is free.`}
                  {status.voiced > 0 && status.needsVoice.some((s) => s.voice) ? " Scenes read by a different voice are remade." : ""}
                </span>
              )}
              <div className="row wrap" style={{ gap: 6 }}>
                <Switch
                  checked={video.music === "pad"}
                  onChange={(on) => {
                    setVideo((v) => ({ ...v, music: on ? "pad" : "none" }));
                    void saveMeta({ music: on ? "pad" : "none" });
                  }}
                  label="Soft music"
                  hint="Quiet music made in code, under the voice. Free to use on YouTube."
                  disabled={locked}
                />
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Script</h2>
              {video.copied.length > 0 ? (
                <span className="badge warm">
                  <CircleAlert size={12} /> {video.copied.length} phrase{video.copied.length === 1 ? "" : "s"} match the model
                </span>
              ) : format?.fingerprintId ? (
                <span className="badge good">
                  <Check size={12} /> Original wording
                </span>
              ) : null}
            </div>
            <div className="card-body stack" style={{ gap: 12 }}>
              {video.angle && (
                <p className="small" style={{ margin: 0 }}>
                  <b>Angle:</b> {video.angle}
                </p>
              )}
              {animated && (
                <label className="field">
                  <span>Characters and world (every clip){video.style ? ` · ${STYLES[video.style].label}` : ""}</span>
                  <textarea
                    className="textarea"
                    value={meta.look}
                    rows={3}
                    maxLength={800}
                    readOnly={locked}
                    placeholder="Who appears in every clip and what the world looks like, so the clips match."
                    onChange={(e) => setMeta((m) => ({ ...m, look: e.target.value }))}
                    onBlur={() => meta.look !== (video.look ?? "") && void saveMeta({ look: meta.look })}
                  />
                  <small>Grok gets this with every scene, so clips made one at a time still match. Changes apply to clips made from now on.</small>
                </label>
              )}
              {video.copied.length > 0 && (
                <div className="fwarn">
                  <span className="small">
                    These match the video you modelled word for word: {video.copied.map((c) => `“${c}”`).join(", ")}. Reword them so the script is all yours.
                  </span>
                  <button type="button" className="btn sm" onClick={() => void reword()} disabled={locked || busy !== ""}>
                    {busy === "reword" ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />} Reword them
                  </button>
                </div>
              )}
              <ol className="fscenes">
                {video.scenes.map((s, k) => {
                  const d = drafts[s.id];
                  const narration = d?.narration ?? s.narration;
                  const visual = d?.visual ?? s.visual;
                  const voiceStale = s.voice && s.voice.voiceId !== voiceOf(video, defaultVoice);
                  const picStale = s.image && s.image.from !== s.visual;
                  const clipStale = s.clip && s.clip.from !== s.visual;
                  // Grok is making a clip for what the scene shows now (a first one, or one to replace the old).
                  const clipComing = Boolean(s.clipJob && s.clipJob.from === s.visual);
                  const errV = failed[`${s.id}:voice`];
                  const errP = failed[`${s.id}:picture`];
                  return (
                    <li key={s.id} className="fscene">
                      <div className={`fscene-thumb ${video.length}`}>
                        {video.visuals === "text" ? (
                          <span className="fscene-words">{visual}</span>
                        ) : animated ? (
                          s.clip && peek === s.id ? (
                            <video src={asset(s.clip.assetId)} autoPlay muted loop playsInline onClick={() => setPeek("")} aria-label={`Scene ${k + 1}'s clip`} />
                          ) : working.has(`${s.id}:picture`) ? (
                            <LoaderCircle size={16} className="spin" />
                          ) : s.clip ? (
                            <button type="button" className="fscene-play" onClick={() => setPeek(s.id)} aria-label={`Play scene ${k + 1}'s clip`}>
                              <Play size={16} />
                            </button>
                          ) : (
                            <Film size={16} />
                          )
                        ) : s.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={asset(s.image.assetId)} alt={s.image.from} loading="lazy" />
                        ) : working.has(`${s.id}:picture`) ? (
                          <LoaderCircle size={16} className="spin" />
                        ) : (
                          <ImageIcon size={16} />
                        )}
                        <span className="fscene-n">{k + 1}</span>
                      </div>
                      <div className="stack" style={{ gap: 6, minWidth: 0, flex: 1 }}>
                        <textarea
                          className="textarea"
                          value={narration}
                          rows={video.length === "short" ? 2 : 3}
                          readOnly={locked}
                          aria-label={`Scene ${k + 1} narration`}
                          onChange={(e) => setDrafts((x) => ({ ...x, [s.id]: { ...x[s.id], narration: e.target.value } }))}
                          onBlur={blurScene}
                        />
                        <label className={`fscene-visual${longVisual ? " tall" : ""}`}>
                          <span>{VISUAL_LABEL[video.visuals]}</span>
                          {longVisual ? (
                            // A clip or picture prompt is a sentence or two: room to read and edit it on a phone.
                            <textarea
                              className="textarea"
                              value={visual}
                              rows={2}
                              readOnly={locked}
                              onChange={(e) => setDrafts((x) => ({ ...x, [s.id]: { ...x[s.id], visual: e.target.value } }))}
                              onBlur={blurScene}
                            />
                          ) : (
                            <input
                              className="input"
                              value={visual}
                              readOnly={locked}
                              onChange={(e) => setDrafts((x) => ({ ...x, [s.id]: { ...x[s.id], visual: e.target.value } }))}
                              onBlur={blurScene}
                            />
                          )}
                        </label>
                        <div className="fscene-foot">
                          <span className={`fchip ${s.voice && !voiceStale ? "ok" : ""}`}>
                            {working.has(`${s.id}:voice`) ? <LoaderCircle size={12} className="spin" /> : <Mic size={12} />}
                            {s.voice ? `${s.voice.seconds.toFixed(1)} s${voiceStale ? ", other voice" : ""}` : "No voice yet"}
                          </span>
                          {animated ? (
                            <span className={`fchip ${s.clip && !clipStale && !clipComing ? "ok" : ""}`}>
                              <Film size={12} /> {clipComing ? "Being made" : s.clip ? (clipStale ? "Out of date" : `Clip, ${Math.round(s.clip.seconds)} s`) : "No clip yet"}
                            </span>
                          ) : (
                            video.visuals !== "text" && (
                              <span className={`fchip ${s.image && !picStale ? "ok" : ""}`}>
                                <ImageIcon size={12} /> {s.image ? (picStale ? "Out of date" : s.image.source === "stock" ? "Photo" : "Picture") : "No picture yet"}
                              </span>
                            )
                          )}
                          {s.image?.credit && (
                            <a className="faint small" href={s.image.credit.url} target="_blank" rel="noopener">
                              {s.image.credit.name}
                            </a>
                          )}
                          <span className="fscene-actions">
                            {s.voice && (
                              <button type="button" className="btn sm ghost icon" title="Make the voice again" aria-label={`Make scene ${k + 1}'s voice again`} disabled={locked || !ready.voice} onClick={() => void makeMedia([{ sceneId: s.id, what: "voice" }])}>
                                <RefreshCw size={13} />
                              </button>
                            )}
                            {video.visuals !== "text" && !animated && s.image && (
                              <button type="button" className="btn sm ghost icon" title="New picture" aria-label={`New picture for scene ${k + 1}`} disabled={locked || !ready.voice} onClick={() => void makeMedia([{ sceneId: s.id, what: "picture" }])}>
                                <ImageIcon size={13} />
                              </button>
                            )}
                            {animated && s.clip && (
                              <button
                                type="button"
                                className="btn sm ghost icon"
                                title={`New clip (about ${usd(clipCost(s))})`}
                                aria-label={`New clip for scene ${k + 1}`}
                                disabled={locked || !ready.grok}
                                onClick={() => void makeMedia([{ sceneId: s.id, what: "picture", again: !clipStale }])}
                              >
                                <Film size={13} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn sm ghost icon"
                              title="Delete this scene"
                              aria-label={`Delete scene ${k + 1}`}
                              disabled={locked || video.scenes.length <= 1}
                              onClick={() => sceneList((list) => list.splice(k, 1))}
                            >
                              <Trash2 size={13} />
                            </button>
                          </span>
                        </div>
                        {(errV || errP) && <span className="small fscene-err">{errV || errP}</span>}
                      </div>
                    </li>
                  );
                })}
              </ol>
              <div className="row wrap" style={{ gap: 6 }}>
                <button
                  type="button"
                  className="btn sm"
                  disabled={locked}
                  onClick={() => sceneList((list) => list.push({ narration: "A new line for the narrator.", visual: video.visuals === "text" ? "NEW SCENE" : list[list.length - 1]?.visual ?? "" }))}
                >
                  <Plus size={14} /> Add a scene
                </button>
                {dirty && (
                  <button type="button" className="btn sm primary" onClick={() => void saveScript()} disabled={locked}>
                    {saving ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />} Save changes
                  </button>
                )}
                <span className="faint small">{saving ? "Saving…" : dirty ? "Changes save when you leave a box." : `Changing a line remakes its voice; changing ${animated ? "what a clip shows" : "a picture's words"} marks it out of date.`}</span>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Post it on YouTube</h2>
            </div>
            <div className="card-body stack" style={{ gap: 12 }}>
              <label className="field">
                <span>Title</span>
                <input
                  className="input"
                  value={meta.title}
                  maxLength={100}
                  onChange={(e) => setMeta((m) => ({ ...m, title: e.target.value }))}
                  onBlur={() => meta.title.trim() && meta.title !== video.title && void saveMeta({ title: meta.title })}
                />
              </label>
              {video.titleOptions.length > 1 && (
                <div className="chips">
                  {video.titleOptions.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`chip ${t === video.title ? "positive" : ""}`}
                      aria-pressed={t === video.title}
                      onClick={() => {
                        setMeta((m) => ({ ...m, title: t }));
                        void saveMeta({ title: t });
                      }}
                    >
                      {t === video.title && <Check size={12} />}
                      {t}
                    </button>
                  ))}
                </div>
              )}
              <label className="field">
                <span>Description</span>
                <textarea
                  className="textarea"
                  value={meta.description}
                  rows={4}
                  onChange={(e) => setMeta((m) => ({ ...m, description: e.target.value }))}
                  onBlur={() => meta.description !== video.description && void saveMeta({ description: meta.description })}
                />
                {usesStock && <small>The Pexels photographers are added to the end when it&apos;s posted or copied.</small>}
              </label>
              <label className="field">
                <span>Tags</span>
                <input
                  className="input"
                  value={meta.tags}
                  onChange={(e) => setMeta((m) => ({ ...m, tags: e.target.value }))}
                  onBlur={() => meta.tags !== video.tags.join(", ") && void saveMeta({ tags: meta.tags.split(",") })}
                />
                <small>Separated by commas.</small>
              </label>
              {ytOn ? (
                <>
                  <span className="faint small">These go to YouTube with the video when you tap Post to YouTube, under the preview.</span>
                  <details className="fold">
                    <summary>
                      <span>
                        <b className="small">Post it by hand instead</b>
                      </span>
                      <ChevronDown size={16} className="chev faint" aria-hidden />
                    </summary>
                    <div className="fold-body stack" style={{ gap: 12 }}>
                      {byHand}
                    </div>
                  </details>
                </>
              ) : (
                byHand
              )}
              <ul className="setup-steps">
                <li>Read the script once before you post: {writer(ready)} is told to stick to facts it&apos;s sure of, but you&apos;re the publisher.</li>
                <li>Keep every video different: a new subject, a new angle and new facts. YouTube doesn't pay channels whose videos look mass-produced or repetitive.</li>
              </ul>
              {usesStock && (
                <span className="faint small">
                  Photos from{" "}
                  <a href="https://www.pexels.com" target="_blank" rel="noopener" className="text-link">
                    Pexels
                  </a>
                  .
                </span>
              )}
            </div>
          </section>

          <div className="row wrap" style={{ gap: 6 }}>
            <button type="button" className="btn sm ghost" onClick={() => void removeVideo()} disabled={locked || busy !== ""}>
              {busy === "delete" ? <LoaderCircle size={14} className="spin" /> : <Trash2 size={14} />} Delete this video
            </button>
            {animated && clipMb > 0 && (
              <button type="button" className="btn sm ghost" onClick={() => void dropClips()} disabled={locked || busy !== ""} title="Keeps the script and voice">
                {busy === "clips" ? <LoaderCircle size={14} className="spin" /> : <Film size={14} />} Delete the clips (frees {clipMb < 1 ? "under 1" : Math.round(clipMb)} MB)
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
