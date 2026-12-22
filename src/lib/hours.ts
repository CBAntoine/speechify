/**
 * Opening hours, written the way OpenStreetMap does: "Mo-Fr 10:00-18:00; Sa 10:00-16:00; Dec 24-25 off; PH off".
 * Covers the common patterns. Anything it can't read comes back as null, and the guide then
 * says nothing about opening times instead of guessing.
 *
 * Pure on purpose (no aliases, no browser APIs) so Node's test runner can load it.
 */
const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MINUTES = 1440;

/** Minutes from midnight. A span that runs past midnight ends above 1440. */
type Span = [number, number];
/** Dates with hours of their own, first to last, as "12-24". No spans means closed. */
interface Dates {
  from: string;
  to: string;
  spans: Span[];
}
export interface Week {
  /** Seven days, Sunday first. */
  days: Span[][];
  dates: Dates[];
  /** Closed on public holidays. Which days those are depends on the country, so the guide only says so. */
  holidays: boolean;
}
export interface Clock {
  /** 0 = Sunday. */
  day: number;
  minute: number;
  /** "2026-12-25". Without it, dates with their own hours are left out. */
  date?: string;
}

const DAY = "(?:Su|Mo|Tu|We|Th|Fr|Sa|PH)";
const TIME = "\\d{1,2}:\\d{2}";
const TIMES = `(off|closed|${TIME}\\s*-\\s*${TIME}(?:\\s*,\\s*${TIME}\\s*-\\s*${TIME})*)`;
const RULE = new RegExp(`^(${DAY}(?:-${DAY})?(?:\\s*,\\s*${DAY}(?:-${DAY})?)*)?\\s*:?\\s*${TIMES}$`, "i");
const DATE = `(?:${MONTHS.join("|")})\\s+\\d{1,2}`;
const DATE_RANGE = `${DATE}(?:\\s*-\\s*(?:${DATE}|\\d{1,2}))?`;
const DATE_RULE = new RegExp(`^(${DATE_RANGE}(?:\\s*,\\s*${DATE_RANGE})*)\\s*:?\\s*${TIMES}$`, "i");

function readSpans(text: string): Span[] | null {
  if (/^(off|closed)$/i.test(text)) return [];
  const spans = text.split(",").map((s): Span => {
    const [from, to] = s.split("-").map((x) => {
      const [h, min] = x.trim().split(":").map(Number);
      return h * 60 + min;
    });
    return [from, to <= from ? to + MINUTES : to];
  });
  return spans.some(([a, b]) => a >= MINUTES || b > 2 * MINUTES) ? null : spans;
}

