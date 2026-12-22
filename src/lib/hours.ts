/**
 * Opening hours, written the way OpenStreetMap does: "Mo-Fr 10:00-18:00; Sa 10:00-16:00; Dec 24-25 off; PH off".
 * Something at a festival has only dates: "Jan 15 12:00-18:00; Jan 16-17 10:00-18:00", or "Jan 16 13:00+" when
 * nobody has said when it ends. "2027 Jan 16" is over for good once it's over. Covers the common patterns. Anything it can't read comes back as null, and the
 * guide then says nothing about opening times instead of guessing.
 *
 * Pure on purpose (no aliases, no browser APIs) so Node's test runner can load it.
 */
const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MINUTES = 1440;

/** Minutes from midnight. A span that runs past midnight ends above 1440. The last part marks one with a start but no known end. */
type Span = [from: number, to: number, noEnd?: true];
/** How long something with no known end counts as being on. */
const NO_END = 60;
/** Dates with hours of their own, first to last, as "12-24". No spans means closed. */
interface Dates {
  from: string;
  to: string;
  /** Only that year: the year it starts in. */
  year?: number;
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
const SPAN = `${TIME}\\s*-\\s*${TIME}`;
const times = (span: string) => `(off|closed|${span}(?:\\s*,\\s*${span})*)`;
const RULE = new RegExp(`^(${DAY}(?:-${DAY})?(?:\\s*,\\s*${DAY}(?:-${DAY})?)*)?\\s*:?\\s*${times(SPAN)}$`, "i");
const DATE = `(?:20\\d\\d\\s+)?(?:${MONTHS.join("|")})\\s+\\d{1,2}`;
const DATE_RANGE = `${DATE}(?:\\s*-\\s*(?:${DATE}|\\d{1,2}))?`;
const DATE_RULE = new RegExp(`^(${DATE_RANGE}(?:\\s*,\\s*${DATE_RANGE})*)\\s*:?\\s*${times(`(?:${SPAN}|${TIME}\\+)`)}$`, "i");

function readSpans(text: string): Span[] | null {
  if (/^(off|closed)$/i.test(text)) return [];
  const spans = text.split(",").map((s): Span => {
    const [from, to] = s.split("-").map((x) => {
      const [h, min] = x.split(":").map((n) => parseInt(n, 10));
      return h * 60 + min;
    });
    return to === undefined ? [from, from + NO_END, true] : [from, to <= from ? to + MINUTES : to];
  });
  return spans.some(([a, b]) => a >= MINUTES || b > 2 * MINUTES) ? null : spans;
}

/** "Dec 24-25" as from "12-24" to "12-25". "2026 Dec 30-Jan 2" has a year too. */
function readDates(text: string): Omit<Dates, "spans"> | null {
  const [a, b = a] = text.split("-").map((t) => t.trim().replace(/^20\d\d\s+/, ""));
  const year = Number(text.trim().match(/^20\d\d/)?.[0]) || undefined;
  const month = (t: string) => MONTHS.findIndex((m) => m.toLowerCase() === t.slice(0, 3).toLowerCase());
  const read = (t: string, fallback: number) => {
    const m = /^\d/.test(t) ? fallback : month(t);
    const d = Number(t.match(/\d+$/)?.[0]);
    return d >= 1 && d <= new Date(Date.UTC(2024, m + 1, 0)).getUTCDate() ? `${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;
  };
  const [from, to] = [read(a, 0), read(b, month(a))];
  return from && to ? { from, to, ...(year && { year }) } : null;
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
        week.dates.push({ ...r, spans });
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
  return week.days.some((d) => d.length) || week.dates.some((d) => d.spans.length) ? week : null;
}
/** On for its own dates only: a class at a festival, not a shop. */
export const isEvent = (week: Week) => !week.days.some((d) => d.length);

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
const fullDateIn = (at: Clock, days: number) => (at.date ? new Date(Date.parse(at.date) + days * 86_400_000).toISOString().slice(0, 10) : "");
const dateIn = (at: Clock, days: number) => fullDateIn(at, days).slice(5);
/** The day of the week `days` from now, or before now. */
const weekdayIn = (at: Clock, days: number) => (((at.day + days) % 7) + 7) % 7;

/** Hours that apply only that date, `days` from now. */
function ownHours(week: Week, at: Clock, days: number): Span[] | undefined {
  const d = dateIn(at, days);
  const year = Number(fullDateIn(at, days).slice(0, 4));
  const covers = (r: Dates) => {
    const early = r.from > r.to && d <= r.to; // the January end of "Dec 30-Jan 2"
    return (r.from <= r.to ? d >= r.from && d <= r.to : d >= r.from || early) && (!r.year || r.year === year - Number(early));
  };
  return d ? week.dates.filter(covers).at(-1)?.spans : undefined;
}
const hoursOn = (week: Week, at: Clock, days: number) => ownHours(week, at, days) ?? week.days[weekdayIn(at, days)];

/** Days when plenty of places keep other hours than usual, nearly everywhere. */
const HOLIDAYS = new Set(["12-24", "12-25", "12-26", "12-31", "01-01"]);
/** A warning to add on those days, unless every place has its own hours for the date. */
export const holidayNote = (weeks: Week[], at: Clock, days = 0) =>
  HOLIDAYS.has(dateIn(at, days)) && weeks.some((w) => !isEvent(w) && !always(w) && !ownHours(w, at, days)) ? " Holiday hours can differ, so check first." : "";

/** The hours it's in at `at`, or null. What's left of last night starts before midnight, so below zero. */
function current(week: Week, at: Clock): Span | null {
  const now = hoursOn(week, at, 0).find(([a, b]) => at.minute >= a && at.minute < b);
  if (now) return now;
  const late = hoursOn(week, at, -1).find(([, b]) => b > MINUTES && at.minute < b - MINUTES);
  return late ? [late[0] - MINUTES, late[1] - MINUTES, late[2]] : null;
}
/** When it closes, if it's open at `at`; otherwise null. */
export const openUntil = (week: Week, at: Clock): number | null => current(week, at)?.[1] ?? null;
/** "until 6 pm", "all day", or "since 1 pm" for something with no known end. Empty when it isn't open. */
export function openFor(week: Week, at: Clock): string {
  const now = current(week, at);
  if (!now) return "";
  return now[0] <= 0 && now[1] >= MINUTES ? "all day" : now[2] ? `since ${sayTime(now[0])}` : `until ${sayTime(now[1])}`;
}

/** How far off an event can be and still be announced, in days. */
const AHEAD = 300;
export interface Start {
  /** How many days from now. */
  days: number;
  minute: number;
}
/** The next time it opens or begins. An event can be months off; a shop that's shut for a month isn't worth waiting for. */
export function nextStart(week: Week, at: Clock): Start | null {
  for (let days = 0; days <= (isEvent(week) ? AHEAD : 30); days++) {
    const next = hoursOn(week, at, days).map(([a]) => a).filter((a) => days > 0 || a > at.minute);
    if (next.length) return { days, minute: Math.min(...next) };
  }
  return null;
}

/** When it ends on a day, or null if it isn't on. "The last band finishes at 10." */
export const endOn = (week: Week, at: Clock, days: number) => hoursOn(week, at, days).at(-1)?.[1] ?? null;

/** Something to wander into that day, like a market. A concert or a class isn't, and nor is anything that's over or hours away. */
export const dropIn = (week: Week, at: Clock, days: number) =>
  hoursOn(week, at, days).some(([a, b]) => b - a >= 180 && (days > 0 || (b > at.minute && a <= at.minute + 120)));

/** The minute it first opens or begins on a day, or null if it doesn't. */
export function startOn(week: Week, at: Clock, days: number): number | null {
  const starts = hoursOn(week, at, days).map(([a]) => a);
  return starts.length ? Math.min(...starts) : null;
}

const sayDate = (d: string) => `${MONTH_NAMES[Number(d.slice(0, 2)) - 1]} ${Number(d.slice(3))}`;
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const sayTimes = (spans: Span[]) => spans.map(([a, b, noEnd]) => (noEnd ? sayTime(a) : `${sayTime(a)} to ${sayTime(b)}`)).join(" and ");
/** "Friday, January 15". */
export const sayDay = (at: Clock, days: number) => `${DAY_NAMES[weekdayIn(at, days)]}${at.date ? `, ${sayDate(dateIn(at, days))}` : ""}`;
/** "at 1 pm", "tomorrow at noon", "on Friday, January 15 at noon". */
export const sayStart = (at: Clock, { days, minute }: Start) => `${days === 0 ? "" : days === 1 ? "tomorrow " : `on ${days < 7 ? DAY_NAMES[weekdayIn(at, days)] : sayDay(at, days)} `}at ${sayTime(minute)}`;

/** "On now, until 6 pm." or "It starts on Friday at noon." */
function sayEvent(week: Week, at: Clock): string {
  const now = current(week, at);
  if (now) return now[2] ? `It started at ${sayTime(now[0])}.` : `On now, ${openFor(week, at)}.`;
  const next = nextStart(week, at);
  const been = Array.from({ length: 30 }, (_, i) => hoursOn(week, at, -i).some(([a]) => i > 0 || a <= at.minute)).some(Boolean);
  if (!next) return been ? "It's over now." : "";
  return `It ${been ? "starts again" : "starts"} ${sayStart(at, next)}.`;
}

/** What's still to come, `from` so many days on: "Saturday and Sunday, January 16 and 17, 10 am to 3 pm." Empty once it's over. */
export function sayDates(week: Week, at: Clock, from = 0): string {
  const runs: { days: number[]; times: string }[] = [];
  for (let d = from; d <= AHEAD; d++) {
    const times = sayTimes(hoursOn(week, at, d).filter(([, b]) => d > 0 || b > at.minute));
    const last = runs.at(-1);
    if (!times) continue;
    if (last?.times === times && last.days.at(-1) === d - 1) last.days.push(d);
    else runs.push({ days: [d], times });
  }
  const sayDays = (days: number[]) => {
    const [a, z] = [days[0], days.at(-1)!];
    const both = (x: string, y: string) => (a === z ? x : `${x} ${days.length === 2 ? "and" : "to"} ${y}`);
    const near = (d: number) => (d === 0 ? "today" : d === 1 ? "tomorrow" : DAY_NAMES[weekdayIn(at, d)]);
    if (z < 7) return both(near(a), near(z));
    const [first, last] = [sayDate(dateIn(at, a)), sayDate(dateIn(at, z))];
    return `${both(DAY_NAMES[weekdayIn(at, a)], DAY_NAMES[weekdayIn(at, z)])}, ${both(first, first.split(" ")[0] === last.split(" ")[0] ? last.split(" ")[1] : last)}`;
  };
  return runs.map((r) => `${sayDays(r.days)}, ${r.times}.`).map((x, i) => (i ? x[0].toUpperCase() + x.slice(1) : x)).join(" ");
}

/** "Usually open until 6 pm." Always "usually": nobody's hours survive every holiday. */
export function sayNow(week: Week, at: Clock): string {
  if (isEvent(week)) return sayEvent(week, at);
  if (always(week)) return "Open all day, every day.";
  const now = openFor(week, at);
  if (now) return `Usually open ${now}.`;
  const next = nextStart(week, at);
  if (!next) return "";
  const when = next.days < 7 ? sayStart(at, next) : `${at.date ? `on ${sayDate(dateIn(at, next.days))}` : `next ${DAY_NAMES[weekdayIn(at, next.days)]}`} at ${sayTime(next.minute)}`;
  return `${hoursOn(week, at, 0).length ? "Closed now" : "Closed today"}. It usually opens ${when}.`;
}

/** "Usual hours: Monday to Friday 10 am to 6 pm, Saturday 10 am to 4 pm. Closed Sunday and public holidays." An event just has its dates. */
export function sayWeek(week: Week): string {
  const dates = ({ from, to }: Dates) => (from === to ? sayDate(from) : `${sayDate(from)} to ${from.slice(0, 2) === to.slice(0, 2) ? Number(to.slice(3)) : sayDate(to)}`);
  const special = week.dates.filter((d) => d.spans.length).map((d) => `${dates(d)}, ${sayTimes(d.spans)}.`);
  if (isEvent(week)) return special.join(" ");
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
  const open = groups.length === 1 ? [`every day ${groups[0].text}`] : groups.filter((g) => g.text).map((g) => `${label(g.days)} ${g.text}`);
  const shut = [...groups.filter((g) => !g.text).flatMap((g) => (g.days.length === 2 ? g.days.map((d) => DAY_NAMES[d]) : label(g.days))), ...week.dates.filter((d) => !d.spans.length).map(dates), ...(week.holidays ? ["public holidays"] : [])];
  return `Usual hours: ${open.join(", ")}.${special.map((x) => ` On ${x}`).join("")}${shut.length ? ` Closed ${list(shut)}.` : ""}`;
}

export interface Asked {
  /** How many days from now. */
  days: number;
  /** "tomorrow", "on Sunday", "on December 25". */
  label: string;
  /** Only spans that run past this minute count: "what's open tonight?" */
  after?: number;
  /** Only spans that start before this minute count: "what opens before 9?" */
  before?: number;
  /** Open at this very minute: "what's open at 10 pm?" */
  minute?: number;
  /** Asked about the evening, so closing time is all that matters. */
  evening?: boolean;
}
const MONTH_WORD = MONTH_NAMES.map((m) => `${m.slice(0, 3)}(?:${m.slice(3)})?`.toLowerCase()).join("|");

/** The day a question is about, and the part of it, from plain lowercase words. Null when it's about right now. */
export function dayAsked(t: string, at: Clock): Asked | null {
  const day = whichDay(t, at);
  const [part, times] =
    /\b(tonight|evenings?|late|(at|tomorrow|\w+day) nights?)\b/.test(t) && !/\b(how|too) late\b/.test(t)
      ? ["evening", { after: 19 * 60, evening: true }]
      : /\bmornings?\b/.test(t)
        ? ["morning", { before: 12 * 60 }]
        : /\bafternoons?\b/.test(t)
          ? ["afternoon", { after: 12 * 60, before: 18 * 60 }]
          : ["", {}];
  if (!part) return day;
  return { days: day?.days ?? 0, label: !day?.days ? `this ${part}` : /\d/.test(day.label) ? day.label.replace(/^on /, `on the ${part} of `) : `${day.label} ${part}`, ...times };
}

const HOURS = "one two three four five six seven eight nine ten eleven twelve".split(" ");
const HOUR = `(\\d{1,2}|${HOURS.join("|")})`;
const NOT_A_TIME = `(?! ?(?:hours?|hrs?|minutes?|mins?|people|places|stops?|days?|miles?|km|blocks|of|${MONTH_WORD})\\b)`;
const TIME_SAID = new RegExp(`\\b(?:(at|from|by|after|past|until|till?|before) )?(?:(noon|midday|midnight)|${HOUR}(?: ([0-5]\\d))?(?: ?oclock| o clock)?(?: ?(am|pm|a m|p m))?)\\b${NOT_A_TIME}`, "g");
const hourOf = (h: string) => HOURS.indexOf(h) + 1 || Number(h);

/** The time of day a question is about: "at 10 pm", "after midnight", "before 9", "open late". Null when it doesn't name one. */
export function timeAsked(text: string, at: Clock): Asked | null {
  const t = text
    .replace(new RegExp(`(?:\\b(at|by|after|until|till|before) )?\\b(half|quarter) (past|to) ${HOUR}\\b`, "g"), (_, how = "at", part, side, h) => `${how} ${side === "to" ? hourOf(h) - 1 || 12 : hourOf(h)} ${part === "half" ? 30 : side === "to" ? 45 : 15}`)
    .replace(/\b(\d{1,2})([0-5]\d) ?(am|pm|a m|p m)\b/g, "$1 $2 $3");
  const day = whichDay(t, at);
  const on = day?.days ? `${day.label} ` : "";
  /** That day, or tomorrow if the time they mean has gone by. */
  const next = (minute: number) => (day ? { days: day.days, on } : minute > at.minute ? { days: 0, on } : { days: 1, on: "tomorrow " });
  const past = (minute: number, label: string): Asked => ({ days: day?.days ?? 0, label: on + label, after: day?.days ? minute : Math.max(minute, at.minute), evening: true });

  if (/\b(24 hours|24 7|all night|round the clock|around the clock)\b/.test(t)) return past(MINUTES + 180, "all night");
  for (const [, how = "", word, h, m = "0", half] of t.matchAll(TIME_SAID)) {
    if (!word && ((!how && !half) || hourOf(h) > 24)) continue;
    const morning = ((hourOf(h) || 0) % 12) * 60 + Number(m);
    const afternoon = morning + 720;
    const daytime = morning >= 480 ? morning : afternoon;
    const minute = word
      ? word === "midnight" ? MINUTES : 720
      : half
        ? half[0] === "a" ? morning : afternoon
        : hourOf(h) > 12
          ? hourOf(h) * 60 + Number(m)
          : /\bmorning\b/.test(t) || (morning >= 360 && (how === "before" || /\bopens (at|by|before)\b/.test(t)))
            ? morning
            : /\b(afternoon|evening|tonight|night)\b/.test(t)
              ? morning < 60 ? morning + MINUTES : afternoon
              : day?.days
                ? daytime
                : ([morning, afternoon].find((x) => x >= 420 && x > at.minute) ?? daytime);
    // The small hours belong to the night before.
    const small = minute < 300 && (!!day || minute <= at.minute) ? minute + MINUTES : minute;
    const time = sayTime(minute);
    if (how === "after" || how === "past") return past(small, `past ${time}`);
    if (/^til?l?$|^until$/.test(how)) return { ...past(small - 1, `until ${time}`), before: small };
    if (how === "before") return { days: next(minute).days, label: `${next(minute).on}before ${time}`, before: minute };
    const night = small >= MINUTES;
    const when = night ? { days: (day?.days ?? 0) + 1, on } : next(minute);
    return { days: when.days, label: `${when.on}${how === "by" ? "by" : "at"} ${time}`, minute: small % MINUTES };
  }
  if (/\blate\b(?! (?:lunch|breakfast|brunch|morning|afternoon|start|checkout|check out)\b)/.test(t) && !/\b(how|too) late\b/.test(t)) return past(21 * 60, "past 9 pm");
  if (/\bopens? early\b|\bearly (?:opening|morning|in the morning)\b/.test(t)) return { days: next(540).days, label: `${next(540).on}before 9 am`, before: 540 };
  return null;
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

/** "10 am to 4:30 pm" on the day asked about, or "until 9 pm" for the evening. An event always gets its full times. Empty when it's closed then. */
export function timesOn(week: Week, at: Clock, asked: Asked): string {
  const day = hoursOn(week, at, asked.days);
  if (day.some(([a, b]) => a === 0 && b >= MINUTES)) return "all day";
  if (asked.minute !== undefined) {
    return openFor(week, { day: weekdayIn(at, asked.days), minute: asked.minute, date: fullDateIn(at, asked.days) || undefined });
  }
  const spans = day.filter(([a, b]) => b > (asked.after ?? 0) && a < (asked.before ?? Infinity));
  if (!spans.length) return "";
  if (isEvent(week)) return sayTimes(spans);
  if (asked.evening) return `until ${sayTime(spans.at(-1)![1])}`;
  return asked.before && !asked.after ? `from ${sayTime(spans[0][0])}` : sayTimes(spans);
}
