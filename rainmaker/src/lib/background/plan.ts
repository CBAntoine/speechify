// The background check's sums: what time it is for the owner, whether a
// morning job is due, and whether checks are arriving (and how often).
// No server imports, so it's unit tested.

/** Used until the owner's browser has told the app its own zone. */
export const FALLBACK_ZONE = "America/Toronto";

/** Morning jobs start with the first check from 8 in the morning, and not after 2 in the afternoon. */
export const MORNING_FROM = 8;
export const MORNING_UNTIL = 14;

/** What the scheduler should be set to, in minutes, and the fastest that's safe for a free database. */
export const SUGGESTED_EVERY_MIN = 30;
export const FASTEST_EVERY_MIN = 15;

/** A time zone name this server understands ("America/Toronto"). */
export function validZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** The date and the hour (0 to 23) it is for the owner. */
export function localClock(now: number, timeZone?: string): { day: string; hour: number } {
  const zone = validZone(timeZone) ? timeZone : FALLBACK_ZONE;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) % 24 };
}

/**
 * The day a morning job is due for, or undefined when it isn't: it's
 * morning for the owner, and the job hasn't run for today. A morning the
 * checks missed is skipped, not caught up in the evening.
 */
export function morningDue(now: number, timeZone: string | undefined, lastDay: string | undefined): string | undefined {
  const c = localClock(now, timeZone);
  return c.hour >= MORNING_FROM && c.hour < MORNING_UNTIL && c.day !== lastDay ? c.day : undefined;
}

/** What the background check remembers between calls. One small record of its own. */
export interface BgState {
  firstAt?: string;
  lastAt?: string;
  /** When the last few checks arrived, oldest first: shows how often they come. */
  recent?: string[];
  count?: number;
  lastError?: string;
  lastErrorAt?: string;
  /** The owner's day Autopilot's morning run last started by itself. */
  autopilotDay?: string;
  /** The Trading lab's paper bot is on: each check runs whatever of its evening run and morning check is due. */
  trading?: boolean;
}

const KEEP_RECENT = 8;

/** A check arrived. */
export function noteArrival(s: BgState | undefined, at: string): BgState {
  const prev = s ?? {};
  return { ...prev, firstAt: prev.firstAt ?? at, lastAt: at, recent: [...(prev.recent ?? []), at].slice(-KEEP_RECENT), count: (prev.count ?? 0) + 1 };
}

export interface CheckStatus {
  /** never: no check has arrived. on: they're arriving. often: arriving too often. stopped: they were, and aren't now. */
  state: "never" | "on" | "often" | "stopped";
  lastAt?: string;
  /** About how many minutes apart checks arrive, once a few have. */
  everyMin?: number;
}

const HOUR = 3_600_000;

/** Whether checks are arriving, from the times of the last few. */
export function checkStatus(s: BgState | undefined, now: number): CheckStatus {
  if (!s?.lastAt) return { state: "never" };
  const times = (s.recent ?? []).map((t) => Date.parse(t)).filter((t) => Number.isFinite(t));
  const gaps = times.slice(1).map((t, k) => t - times[k]).sort((a, b) => a - b);
  // The middle gap, so one test run (or one long silence) doesn't change the answer.
  const typical = gaps.length >= 3 ? gaps[Math.floor(gaps.length / 2)] : undefined;
  const everyMin = typical === undefined ? undefined : Math.max(1, Math.round(typical / 60_000));
  const quiet = now - Date.parse(s.lastAt);
  if (quiet > Math.max(2 * HOUR, 2.5 * (typical ?? 0))) return { state: "stopped", lastAt: s.lastAt, everyMin };
  if (everyMin !== undefined && everyMin < FASTEST_EVERY_MIN - 1) return { state: "often", lastAt: s.lastAt, everyMin };
  return { state: "on", lastAt: s.lastAt, everyMin };
}

/** "12 minutes ago", "3 hours ago", "2 days ago". */
export function agoText(at: string, now: number): string {
  const min = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const hours = Math.round(min / 60);
  if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} days ago`;
}