/** "Dec 24-25" or "Dec 30-Jan 2" as ["12-24", "12-25"]. */
function readDates(text: string): [string, string] | null {
  const [a, b = a] = text.split("-").map((t) => t.trim());
  const month = (t: string) => MONTHS.findIndex((m) => m.toLowerCase() === t.slice(0, 3).toLowerCase());
  const read = (t: string, fallback: number) => {
    const m = /^\d/.test(t) ? fallback : month(t);
    const d = Number(t.match(/\d+$/)?.[0]);
    return d >= 1 && d <= new Date(Date.UTC(2024, m + 1, 0)).getUTCDate() ? `${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;
  };
  const [from, to] = [read(a, 0), read(b, month(a))];
  return from && to ? [from, to] : null;
}

export function parseHours(text: string | undefined): Week | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  const week: Week = { days: Array.from({ length: 7 }, () => []), dates: [], holidays: false };
  for (const rule of t.split(";").map((r) => r.trim().replace(/^24\/7$/, "00:00-24:00")).filter(Boolean)) {
    const dated = rule.match(DATE_RULE);
    const m = dated ?? rule.match(RULE);
    const spans = m && readSpans(m[2]);
    if (!m || !spans) return null;
    if (dated) {
      const ranges = dated[1].split(",").map(readDates);
      for (const r of ranges) {
        if (!r) return null;
        week.dates.push({ from: r[0], to: r[1], spans });
      }
      continue;
    }
    const days = new Set<number>();
    for (const part of (m[1] ?? "Mo-Su").split(",").map((p) => p.trim().toLowerCase())) {
      if (part === "ph" && !spans.length) week.holidays = true;
      const [a, b] = part.split("-").map((d) => DAYS.findIndex((x) => x.toLowerCase() === d));
      if (a < 0) continue; // public holidays: not a day of the week
      for (let d = a; ; d = (d + 1) % 7) {
        days.add(d);
        if (d === (b ?? a)) break;
      }
    }
    for (const d of days) week.days[d] = spans; // a later rule replaces an earlier one, as in OpenStreetMap
  }
  return week.days.some((d) => d.length) ? week : null;
}

/** The day and time somewhere in the world. */
export function clockIn(timezone: string, at: Date): Clock {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "numeric", hourCycle: "h23" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { day: DAYS.findIndex((d) => parts.weekday.startsWith(d)), minute: Number(parts.hour) * 60 + Number(parts.minute), date: `${parts.year}-${parts.month}-${parts.day}` };
}

export function sayTime(minute: number): string {
  const m = ((minute % MINUTES) + MINUTES) % MINUTES;
  if (m === 0) return "midnight";
  if (m === 720) return "noon";
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return `${h % 12 || 12}${rest ? `:${String(rest).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

const always = (week: Week) => !week.dates.length && !week.holidays && week.days.every((d) => d.some(([a, b]) => a === 0 && b >= MINUTES));
const dateIn = (at: Clock, days: number) => (at.date ? new Date(Date.parse(at.date) + days * 86_400_000).toISOString().slice(5, 10) : "");

/** Hours that apply only that date, `days` from now. */
function ownHours(week: Week, at: Clock, days: number): Span[] | undefined {
  const d = dateIn(at, days);
  return d ? week.dates.filter((r) => (r.from <= r.to ? d >= r.from && d <= r.to : d >= r.from || d <= r.to)).at(-1)?.spans : undefined;
}
const hoursOn = (week: Week, at: Clock, days: number) => ownHours(week, at, days) ?? week.days[(at.day + days + 7) % 7];

/** Days when plenty of places keep other hours than usual, nearly everywhere. */
const HOLIDAYS = new Set(["12-24", "12-25", "12-26", "12-31", "01-01"]);
/** A warning to add on those days, unless every place has its own hours for the date. */
export const holidayNote = (weeks: Week[], at: Clock, days = 0) =>
  HOLIDAYS.has(dateIn(at, days)) && weeks.some((w) => !always(w) && !ownHours(w, at, days)) ? " Holiday hours can differ, so check first." : "";

/** When it closes, if it's open at `at`; otherwise null. */
export function openUntil(week: Week, at: Clock): number | null {
  const now = hoursOn(week, at, 0).find(([a, b]) => at.minute >= a && at.minute < b);
  if (now) return now[1];
  // Still open from last night.
  const late = hoursOn(week, at, -1).find(([, b]) => b > MINUTES && at.minute < b - MINUTES);
  return late ? late[1] - MINUTES : null;
}

const sayDate = (d: string) => `${MONTH_NAMES[Number(d.slice(0, 2)) - 1]} ${Number(d.slice(3))}`;
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const sayTimes = (spans: Span[]) => spans.map(([a, b]) => `${sayTime(a)} to ${sayTime(b)}`).join(" and ");

/** "Usually open until 6 pm." Always "usually": nobody's hours survive every holiday. */
export function sayNow(week: Week, at: Clock): string {
  if (always(week)) return "Open all day, every day.";
  const until = openUntil(week, at);
  if (until !== null) return hoursOn(week, at, 0).some(([a, b]) => a === 0 && b >= MINUTES) ? "Usually open all day." : `Usually open until ${sayTime(until)}.`;
  for (let i = 0; i <= 30; i++) {
    const next = [...hoursOn(week, at, i)].sort((a, b) => a[0] - b[0]).find(([a]) => i > 0 || a > at.minute);
    if (!next) continue;
    const day = DAY_NAMES[(at.day + i) % 7];
    const when = i === 0 ? "" : i === 1 ? "tomorrow " : i < 7 ? `on ${day} ` : at.date ? `on ${sayDate(dateIn(at, i))} ` : `next ${day} `;
    return `${hoursOn(week, at, 0).length ? "Closed now" : "Closed today"}. It usually opens ${when}at ${sayTime(next[0])}.`;
  }
  return "";
}

/** "Usual hours: Monday to Friday 10 am to 6 pm, Saturday 10 am to 4 pm. Closed Sunday and public holidays." */
export function sayWeek(week: Week): string {
  if (always(week)) return "It's open all day, every day.";
  const groups: { days: number[]; text: string }[] = [];
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const text = sayTimes(week.days[d]);
    const last = groups.at(-1);
    if (last && last.text === text) last.days.push(d);
    else groups.push({ days: [d], text });
  }
  // "Wednesday to Monday", not "Monday" and "Wednesday to Sunday".
  if (groups.length > 2 && groups[0].text === groups.at(-1)!.text) groups.at(-1)!.days.push(...groups.shift()!.days);
  const label = (days: number[]) =>
    days.length === 1 ? DAY_NAMES[days[0]] : days.length === 2 ? `${DAY_NAMES[days[0]]} and ${DAY_NAMES[days[1]]}` : `${DAY_NAMES[days[0]]} to ${DAY_NAMES[days.at(-1)!]}`;
  const dates = ({ from, to }: Dates) => (from === to ? sayDate(from) : `${sayDate(from)} to ${from.slice(0, 2) === to.slice(0, 2) ? Number(to.slice(3)) : sayDate(to)}`);
  const open = groups.length === 1 ? [`every day ${groups[0].text}`] : groups.filter((g) => g.text).map((g) => `${label(g.days)} ${g.text}`);
  const shut = [...groups.filter((g) => !g.text).flatMap((g) => (g.days.length === 2 ? g.days.map((d) => DAY_NAMES[d]) : label(g.days))), ...week.dates.filter((d) => !d.spans.length).map(dates), ...(week.holidays ? ["public holidays"] : [])];
  const special = week.dates.filter((d) => d.spans.length).map((d) => ` On ${dates(d)}, ${sayTimes(d.spans)}.`);
  return `Usual hours: ${open.join(", ")}.${special.join("")}${shut.length ? ` Closed ${list(shut)}.` : ""}`;
}

export interface Asked {
  /** How many days from now. */
  days: number;
  /** "tomorrow", "on Sunday", "on December 25". */
  label: string;
  /** Only spans that run past this minute count: "what's open tonight?" */
  after?: number;
  /** Asked about the evening, so closing time is all that matters. */
  evening?: boolean;
}
const MONTH_WORD = MONTH_NAMES.map((m) => `${m.slice(0, 3)}(?:${m.slice(3)})?`.toLowerCase()).join("|");

/** The day a question is about, from plain lowercase words. Null when it's about right now. */
export function dayAsked(t: string, at: Clock): Asked | null {
  const day = whichDay(t, at);
  if (!/\b(tonight|evenings?|late|at night)\b/.test(t)) return day;
  const evening = { after: 19 * 60, evening: true };
  if (!day?.days) return { days: 0, label: "this evening", ...evening };
  return { days: day.days, label: /\d/.test(day.label) ? day.label.replace(/^on /, "on the evening of ") : `${day.label} evening`, ...evening };
}

function whichDay(t: string, at: Clock): Asked | null {
  if (/\btomorrow\b/.test(t)) return { days: 1, label: "tomorrow" };
  const today = { days: 0, label: "today", after: at.minute };
  if (/\btoday\b/.test(t)) return today;
  const m = t.match(new RegExp(`\\b(${MONTH_WORD}) (\\d{1,2})(?:st|nd|rd|th)?\\b`));
  const n = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTH_WORD})\\b`));
  const [month, day] = m ? [m[1], m[2]] : n ? [n[2], n[1]] : [];
  const date = month
    ? `${String(MONTHS.findIndex((x) => x.toLowerCase() === month.slice(0, 3)) + 1).padStart(2, "0")}-${day!.padStart(2, "0")}`
    : /\bchristmas eve\b/.test(t)
      ? "12-24"
      : /\b(christmas|xmas)\b/.test(t)
        ? "12-25"
        : /\bnew years? eve\b/.test(t)
          ? "12-31"
          : /\bnew years?\b/.test(t)
            ? "01-01"
            : "";
  if (date && at.date) {
    const now = Date.parse(at.date);
    const year = Number(at.date.slice(0, 4));
    const then = [year, year + 1].map((y) => Date.parse(`${y}-${date}`)).find((x) => x >= now);
    if (then) return then === now ? today : { days: Math.round((then - now) / 86_400_000), label: `on ${sayDate(date)}` };
  }
  const weekday = DAY_NAMES.findIndex((d) => new RegExp(`\\b${d}s?\\b`, "i").test(t));
  if (weekday < 0) return null;
  const days = (weekday - at.day + 7) % 7;
  return days ? { days, label: `on ${DAY_NAMES[weekday]}` } : today;
}

/** "10 am to 4:30 pm" on the day asked about, or "until 9 pm" for the evening. Empty when it's closed then. */
export function timesOn(week: Week, at: Clock, asked: Asked): string {
  const spans = hoursOn(week, at, asked.days).filter(([, b]) => b > (asked.after ?? 0));
  if (spans.some(([a, b]) => a === 0 && b >= MINUTES)) return "all day";
  return spans.length && asked.evening ? `until ${sayTime(spans.at(-1)![1])}` : sayTimes(spans);
}
