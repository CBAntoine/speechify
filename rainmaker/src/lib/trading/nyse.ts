// The stock market's own calendar: the days New York's exchanges open, and
// the days they close early. The practice account has no broker to ask, so
// it reads this. The rules are the exchange's published ones; a closing
// nobody could see coming (a national day of mourning) is in the list once
// it has happened. No server imports, so it's unit tested.

import type { MarketDay } from "./brokertypes.ts";
import { nyClock } from "./clock.ts";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
/** 0 Sunday … 6 Saturday. */
const weekday = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** The day of the month of the nth given weekday (n from 1). */
function nth(y: number, m: number, wd: number, n: number): number {
  const first = weekday(y, m, 1);
  return 1 + ((wd - first + 7) % 7) + (n - 1) * 7;
}

/** The day of the month of the month's last given weekday. */
function last(y: number, m: number, wd: number): number {
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = weekday(y, m, days);
  return days - ((end - wd + 7) % 7);
}

/** Easter Sunday (the Gregorian rule). */
function easter(y: number): { m: number; d: number } {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const mm = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * mm + 114) / 31);
  const day = ((h + l - 7 * mm + 114) % 31) + 1;
  return { m: month, d: day };
}

/** A holiday on a fixed date moves to the Friday before when it falls on a Saturday, and to the Monday after on a Sunday. */
function observed(y: number, m: number, d: number): string {
  const wd = weekday(y, m, d);
  const t = Date.UTC(y, m - 1, d) + (wd === 6 ? -1 : wd === 0 ? 1 : 0) * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Days the exchange shut that no rule says: the attacks of 2001, two state funerals, a hurricane and more. */
const ONE_OFF = new Set(["2001-09-11", "2001-09-12", "2001-09-13", "2001-09-14", "2004-06-11", "2007-01-02", "2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09"]);

const holidayCache = new Map<number, Set<string>>();

/** Every weekday the exchange is shut in a year. */
export function holidays(y: number): Set<string> {
  const hit = holidayCache.get(y);
  if (hit) return hit;
  const out = new Set<string>();
  // New Year's Day on a Saturday isn't moved back into the old year.
  if (weekday(y, 1, 1) !== 6) out.add(observed(y, 1, 1));
  if (y >= 1998) out.add(iso(y, 1, nth(y, 1, 1, 3)));
  out.add(iso(y, 2, nth(y, 2, 1, 3)));
  const e = easter(y);
  out.add(new Date(Date.UTC(y, e.m - 1, e.d) - 2 * 86_400_000).toISOString().slice(0, 10));
  out.add(iso(y, 5, last(y, 5, 1)));
  if (y >= 2022) out.add(observed(y, 6, 19));
  out.add(observed(y, 7, 4));
  out.add(iso(y, 9, nth(y, 9, 1, 1)));
  out.add(iso(y, 11, nth(y, 11, 4, 4)));
  out.add(observed(y, 12, 25));
  for (const d of ONE_OFF) if (d.startsWith(`${y}-`)) out.add(d);
  holidayCache.set(y, out);
  return out;
}

/** The exchange closes at 1:00 PM: the day after Thanksgiving, and Christmas Eve and July 3 when they fall Monday to Thursday. */
export function earlyClose(day: string): boolean {
  const [y, m, d] = day.split("-").map(Number);
  const wd = weekday(y, m, d);
  if (m === 11 && wd === 5 && d === nth(y, 11, 4, 4) + 1) return true;
  if (m === 12 && d === 24 && wd >= 1 && wd <= 4) return true;
  if (m === 7 && d === 3 && wd >= 1 && wd <= 4) return true;
  return false;
}

/** The exchange is open on this day. */
export function isMarketDay(day: string): boolean {
  const [y, m, d] = day.split("-").map(Number);
  const wd = weekday(y, m, d);
  return wd >= 1 && wd <= 5 && !holidays(y).has(day);
}

/** The market days from one date to another, both included, as a broker's calendar lists them. */
export function marketCalendar(from: string, to: string): MarketDay[] {
  const out: MarketDay[] = [];
  let t = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(t) || !Number.isFinite(end)) return out;
  for (let n = 0; t <= end && n < 4000; n++, t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (isMarketDay(day)) out.push({ date: day, open: "09:30", close: earlyClose(day) ? "13:00" : "16:00" });
  }
  return out;
}

/** "09:30" as minutes since midnight. */
export function hhmm(s: string): number {
  const [h, m] = s.split(":").map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/** The moment New York's clocks show a time of day (minutes since midnight) on a date. Right through a clock change. */
export function nyMs(day: string, minutes: number): number {
  const [y, m, d] = day.split("-").map(Number);
  const base = Date.UTC(y, m - 1, d);
  // New York is five hours behind in winter and four in summer: start from winter and correct.
  let t = base + (minutes + 300) * 60_000;
  for (let i = 0; i < 3; i++) {
    const c = nyClock(t);
    const [cy, cm, cd] = c.day.split("-").map(Number);
    const off = Math.round((Date.UTC(cy, cm - 1, cd) - base) / 86_400_000) * 1440 + c.minutes - minutes;
    if (!off) break;
    t -= off * 60_000;
  }
  return t;
}
