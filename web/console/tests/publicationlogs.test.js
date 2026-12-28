// Tests of what a public repository's logs held that looks like a secret (lib/publication.js): what a finding's row says.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });
const { logFindingRow } = await import("../public/assets/lib/publication.js");

test("a log finding's row says where it sits, and why it was decided", async (t) => {
  const finding = { kind: "secret", secretName: "deploy-key", runNumber: 41, container: "test", line: 3, createdAt: new Date().toISOString() };
  const decided = { decidedByID: "noa", decidedAt: new Date().toISOString() };
  for (const { name, f, lines, decision, actions } of [
    { name: "one that nobody decided", f: finding, lines: ["Run #41", "The log of test, line 3 · just now"], decision: "To decide", actions: ["Mark fixed", "Dismiss"] },
    { name: "one that was fixed", f: { ...finding, ...decided, decision: "fixed", reason: "rotated on Monday" }, lines: ["Run #41", "The log of test, line 3 · just now", "Why: rotated on Monday"], decision: "Fixed", actions: ["Reopen"] },
    { name: "one that was dismissed", f: { ...finding, ...decided, decision: "dismissed", reason: "a test's own key" }, lines: ["Run #41", "The log of test, line 3 · just now", "Why: a test's own key"], decision: "Dismissed", actions: ["Reopen"] },
  ]) {
    await t.test(name, () => {
      const [, where, decisionCell, actionsOf] = logFindingRow(f, { at: { run: (number) => "/runs/" + number }, whoIs: () => "Noa Levi" }).children;
      assert.deepEqual([where.querySelector(".cell-lines").children.map((line) => line.textContent), where.querySelector("a").getAttribute("href"), decisionCell.textContent, actionsOf.children.map((button) => button.textContent)],
        [lines, "/runs/41?step=test", decision, actions]);
    });
  }
});
