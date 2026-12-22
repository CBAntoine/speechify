import { test } from "node:test";
import assert from "node:assert/strict";
import { clockIn, openUntil, parseHours, sayNow, sayTime, sayWeek } from "../../src/lib/hours.ts";

const at = (day, h, m = 0) => ({ day, minute: h * 60 + m });

test("reads everyday opening hours", () => {
  const w = parseHours("Mo-Fr 10:00-18:00; Sa 10:00-16:00; Su off");
  assert.equal(openUntil(w, at(3, 17, 59)), 18 * 60);
  assert.equal(openUntil(w, at(3, 18)), null);
  assert.equal(openUntil(w, at(0, 12)), null);
  assert.equal(sayNow(w, at(2, 11)), "Usually open until 6 pm.");
  assert.equal(sayNow(w, at(2, 8)), "Closed now. It usually opens at 10 am.");
  assert.equal(sayNow(w, at(5, 20)), "Closed now. It usually opens tomorrow at 10 am.");
  assert.equal(sayNow(w, at(6, 20)), "Closed now. It usually opens on Monday at 10 am.");
  assert.equal(sayWeek(w), "Usual hours: Monday to Friday 10 am to 6 pm, Saturday 10 am to 4 pm. Closed Sunday.");
});

test("handles nights, split days, holidays and places that never close", () => {
  const bar = parseHours("Mo-Su 17:00-02:00");
  assert.equal(openUntil(bar, at(2, 1)), 2 * 60, "still open from the night before");
  assert.equal(openUntil(bar, at(2, 3)), null);
  assert.equal(sayWeek(bar), "Usual hours: every day 5 pm to 2 am.");
  const lunch = parseHours("Tu,We,Th 11:30-14:30,17:00-22:00; PH off");
  assert.equal(openUntil(lunch, at(3, 12)), 14 * 60 + 30);
  assert.equal(sayNow(lunch, at(3, 15)), "Closed now. It usually opens at 5 pm.");
  assert.equal(sayNow(parseHours("24/7"), at(0, 0)), "Open all day, every day.");
  assert.ok(parseHours("Fr-Mo 09:00-17:00")[0].length, "a range can wrap round the weekend");
  assert.ok(parseHours("08:00-20:00")[4].length, "no days means every day");
});

test("says nothing about hours it can't read", () => {
  for (const t of ["", undefined, "sunrise-sunset", "Mar-Oct 10:00-18:00", "by appointment", "10-6", "Mo 25:00-26:00", "Mo off"]) assert.equal(parseHours(t), null, String(t));
});

test("tells the time where the place is, not where the visitor is", () => {
  const noonUtc = new Date("2026-12-22T17:05:00Z");
  assert.deepEqual(clockIn("America/New_York", noonUtc), at(2, 12, 5));
  assert.deepEqual(clockIn("Asia/Tokyo", noonUtc), at(3, 2, 5));
  assert.equal(sayTime(0), "midnight");
  assert.equal(sayTime(12 * 60), "noon");
  assert.equal(sayTime(23 * 60 + 5), "11:05 pm");
});
