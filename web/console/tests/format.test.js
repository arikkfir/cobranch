// Tests of the words of lib/format.js, but for its times (ago.test.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// lib/dom.js, which format.js imports, looks up the page's root as it loads.
globalThis.document = { getElementById: () => null };
const { andList } = await import("../public/assets/lib/format.js");

test("andList joins names as a sentence lists them", () => {
  const cases = [
    { name: "none", names: [], want: "" },
    { name: "one", names: ["A"], want: "A" },
    { name: "two", names: ["A", "B"], want: "A and B" },
    { name: "three", names: ["A", "B", "C"], want: "A, B and C" },
  ];
  for (const c of cases) assert.equal(andList(c.names), c.want, c.name);
});
