"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpRight, ChevronDown, CircleCheck, CloudUpload, LoaderCircle, MonitorPlay, X } from "lucide-react";
import { useToast } from "@/components/client";
import { canRenderFrames } from "@/components/motion/export";
import { NeedsSetup } from "@/components/NeedsSetup";
import { Switch } from "@/components/ui";
import type { FacelessVideo, YouTubePrivacy } from "@/lib/types";
import { connectHref, looksReal, PRIVACY, PRIVACY_IDS, studioUrl, type YouTubeView } from "@/lib/youtube/plan";
import type { MadeFile, PlayerStatus } from "./FacelessPlayer";

// Posting a finished video to the owner's YouTube channel, from the device
// that makes it: the file is made (or the one just made is used), then sent
// through this app to YouTube a piece at a time. A dropped connection picks
// up where it left off; Cancel before the last piece leaves nothing on the
// channel, and Cancel after it has left waits to hear what became of it.

type Posted = NonNullable<FacelessVideo["posted"]>;
type Start = { piece: number; channel: string; privacy: YouTubePrivacy; startedAt: string };
type Progress = { done: false; sent: number; size: number; settling?: boolean } | { done: true; posted: Posted };

/** "Post today's video" on Today starts the post by itself only this soon after the video opens. */
const AUTO_MS = 90_000;
/** After Cancel with the last piece already gone: how long to wait for word of it. */
const SETTLE_MS = 150_000;

type Stage = { phase: "saving" | "making" | "starting" | "stopping" } | { phase: "sending"; sent: number; size: number };

class CallError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code = "") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === "AbortError";
const aborted = () => new DOMException("Cancelled", "AbortError");
const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));
const mb = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : bytes <= 0 ? "0 MB" : `${Math.max(0.1, bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`);

/** fetch JSON; a problem keeps its HTTP status and the server's code, so the loop knows whether to carry on. */
async function call<T>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  let res: Response;
  try {
    res = await fetch(url, { ...rest, headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers ?? {}) }, body: json !== undefined ? JSON.stringify(json) : rest.body });
  } catch (err) {
    if (isAbort(err)) throw err;
    throw new CallError("The connection dropped while sending the video. Check your signal and post it again.", 0, "network");
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) throw new CallError(data.error ?? `That didn't work (${res.status}). Try again in a moment.`, res.status, data.code);
  return data as T;
}

/** Worth another try: the connection dropped, or this app or YouTube had a passing problem. */
const passing = (err: unknown) => err instanceof CallError && (err.status === 0 || err.status === 408 || err.status === 500 || err.status === 502 || err.status === 503 || err.status === 504 || (err.status === 429 && err.code === "rate"));

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    });
  });

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
// The day depends on the phone's own time zone and language, which the server doesn't share: the page as
// the server draws it leaves the day out, and the phone fills it in. (The two must draw the same thing.)
const never = () => () => {};
const useOnPhone = () => useSyncExternalStore(never, () => true, () => false);

