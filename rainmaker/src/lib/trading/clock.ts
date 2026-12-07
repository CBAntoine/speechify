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

/** "7:05 PM" from minutes since midnight. */
export function clockWords(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
