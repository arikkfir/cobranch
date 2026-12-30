// Tests of shownTask in lib/format.js: an agent's task shows as Queued until its agent takes its first step.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// lib/dom.js, which format.js imports, looks up the page's root as it loads.
globalThis.document = { getElementById: () => null };
const { shownTask } = await import("../public/assets/lib/format.js");

test("shownTask", async (t) => {
  const startedAt = "2026-12-27T23:48:59Z";
  const running = { title: "Plan ACME-1", state: "running", startedAt, inputTokens: 0 };
  const cases = [
    { name: "its pod still starts", of: running, state: "queued" },
    { name: "its transcript holds a step", of: running, stepCount: 1, state: "running" },
    { name: "its model read something", of: { ...running, inputTokens: 31145 }, state: "running" },
    { name: "another's private task", of: { ...running, title: "", private: true }, state: "running" },
    { name: "a queued task", of: { ...running, state: "queued", startedAt: undefined }, state: "queued" },
    { name: "a task that failed before its first step", of: { ...running, state: "failed" }, state: "failed" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const got = shownTask(c.of, c.stepCount);
      assert.deepEqual([got.state, got.startedAt], [c.state, c.state === "queued" ? undefined : startedAt]);
    });
  }
  await t.test("it still says what its pod waits for", () => {
    const startProblem = { reason: "The cluster has no node for its pod", stalled: false };
    assert.equal(shownTask({ ...running, startProblem }).startProblem, startProblem);
  });
});
