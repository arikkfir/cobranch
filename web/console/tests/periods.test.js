// Tests of the periods that an organization's month tells of (lib/periods.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const { periodAt, periodChoices } = await import("../public/assets/lib/periods.js");

test("each period, with the days it covers and those it is held against", async (t) => {
  const cases = [
    { name: "this month", key: null, now: [2026, 11, 29], want: { key: "", name: "December so far", nameBefore: "November at this day", within: "this month", over: false, month: "2026-12",
      days: { from: "2026-12-01", to: "2026-12-29" }, daysBefore: { from: "2026-11-01", to: "2026-11-29" } } },
    { name: "this month, for a key that names no period", key: "decade", now: [2026, 11, 1], want: { key: "", month: "2026-12", days: { from: "2026-12-01", to: "2026-12-01" }, daysBefore: { from: "2026-11-01", to: "2026-11-01" } } },
    { name: "this month, on a day that last month doesn't have", key: "", now: [2026, 2, 31], want: { days: { from: "2026-03-01", to: "2026-03-31" }, daysBefore: { from: "2026-02-01", to: "2026-02-28" } } },
    { name: "last month, whole, against the whole one before", key: "last-month", now: [2026, 11, 29], want: { key: "last-month", name: "November", nameBefore: "October", within: "last month", over: true, month: "2026-11",
      days: { from: "2026-11-01", to: "2026-11-30" }, daysBefore: { from: "2026-10-01", to: "2026-10-31" } } },
    { name: "last month, over the turn of the year", key: "last-month", now: [2027, 0, 5], want: { name: "December", month: "2026-12", days: { from: "2026-12-01", to: "2026-12-31" }, daysBefore: { from: "2026-11-01", to: "2026-11-30" } } },
    { name: "the last 30 days, today among them", key: "last-30-days", now: [2026, 11, 29], want: { key: "last-30-days", name: "The last 30 days", nameBefore: "the 30 days before", within: "in 30 days", over: false, month: undefined,
      days: { from: "2026-11-30", to: "2026-12-29" }, daysBefore: { from: "2026-10-31", to: "2026-11-29" } } },
  ];
  for (const { name, key, now, want } of cases) {
    await t.test(name, () => {
      const period = periodAt(key, new Date(...now));
      assert.deepEqual(Object.fromEntries(Object.keys(want).map((field) => [field, period[field]])), want);
    });
  }
});

test("a page offers each of them", () => assert.deepEqual(periodChoices.map(({ value }) => periodAt(value).key), ["", "last-month", "last-30-days"]));
