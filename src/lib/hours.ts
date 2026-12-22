/**
 * Opening hours, written the way OpenStreetMap does: "Mo-Fr 10:00-18:00; Sa 10:00-16:00; Su off".
 * Covers the common patterns. Anything it can't read comes back as null, and the guide then
 * says nothing about opening times instead of guessing.
 *
 * Pure on purpose (no aliases, no browser APIs) so Node's test runner can load it.
 */
const DAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MINUTES = 1440;

/** Minutes from midnight. A span that runs past midnight ends above 1440. */
type Span = [number, number];
/** Seven days, Sunday first. */
export type Week = Span[][];
export interface Clock {
  /** 0 = Sunday. */
  day: number;
  minute: number;
}

const DAY = "(?:Su|Mo|Tu|We|Th|Fr|Sa|PH)";
const TIME = "\\d{1,2}:\\d{2}";
const RULE = new RegExp(`^(${DAY}(?:-${DAY})?(?:\\s*,\\s*${DAY}(?:-${DAY})?)*)?\\s*:?\\s*(off|closed|${TIME}\\s*-\\s*${TIME}(?:\\s*,\\s*${TIME}\\s*-\\s*${TIME})*)$`, "i");

export function parseHours(text: string | undefined): Week | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  if (t === "24/7") return Array.from({ length: 7 }, (): Span[] => [[0, MINUTES]]);
  const week: Week = Array.from({ length: 7 }, () => []);
  for (const rule of t.split(";").map((r) => r.trim()).filter(Boolean)) {
    const m = rule.match(RULE);
    if (!m) return null;
    const days = new Set<number>();
    const parts = (m[1] ?? "Mo-Su").split(",").map((p) => p.trim().toLowerCase());
    for (const part of parts) {
      const [a, b] = part.split("-").map((d) => DAYS.findIndex((x) => x.toLowerCase() === d));
      if (a < 0) continue; // public holidays: not a day of the week
      for (let d = a; ; d = (d + 1) % 7) {
        days.add(d);
        if (d === (b ?? a)) break;
      }
    }
    const spans: Span[] = /^(off|closed)$/i.test(m[2])
      ? []
      : m[2].split(",").map((s) => {
          const [from, to] = s.split("-").map((x) => {
            const [h, min] = x.trim().split(":").map(Number);
            return h * 60 + min;
          });
          return [from, to <= from ? to + MINUTES : to];
        });
    if (spans.some(([a, b]) => a >= MINUTES || b > 2 * MINUTES)) return null;
    for (const d of days) week[d] = spans; // a later rule replaces an earlier one, as in OpenStreetMap
  }
  return week.some((d) => d.length) ? week : null;
}

/** The day and time somewhere in the world. */
export function clockIn(timezone: string, at: Date): Clock {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { day: DAYS.findIndex((d) => parts.weekday.startsWith(d)), minute: Number(parts.hour) * 60 + Number(parts.minute) };
}

export function sayTime(minute: number): string {
  const m = ((minute % MINUTES) + MINUTES) % MINUTES;
  if (m === 0) return "midnight";
  if (m === 720) return "noon";
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return `${h % 12 || 12}${rest ? `:${String(rest).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
}

const always = (week: Week) => week.every((d) => d.some(([a, b]) => a === 0 && b >= MINUTES));

/** When it closes, if it's open at `at`; otherwise null. */
export function openUntil(week: Week, at: Clock): number | null {
  const now = week[at.day].find(([a, b]) => at.minute >= a && at.minute < b);
  if (now) return now[1];
  // Still open from last night.
  const late = week[(at.day + 6) % 7].find(([, b]) => b > MINUTES && at.minute < b - MINUTES);
  return late ? late[1] - MINUTES : null;
}

/** "Usually open until 6 pm." Always "usually": nobody's hours survive every holiday. */
export function sayNow(week: Week, at: Clock): string {
  if (always(week)) return "Open all day, every day.";
  const until = openUntil(week, at);
  if (until !== null) return `Usually open until ${sayTime(until)}.`;
  for (let i = 0; i <= 7; i++) {
    const day = (at.day + i) % 7;
    const next = [...week[day]].sort((a, b) => a[0] - b[0]).find(([a]) => i > 0 || a > at.minute);
    if (next) return `Closed now. It usually opens ${i === 0 ? "" : i === 1 ? "tomorrow " : `on ${DAY_NAMES[day]} `}at ${sayTime(next[0])}.`;
  }
  return "";
}

/** "Usual hours: Monday to Friday 10 am to 6 pm, Saturday 10 am to 4 pm. Closed Sunday." */
export function sayWeek(week: Week): string {
  if (always(week)) return "It's open all day, every day.";
  const text = (d: number) => week[d].map(([a, b]) => `${sayTime(a)} to ${sayTime(b)}`).join(" and ");
  const order = [1, 2, 3, 4, 5, 6, 0];
  const groups: { days: number[]; text: string }[] = [];
  for (const d of order) {
    const last = groups.at(-1);
    if (last && last.text === text(d)) last.days.push(d);
    else groups.push({ days: [d], text: text(d) });
  }
  if (groups.length === 1) return `Usual hours: every day ${groups[0].text}.`;
  const label = (days: number[]) =>
    days.length === 1 ? DAY_NAMES[days[0]] : days.length === 2 ? `${DAY_NAMES[days[0]]} and ${DAY_NAMES[days[1]]}` : `${DAY_NAMES[days[0]]} to ${DAY_NAMES[days.at(-1)!]}`;
  const open = groups.filter((g) => g.text).map((g) => `${label(g.days)} ${g.text}`);
  const shut = groups.filter((g) => !g.text).map((g) => label(g.days));
  return `Usual hours: ${open.join(", ")}.${shut.length ? ` Closed ${shut.join(" and ")}.` : ""}`;
}
