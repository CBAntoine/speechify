// Daily videos: one Short a day, made by itself and left waiting for the
// owner's OK before it goes to YouTube. This file holds the sums and the
// wording; the making is in ./daily.ts. No server imports, so it's unit
// tested.

import { localClock } from "../background/plan.ts";
import type { DailyVideos, FacelessVideo, FacelessVisuals } from "../types.ts";
import { clipsGuess, isStyle, mediaStatus } from "./plan.ts";

/** A day's video is started with the first check from 5 in the morning, the owner's time. */
export const DAILY_FROM = 5;
/** Daily videos made and not posted yet. While this many wait, no new one is made. */
export const DAILY_WAITING = 3;
/** A posted daily video's voice, pictures and clips are removed after this many days. Its script and its YouTube link stay. */
export const DAILY_KEEP_DAYS = 2;
/** How many checks may work on a video without it getting any further before it's left as it is. */
export const DAILY_TRIES = 4;
/** After a try that got nowhere (the writer was down, Grok had a problem), the next one waits this many minutes. */
export const DAILY_RETRY_MIN = 10;
/** The longest "what the channel is about" kept. */
export const ABOUT_MAX = 600;
/** How many past daily subjects are remembered, so one isn't made twice even after its video has left the list. */
export const DAILY_SUBJECTS = 200;

const DAY_MS = 86_400_000;
const KINDS: FacelessVisuals[] = ["animated", "ai", "stock", "text"];

/** What the owner chooses: the rest of DailyVideos is where today's video has got to. */
export type DailyConfig = Pick<DailyVideos, "on" | "formatId" | "visuals" | "style" | "voiceId" | "music" | "about">;

/** The saved choices, with anything missing or odd set to its default: animated cartoon Shorts with soft music. */
export function dailyConfig(d: Partial<DailyVideos> | undefined): DailyConfig {
  const visuals = KINDS.find((k) => k === d?.visuals) ?? "animated";
  return {
    on: d?.on === true,
    formatId: typeof d?.formatId === "string" && d.formatId ? d.formatId : undefined,
    visuals,
    style: visuals === "animated" ? (isStyle(d?.style) ? d.style : "cartoon") : undefined,
    voiceId: typeof d?.voiceId === "string" && /^[A-Za-z0-9]{8,40}$/.test(d.voiceId) ? d.voiceId : undefined,
    music: d?.music === "none" ? "none" : "pad",
    about: typeof d?.about === "string" && d.about.trim() ? d.about.trim().slice(0, ABOUT_MAX) : undefined,
  };
}

/** The choices after a change from the screen. Only the fields sent are changed; an empty text clears it. */
export function dailyChange(cur: DailyConfig, p: Record<string, unknown>): DailyConfig {
  const next: Record<string, unknown> = { ...cur };
  for (const k of ["on", "formatId", "visuals", "style", "voiceId", "music", "about"] as const) if (k in p) next[k] = p[k];
  return dailyConfig(next as Partial<DailyVideos>);
}

/**
 * The owner's day a daily video is due for, or undefined when it isn't: it's
 * 5 in the morning or later for them, and today's hasn't been started. A day
 * that's switched on late (or whose early checks were missed) is caught up
 * the same day.
 */
export function dailyDue(now: number, timeZone: string | undefined, lastDay: string | undefined): string | undefined {
  const c = localClock(now, timeZone);
  return c.hour >= DAILY_FROM && c.day !== lastDay ? c.day : undefined;
}

/** What's connected, as far as making a video goes. */
export interface DailyReady {
  /** Claude or the ElevenLabs agent can write. */
  writer: boolean;
  /** ElevenLabs, for the voice (and AI pictures). */
  voice: boolean;
  /** Grok, for animated clips. */
  grok: boolean;
  /** Pexels, for stock photos. */
  stock: boolean;
}

export type DailyNeed = "writer" | "voice" | "grok" | "stock";

/** The first thing that has to be connected before a video can be made with these choices. Undefined when nothing is missing. */
export function dailyNeed(cfg: Pick<DailyConfig, "visuals">, r: DailyReady): DailyNeed | undefined {
  if (!r.writer) return "writer";
  if (!r.voice) return "voice";
  if (cfg.visuals === "animated" && !r.grok) return "grok";
  if (cfg.visuals === "stock" && !r.stock) return "stock";
  return undefined;
}

