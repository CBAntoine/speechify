// New York time, which is what the stock market and the broker run on. The
// paper bot's evening run and morning check are timed by it wherever the
// owner lives. No server imports, so it's unit tested.

export const MARKET_ZONE = "America/New_York";

export interface NyClock {
  /** "2026-12-07" */
  day: string;
  hour: number;
  minute: number;
  /** Minutes since midnight. */
  minutes: number;
  /** 0 Sunday … 6 Saturday. */
  weekday: number;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * The time now. The paper bot asks here, never the system clock, so its
 * tests can walk it through an evening and the morning after. Nothing
 * outside a test ever sets the stand-in.
 */
export function nowMs(): number {
  const standIn = (globalThis as { __rmTradingNow?: () => number }).__rmTradingNow;
  const t = typeof standIn === "function" ? standIn() : Number.NaN;
  return Number.isFinite(t) ? t : Date.now();
}

export function nyClock(now: number): NyClock {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: MARKET_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  return { day: `${get("year")}-${get("month")}-${get("day")}`, hour, minute, minutes: hour * 60 + minute, weekday: WEEKDAYS.indexOf(get("weekday")) };
}

/** The New York date of a moment given as text ("2023-09-29T04:00:00Z"). */
export function nyDay(iso: string): string {
  return nyClock(Date.parse(iso)).day;
}

/** The evening run: from 7:00 PM New York time, when the broker starts taking orders for the next open, to midnight. */
export const EVENING_FROM_MIN = 19 * 60;
/** The morning check: a few minutes after the 9:30 open, so the opening orders have filled. */
export const MORNING_FROM_MIN = 9 * 60 + 35;
/** No point checking fills after the close; the evening run takes over. */
export const MORNING_UNTIL_MIN = 16 * 60;
/** If the evening run hasn't finished by 11:30 PM, say so while there's still time to run it by hand. */
export const MISSED_FROM_MIN = 23 * 60 + 30;

/**
 * The next moment, on a weekday, when New York's clocks show a given time
 * of day (in minutes since midnight). Right through a clock change.
 */
export function nextNyTime(now: number, minutes: number): number {
  let t = now;
  for (let step = 0; step < 12; step++) {
    const c = nyClock(t);
    const weekday = c.weekday >= 1 && c.weekday <= 5;
    if (weekday && c.minutes <= minutes) {
      const at = t + (minutes - c.minutes) * 60_000;
      const there = nyClock(at);
      // An hour was added or dropped on the way: correct for it.
      const fixed = at + (minutes - there.minutes) * 60_000;
      const sec = Math.floor(fixed / 60_000) * 60_000;
      if (sec >= now && nyClock(sec).day === c.day) return sec;
    }
    // Midnight tonight, New York time, and try the day after.
    t += (24 * 60 - c.minutes) * 60_000 + 1000;
  }
  return now;
}

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * When the evening run next happens, in words that finish "Its next evening
 * run is …". Once it's past 7:00 PM on a weekday that's tonight, at the next
 * check, unless tonight's run has already been done.
 */
export function nextEveningWords(now: number, doneToday = false): string {
  const c = nyClock(now);
  const weekday = c.weekday >= 1 && c.weekday <= 5;
  if (weekday && c.minutes >= EVENING_FROM_MIN && !doneToday) return `tonight, at its next check (it's already past ${clockWords(EVENING_FROM_MIN)} in New York)`;
  // Tonight's is done: the one after it, even on the stroke of seven.
  const at = nyClock(nextNyTime(doneToday && weekday && c.minutes >= EVENING_FROM_MIN ? now + 60_000 : now, EVENING_FROM_MIN));
  const [, month, day] = at.day.split("-").map(Number);
  return `on ${DAY_NAMES[at.weekday]}, ${MONTH_NAMES[month - 1]} ${day}, at ${clockWords(EVENING_FROM_MIN)} New York time`;
}

/** "7:05 PM" from minutes since midnight. */
export function clockWords(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
