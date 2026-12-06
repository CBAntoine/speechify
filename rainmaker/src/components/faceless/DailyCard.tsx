"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, CloudUpload, LoaderCircle, Sparkles } from "lucide-react";
import { useClosedWork } from "@/components/Background";
import { api, useToast } from "@/components/client";
import { Switch } from "@/components/ui";
import { dayLabel, waitingSummary, type DailyView } from "@/lib/faceless/daily-plan";
import { STYLE_IDS, STYLES, usd, VISUALS } from "@/lib/faceless/plan";
import { needHref, type Need } from "@/lib/setup";
import type { FacelessFormat, FacelessVideo } from "@/lib/types";
import type { Ready, Voice } from "./FacelessStudio";

// The daily video: one Short made every morning and left waiting for the
// owner's OK. This card is its switch, what it's made with, where today's
// has got to, and the ones waiting to be posted.

const msg = (err: unknown) => (err instanceof Error ? err.message : String(err));
const tick = () => void api("/api/faceless/daily", { method: "POST", json: { action: "tick" } }).catch(() => undefined);
const resting = (v: DailyView) => Boolean(v.making?.retryAt && Date.parse(v.making.retryAt) > Date.now());
/** Switched on, nothing in the way, and today's hasn't been started: it starts with the next nudge. */
const dueSoon = (v: DailyView) => v.cfg.on && !v.startedToday && !v.needs && !v.full && !v.making && !v.busy;

/**
 * The daily video's settings and progress. While one is being made and this
 * screen is open, it asks how it's going every few seconds and starts the
 * next step as soon as one ends, so the video is made in one go. Videos the
 * maker starts or finishes are handed to `onVideo`, so the list shows them.
 * `unposted`: the daily videos this screen knows aren't on YouTube yet (their
 * ids); when one is posted or deleted here, the card looks again, so what's
 * waiting, and whether there's room for another, is right without a reload.
 */