const NEED_TEXT: Record<DailyNeed, string> = {
  writer: "Daily videos need Claude or your ElevenLabs agent to write the script. Setup has the steps.",
  voice: "Daily videos need ElevenLabs for the voice. Setup has the steps.",
  grok: "Animated clips need Grok (xAI). Add its key in Settings → Advanced → Animated Faceless videos, or pick Stock photos or Bold text for the daily video.",
  stock: "Stock photos need Pexels. Add its free key in Settings → Advanced, or pick Bold text for the daily video.",
};

/** The same, in plain words. */
export function dailyNeeds(cfg: Pick<DailyConfig, "visuals">, r: DailyReady): string | undefined {
  const need = dailyNeed(cfg, r);
  return need ? NEED_TEXT[need] : undefined;
}

/** Daily videos made (or part made) and not posted yet, in the order they're listed (newest first). */
export function dailyWaiting(videos: FacelessVideo[]): FacelessVideo[] {
  return videos.filter((v) => v.daily && !v.posted);
}

/** Why no new one is made while several wait. */
export function waitingNote(n: number): string {
  return `${n} daily videos are waiting to be posted, so no new one is made. Post or delete one to make room for the next.`;
}

/** Too soon after a try that got nowhere: wait for a later check. */
export function retryWait(lastTry: string | undefined, now: number): boolean {
  const at = lastTry ? Date.parse(lastTry) : NaN;
  return Number.isFinite(at) && now - at < DAILY_RETRY_MIN * 60_000;
}

/** The subjects remembered once a new one is made: newest first, none twice. */
export function rememberSubject(list: string[] | undefined, topic: string): string[] {
  const t = topic.replace(/\s+/g, " ").trim();
  const old = Array.isArray(list) ? list.filter((s) => typeof s === "string") : [];
  if (!t) return old;
  return [t, ...old.filter((s) => s.toLowerCase() !== t.toLowerCase())].slice(0, DAILY_SUBJECTS);
}

/** How many times starting this day's video has failed, counting one more now. */
export function startFailed(fails: DailyVideos["startFails"], day: string, at: string): NonNullable<DailyVideos["startFails"]> {
  return { day, n: (fails?.day === day ? fails.n : 0) + 1, at };
}

const hasMedia = (v: FacelessVideo) => v.scenes.some((s) => s.voice || s.image || s.clip || s.clipJob);

/**
 * Posted daily videos whose working files can go: posted more than two days
 * ago and still holding a voice, pictures or clips. Each is cleared once: if
 * the owner makes its voice and clips again afterwards, those stay.
 */
export function dailyToTidy(videos: FacelessVideo[], now: number): FacelessVideo[] {
  return videos.filter((v) => v.daily && v.posted && !v.cleared && now - Date.parse(v.posted.at) > DAILY_KEEP_DAYS * DAY_MS && hasMedia(v) && !v.scenes.some((s) => s.clipJob));
}

/** When the list of videos is full: the posted daily video to remove to make room, the one posted longest ago. */
export function dailyToRemove(videos: FacelessVideo[]): FacelessVideo | undefined {
  return videos.filter((v) => v.daily && v.posted).sort((a, b) => a.posted!.at.localeCompare(b.posted!.at))[0];
}

/**
 * How much of a video is made: used to tell a check that got somewhere from
 * one that didn't. A clip that's only been ordered isn't counted, or one that
 * fails every time it's ordered would look like progress for ever.
 */
export function madeCount(v: Pick<FacelessVideo, "voiceId" | "visuals" | "scenes">, defaultVoice: string): number {
  const st = mediaStatus(v, defaultVoice);
  return st.voiced + (v.visuals === "text" ? 0 : st.pictured);
}

const PICTURE_WORD: Record<FacelessVisuals, string> = { animated: "clips", ai: "pictures", stock: "photos", text: "" };

/** Where the video being made has got to, for the screen. `closing`: nothing more is ordered, only what's already being drawn is collected. */
export function makingText(v: Pick<FacelessVideo, "voiceId" | "visuals" | "scenes">, defaultVoice: string, closing = false): string {
  const st = mediaStatus(v, defaultVoice);
  const n = v.scenes.length;
  if (closing) return `Collecting the clips already ordered: ${st.pictured} of ${n} done.`;
  if (st.needsVoice.length) return `Making the voice: ${st.voiced} of ${n} scenes done.`;
  if (st.needsPicture.length) return `Making the ${PICTURE_WORD[v.visuals]}: ${st.pictured} of ${n} done.`;
  return "Finishing up…";
}

