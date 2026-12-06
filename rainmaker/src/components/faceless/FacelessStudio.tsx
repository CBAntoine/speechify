"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CalendarDays, CircleCheck, Clapperboard, Lightbulb, LoaderCircle, ScanSearch, Sparkles, Trash2, X } from "lucide-react";
import { api, useToast } from "@/components/client";
import { NeedsSetup } from "@/components/NeedsSetup";
import { Empty, Switch } from "@/components/ui";
import type { AnimationStyle, FacelessFormat, FacelessLength, FacelessVideo, FacelessVisuals } from "@/lib/types";
import { dayLabel, type DailyView } from "@/lib/faceless/daily-plan";
import { clipsGuess, SIZES, STYLE_IDS, STYLES, usd, VISUALS } from "@/lib/faceless/plan";
import { DailyCard, useDaily } from "./DailyCard";
import { mediaStatus } from "./render";
import { VideoEditor } from "./VideoEditor";
import { YouTubeCard } from "./YouTubeCard";
import { brainName, type Brain, type BrainChoice } from "@/lib/brain-words";
import { connectResult, type YouTubeView } from "@/lib/youtube/plan";

// Faceless videos: study a video that's working (its format, not its
// words), then make your own in that format: Claude writes an original
// script, ElevenLabs reads it, each scene gets an animated clip (Grok) or a
// picture, the MP4 is made on the device, and it posts to the owner's
// YouTube channel. "Write a week" makes seven different videos at once, and
// the daily video makes one every morning by itself.

export interface Ready {
  /** Something can write: Claude or the owner's ElevenLabs agent (Settings). */
  ai: boolean;
  /** Who writes right now, and who the owner picked (named when it isn't connected). */
  brain: Brain;
  use: BrainChoice;
  voice: boolean;
  stock: boolean;
  /** Grok (xAI) is connected, for animated clips. */
  grok: boolean;
  /** What a second of Grok clip costs, in US dollars. */
  clipRate: number;
}
export interface Voice {
  voiceId: string;
  name: string;
}

/** "Claude" or "your ElevenLabs agent", whoever writes (or would, once connected). */
export function writer(r: Ready, start = false): string {
  return brainName(r.brain === "none" ? r.use : r.brain, start);
}

type Tab = "videos" | "formats";
const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    })
  );
}

function useVoices(on: boolean): Voice[] | null {
  const [voices, setVoices] = useState<Voice[] | null>(null);
  useEffect(() => {
    if (!on) return;
    api<{ voices: Voice[] }>("/api/elevenlabs/voices")
      .then((r) => setVoices(r.voices))
      .catch(() => setVoices([]));
  }, [on]);
  return voices;
}

