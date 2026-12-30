// Tests of the words of lib/format.js, but for its other times (ago.test.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// lib/dom.js, which format.js imports, looks up the page's root as it loads.
globalThis.document = { getElementById: () => null };
const { ago, andList, andParts, atWhen, dayName, monthDay, nextTime, onDay, sinceDay, sinceWhen } = await import("../public/assets/lib/format.js");

test("andList joins names as a sentence lists them", () => {
  const cases = [
    { name: "none", names: [], want: "" },
    { name: "one", names: ["A"], want: "A" },
    { name: "two", names: ["A", "B"], want: "A and B" },
    { name: "three", names: ["A", "B", "C"], want: "A, B and C" },
  ];
  for (const c of cases) assert.equal(andList(c.names), c.want, c.name);
});

test("andParts joins words and links as andList joins names, each a part of its own", () => {
  const link = { href: "/acme" };
  const cases = [
    { name: "none", names: [], want: [] },
    { name: "one", names: [link], want: [link] },
    { name: "two", names: ["A", link], want: ["A", " and ", link] },
    { name: "three", names: ["A", "B", link], want: ["A", ", ", "B", " and ", link] },
  ];
  for (const c of cases) assert.deepEqual(andParts(c.names), c.want, c.name);
});

test("dayName names a day over what happened on it", async (t) => {
  const now = new Date(2026, 0, 2, 15, 0);
  const cases = [
    { name: "today", at: new Date(2026, 0, 2, 0, 5), want: "Today" },
    { name: "yesterday", at: new Date(2026, 0, 1, 23, 55), want: "Yesterday" },
    { name: "earlier, in another year", at: new Date(2025, 11, 31, 14, 20), want: "Dec 31, 2025" },
    { name: "earlier this year", at: new Date(2026, 0, 1, 14, 20), now: new Date(2026, 5, 1), want: "Jan 1" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(dayName(c.at.toISOString(), c.now || now), c.want));
});

test("sinceWhen says since when, as a sentence does", async (t) => {
  const now = new Date(2026, 0, 2, 15, 0), at = (...parts) => new Date(...parts).toISOString();
  const time = (hours, minutes) => new Date(2026, 0, 2, hours, minutes).toLocaleTimeString(undefined, { timeStyle: "short" });
  const cases = [
    { name: "today", at: at(2026, 0, 2, 0, 5), want: time(0, 5) },
    { name: "yesterday", at: at(2026, 0, 1, 23, 55), want: "yesterday at " + time(23, 55) },
    { name: "earlier, in another year", at: at(2025, 11, 31, 14, 20), want: "Dec 31, 2025" },
    { name: "earlier this year", at: at(2026, 0, 1, 14, 20), now: new Date(2026, 5, 1), want: "Jan 1" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(sinceWhen(c.at, c.now || now), c.want));
});

test("monthDay names a day, and its year only where it isn't this one, also at the end of ago", () => {
  const now = new Date(2026, 5, 1), long = new Date(new Date().getFullYear() - 1, 2, 9);
  assert.deepEqual([monthDay(new Date(2026, 0, 1), now), monthDay(new Date(2025, 11, 31), now)], ["Jan 1", "Dec 31, 2025"]);
  assert.deepEqual([ago(long, monthDay), ago(Date.now() - 3 * 60000, monthDay)], [monthDay(long), "3 min ago"]);
});

test("atWhen says when something happened, as a sentence does", async (t) => {
  const now = new Date(2026, 0, 2, 15, 0), time = (hours, minutes) => new Date(2026, 0, 2, hours, minutes).toLocaleTimeString(undefined, { timeStyle: "short" });
  const cases = [
    { name: "today", at: new Date(2026, 0, 2, 0, 5), want: "at " + time(0, 5) },
    { name: "yesterday", at: new Date(2026, 0, 1, 23, 55), want: "yesterday at " + time(23, 55) },
    { name: "earlier", at: new Date(2025, 11, 31, 14, 20), want: "on Dec 31, 2025" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(atWhen(c.at.toISOString(), now), c.want));
});

test("sinceDay, onDay and nextTime say a day within a sentence", async (t) => {
  const now = new Date(2026, 0, 2, 15, 0), at = (...parts) => new Date(...parts).toISOString();
  const time = (hours, minutes) => new Date(2026, 0, 2, hours, minutes).toLocaleTimeString(undefined, { timeStyle: "short" });
  const cases = [
    { name: "today", at: at(2026, 0, 2, 0, 5), since: time(0, 5), on: "at " + time(0, 5), next: "now" },
    { name: "yesterday", at: at(2026, 0, 1, 23, 55), since: "yesterday", on: "yesterday", next: "now" },
    { name: "earlier, in another year", at: at(2025, 11, 31, 14, 20), since: "Dec 31, 2025", on: "on Dec 31, 2025", next: "now" },
    { name: "later today", at: at(2026, 0, 2, 17, 10), next: "at " + time(17, 10) },
    { name: "tomorrow", at: at(2026, 0, 3, 3, 10), next: "at " + time(3, 10) + " tomorrow" },
    { name: "later", at: at(2026, 0, 4, 3, 10), next: "on Jan 4" },
  ];
  for (const c of cases) await t.test(c.name, () => {
    if (c.since) assert.equal(sinceDay(c.at, now), c.since);
    if (c.on) assert.equal(onDay(c.at, now), c.on);
    assert.equal(nextTime(c.at, now), c.next);
  });
});