export function YouTubePost({
  video,
  yt,
  onYt,
  mediaReady,
  locked,
  player,
  makeFile,
  cancelMake,
  flush,
  onPosted,
  auto,
}: {
  video: FacelessVideo;
  yt: YouTubeView;
  onYt: (v: YouTubeView) => void;
  /** Every scene has its voice and its picture or clip. */
  mediaReady: boolean;
  /** The voice or clips are being made, or the script is saving. */
  locked: boolean;
  player: PlayerStatus;
  /** `asIs`: a file made a moment ago in which some clips couldn't be read is fine to use again. */
  makeFile: (o?: { asIs?: boolean }) => Promise<MadeFile>;
  cancelMake: () => void;
  /** Save anything typed and not yet saved. `ready`: the video still has all its voice and pictures afterwards. */
  flush: () => Promise<{ ok: boolean; ready: boolean }>;
  onPosted: (p: Posted) => void;
  /** Opened from "Post today's video": start by itself once the preview has loaded. */
  auto: boolean;
}) {
  const toast = useToast();
  const onPhone = useOnPhone();
  const [stage, setStage] = useState<Stage | null>(null);
  const [problem, setProblem] = useState("");
  // Clips this device couldn't read, found as the file was made: nothing is sent until the owner says so.
  const [unread, setUnread] = useState<{ n: number; again: boolean } | null>(null);
  const [synthetic, setSynthetic] = useState(() => looksReal(video));
  const [saving, setSaving] = useState(false);
  const run = useRef<AbortController | null>(null);
  const id = encodeURIComponent(video.id);

  async function option(p: { privacy?: YouTubePrivacy; madeForKids?: boolean }) {
    setSaving(true);
    try {
      onYt(await call<YouTubeView>("/api/youtube", { method: "PATCH", json: p }));
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setSaving(false);
    }
  }

  /** `anyway`: the owner has been told some clips couldn't be read here, and wants it posted as it is. */
  async function post(again: boolean, anyway = false) {
    if (run.current) return;
    if (again && !anyway && !window.confirm("This video is already on YouTube. Post a second copy of it?")) return;
    const abort = new AbortController();
    const signal = abort.signal;
    run.current = abort;
    setProblem("");
    setUnread(null);
    let wake: WakeLockSentinel | undefined;
    let since = "";
    let sending = false;
    // The piece that completes the file has left this device: from then on the video may appear even after Cancel.
    let lastOut = false;
    const finished = (p: Posted) => {
      onPosted(p);
      toast(`Posted to ${p.channelTitle || "YouTube"}. YouTube checks a new video for a few minutes before it can be watched.`);
    };
    try {
      setStage({ phase: "saving" });
      const saved = await flush();
      if (!saved.ok) return;
      if (!saved.ready) {
        setProblem("The script changed, so its voice or pictures need making again before it can be posted.");
        return;
      }
      setStage({ phase: "making" });
      const made = await makeFile({ asIs: anyway });
      if (signal.aborted) throw aborted();
      // A clip this device couldn't read is a plain background in the file: that doesn't go up without the owner's say-so.
      if (made.unread && !anyway) {
        setUnread({ n: made.unread, again });
        return;
      }
      // The screen may sleep; keeping it on is a nicety.
      wake = await navigator.wakeLock?.request("screen").catch(() => undefined);
      setStage({ phase: "starting" });
      const start = await call<Start>("/api/youtube/upload", { method: "POST", json: { videoId: video.id, size: made.file.size, type: made.file.type, synthetic, again }, signal });
      since = start.startedAt;
      sending = true;
      const size = made.file.size;
      let sent = 0;
      let stalls = 0;
      setStage({ phase: "sending", sent, size });
      for (;;) {
        if (signal.aborted) throw aborted();
        if (sent + start.piece >= size) lastOut = true;
        try {
          const r = await call<Progress>(`/api/youtube/upload?v=${id}&at=${sent}`, {
            method: "PUT",
            headers: { "content-type": "application/octet-stream" },
            body: made.file.slice(sent, sent + start.piece),
            signal,
          });
          if (r.done) return finished(r.posted);
          stalls = r.sent > sent ? 0 : stalls + 1;
          sent = r.sent;
        } catch (err) {
          if (isAbort(err) || signal.aborted) throw aborted();
          if (!passing(err) || ++stalls > 6) throw err;
          // Wait a little, then ask how much of the file YouTube has and carry on from there.
          await pause(Math.min(20_000, 1500 * 2 ** (stalls - 1)), signal);
          if (signal.aborted) throw aborted();
          try {
            const r = await call<Progress>(`/api/youtube/upload?v=${id}&since=${encodeURIComponent(since)}`, { signal });
            if (r.done) return finished(r.posted);
            sent = r.sent;
          } catch (asking) {
            if (isAbort(asking) || signal.aborted) throw aborted();
            if (!passing(asking)) throw asking;
          }
        }
        if (stalls > 6) throw new CallError("YouTube stopped taking the file. Post it again in a moment.", 0, "stalled");
        setStage({ phase: "sending", sent, size });
      }
    } catch (err) {
      if (isAbort(err)) {
        if (sending) {
          setStage({ phase: "stopping" });
          await call(`/api/youtube/upload?v=${id}`, { method: "DELETE" }).catch(() => undefined);
          // Only once the last piece has left can the video still appear. Then: wait to hear what became of it
          // before saying anything, however long YouTube takes over that piece.
          const until = Date.now() + SETTLE_MS;
          let known = !lastOut;
          while (!known) {
            try {
              const r = await call<Progress>(`/api/youtube/upload?v=${id}&since=${encodeURIComponent(since)}&stopping=1`);
              if (r.done) {
                onPosted(r.posted);
                toast("The whole video had already been sent, so it's on YouTube. You can delete it there if you don't want it up.", "error");
                return;
              }
              known = !r.settling;
            } catch (asking) {
              // "gone": the upload ended with the file incomplete, so nothing was posted. Anything else: ask again.
              known = asking instanceof CallError && asking.code === "gone";
            }
            if (known || Date.now() > until) break;
            await new Promise((r) => setTimeout(r, 2000));
          }
          if (!known) {
            setProblem("Stopped, but the last piece had already left and Rainmaker couldn't find out whether YouTube took it. Open this video again in a minute: it says Posted if it went up.");
            return;
          }
        }
        toast("Stopped. Nothing was posted.");
        return;
      }
      setProblem(msg(err));
      // The connection itself may have gone: show what the server says now.
      if (err instanceof CallError && (err.code === "reconnect" || err.code === "not_connected")) void call<YouTubeView>("/api/youtube").then(onYt, () => undefined);
    } finally {
      void wake?.release().catch(() => undefined);
      run.current = null;
      setStage(null);
    }
  }

  function cancel() {
    run.current?.abort();
    cancelMake();
  }

  // Leaving the screen mid-send: stop asking, so nothing carries on unseen.
  useEffect(() => () => run.current?.abort(), []);

  const connected = Boolean(yt.channel) && !yt.error;
  const canPost = connected && mediaReady && player.ready && !locked && !stage;

  // "Post today's video" on Today opens the video with the post already asked for: start it once the preview has loaded.
  // Only straight after that tap. If the preview is slow or fails to load, or the owner starts changing
  // the video, the post is left to the button: it mustn't start by itself minutes later.
  const tried = useRef(false);
  const postRef = useRef(post);
  postRef.current = post;
  useEffect(() => {
    if (!auto) return;
    const t = setTimeout(() => {
      tried.current = true;
    }, AUTO_MS);
    return () => clearTimeout(t);
  }, [auto]);
  useEffect(() => {
    if (locked) tried.current = true;
  }, [locked]);
  useEffect(() => {
    if (!auto || tried.current || !player.ready) return;
    tried.current = true;
    // A browser that records in real time needs a tap to start its sound, so there the button is left to the owner.
    if (canPost && !video.posted && canRenderFrames()) void postRef.current(false);
  }, [auto, player.ready, canPost, video.posted]);

  const posted = video.posted;
  const privacy = PRIVACY[yt.privacy];

  return (
    <section className="card card-pad ytpost" aria-label="YouTube">
      <div className="row between" style={{ gap: 8 }}>
        <b className="row" style={{ gap: 6 }}>
          <MonitorPlay size={16} /> YouTube
        </b>
        {posted ? (
          <span className="badge good">
            <CircleCheck size={12} /> Posted
          </span>
        ) : connected ? (
          <span className="badge outline truncate">{yt.channel!.title}</span>
        ) : null}
      </div>

      {stage ? (
        <div className="stack" style={{ gap: 6 }}>
          {stage.phase === "sending" ? (
            <>
              <div className="progress" role="progressbar" aria-label="Sending to YouTube" aria-valuenow={Math.round((stage.sent / stage.size) * 100)} aria-valuemin={0} aria-valuemax={100}>
                <div style={{ width: `${(stage.sent / stage.size) * 100}%` }} />
              </div>
              <span className="small">
                Sending to YouTube: {mb(stage.sent)} of {mb(stage.size)}.
              </span>
            </>
          ) : (
            <span className="small row" style={{ gap: 6 }}>
              <LoaderCircle size={14} className="spin" />
              {stage.phase === "saving"
                ? "Saving your changes…"
                : stage.phase === "starting"
                  ? "Telling YouTube it's coming…"
                  : stage.phase === "stopping"
                    ? "Stopping…"
                    : player.making
                      ? `${player.making.phase}${player.making.phase === "Making the video" ? ` ${Math.round(player.making.progress * 100)}%` : ""}`
                      : "Getting the video ready…"}
            </span>
          )}
          <div className="row wrap" style={{ gap: 6 }}>
            <button type="button" className="btn sm" onClick={cancel} disabled={stage.phase === "stopping"}>
              <X size={14} /> Cancel
            </button>
            <span className="faint small">Keep this screen open until it&apos;s done.</span>
          </div>
        </div>
      ) : posted ? (
        <div className="stack" style={{ gap: 8 }}>
          <span className="small">
            On {posted.channelTitle || "your channel"}
            {onPhone ? ` since ${when(posted.at)}` : ""}, as {PRIVACY[posted.privacy].label}.
          </span>
          <div className="row wrap" style={{ gap: 6 }}>
            <a className="btn primary" href={posted.url} target="_blank" rel="noopener">
              Open on YouTube <ArrowUpRight size={14} />
            </a>
            <a className="btn" href={studioUrl(posted.youtubeId)} target="_blank" rel="noopener">
              Edit in YouTube Studio <ArrowUpRight size={14} />
            </a>
          </div>
          {video.daily && !mediaReady ? (
            <span className="faint small">Its voice and {video.visuals === "animated" ? "clips" : "pictures"} were cleared a couple of days after it was posted, to save space. The script stays here, and the video stays on YouTube.</span>
          ) : (
            connected && (
              <button type="button" className="link-btn small" style={{ alignSelf: "flex-start" }} onClick={() => void post(true)} disabled={!canPost}>
                Post it again
              </button>
            )
          )}
        </div>
      ) : !yt.keys ? (
        <NeedsSetup what="youtube" block>
          Posting straight to YouTube needs a one-time Google setup: free, about 10 minutes. Until then, save the video and upload it by hand.
        </NeedsSetup>
      ) : !connected ? (
        <div className="stack" style={{ gap: 8 }}>
          <span className="small">{yt.error ? `YouTube needs connecting again: ${yt.error}` : "Connect your channel once, and a finished video posts from here with one tap."}</span>
          <div className="row wrap" style={{ gap: 6 }}>
            <a className="btn primary" href={connectHref(video.id)}>
              <MonitorPlay size={15} /> {yt.error ? "Connect YouTube again" : "Connect YouTube"}
            </a>
          </div>
          <span className="faint small">Google asks which account and channel. Tick every box it shows. Rainmaker can add videos and read the channel&apos;s name, nothing else.</span>
        </div>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            <button type="button" className="btn primary" onClick={() => void post(false)} disabled={!canPost}>
              <CloudUpload size={15} /> Post to YouTube
            </button>
          </div>
          <span className="faint small">
            {!mediaReady
              ? `Make the voice${video.visuals === "text" ? "" : video.visuals === "animated" ? " and clips" : " and pictures"} first; then it can be posted.`
              : `Goes to ${yt.channel!.title} as ${privacy.label}${yt.madeForKids ? ", marked as made for kids" : ""}, with the title, description and tags at the bottom of this page.`}
          </span>
        </div>
      )}

      {/* A lost connection is already said above, with the button that fixes it. */}
      {problem && !stage && !yt.error && (
        <div className="fwarn" role="alert">
          <span className="small">{problem}</span>
        </div>
      )}

      {unread && !stage && !problem && (
        <div className="fwarn" role="alert">
          <span className="small">
            Not posted yet: {unread.n === 1 ? "one scene's clip" : `${unread.n} scenes' clips`} couldn&apos;t be read on this device (a dropped connection, or a clip this device can&apos;t play), so{" "}
            {unread.n === 1 ? "that scene shows" : "those scenes show"} a plain moving background in the file made here. Try again with the button above, or post from another phone or a computer.
          </span>
          <button type="button" className="btn sm" onClick={() => void post(unread.again, true)} disabled={!canPost}>
            Post it anyway
          </button>
        </div>
      )}

      {connected && !stage && (mediaReady || posted) && (
        <details className="fold">
          <summary>
            <span>
              <b className="small">Who can see it, and what YouTube is told</b>
            </span>
            <ChevronDown size={16} className="chev faint" aria-hidden />
          </summary>
          <div className="fold-body stack" style={{ gap: 12 }}>
            <div className="field">
              <span>Who can see it</span>
              <div className="seg wrap" role="group" aria-label="Who can see it">
                {PRIVACY_IDS.map((p) => (
                  <button key={p} type="button" aria-pressed={yt.privacy === p} disabled={saving} onClick={() => yt.privacy !== p && void option({ privacy: p })}>
                    {PRIVACY[p].label}
                  </button>
                ))}
              </div>
              <small>{privacy.hint} Used for every video posted from here.</small>
            </div>
            <Switch
              checked={yt.madeForKids}
              onChange={(on) => void option({ madeForKids: on })}
              disabled={saving}
              label="Made for kids"
              hint="Only for videos made for children. YouTube turns off comments and personalised ads on those. Used for every video posted from here."
            />
            <Switch
              checked={synthetic}
              onChange={setSynthetic}
              label="Has realistic AI scenes"
              hint="Tells YouTube this video has made-up scenes that could pass for real footage, and YouTube labels it. Cartoons, stock photos and bold text don't need it."
            />
          </div>
        </details>
      )}
    </section>
  );
}
