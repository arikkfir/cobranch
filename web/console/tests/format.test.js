// Tests of the words of lib/format.js, but for its other times (ago.test.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// lib/dom.js, which format.js imports, looks up the page's root as it loads.
globalThis.document = { getElementById: () => null };
const { andList, atWhen, sinceWhen } = await import("../public/assets/lib/format.js");

test("andList joins names as a sentence lists them", () => {
  const cases = [
    { name: "none", names: [], want: "" },
    { name: "one", names: ["A"], want: "A" },
    { name: "two", names: ["A", "B"], want: "A and B" },
    { name: "three", names: ["A", "B", "C"], want: "A, B and C" },
  ];
  for (const c of cases) assert.equal(andList(c.names), c.want, c.name);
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

test("atWhen says when something happened, as a sentence does", async (t) => {
  const now = new Date(2026, 0, 2, 15, 0), time = (hours, minutes) => new Date(2026, 0, 2, hours, minutes).toLocaleTimeString(undefined, { timeStyle: "short" });
  const cases = [
    { name: "today", at: new Date(2026, 0, 2, 0, 5), want: "at " + time(0, 5) },
    { name: "yesterday", at: new Date(2026, 0, 1, 23, 55), want: "yesterday at " + time(23, 55) },
    { name: "earlier", at: new Date(2025, 11, 31, 14, 20), want: "on Dec 31, 2025" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(atWhen(c.at.toISOString(), now), c.want));
});
