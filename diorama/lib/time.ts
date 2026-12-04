// Time zone helpers on top of Intl, so we don't need a date library.
// A "day" is a local calendar date string, 'YYYY-MM-DD'.

// The local date in a time zone at an instant (default: now).
export function localDay(tz: string, at: Date = new Date()): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

export function addDays(day: string, days: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// The instant when the wall clock in `tz` reads `time` ('HH:MM') on `day`.
export function zonedTime(day: string, time: string, tz: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  // Subtract the zone's offset; a second pass settles days when the clocks change.
  let utc = wall - zoneOffset(wall, tz);
  utc = wall - zoneOffset(utc, tz);
  return new Date(utc);
}

// Start and end (exclusive) of a local day.
export function dayBounds(day: string, tz: string): [Date, Date] {
  return [zonedTime(day, '00:00', tz), zonedTime(addDays(day, 1), '00:00', tz)];
}

// "9:30 a.m." in the org's time zone.
export function formatTime(at: Date | string, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(at));
}

// "Fri, Dec 4" in the org's time zone.
export function formatDay(at: Date | string, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(at));
}

// How far the clock in `tz` is ahead of UTC at an instant, in ms.
function zoneOffset(at: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(at));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000;
}