export function useDaily(initial: DailyView, onVideo: (v: FacelessVideo) => void, unposted: string) {
  const [view, setView] = useState(initial);
  const active = view.busy || Boolean(view.making);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let off = false;
    api<DailyView>("/api/faceless/daily").then(
      (v) => {
        if (!off) setView(v);
      },
      () => undefined
    );
    return () => {
      off = true;
    };
  }, [unposted]);

  const fetchVideo = useCallback(
    async (id: string) => {
      const r = await api<{ video: FacelessVideo }>(`/api/faceless/daily?video=${encodeURIComponent(id)}`);
      onVideo(r.video);
      return r.video;
    },
    [onVideo]
  );

  // A video that's new here, or whose state changed (being made → ready): fetch it as it is now.
  const seen = useRef<Map<string, string> | null>(null);
  const sig = [view.making?.id ?? "", ...view.waiting.map((w) => `${w.id}:${w.ready ? 1 : 0}`)].join("|");
  useEffect(() => {
    const next = new Map<string, string>();
    if (view.making) next.set(view.making.id, "making");
    for (const w of view.waiting) next.set(w.id, w.ready ? "ready" : "part");
    const prev = seen.current;
    seen.current = next;
    // The first time, the list came from the server with the page.
    if (!prev) return;
    for (const [id, state] of next) if (prev.get(id) !== state) void fetchVideo(id).catch(() => undefined);
    // `sig` says when `view` changed in a way that matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, fetchVideo]);

  const busy = view.busy;
  const between = Boolean(view.making) && !view.busy;
  const due = dueSoon(view);
  useEffect(() => {
    if (!active && !due) return;
    let off = false;
    // Between steps, or with today's still to start: nudge now, rather than wait for the app's slower one.
    // (The server decides whether anything is due; before the morning's start time this does nothing.)
    if (due || (between && !resting(view))) tick();
    const poll = async () => {
      if (off || document.visibilityState !== "visible") return;
      try {
        const v = await api<DailyView>("/api/faceless/daily");
        if (!off) setView(v);
      } catch {
        // The next one tries again.
      }
    };
    const t = setInterval(() => void poll(), busy ? 5_000 : 15_000);
    return () => {
      off = true;
      clearInterval(t);
    };
    // Restarts when a step starts or ends; `view` is only read for the first nudge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, busy, between, due]);

  return { view, setView, fetchVideo };
}

const NEED_LINK: Record<NonNullable<DailyView["needsWhat"]>, Need> = { writer: "claude", voice: "elevenlabs", grok: "grok", stock: "pexels" };

export function DailyCard({
  view,
  onView,
  formats,
  ready,
  voices,
  defaultVoice,
  posting,
  onOpen,
  onPost,
}: {
  view: DailyView;
  onView: (v: DailyView) => void;
  formats: FacelessFormat[];
  ready: Ready;
  voices: Voice[] | null;
  defaultVoice: string;
  /** YouTube is connected, so a finished one can be posted with one tap. */
  posting: boolean;
  onOpen: (id: string) => void;
  onPost: (id: string) => void;
}) {
  const toast = useToast();
  const closed = useClosedWork();
  const { cfg } = view;
  const [open, setOpen] = useState(cfg.on || Boolean(view.making) || view.waiting.length > 0 || Boolean(view.note));
  const [setupOpen, setSetupOpen] = useState(!cfg.on);
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [about, setAbout] = useState(cfg.about ?? "");
  const working = view.busy || Boolean(view.making);

  async function save(p: Record<string, unknown>) {
    setSaving(true);
    try {
      onView(await api<DailyView>("/api/faceless/daily", { method: "PATCH", json: p }));
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setSaving(false);
    }
  }

  async function makeNow() {
    setStarting(true);
    try {
      onView(await api<DailyView>("/api/faceless/daily", { method: "POST", json: { action: "run" } }));
    } catch (err) {
      toast(msg(err), "error");
    } finally {
      setStarting(false);
    }
  }

  const defaultName = voices?.find((v) => v.voiceId === defaultVoice)?.name;
  const formatName = formats.find((f) => f.id === cfg.formatId)?.name ?? "Classic explainer";
  const madeWith = [VISUALS[cfg.visuals].label, cfg.visuals === "animated" && cfg.style ? STYLES[cfg.style].label : "", formatName].filter(Boolean).join(" · ");
  const summary = view.making
    ? "Making today's video now."
    : view.busy
      ? "Writing today's script now."
      : view.waiting.length
        ? `${waitingSummary(view.waiting)}${cfg.on ? "" : " Off: no new ones are made."}`
        : cfg.on
          ? view.needs
            ? "On, but something needs connecting first."
            : "On: one Short every morning, waiting here for your OK."
          : "Off. Switch it on and one Short is made every morning, then waits for your OK.";

  return (
    <details className="card fold-card" open={open} onToggle={(e) => e.target === e.currentTarget && setOpen(e.currentTarget.open)}>
      <summary>
        <span>
          <b>Daily video</b>
          <small>{summary}</small>
        </span>
        <ChevronDown size={17} className="chev faint" aria-hidden />
      </summary>
      <div className="card-body stack" style={{ gap: 14 }}>
        <Switch
          checked={cfg.on}
          onChange={(on) => void save({ on })}
          disabled={saving}
          label="Make one every day"
          hint={`Each morning from ${view.from}:00 Rainmaker picks a subject, writes the script and makes the voice and ${cfg.visuals === "animated" ? "clips" : "pictures"}. The video then waits here: nothing is posted until you tap.`}
        />

        {view.needs && view.needsWhat && (
          <div className="fwarn" role="alert">
            <span className="small">
              {view.needs}{" "}
              <Link href={needHref(view.needsWhat === "writer" && ready.use === "elevenlabs" ? "elevenlabs" : NEED_LINK[view.needsWhat])} className="text-link">
                Set up
              </Link>
            </span>
          </div>
        )}

        {working && (
          <div className="stack" style={{ gap: 4 }} role="status">
            <span className="small row" style={{ gap: 6 }}>
              <LoaderCircle size={14} className="spin" />
              {view.making ? (
                <span>
                  Making <b>{view.making.title}</b>. {view.making.text}
                </span>
              ) : (
                "Picking a subject and writing the script. About a minute."
              )}
            </span>
            <span className="faint small">
              {view.making && resting(view) && !view.busy
                ? "The last try got nowhere, so Rainmaker waits a few minutes before the next. "
                : view.making && cfg.visuals === "animated"
                  ? "Grok draws the clips at the same time; a few minutes in all. "
                  : ""}
              {closed ? "You can close the app: it carries on by itself." : "It's made while Rainmaker is open on this screen or any other."}
            </span>
          </div>
        )}

        {view.note && (
          <div className="fwarn" role="alert">
            <span className="small">{view.note}</span>
            {view.noteFor && (
              <button type="button" className="btn sm" onClick={() => onOpen(view.noteFor!)}>
                Open it
              </button>
            )}
          </div>
        )}

        {view.waiting.length > 0 && (
          <div className="stack" style={{ gap: 6 }}>
            <b className="small">Waiting for your OK</b>
            <div className="list daily-list">
              {view.waiting.map((w) => (
                <div key={w.id} className="list-item daily-row">
                  <button type="button" className="daily-open" onClick={() => onOpen(w.id)}>
                    <b className="truncate">{w.title}</b>
                    <span className="faint small truncate">
                      {dayLabel(w.day)} · {w.copied ? "Has lines to reword first" : w.ready ? (posting ? "Ready to post" : "Ready to save") : "Part made: open it and tap Make the rest"}
                    </span>
                  </button>
                  {w.ready && !w.copied && posting && (
                    <button type="button" className="btn sm primary" onClick={() => onPost(w.id)} aria-label={`Post ${w.title} to YouTube`}>
                      <CloudUpload size={14} /> Post
                    </button>
                  )}
                </div>
              ))}
            </div>
            <span className="faint small">
              Tap one to watch it first{posting ? ", or Post to send it to YouTube as it is" : ""}.
              {view.full ? ` ${view.max} are waiting, so no new one is made: post or delete one to make room.` : ""}
            </span>
          </div>
        )}

        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn" onClick={() => void makeNow()} disabled={starting || working || Boolean(view.needs) || view.full}>
            {starting ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />} Make one now
          </button>
          {cfg.on && !working && !view.needs && !view.full && (
            <span className="faint small">
              {view.startedToday
                ? "The next one is made tomorrow morning."
                : view.startAgain
                  ? "Today's gets another try in a few minutes."
                  : view.pastStart
                    ? "Today's starts in a moment."
                    : `Today's is made from ${view.from}:00.`}
            </span>
          )}
        </div>

        <details className="fold" open={setupOpen} onToggle={(e) => setSetupOpen(e.currentTarget.open)}>
          <summary>
            <span>
              <b className="small">What it's made with</b>
              <small>{madeWith}</small>
            </span>
            <ChevronDown size={16} className="chev faint" aria-hidden />
          </summary>
          <div className="fold-body stack" style={{ gap: 14 }}>
            <label className="field">
              <span>Format to follow</span>
              <select className="input select" value={cfg.formatId ?? ""} disabled={saving} onChange={(e) => void save({ formatId: e.target.value })} aria-label="Daily video format">
                <option value="">Classic faceless explainer</option>
                {formats.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>What your channel is about</span>
              <textarea
                className="textarea"
                rows={2}
                maxLength={600}
                value={about}
                onChange={(e) => setAbout(e.target.value)}
                onBlur={() => about.trim() !== (cfg.about ?? "") && void save({ about })}
                placeholder="For example: strange true stories from history, told calmly"
              />
              <small>Every day's subject is picked to fit this, and never one you've already made.</small>
            </label>

            <div className="field">
              <span>Pictures</span>
              <div className="seg wrap" role="group" aria-label="Daily video pictures">
                {(["animated", "ai", "stock", "text"] as const).map((x) => (
                  <button key={x} type="button" aria-pressed={cfg.visuals === x} disabled={saving} onClick={() => cfg.visuals !== x && void save({ visuals: x })}>
                    {VISUALS[x].label}
                  </button>
                ))}
              </div>
              <small>
                {view.cost
                  ? `Animated clips come to about ${usd(view.cost.day)} a day from your xAI account, about ${usd(view.cost.month)} a month. The voice uses your ElevenLabs credits.`
                  : cfg.visuals === "ai"
                    ? "AI images need the ElevenLabs Pro plan or above, and use its credits, as the voice does."
                    : cfg.visuals === "stock"
                      ? "Stock photos are free. The voice uses your ElevenLabs credits."
                      : "Bold text is free. The voice uses your ElevenLabs credits."}
              </small>
            </div>

            {cfg.visuals === "animated" && (
              <div className="field">
                <span>Animation style</span>
                <div className="chips" role="group" aria-label="Daily video animation style">
                  {STYLE_IDS.map((x) => (
                    <button key={x} type="button" className={`chip ${cfg.style === x ? "positive" : ""}`} aria-pressed={cfg.style === x} disabled={saving} onClick={() => cfg.style !== x && void save({ style: x })}>
                      {STYLES[x].label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {ready.voice && (
              <label className="field">
                <span>Voice</span>
                <select className="input select" value={cfg.voiceId ?? ""} disabled={saving} onChange={(e) => void save({ voiceId: e.target.value })} aria-label="Daily video voice">
                  <option value="">{defaultName ? `${defaultName} (default)` : "Default voice"}</option>
                  {(voices ?? [])
                    .filter((v) => v.voiceId !== defaultVoice)
                    .map((v) => (
                      <option key={v.voiceId} value={v.voiceId}>
                        {v.name}
                      </option>
                    ))}
                </select>
              </label>
            )}

            <Switch checked={cfg.music === "pad"} onChange={(on) => void save({ music: on ? "pad" : "none" })} disabled={saving} label="Soft music" hint="Quiet music made in code, under the voice." />

            <span className="faint small">
              Daily videos are Shorts. At most {view.max} wait at a time, and while they do no new one is made. {view.keepDays} days after one is posted, its voice and {cfg.visuals === "animated" ? "clips" : "pictures"} are cleared to save space; it stays on YouTube and
              its script stays here.{" "}
              {closed ? (
                "They're made even with the app closed."
              ) : (
                <>
                  With the app closed nothing is made yet:{" "}
                  <Link href="/setup#schedule" className="text-link">
                    Keep working while the app is closed
                  </Link>{" "}
                  in Setup switches that on. Until then, each day's video is made when you open Rainmaker.
                </>
              )}
            </span>
          </div>
        </details>
      </div>
    </details>
  );
}