/** What a day and a month of animated daily Shorts cost in clips, in US dollars. Undefined for the other kinds (no clips to pay for). */
export function dailyCost(visuals: FacelessVisuals, perSecond: number): { day: number; month: number } | undefined {
  if (visuals !== "animated" || !(perSecond > 0)) return undefined;
  const day = clipsGuess("short", perSecond);
  return { day, month: Math.round(day * 30) };
}

/** The daily video as the screens see it: what it's set to, and where it has got to. */
export interface DailyView {
  cfg: DailyConfig;
  /** What has to be connected before one can be made, in plain words, and which thing it is. */
  needs?: string;
  needsWhat?: DailyNeed;
  /** A step is running right now. */
  busy: boolean;
  /** The video being made. `retryAt`: the last step got nowhere, so the next waits until then. */
  making?: { id: string; title: string; text: string; retryAt?: string };
  /** Made (or part made) and not posted, newest first. */
  waiting: { id: string; title: string; day: string; ready: boolean; copied: boolean }[];
  /** As many wait as are allowed: no new one is made until one is posted or deleted. */
  full: boolean;
  max: number;
  /** Why the last one couldn't be made or finished, and the video it's about. */
  note?: string;
  noteAt?: string;
  noteFor?: string;
  /** What a day and a month of them cost in clips, in US dollars (animated only). */
  cost?: { day: number; month: number };
  /** The owner's date, whether today's has been started (or skipped), and whether the morning's start time has passed for them. */
  today: string;
  startedToday: boolean;
  pastStart: boolean;
  /** Today's couldn't be started (the writer was down, say) and waits a few minutes for its next try. */
  startAgain: boolean;
  /** The hour of the morning a day's video is started from. */
  from: number;
  /** Days a posted one keeps its voice and clips. */
  keepDays: number;
}

/** The folded card's count of the ones made and not posted: those a tap away from posting, and those that need the owner first (part made, or with lines to reword). */
export function waitingSummary(waiting: DailyView["waiting"]): string {
  const ok = waiting.filter((w) => w.ready && !w.copied).length;
  const rest = waiting.length - ok;
  return `${[ok ? `${ok} waiting for your OK` : "", rest ? `${rest} to finish first` : ""].filter(Boolean).join(", ")}.`;
}

export interface TodayLine {
  href: string;
  title: string;
  sub: string;
  /** hot: it's waiting on the owner. warm: something to sort out. */
  tone: "hot" | "warm";
}

/**
 * What the daily video puts on Today: the one that's ready to post (one tap
 * when YouTube is connected and nothing needs rewording), and anything that
 * stopped it being made. `youtube`: the channel and who can see a new video,
 * when the connection works.
 */
export function todayLines(view: DailyView, youtube: { channel: string; privacy: string } | undefined): TodayLine[] {
  const out: TodayLine[] = [];
  const ready = view.waiting.filter((w) => w.ready);
  const first = ready[0];
  if (first) {
    const more = view.waiting.length - 1;
    const also = more > 0 ? ` ${more} more ${more === 1 ? "is" : "are"} waiting.` : "";
    const today = first.day === view.today;
    const oneTap = Boolean(youtube) && !first.copied;
    out.push({
      href: `/faceless?v=${encodeURIComponent(first.id)}${oneTap ? "&post=1" : ""}`,
      title: oneTap ? (today ? "Post today's video" : `Post the daily video from ${dayLabel(first.day)}`) : today ? "Today's video is ready" : `The daily video from ${dayLabel(first.day)} is ready`,
      // What the tap does comes first: on a phone the line is cut short.
      sub: first.copied
        ? `Has lines to reword before it goes up: “${first.title}”.${also}`
        : youtube
          ? `Goes to ${youtube.channel} as ${youtube.privacy} when you tap: “${first.title}”.${also}`
          : `Save it, or connect YouTube to post it from here: “${first.title}”.${also}`,
      tone: "hot",
    });
  }
  if (view.note) out.push({ href: view.noteFor ? `/faceless?v=${encodeURIComponent(view.noteFor)}` : "/faceless", title: "The daily video needs you", sub: view.note, tone: "warm" });
  else if (view.cfg.on && view.needs) out.push({ href: "/faceless", title: "The daily video can't be made yet", sub: view.needs, tone: "warm" });
  else if (view.cfg.on && view.full && !first) out.push({ href: "/faceless", title: "Daily videos are waiting on you", sub: waitingNote(view.waiting.length), tone: "warm" });
  return out;
}

/** "2026-12-06" as "Dec 6", for lists. */
export function dayLabel(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return day;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[Number(m[2]) - 1] ?? m[2]} ${Number(m[3])}`;
}
