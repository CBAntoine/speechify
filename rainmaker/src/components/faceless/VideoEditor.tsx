"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Check, CircleAlert, ImageIcon, LoaderCircle, Mic, Plus, RefreshCw, Sparkles, Trash2, Wand2, X } from "lucide-react";
import { api, CopyButton, useToast } from "@/components/client";
import { NeedsSetup } from "@/components/NeedsSetup";
import { Switch } from "@/components/ui";
import type { FacelessFormat, FacelessScene, FacelessVideo } from "@/lib/types";
import { descriptionWithCredits, VISUALS } from "@/lib/faceless/plan";
import { FacelessPlayer } from "./FacelessPlayer";
import { asset, mediaStatus, voiceOf } from "./render";
import type { Ready, Voice } from "./FacelessStudio";

// One faceless video: the preview and the MP4, making its voice and
// pictures scene by scene, the script to edit, and what to paste into
// YouTube.

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

type Job = { sceneId: string; what: "voice" | "picture" };
const jobKey = (j: Job) => `${j.sceneId}:${j.what}`;

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    })
  );
}

const VISUAL_LABEL = { ai: "Picture", stock: "Photo search", text: "Big words on screen" } as const;

export function VideoEditor({
  video: initial,
  format,
  ready,
  voices,
  defaultVoice,
  onChange,
  onDelete,
  onBack,
}: {
  video: FacelessVideo;
  format?: FacelessFormat;
  ready: Ready;
  voices: Voice[] | null;
  defaultVoice: string;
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
  const [meta, setMeta] = useState({ title: initial.title, description: initial.description, tags: initial.tags.join(", ") });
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

  async function saveMeta(p: Partial<Pick<FacelessVideo, "title" | "description" | "tags" | "music" | "voiceId">> | { voiceId: string | null }) {
    try {
      const r = await api<{ video: FacelessVideo }>(`/api/faceless/videos/${latest.current.id}`, { method: "PATCH", json: p });
      setVideo((v) => ({ ...r.video, scenes: v.scenes }));
    } catch (err) {
      toast(msg(err), "error");
    }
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
    const st = mediaStatus(v, defaultVoice);
    const jobs: Job[] = only ?? [...st.needsVoice.map((s) => ({ sceneId: s.id, what: "voice" as const })), ...st.needsPicture.map((s) => ({ sceneId: s.id, what: "picture" as const }))];
    if (!jobs.length) return;
    const abort = new AbortController();
    setMaking({ done: 0, total: jobs.length, abort });
    let failures = 0;
    let first = "";
    const run = async (j: Job) => {
      if (abort.signal.aborted || failures >= 3) return;
      setWorking((w) => new Set(w).add(jobKey(j)));
      try {
        const r = await api<{ scene: FacelessScene }>(`/api/faceless/videos/${v.id}/scenes/${j.sceneId}`, { method: "POST", json: { make: j.what }, signal: abort.signal });
        setVideo((cur) => ({ ...cur, scenes: cur.scenes.map((s) => (s.id === j.sceneId ? (j.what === "voice" ? { ...s, voice: r.scene.voice } : { ...s, image: r.scene.image }) : s)) }));
        setFailed((f) => {
          const n = { ...f };
          delete n[jobKey(j)];
          return n;
        });
      } catch (err) {
        if (abort.signal.aborted) return;
        failures++;
        first ||= msg(err);
        setFailed((f) => ({ ...f, [jobKey(j)]: msg(err) }));
      } finally {
        setWorking((w) => {
          const n = new Set(w);
          n.delete(jobKey(j));
          return n;
        });
        setMaking((m) => m && { ...m, done: m.done + 1 });
      }
    };
    await Promise.all([mapLimit(jobs.filter((j) => j.what === "voice"), 3, run), mapLimit(jobs.filter((j) => j.what === "picture"), v.visuals === "stock" ? 3 : 2, run)]);
    setMaking(null);
    if (abort.signal.aborted) toast("Stopped. What was made is kept.");
    else if (failures >= 3) toast(`Stopped after a few problems: ${first}`, "error");
    else if (first) toast(first, "error");
    else if (!only) toast(`${v.visuals === "text" ? "The voice is" : "The voice and pictures are"} ready. Play the preview, then save the video.`);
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
    if (!window.confirm("Delete this video, its voice and its pictures? This can't be undone.")) return;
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
  const started = status.voiced > 0 || (!textOnly && status.pictured > 0);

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
          <FacelessPlayer video={video} hold={Boolean(making) || saving} />
        </div>

        <div className="stack" style={{ gap: 16, minWidth: 0 }}>
          <section className="card">
            <div className="card-head">
              <h2>{textOnly ? "Voice" : "Voice and pictures"}</h2>
              <span className={`badge ${status.ready ? "good" : "warm"}`}>{status.ready ? "Ready" : `${needs} to make`}</span>
            </div>
            <div className="card-body stack" style={{ gap: 10 }}>
              <div className="fmeters">
                <span>
                  <Mic size={14} /> Voice {status.voiced} of {video.scenes.length}
                </span>
                {video.visuals !== "text" && (
                  <span>
                    <ImageIcon size={14} /> Pictures {status.pictured} of {video.scenes.length}
                  </span>
                )}
              </div>
              {!ready.voice ? (
                <NeedsSetup what="elevenlabs" block>
                  The voice{video.visuals === "ai" ? " and the AI pictures need" : " needs"} ElevenLabs.
                </NeedsSetup>
              ) : video.visuals === "stock" && !ready.stock ? (
                <NeedsSetup what="pexels" block>
                  Stock photos need a free Pexels key.
                </NeedsSetup>
              ) : null}
              <div className="row wrap" style={{ gap: 6 }}>
                {making ? (
                  <button type="button" className="btn" onClick={() => making.abort.abort()}>
                    <X size={15} /> Stop
                  </button>
                ) : (
                  <button type="button" className="btn primary" onClick={() => void makeMedia()} disabled={status.ready || !ready.voice || saving}>
                    <Wand2 size={15} /> {started ? "Make the rest" : textOnly ? "Make the voice" : "Make voice and pictures"}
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
                    {making.done} of {making.total} done. {video.visuals === "ai" ? "AI pictures take up to a minute each, a few at a time." : "A few at a time."} Keep this screen open; the script is locked until it's done.
                  </span>
                </div>
              )}
              {!making && (
                <span className="faint small">
                  {video.visuals === "ai"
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
                  const errV = failed[`${s.id}:voice`];
                  const errP = failed[`${s.id}:picture`];
                  return (
                    <li key={s.id} className="fscene">
                      <div className={`fscene-thumb ${video.length}`}>
                        {video.visuals === "text" ? (
                          <span className="fscene-words">{visual}</span>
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
                        <label className="fscene-visual">
                          <span>{VISUAL_LABEL[video.visuals]}</span>
                          <input
                            className="input"
                            value={visual}
                            readOnly={locked}
                            onChange={(e) => setDrafts((x) => ({ ...x, [s.id]: { ...x[s.id], visual: e.target.value } }))}
                            onBlur={blurScene}
                          />
                        </label>
                        <div className="fscene-foot">
                          <span className={`fchip ${s.voice && !voiceStale ? "ok" : ""}`}>
                            {working.has(`${s.id}:voice`) ? <LoaderCircle size={12} className="spin" /> : <Mic size={12} />}
                            {s.voice ? `${s.voice.seconds.toFixed(1)} s${voiceStale ? ", other voice" : ""}` : "No voice yet"}
                          </span>
                          {video.visuals !== "text" && (
                            <span className={`fchip ${s.image && !picStale ? "ok" : ""}`}>
                              <ImageIcon size={12} /> {s.image ? (picStale ? "Out of date" : s.image.source === "stock" ? "Photo" : "Picture") : "No picture yet"}
                            </span>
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
                            {video.visuals !== "text" && s.image && (
                              <button type="button" className="btn sm ghost icon" title="New picture" aria-label={`New picture for scene ${k + 1}`} disabled={locked || !ready.voice} onClick={() => void makeMedia([{ sceneId: s.id, what: "picture" }])}>
                                <ImageIcon size={13} />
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
                <span className="faint small">{saving ? "Saving…" : dirty ? "Changes save when you leave a box." : "Changing a line remakes its voice; changing a picture's words marks it out of date."}</span>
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
                {usesStock && <small>The Pexels photographers are added to the end when you copy it.</small>}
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
                <li>Read the script once before you post: Claude sticks to facts it's sure of, but you're the publisher.</li>
                <li>Keep every video different: a new subject, a new angle and new facts. YouTube doesn't pay channels whose videos look mass-produced or repetitive.</li>
              </ol>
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
          </div>
        </div>
      </div>
    </div>
  );
}
