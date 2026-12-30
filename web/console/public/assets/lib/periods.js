// The periods that an organization's month tells of (pages/org/activity/month.js), each with the days it covers and the
// days it is held against, as the browser's calendar reads them.

import { calendarDay } from "./format.js";

// span is the days from first to last, each a day of month, which counts from the year's first and may run past its ends,
// as the API takes them.
const span = (year, [firstMonth, firstDay], [lastMonth, lastDay]) => ({ from: calendarDay(new Date(year, firstMonth, firstDay)), to: calendarDay(new Date(year, lastMonth, lastDay)) });
// lastDayOf is the last day of a month.
const lastDayOf = (year, month) => new Date(year, month + 1, 0).getDate();
const monthName = (year, month) => new Date(year, month, 1).toLocaleDateString("en", { month: "long" });

// periodAt is the period at key in the address, on the day now, this month unless key names another: days are its own and
// daysBefore those before it, up to the same day of last month while this one still goes on. name is what its page calls
// it, nameBefore what it calls the days before, within what follows what happened in it, and over is whether it has ended.
// month, such as 2026-12, is the month that it is, if it is one.
export function periodAt(key, now = new Date()) {
  const year = now.getFullYear(), month = now.getMonth(), day = now.getDate();
  if (key === "last-30-days") {
    return { key, name: "The last 30 days", nameBefore: "the 30 days before", within: "in 30 days", over: false,
      days: span(year, [month, day - 29], [month, day]), daysBefore: span(year, [month, day - 59], [month, day - 30]) };
  }
  const over = key === "last-month", own = over ? month - 1 : month, before = own - 1;
  return { key: over ? key : "", name: monthName(year, own) + (over ? "" : " so far"), nameBefore: monthName(year, before) + (over ? "" : " at this day"), within: over ? "last month" : "this month", over,
    month: calendarDay(new Date(year, own, 1)).slice(0, 7), days: span(year, [own, 1], [own, over ? lastDayOf(year, own) : day]),
    daysBefore: span(year, [before, 1], [before, over ? lastDayOf(year, before) : Math.min(day, lastDayOf(year, before))]) };
}

// periodChoices are the periods as a page offers them: each one's key in the address, and its words.
export const periodChoices = [{ value: "", words: "This month" }, { value: "last-month", words: "Last month" }, { value: "last-30-days", words: "Last 30 days" }];