export function FacelessStudio({
  formats: f0,
  videos: v0,
  ready,
  defaultVoice,
  youtube: y0,
  daily: d0,
}: {
  formats: FacelessFormat[];
  videos: FacelessVideo[];
  ready: Ready;
  defaultVoice: string;
  youtube: YouTubeView;
  daily: DailyView;
}) {
  const toast = useToast();
  const [formats, setFormats] = useState(f0);
  const [videos, setVideos] = useState(v0);
  const [yt, setYt] = useState(y0);
  // What Google's sign-in came back with (?youtube=…), and "post it now" from Today (?post=1): read once,
  // then taken out of the address so reloading the page doesn't say it, or do it, again.
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [autoPost, setAutoPost] = useState("");
  const [tab, setTab] = useState<Tab>(f0.length || v0.length ? "videos" : "formats");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!q.has("youtube") && !q.has("post")) return;
    const result = connectResult(q.get("youtube"), q.get("why"));
    if (result) setNote(result);
    // Back from Google's sign-in: the YouTube card is on the Videos tab, which is where it was tapped.
    if (q.has("youtube")) setTab("videos");
    if (q.get("post") === "1" && q.get("v")) setAutoPost(q.get("v")!);
    for (const k of ["youtube", "why", "post"]) q.delete(k);
    const rest = q.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
  }, []);
  const [formatId, setFormatId] = useState(f0[0]?.id ?? "");
  const voices = useVoices(ready.voice);
  const openId = useSearchParams().get("v");
  const pushed = useRef(false);
  const open = openId ? videos.find((v) => v.id === openId) : undefined;

  const openVideo = useCallback((id: string) => {
    window.history.pushState(null, "", `?v=${encodeURIComponent(id)}`);
    pushed.current = true;
    window.scrollTo({ top: 0 });
  }, []);
  const closeVideo = useCallback(() => {
    if (pushed.current) {
      pushed.current = false;
      window.history.back();
    } else window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const saveVideo = useCallback((v: FacelessVideo) => setVideos((list) => list.map((x) => (x.id === v.id ? v : x))), []);
  const addVideo = useCallback((v: FacelessVideo) => setVideos((list) => [v, ...list.filter((x) => x.id !== v.id)]), []);
  // A video as the server has it now: updated where it is in the list, or added at the top.
  const putVideo = useCallback((v: FacelessVideo) => setVideos((list) => (list.some((x) => x.id === v.id) ? list.map((x) => (x.id === v.id ? v : x)) : [v, ...list])), []);
  const unposted = useMemo(
    () =>
      videos
        .filter((v) => v.daily && !v.posted)
        .map((v) => v.id)
        .sort()
        .join(","),
    [videos]
  );
  const { view: daily, setView: setDaily, fetchVideo } = useDaily(d0, putVideo, unposted);
  const makingId = daily.making?.id;
  /** Open a video, unless the daily maker is still working on it. `fresh`: as saved now. `post`: start posting it once it's open. */
  const openChecked = useCallback(
    async (id: string, o: { fresh?: boolean; post?: boolean } = {}) => {
      if (id === makingId) {
        toast("That one is still being made. It opens once its voice and clips are done.");
        return;
      }
      if (o.fresh) await fetchVideo(id).catch(() => undefined);
      if (o.post) setAutoPost(id);
      openVideo(id);
    },
    [makingId, fetchVideo, openVideo, toast]
  );
  // "Post it" is asked for once: going back to the list forgets it, so opening the video again doesn't post it.
  useEffect(() => {
    if (!openId) setAutoPost("");
  }, [openId]);

  const notice = note && (
    <div className={`fnote ${note.ok ? "ok" : ""}`} role={note.ok ? "status" : "alert"}>
      {note.ok && <CircleCheck size={16} />}
      <span className="small">{note.text}</span>
      <button type="button" className="btn ghost sm icon" onClick={() => setNote(null)} aria-label="Dismiss">
        <X size={14} />
      </button>
    </div>
  );

  if (openId) {
    if (!open) {
      return (
        <Empty compact icon={<Clapperboard size={20} />} title="That video was deleted" action={<button type="button" className="btn sm" onClick={closeVideo}><ArrowLeft size={14} /> All videos</button>} />
      );
    }
    if (open.id === makingId) {
      // Opened from its address while the daily maker is on it: two hands on one video would only get in each other's way.
      return (
        <Empty compact icon={<Clapperboard size={20} />} title="This one is still being made" action={<button type="button" className="btn sm" onClick={closeVideo}><ArrowLeft size={14} /> All videos</button>}>
          It opens here once its voice and clips are done.
        </Empty>
      );
    }
    return (
      <div className="stack" style={{ gap: 16 }}>
        {notice}
        <VideoEditor
          key={open.id}
          video={open}
          format={formats.find((f) => f.id === open.formatId)}
          ready={ready}
          voices={voices}
          defaultVoice={defaultVoice}
          youtube={yt}
          onYouTube={setYt}
          autoPost={autoPost === open.id}
          onChange={saveVideo}
          onDelete={() => {
            setVideos((list) => list.filter((x) => x.id !== open.id));
            closeVideo();
          }}
          onBack={closeVideo}
        />
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      {notice}
      {!ready.ai && (
        <div className="card card-pad">
          <NeedsSetup what={ready.use === "elevenlabs" ? "elevenlabs" : "claude"} block>
            Studying videos and writing scripts needs {ready.use === "elevenlabs" ? "your ElevenLabs agent" : "Claude"}.
          </NeedsSetup>
        </div>
      )}
      <div className="tabs" role="tablist" aria-label="Faceless videos">
        <button type="button" role="tab" className="tab" aria-selected={tab === "videos"} onClick={() => setTab("videos")}>
          <Clapperboard size={14} /> Videos{videos.length ? ` (${videos.length})` : ""}
        </button>
        <button type="button" role="tab" className="tab" aria-selected={tab === "formats"} onClick={() => setTab("formats")}>
          <ScanSearch size={14} /> Formats to model{formats.length ? ` (${formats.length})` : ""}
        </button>
      </div>

      {tab === "videos" ? (
        <>
          <YouTubeCard yt={yt} onYt={setYt} />
          <DailyCard
            view={daily}
            onView={setDaily}
            formats={formats}
            ready={ready}
            voices={voices}
            defaultVoice={defaultVoice}
            posting={Boolean(yt.channel) && !yt.error}
            onOpen={(id) => void openChecked(id, { fresh: true })}
            onPost={(id) => void openChecked(id, { fresh: true, post: true })}
          />
          <NewVideo formats={formats} formatId={formatId} setFormatId={setFormatId} ready={ready} voices={voices} defaultVoice={defaultVoice} onMade={addVideo} onOpen={openVideo} onStudy={() => setTab("formats")} />
          <VideoList videos={videos} formats={formats} defaultVoice={defaultVoice} posting={Boolean(yt.channel) && !yt.error} makingId={makingId} onOpen={(id) => void openChecked(id)} />
        </>
      ) : (
        <>
          <HowItWorks />
          <StudyForm
            ready={ready}
            onStudied={(f) => {
              setFormats((l) => [f, ...l]);
              setFormatId(f.id);
            }}
          />
          <FormatList
            formats={formats}
            onUse={(id) => {
              setFormatId(id);
              setTab("videos");
              window.scrollTo({ top: 0 });
            }}
            onDeleted={(id) => {
              setFormats((l) => l.filter((x) => x.id !== id));
              setFormatId((cur) => (cur === id ? "" : cur));
            }}
          />
        </>
      )}
    </div>
  );
}

function HowItWorks() {
  return (
    <section className="card card-pad">
      <ol className="setup-steps" style={{ margin: 0 }}>
        <li>
          <b>Pick a video that's working</b> in the niche you want: a faceless channel growing fast, and one of its best videos.
        </li>
        <li>
          <b>Study it here.</b> Rainmaker works out its format: how it hooks, its structure, its pacing, what keeps people watching. It keeps the pattern, never the words.
        </li>
        <li>
          <b>Make your own</b> on the Videos tab: new subjects, original scripts in that format, a voice, animated clips or pictures, and captions, saved as an MP4.
        </li>
      </ol>
    </section>
  );
}

// ── A new video ─────────────────────────────────────────────────────

function NewVideo({
  formats,
  formatId,
  setFormatId,
  ready,
  voices,
  defaultVoice,
  onMade,
  onOpen,
  onStudy,
}: {
  formats: FacelessFormat[];
  formatId: string;
  setFormatId: (id: string) => void;
  ready: Ready;
  voices: Voice[] | null;
  defaultVoice: string;
  onMade: (v: FacelessVideo) => void;
  onOpen: (id: string) => void;
  onStudy: () => void;
}) {
  const toast = useToast();
  const [topic, setTopic] = useState("");
  const [angle, setAngle] = useState("");
  const [length, setLength] = useState<FacelessLength>("short");
  const [visuals, setVisuals] = useState<FacelessVisuals>(ready.grok ? "animated" : ready.stock ? "stock" : "ai");
  const [style, setStyle] = useState<AnimationStyle>("cartoon");
  const [voiceId, setVoiceId] = useState("");
  const [music, setMusic] = useState<"pad" | "none">("pad");
  const [ideas, setIdeas] = useState<{ topic: string; angle: string }[]>([]);
  const [busy, setBusy] = useState<"" | "ideas" | "one" | "week">("");
  const [week, setWeek] = useState<{ done: number; total: number } | null>(null);

  const settings = () => ({ formatId: formatId || undefined, length, visuals, style: visuals === "animated" ? style : undefined, voiceId: voiceId || undefined, music });

  async function suggest() {
    setBusy("ideas");
    try {
      const r = await api<{ topics: { topic: string; angle: string }[] }>("/api/faceless/topics", { method: "POST", json: { formatId: formatId || undefined, count: 6 } });
      setIdeas(r.topics);
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setBusy("");
    }
  }

  async function writeOne() {
    if (!topic.trim()) {
      toast("Add a subject, or tap Suggest subjects.", "error");
      return;
    }
    setBusy("one");
    try {
      const r = await api<{ video: FacelessVideo }>("/api/faceless/videos", { method: "POST", json: { ...settings(), topic, angle: angle || undefined } });
      onMade(r.video);
      setTopic("");
      setAngle("");
      setIdeas((l) => l.filter((x) => x.topic !== topic));
      onOpen(r.video.id);
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setBusy("");
    }
  }

  async function writeWeek() {
    setBusy("week");
    setWeek({ done: 0, total: 7 });
    try {
      const { topics } = await api<{ topics: { topic: string; angle: string }[] }>("/api/faceless/topics", { method: "POST", json: { formatId: formatId || undefined, count: 7 } });
      setWeek({ done: 0, total: topics.length });
      let made = 0;
      let problem = "";
      await mapLimit(topics, 3, async (t) => {
        try {
          const r = await api<{ video: FacelessVideo }>("/api/faceless/videos", { method: "POST", json: { ...settings(), topic: t.topic, angle: t.angle } });
          onMade(r.video);
          made++;
        } catch (err) {
          problem ||= msg(err);
        } finally {
          setWeek((w) => w && { ...w, done: w.done + 1 });
        }
      });
      if (problem) toast(`Wrote ${made} of ${topics.length}. ${problem}`, "error");
      else toast(`Wrote ${made} scripts. Open each one to make its voice and ${visuals === "animated" ? "clips" : "pictures"}.`);
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setBusy("");
      setWeek(null);
    }
  }

  const defaultName = voices?.find((v) => v.voiceId === defaultVoice)?.name;

  return (
    <section className="card">
      <div className="card-head">
        <h2>New video</h2>
      </div>
      <div className="card-body stack" style={{ gap: 14 }}>
        <label className="field">
          <span>Format to follow</span>
          <select className="input select" value={formatId} onChange={(e) => setFormatId(e.target.value)}>
            <option value="">Classic faceless explainer</option>
            {formats.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          {!formats.length && (
            <small>
              Study a video that's working first, and new videos follow its hook, pacing and structure.{" "}
              <button type="button" className="link-btn" onClick={onStudy}>
                Study a video
              </button>
            </small>
          )}
        </label>

        <label className="field">
          <span>Subject</span>
          <input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={200} placeholder="For example: why lighthouse keepers went mad" />
        </label>
        <div className="row wrap" style={{ gap: 6 }}>
          <button type="button" className="btn sm" onClick={() => void suggest()} disabled={!ready.ai || busy !== ""}>
            {busy === "ideas" ? <LoaderCircle size={14} className="spin" /> : <Lightbulb size={14} />} Suggest subjects
          </button>
        </div>
        {ideas.length > 0 && (
          <div className="fideas" role="list">
            {ideas.map((t) => (
              <button
                key={t.topic}
                type="button"
                role="listitem"
                className={`fidea ${topic === t.topic ? "on" : ""}`}
                onClick={() => {
                  setTopic(t.topic);
                  setAngle(t.angle);
                }}
              >
                <b>{t.topic}</b>
                <span>{t.angle}</span>
              </button>
            ))}
          </div>
        )}
        <label className="field">
          <span>Angle (optional)</span>
          <input className="input" value={angle} onChange={(e) => setAngle(e.target.value)} maxLength={300} placeholder={`What makes yours different. Leave it empty and ${writer(ready)} picks one.`} />
        </label>

        <div className="field">
          <span>Length</span>
          <div className="seg" role="group" aria-label="Length">
            {(["short", "long"] as const).map((l) => (
              <button key={l} type="button" aria-pressed={length === l} onClick={() => setLength(l)}>
                {l === "short" ? "Short" : "Long"}
              </button>
            ))}
          </div>
          <small>{SIZES[length].label}</small>
        </div>

        <div className="field">
          <span>Pictures</span>
          <div className="seg wrap" role="group" aria-label="Pictures">
            {(["animated", "ai", "stock", "text"] as const).map((x) => (
              <button key={x} type="button" aria-pressed={visuals === x} onClick={() => setVisuals(x)}>
                {VISUALS[x].label}
              </button>
            ))}
          </div>
          <small>
            {VISUALS[visuals].hint}
            {visuals === "animated" ? ` About ${usd(clipsGuess(length, ready.clipRate))} for a ${length === "short" ? "Short" : "long video"}${length === "short" ? `, or ${usd(clipsGuess("short", ready.clipRate) * 7)} for a week of them` : ""}.` : ""}
          </small>
          {visuals === "stock" && !ready.stock && (
            <NeedsSetup what="pexels" block>
              Stock photos need a free Pexels key.
            </NeedsSetup>
          )}
          {visuals === "animated" && !ready.grok && (
            <NeedsSetup what="grok" block>
              Animated clips need Grok (xAI). You can write the script now and make the clips once it's connected.
            </NeedsSetup>
          )}
        </div>

        {visuals === "animated" && (
          <div className="field">
            <span>Animation style</span>
            <div className="chips" role="group" aria-label="Animation style">
              {STYLE_IDS.map((x) => (
                <button key={x} type="button" className={`chip ${style === x ? "positive" : ""}`} aria-pressed={style === x} onClick={() => setStyle(x)}>
                  {STYLES[x].label}
                </button>
              ))}
            </div>
            <small>{writer(ready, true)} gives every video a cast and a world in this style, and Grok draws every clip to match.</small>
          </div>
        )}

        <label className="field">
          <span>Voice</span>
          {ready.voice ? (
            <select className="input select" value={voiceId} onChange={(e) => setVoiceId(e.target.value)}>
              <option value="">{defaultName ? `${defaultName} (default)` : "Default voice"}</option>
              {(voices ?? [])
                .filter((v) => v.voiceId !== defaultVoice)
                .map((v) => (
                  <option key={v.voiceId} value={v.voiceId}>
                    {v.name}
                  </option>
                ))}
            </select>
          ) : (
            <NeedsSetup what="elevenlabs" block>
              The voice needs ElevenLabs.
            </NeedsSetup>
          )}
        </label>

        <Switch checked={music === "pad"} onChange={(on) => setMusic(on ? "pad" : "none")} label="Soft music" hint="Quiet music made in code, under the voice. Free to use on YouTube." />

        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn primary" onClick={() => void writeOne()} disabled={!ready.ai || busy !== ""}>
            {busy === "one" ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />} Write the script
          </button>
          <button type="button" className="btn" onClick={() => void writeWeek()} disabled={!ready.ai || busy !== ""}>
            {busy === "week" ? <LoaderCircle size={15} className="spin" /> : <CalendarDays size={15} />} Write a week (7 videos)
          </button>
        </div>
        {busy === "one" && (
          <span className="faint small">
            {writer(ready, true)} is writing an original script{length === "long" ? ". A long one takes a minute or two." : ". About a minute."}
          </span>
        )}
        {week ? (
          <div className="stack" style={{ gap: 6 }}>
            <div className="progress" role="progressbar" aria-valuenow={Math.round((week.done / week.total) * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div style={{ width: `${(week.done / week.total) * 100}%` }} />
            </div>
            <span className="faint small">
              {week.done} of {week.total} written. Keep this screen open.
            </span>
          </div>
        ) : (
          busy !== "one" && <span className="faint small">A week: {writer(ready)} picks 7 different subjects in this format and writes them all, so you can post every day.</span>
        )}
      </div>
    </section>
  );
}

/** `posting`: YouTube is connected, so a finished video is "ready to post" rather than "ready to save". `makingId`: the daily video being made right now. */
function VideoList({
  videos,
  formats,
  defaultVoice,
  posting,
  makingId,
  onOpen,
}: {
  videos: FacelessVideo[];
  formats: FacelessFormat[];
  defaultVoice: string;
  posting: boolean;
  makingId?: string;
  onOpen: (id: string) => void;
}) {
  if (!videos.length) {
    return (
      <Empty compact icon={<Clapperboard size={20} />} title="No videos yet">
        Pick a subject above and Rainmaker writes the first script.
      </Empty>
    );
  }
  return (
    <section className="card">
      <div className="card-head">
        <h2>Your videos</h2>
        <span className="faint small">{videos.length}</span>
      </div>
      <div className="list">
        {videos.map((v) => {
          const st = mediaStatus(v, defaultVoice);
          const started = st.voiced > 0 || (v.visuals !== "text" && st.pictured > 0);
          return (
            <button key={v.id} type="button" className="list-item fvideo-row" onClick={() => onOpen(v.id)}>
              <span className="stack" style={{ gap: 2, flex: 1, minWidth: 0 }}>
                <b className="truncate">{v.title}</b>
                <span className="faint small truncate">
                  {v.daily ? `Daily, ${dayLabel(v.daily)} · ` : ""}
                  {v.length === "short" ? "Short" : "Long"} · {VISUALS[v.visuals].label} · {v.scenes.length} scenes · {formats.find((f) => f.id === v.formatId)?.name ?? (v.formatId ? "Deleted format" : "Classic explainer")}
                </span>
              </span>
              <span className={`badge ${v.id === makingId ? "warm" : v.posted ? "outline" : st.ready ? "good" : started ? "warm" : "outline"}`}>
                {v.id === makingId ? "Being made" : v.posted ? "On YouTube" : st.ready ? (posting ? "Ready to post" : "Ready to save") : started ? "In progress" : "Script"}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ── Formats ─────────────────────────────────────────────────────────

/** "1.2M", "450K", "1,234,567" → a number. */
function parseViews(s: string): number | undefined {
  const m = s.replace(/[, ]/g, "").match(/^(\d+(?:\.\d+)?)([kmb])?$/i);
  if (!m) return undefined;
  const mult = { k: 1e3, m: 1e6, b: 1e9 }[(m[2] ?? "").toLowerCase() as "k" | "m" | "b"] ?? 1;
  return Math.round(Number(m[1]) * mult);
}

/** "8:34" or "1:02:03" → seconds; a plain number is minutes. */
function parseClock(s: string): number | undefined {
  const t = s.trim();
  if (!t) return undefined;
  if (/^\d+(\.\d+)?$/.test(t)) return Math.round(Number(t) * 60);
  if (!/^\d{1,2}(:\d{1,2}){1,2}$/.test(t)) return undefined;
  return t.split(":").reduce((a, p) => a * 60 + Number(p), 0);
}

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

function StudyForm({ ready, onStudied }: { ready: Ready; onStudied: (f: FacelessFormat) => void }) {
  const toast = useToast();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [channel, setChannel] = useState("");
  const [transcript, setTranscript] = useState("");
  const [views, setViews] = useState("");
  const [length, setLength] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  async function lookup() {
    if (!url.trim()) return;
    try {
      const r = await api<{ title?: string; channel?: string }>(`/api/faceless/lookup?url=${encodeURIComponent(url.trim())}`);
      if (r.title) setTitle((t) => t || r.title!);
      setChannel(r.channel ?? "");
    } catch {
      // Typing the title works just as well.
    }
  }

  async function study() {
    if (!title.trim()) {
      toast("Add the video's title.", "error");
      return;
    }
    if (views.trim() && parseViews(views) === undefined) {
      toast("Write the views as a number, such as 1.2M or 450K.", "error");
      return;
    }
    if (length.trim() && parseClock(length) === undefined) {
      toast("Write the length as minutes and seconds, such as 8:34.", "error");
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ format: FacelessFormat }>("/api/faceless/formats", {
        method: "POST",
        json: { url: url.trim() || undefined, title, transcript, views: parseViews(views), durationSec: parseClock(length), notes: [channel && `Channel: ${channel}.`, notes].filter(Boolean).join("\n") },
      });
      onStudied(r.format);
      setUrl("");
      setTitle("");
      setChannel("");
      setTranscript("");
      setViews("");
      setLength("");
      setNotes("");
      toast(`Saved the format: ${r.format.name}.`);
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>Study a video that's working</h2>
      </div>
      <div className="card-body stack" style={{ gap: 14 }}>
        <label className="field">
          <span>YouTube link</span>
          <input className="input" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} onBlur={() => void lookup()} placeholder="https://www.youtube.com/watch?v=…" />
          {channel && <small>From {channel}</small>}
        </label>
        <label className="field">
          <span>Title</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Filled in from the link, or type it" />
        </label>
        <label className="field">
          <span>Transcript</span>
          <textarea className="textarea" value={transcript} onChange={(e) => setTranscript(e.target.value)} rows={6} placeholder="Paste the video's transcript here" />
          <small>
            On a computer: open the video on YouTube, click …more under it, then Show transcript. Select the text in the transcript panel, copy it and paste it here; the timestamps are removed for you. On a phone, copying it is fiddly: describe the video in the notes instead.
          </small>
        </label>
        <div className="grid-2">
          <label className="field">
            <span>Views (optional)</span>
            <input className="input" value={views} onChange={(e) => setViews(e.target.value)} placeholder="1.2M" inputMode="decimal" />
          </label>
          <label className="field">
            <span>Length (optional)</span>
            <input className="input" value={length} onChange={(e) => setLength(e.target.value)} placeholder="8:34" inputMode="numeric" />
          </label>
        </div>
        <label className="field">
          <span>Notes (optional)</span>
          <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="What you noticed: how it opens, how fast the pictures change, the voice, the music, the captions." />
        </label>
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn primary" onClick={() => void study()} disabled={!ready.ai || busy}>
            {busy ? <LoaderCircle size={15} className="spin" /> : <ScanSearch size={15} />} Study this video
          </button>
          <span className="faint small">{busy ? `${writer(ready, true)} is studying it. About a minute.` : "Rainmaker keeps the pattern, plus a fingerprint that checks new scripts don't copy it. The transcript itself isn't saved."}</span>
        </div>
      </div>
    </section>
  );
}

function FormatList({ formats, onUse, onDeleted }: { formats: FacelessFormat[]; onUse: (id: string) => void; onDeleted: (id: string) => void }) {
  if (!formats.length) {
    return (
      <Empty compact icon={<ScanSearch size={20} />} title="No formats yet">
        Study a video above and its hook, pacing and structure are saved here as a format to follow.
      </Empty>
    );
  }
  return (
    <div className="stack" style={{ gap: 14 }}>
      {formats.map((f) => (
        <FormatCard key={f.id} f={f} onUse={onUse} onDeleted={onDeleted} />
      ))}
    </div>
  );
}

function FormatCard({ f, onUse, onDeleted }: { f: FacelessFormat; onUse: (id: string) => void; onDeleted: (id: string) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const a = f.analysis;

  async function remove() {
    if (!window.confirm(`Delete the format “${f.name}”? Videos made with it stay.`)) return;
    setBusy(true);
    try {
      await api(`/api/faceless/formats/${f.id}`, { method: "DELETE" });
      onDeleted(f.id);
    } catch (err) {
      toast(msg(err), "error");
      setBusy(false);
    }
  }

  const facts = [f.source.views ? `${compact(f.source.views)} views` : "", f.source.durationSec ? clock(f.source.durationSec) : "", f.stats.wpm ? `${f.stats.wpm} words a minute` : ""].filter(Boolean);

  return (
    <section className="card">
      <div className="card-head">
        <h2>{f.name}</h2>
        {a.niche && <span className="badge outline">{a.niche}</span>}
      </div>
      <div className="card-body stack" style={{ gap: 12 }}>
        <span className="faint small">
          Modelled on{" "}
          {f.source.url ? (
            <a href={f.source.url} target="_blank" rel="noopener" className="text-link">
              {f.source.title}
            </a>
          ) : (
            f.source.title
          )}
          {facts.length ? ` · ${facts.join(" · ")}` : ""}
        </span>
        <div className="small">
          <b>Hook</b>, about {a.hook.seconds} seconds: {a.hook.style}. <i>{a.hook.pattern}</i>
        </div>
        {a.beats.length > 0 && (
          <div className="fbeats" aria-label="Structure">
            {a.beats.map((b, k) => (
              <span key={k} style={{ flexGrow: Math.max(0.06, b.share) }} title={`${b.name}: ${b.purpose}`}>
                {b.name}
              </span>
            ))}
          </div>
        )}
        <details className="fdetails">
          <summary className="small">Everything the study found</summary>
          <div className="stack small" style={{ gap: 10, marginTop: 10 }}>
            <div>
              <b>Who it's for:</b> {a.audience}
            </div>
            <div>
              <b>Structure</b>
              <ol style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {a.beats.map((b, k) => (
                  <li key={k}>
                    {b.name} ({Math.round(b.share * 100)}%): {b.purpose}
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <b>Pacing:</b> the picture changes about every {a.pacing.sceneSeconds} seconds; {a.pacing.sentenceStyle}; something resets attention about every {a.pacing.interruptEverySeconds} seconds.
            </div>
            <div>
              <b>What keeps people watching</b>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {a.retention.map((r, k) => (
                  <li key={k}>{r}</li>
                ))}
              </ul>
            </div>
            <div>
              <b>Title formula:</b> {a.titleFormula}
              {a.titleIdeas.length > 0 && (
                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                  {a.titleIdeas.map((t, k) => (
                    <li key={k}>{t}</li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <b>On screen:</b> {a.visualStyle}
            </div>
            <div>
              <b>Voice:</b> {a.voiceStyle}
            </div>
            <div>
              <b>Avoid</b>
              <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                {a.avoid.map((r, k) => (
                  <li key={k}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
        </details>
        <div className="row wrap" style={{ gap: 6 }}>
          <button type="button" className="btn sm primary" onClick={() => onUse(f.id)}>
            <Clapperboard size={14} /> Make videos in this format
          </button>
          <button type="button" className="btn sm ghost" onClick={() => void remove()} disabled={busy}>
            {busy ? <LoaderCircle size={14} className="spin" /> : <Trash2 size={14} />} Delete
          </button>
        </div>
      </div>
    </section>
  );
}
