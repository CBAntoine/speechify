import { test } from "node:test";
import assert from "node:assert/strict";
import { clockIn, openUntil, parseHours, sayNow, sayTime, sayWeek, timeAsked, timesOn } from "../../src/lib/hours.ts";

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
  assert.ok(parseHours("Fr-Mo 09:00-17:00").days[0].length, "a range can wrap round the weekend");
  assert.ok(parseHours("08:00-20:00").days[4].length, "no days means every day");
});

test("says nothing about hours it can't read", () => {
  for (const t of ["", undefined, "sunrise-sunset", "Mar-Oct 10:00-18:00", "by appointment", "10-6", "Mo 25:00-26:00", "Mo off", "Mo-Fr 10:00-18:00; Feb 30 off", "Dec 25 off", "Dec 24 Mo 10:00-12:00"]) assert.equal(parseHours(t), null, String(t));
});

test("tells the time where the place is, not where the visitor is", () => {
  const noonUtc = new Date("2026-12-22T17:05:00Z");
  assert.deepEqual(clockIn("America/New_York", noonUtc), { ...at(2, 12, 5), date: "2026-12-22" });
  assert.deepEqual(clockIn("Asia/Tokyo", noonUtc), { ...at(3, 2, 5), date: "2026-12-23" });
  assert.equal(sayTime(0), "midnight");
  assert.equal(sayTime(12 * 60), "noon");
  assert.equal(sayTime(23 * 60 + 5), "11:05 pm");
});

test("knows the days of the year a place is shut", () => {
  const pool = parseHours("Tu-Su 10:00-16:30; Dec 24-25 off; Jan 01 off");
  const on = (date, h) => ({ ...at(new Date(`${date}T00:00:00Z`).getUTCDay(), h), date });
  assert.equal(sayNow(pool, on("2026-12-23", 11)), "Usually open until 4:30 pm.");
  assert.equal(openUntil(pool, on("2026-12-25", 11)), null, "a Friday, but Christmas Day");
  assert.equal(sayNow(pool, on("2026-12-24", 11)), "Closed today. It usually opens on Saturday at 10 am.");
  assert.equal(sayNow(pool, on("2026-12-23", 18)), "Closed now. It usually opens on Saturday at 10 am.");
  assert.equal(sayWeek(pool), "Usual hours: Tuesday to Sunday 10 am to 4:30 pm. Closed Monday, December 24 to 25 and January 1.");
  assert.equal(openUntil(pool, at(5, 11)), 16 * 60 + 30, "with no date to go by, the weekday's hours");
});

test("reads short days, seasons that cross the new year, and public holidays", () => {
  const on = (date, h) => ({ ...at(new Date(`${date}T00:00:00Z`).getUTCDay(), h), date });
  const shop = parseHours("Mo-Sa 09:00-18:00; Dec 24,Dec 31 09:00-13:00; PH off");
  assert.equal(sayNow(shop, on("2026-12-24", 10)), "Usually open until 1 pm.");
  assert.equal(sayWeek(shop), "Usual hours: Monday to Saturday 9 am to 6 pm. On December 24, 9 am to 1 pm. On December 31, 9 am to 1 pm. Closed Sunday and public holidays.");
  const farm = parseHours("Mo-Su 10:00-16:00; Dec 20-Jan 9 off");
  assert.equal(sayNow(farm, on("2026-12-31", 12)), "Closed today. It usually opens on January 10 at 10 am.");
  assert.equal(sayWeek(farm), "Usual hours: every day 10 am to 4 pm. Closed December 20 to January 9.");
  const beach = parseHours("24/7; Dec 25 off");
  assert.equal(sayNow(beach, on("2026-12-24", 23)), "Usually open all day.");
  assert.equal(sayNow(beach, on("2026-12-25", 12)), "Closed today. It usually opens tomorrow at midnight.");
  const club = parseHours("Fr-Sa 22:00-04:00; Dec 25 off");
  assert.equal(openUntil(club, on("2026-12-25", 2)), null, "Thursday night was never open");
  assert.equal(openUntil(club, on("2026-12-26", 2)), null, "nothing left over from a night it was shut");
  assert.equal(openUntil(club, on("2026-12-27", 2)), 4 * 60);
});

test("understands the time of day somebody asks about", () => {
  const three = { ...at(2, 15), date: "2026-12-22" }; // a Tuesday, 3 pm
  const label = (t, now = three) => timeAsked(t, now)?.label;
  assert.equal(label("what open at 10pm"), "at 10 pm");
  assert.equal(label("what open at 10 30 p m"), "at 10:30 pm");
  assert.equal(label("what open at 22 00"), "at 10 pm");
  assert.equal(label("is it open at 8"), "at 8 pm", "the next 8 o'clock");
  assert.equal(label("is it open at 8", at(2, 7)), "at 8 am");
  assert.equal(label("is it open at eight tomorrow"), "tomorrow at 8 am");
  assert.equal(label("is it open at 2 on sunday"), "on Sunday at 2 pm");
  assert.equal(label("open at 9 am"), "tomorrow at 9 am", "nine this morning has gone");
  assert.equal(label("open at half past nine tonight"), "at 9:30 pm");
  assert.equal(label("open at quarter to ten tonight"), "at 9:45 pm");
  assert.equal(label("open at noon"), "tomorrow at noon");
  assert.equal(label("open at 12 tonight"), "at midnight");
  assert.equal(label("what opens before 9"), "tomorrow before 9 am");
  assert.equal(label("what open until 8"), "until 8 pm");
  assert.equal(label("anything open after midnight"), "past midnight");
  assert.equal(label("what open late tonight"), "past 9 pm");
  assert.equal(label("what open on december 25 at 10 am"), "on December 25 at 10 am");
  for (const t of ["what open now", "open for 2 hours", "how late is it open", "a late lunch", "open on 5 january", "open after 5 january", "open 7 days a week", "stop 5", "open on friday"]) assert.equal(label(t), undefined, t);
});

test("knows what's open at that time, over midnight too", () => {
  const three = { ...at(5, 15), date: "2027-01-08" }; // a Friday, 3 pm
  const open = (hours, t, now = three) => timesOn(parseHours(hours), now, timeAsked(t, now));
  const bar = "Fr-Sa 17:00-02:00; Su-Th 17:00-23:00";
  assert.equal(open(bar, "open at 10 pm"), "until 2 am");
  assert.equal(open(bar, "open at 1 am"), "until 2 am", "still Friday night");
  assert.equal(open(bar, "open at 1 am on sunday"), "", "Sunday night ends at 11");
  assert.equal(open(bar, "open after midnight"), "until 2 am");
  assert.equal(open(bar, "open after midnight on monday"), "");
  assert.equal(open(bar, "open until midnight"), "until 2 am");
  assert.equal(open(bar, "open at 11 am"), "");
  assert.equal(open(bar, "open at midnight"), "until 2 am");
  assert.equal(open("Mo-Su 10:00-22:00", "open until 10 pm"), "until 10 pm");
  assert.equal(open("Mo-Su 10:00-22:00", "open after 10 pm"), "");
  assert.equal(open("Mo-Su 07:30-14:00", "opens before 9"), "from 7:30 am");
  assert.equal(open("Mo-Su 07:30-14:00; Jan 9 off", "opens before 9"), "", "shut tomorrow");
  assert.equal(open("24/7", "open at 3 am"), "all day");
  assert.equal(open("24/7", "open all night"), "all day");
});
