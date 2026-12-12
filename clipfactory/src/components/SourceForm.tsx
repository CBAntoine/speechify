"use client";

import { useEffect, useRef, useState } from "react";
import { parseMoments } from "@/lib/transcript";
import { DEFAULT_OPTIONS, TOOLS, type JobOptions, type Privacy, type StackReport, type YouTubeStatus } from "@/lib/types";

const DUB_LANGS = [
  ["es", "ES"],
  ["de", "DE"],
  ["ja", "JP"],
  ["fr", "FR"],
  ["pt", "PT"],
] as const;

/** Lengths people ask for by name: [shortest, longest, label, why]. */
const LENGTHS: [number, number, string, string][] = [
  [10, 15, "10–15 s", "Hook and payoff only: the fastest loop"],
  [15, 30, "15–30 s", "Quick moments"],
  [21, 34, "21–34 s", "The length many Shorts clippers aim for"],
  [30, 60, "30–60 s", "Room for a setup"],
  [61, 90, "61–90 s", "Over a minute, which TikTok's Creator Rewards Program has required"],
];

type Opts = Omit<JobOptions, "url" | "file">;

const VIDEO = /\.(mp4|m4v|mov|mkv|webm|avi|flv|ts)$/i;

export function SourceForm(props: { stack: StackReport | null; yt: YouTubeStatus | null; onStarted: (id: string) => void; onClose?: () => void }) {
  const [url, setUrl] = useState("");
  const [opts, setOpts] = useState<Opts>({ ...DEFAULT_OPTIONS });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ part: number; of: number; done: number } | null>(null);
  const [drag, setDrag] = useState(false);
  const [momentsText, setMomentsText] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const set = <K extends keyof Opts>(k: K, v: Opts[K]) => setOpts((o) => ({ ...o, [k]: v }));
  const root = useRef<HTMLDivElement>(null);
  const link = useRef<HTMLTextAreaElement>(null);
  const opened = Boolean(props.onClose);
  const links = url.split(/\s+/).filter(Boolean);
  const mine = parseMoments(momentsText);

  /** What goes with the job: your moments, and only them if you said so. */
  const jobOptions = (): Opts | null => {
    if (mine.errors.length) {
      setError(`My moments: ${mine.errors[0]}`);
      return null;
    }
    if (!mine.moments.length) return { ...opts, moments: undefined };
    return { ...opts, moments: mine.moments, count: onlyMine ? Math.min(50, mine.moments.length) : opts.count };
  };

  const close = useRef(props.onClose);
  useEffect(() => {
    close.current = props.onClose;
  });

  // Opened with "+ New VOD": bring the form into view, put the cursor in the link field, Esc closes it.
  useEffect(() => {
    if (!opened) return;
    root.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    link.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [opened]);
  const stack = props.stack;
  const native = stack ? TOOLS.filter((t) => stack.items[t.id]?.available).length : null;

  const startUrl = async () => {
    setError(null);
    if (!links.length || links.some((l) => !/^https?:\/\//i.test(l))) {
      setError(links.length > 1 ? "Put each link on its own line, each starting with https://" : "Paste a full link, like https://www.youtube.com/watch?v=…");
      return;
    }
    if (links.length > 1 && mine.moments.length) {
      setError("Your moments are timestamps in one VOD: give them with one link at a time.");
      return;
    }
    const options = jobOptions();
    if (!options) return;
    setBusy(true);
    try {
      const r = await fetch("/api/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ urls: links, options }) });
      const body = (await r.json()) as { id?: string; error?: string };
      if (!r.ok || !body.id) throw new Error(body.error ?? "Couldn't start the job");
      props.onStarted(body.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** One file: a PUT with progress. Resolves to the new job's ID. */
  const send = (file: File, options: Opts, part: number, of: number) =>
    new Promise<string>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", `/api/upload?name=${encodeURIComponent(file.name)}&options=${encodeURIComponent(JSON.stringify(options))}`);
      xhr.upload.onprogress = (e) => e.lengthComputable && setProgress({ part, of, done: e.loaded / e.total });
      xhr.onload = () => {
        try {
          const body = JSON.parse(xhr.responseText) as { id?: string; error?: string };
          if (xhr.status >= 300 || !body.id) throw new Error(body.error ?? "Upload failed");
          resolve(body.id);
        } catch (err) {
          reject(new Error(`${file.name}: ${(err as Error).message}`));
        }
      };
      xhr.onerror = () => reject(new Error(`${file.name}: upload failed. Is the server still running?`));
      xhr.send(file);
    });

  /** Several recordings at once: one job each, uploaded one after another. */
  const upload = async (files: File[]) => {
    setError(null);
    const videos = files.filter((f) => VIDEO.test(f.name));
    if (!videos.length) {
      setError("That isn't a video file (mp4, mov, mkv, webm…).");
      return;
    }
    if (videos.length > 1 && mine.moments.length) {
      setError("Your moments are timestamps in one VOD: give them with one file at a time.");
      return;
    }
    const options = jobOptions();
    if (!options) return;
    setBusy(true);
    const ids: string[] = [];
    try {
      for (const [i, f] of videos.entries()) ids.push(await send(f, options, i + 1, videos.length));
    } catch (err) {
      setError(`${(err as Error).message}${ids.length ? ` (${ids.length} other${ids.length === 1 ? "" : "s"} started)` : ""}`);
    } finally {
      setBusy(false);
      setProgress(null);
    }
    if (ids.length) props.onStarted(ids[0]);
  };

  type Flag = "hook" | "removeSilence" | "stems" | "denoise" | "slowmo" | "teaser" | "punchIns" | "sfx" | "titleBar" | "progressBar" | "censor" | "audience";
  const toggle = (k: Flag, label: string, title?: string) => (
    <button type="button" className={`chipbtn${opts[k] ? " on" : ""}`} aria-pressed={opts[k]} onClick={() => set(k, !opts[k])} title={title}>
      {label}
    </button>
  );

  return (
    <div
      ref={root}
      className={`source-form${drag ? " drag" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        if (e.dataTransfer.files.length && !busy) void upload([...e.dataTransfer.files]);
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
        <div>
          <h2>01 · Pull the VOD</h2>
          <p>A YouTube, Twitch or Kick link (or several, one per line), or drop recordings. Gameplay with a facecam works best.</p>
        </div>
        {props.onClose && (
          <button className="btn" onClick={props.onClose} aria-label="Close">
            ✕
          </button>
        )}
      </div>
      <form
        className="urlrow"
        onSubmit={(e) => {
          e.preventDefault();
          void startUrl();
        }}
      >
        <textarea
          ref={link}
          className="links"
          rows={Math.min(6, Math.max(1, url.split("\n").length))}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => {
            // Enter starts it; Shift+Enter adds another link.
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void startUrl();
            }
          }}
          placeholder="https://www.twitch.tv/videos/…"
          aria-label="VOD links, one per line"
          disabled={busy}
          spellCheck={false}
        />
        <button className="btn primary" type="submit" disabled={busy}>
          {links.length > 1 ? `Make shorts from ${links.length}` : "Make shorts"}
        </button>
      </form>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <label className="btn" style={{ cursor: busy ? "default" : "pointer" }}>
          Choose files…
          <input
            type="file"
            accept="video/*,.mkv,.flv,.ts"
            multiple
            hidden
            disabled={busy}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length) void upload(files);
            }}
          />
        </label>
        <span className="hint">or drop them anywhere here · Shift+Enter for another link</span>
        {progress !== null && (
          <span className="hint" style={{ color: "var(--lime)" }}>
            Uploading{progress.of > 1 ? ` ${progress.part} of ${progress.of}` : ""} · {Math.round(progress.done * 100)}%
          </span>
        )}
      </div>
      {error && <div className="err">{error}</div>}

      <div className="opts">
        <label className="field">
          Shorts
          <input type="number" min={1} max={50} value={opts.count} onChange={(e) => set("count", Math.max(1, Math.min(50, Number(e.target.value) || 1)))} />
        </label>
        <label className="field">
          Length (s)
          <span style={{ display: "flex", gap: 4 }}>
            <input type="number" min={5} max={170} value={opts.minSec} onChange={(e) => set("minSec", Number(e.target.value) || 15)} style={{ width: "50%" }} aria-label="Shortest" />
            <input type="number" min={8} max={180} value={opts.maxSec} onChange={(e) => set("maxSec", Number(e.target.value) || 45)} style={{ width: "50%" }} aria-label="Longest" />
          </span>
        </label>
        <label className="field">
          Layout
          <select value={opts.layout} onChange={(e) => set("layout", e.target.value as Opts["layout"])}>
            <option value="auto">Auto (facecam split)</option>
            <option value="split">Facecam on top</option>
            <option value="crop">9:16 follow-cam</option>
            <option value="cutout">Streamer cutout</option>
            <option value="fit">Fit + blur</option>
          </select>
        </label>
        <label className="field">
          Captions
          <select
            value={opts.captions ? opts.captionStyle : "off"}
            onChange={(e) => (e.target.value === "off" ? set("captions", false) : setOpts((o) => ({ ...o, captions: true, captionStyle: e.target.value as Opts["captionStyle"] })))}
          >
            <option value="pop">Word pop</option>
            <option value="karaoke">Karaoke</option>
            <option value="clean">Clean</option>
            <option value="off">Off</option>
          </select>
        </label>
        <label className="field">
          Upscale
          <select value={opts.upscale} onChange={(e) => set("upscale", e.target.value as Opts["upscale"])}>
            <option value="auto">Auto (low-res only)</option>
            <option value="4k">4K export</option>
            <option value="off">Off</option>
          </select>
        </label>
        <label className="field">
          Language
          <select value={opts.language ?? ""} onChange={(e) => set("language", e.target.value || undefined)}>
            <option value="">Detect</option>
            <option value="en">English</option>
            <option value="es">Spanish</option>
            <option value="de">German</option>
            <option value="fr">French</option>
            <option value="pt">Portuguese</option>
            <option value="ja">Japanese</option>
          </select>
        </label>
      </div>
      <div className="toggles">
        <span className="hint" style={{ alignSelf: "center", margin: "0 4px 0 0" }}>
          Length:
        </span>
        {LENGTHS.map(([lo, hi, label, why]) => {
          const on = opts.minSec === lo && opts.maxSec === hi;
          return (
            <button key={label} type="button" className={`chipbtn${on ? " on" : ""}`} aria-pressed={on} title={why} onClick={() => setOpts((o) => ({ ...o, minSec: lo, maxSec: hi }))}>
              {label}
            </button>
          );
        })}
      </div>
      <div className="toggles">
        {toggle("hook", "Hook text")}
        <button
          type="button"
          className={`chipbtn${opts.clipCalls !== false ? " on" : ""}`}
          aria-pressed={opts.clipCalls !== false}
          onClick={() => set("clipCalls", opts.clipCalls === false)}
          title="When someone on stream says “clip that”, the moment before it becomes a short (the call itself is cut out)"
        >
          “Clip that” calls
        </button>
        {toggle("removeSilence", "Cut dead air")}
        {toggle("stems", "Split stems")}
        {toggle("denoise", "Clean voice")}
        {toggle("slowmo", "Slow-mo replay", "Replays the payoff at 0.35× when there's no cold open")}
        {toggle("audience", "Audience signals", "YouTube's Most replayed graph, live-chat replay and timestamped comments, when the VOD has them")}
      </div>
      <div className="toggles">
        <span className="hint" style={{ alignSelf: "center", margin: "0 4px 0 0" }}>
          Edit:
        </span>
        {toggle("teaser", "Cold open", "Open on 1–3 s of the payoff, then rewind to the setup")}
        {toggle("punchIns", "Punch-ins", "Hard zoom-ins on the payoff and the loudest reactions")}
        {toggle("sfx", "Sound FX", "A whoosh into each cut, a hit under the payoff zoom")}
        {toggle("titleBar", "Title bar", "A headline in a white box across the top")}
        {toggle("progressBar", "Progress bar", "A thin bar along the top that fills up")}
        {toggle("censor", "Bleep swearing", "Masks swear words in captions and titles and bleeps them. Strong swearing early in a video can limit ads on YouTube.")}
      </div>
      <div className="toggles">
        <span className="hint" style={{ alignSelf: "center", margin: "0 4px 0 0" }}>
          Dub:
        </span>
        {DUB_LANGS.map(([code, label]) => (
          <button
            key={code}
            type="button"
            className={`chipbtn${opts.dub.includes(code) ? " on" : ""}`}
            aria-pressed={opts.dub.includes(code)}
            onClick={() => set("dub", opts.dub.includes(code) ? opts.dub.filter((d) => d !== code) : [...opts.dub, code])}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="toggles" style={{ alignItems: "center" }}>
        <button
          type="button"
          className={`chipbtn${opts.publish ? " on" : ""}`}
          aria-pressed={Boolean(opts.publish)}
          disabled={!props.yt?.connected}
          onClick={() => set("publish", opts.publish ? undefined : { privacy: "public", everyHours: 6 })}
          title={props.yt?.connected ? undefined : "Connect a YouTube channel first (top of the page)"}
        >
          ▶ Post to YouTube when done
        </button>
        {opts.publish && (
          <>
            <select className="chipbtn" value={opts.publish.privacy} onChange={(e) => set("publish", { ...opts.publish!, privacy: e.target.value as Privacy })} aria-label="Who can see them">
              <option value="public">Public</option>
              <option value="unlisted">Unlisted</option>
              <option value="private">Private</option>
            </select>
            {opts.publish.privacy === "public" && (
              <select className="chipbtn" value={opts.publish.everyHours ?? 0} onChange={(e) => set("publish", { ...opts.publish!, everyHours: Number(e.target.value) || undefined })} aria-label="Spacing">
                <option value={0}>all at once</option>
                <option value={3}>one every 3 h</option>
                <option value={6}>one every 6 h</option>
                <option value={12}>one every 12 h</option>
                <option value={24}>one a day</option>
              </select>
            )}
          </>
        )}
        {!props.yt?.connected && <span className="hint">Connect YouTube at the top to post automatically.</span>}
        {props.yt?.connected && opts.publish && <span className="hint">to {props.yt.channel?.title ?? "your channel"}</span>}
      </div>
      <label className="field">
        Direction for the orchestrator (optional)
        <input value={opts.instructions ?? ""} onChange={(e) => set("instructions", e.target.value || undefined)} placeholder="e.g. only the funniest fails, nothing with music" />
      </label>
      <label className="field">
        My moments (optional): times you already know, each becomes a short
        <textarea className="moments" rows={Math.min(6, Math.max(2, momentsText.split("\n").length))} value={momentsText} onChange={(e) => setMomentsText(e.target.value)} placeholder={"12:30-13:05 the clutch\n1:02:00+40"} spellCheck={false} />
      </label>
      {(mine.moments.length > 0 || mine.errors.length > 0) && (
        <div className="toggles" style={{ alignItems: "center" }}>
          {mine.moments.length > 0 && (
            <>
              <span className="hint" style={{ color: "var(--lime)" }}>
                {mine.moments.length} moment{mine.moments.length === 1 ? "" : "s"}
                {onlyMine || mine.moments.length >= opts.count ? "" : `, plus ${opts.count - mine.moments.length} the scorer picks`}
              </span>
              <button type="button" className={`chipbtn${onlyMine ? " on" : ""}`} aria-pressed={onlyMine} onClick={() => setOnlyMine(!onlyMine)} title="Make only your moments, no picks from the scorer">
                Only these
              </button>
            </>
          )}
          {mine.errors.map((e) => (
            <span key={e} className="hint" style={{ color: "var(--pink)" }}>
              {e}
            </span>
          ))}
        </div>
      )}
      {stack && (
        <div className="hint">
          {native} of 18 repos installed{stack.gpu ? ` · ${stack.gpu}` : " · CPU only"} · {stack.claude.enabled ? "Claude picks the moments" : "no ANTHROPIC_API_KEY: the built-in scorer picks the moments"}.
          {native !== null && native < 18 && <> Run <code>npm run setup -- --full</code> for the rest.</>}
        </div>
      )}
    </div>
  );
}
