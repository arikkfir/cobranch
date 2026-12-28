// Tests of what the line of stops says on a run's page and a delivery's (lib/run.js, lib/delivery.js): how each step,
// task and root stands. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, location: { search: "" }, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });
const { stepsCard, taskCard } = await import("../public/assets/lib/run.js");
const { rootsCard } = await import("../public/assets/lib/delivery.js");

const ran = { startedAt: "2026-12-21T09:00:00Z", endedAt: "2026-12-21T09:01:12Z" };

// saidBy is what the one stop of card says: its state's look, its icon's name, its word, its note and where it leads.
function saidBy(card) {
  const [stop, ...others] = card.querySelectorAll(".line-stop");
  assert.deepEqual(others, []);
  return { look: stop.className, says: stop.querySelector(".icon").getAttribute("aria-label"), word: stop.querySelector(".line-stop-word").textContent,
    note: stop.querySelector(".line-stop-note")?.textContent, href: stop.getAttribute("href") };
}
const look = (state) => "line-stop line-stop-vertical line-stop-" + state;

test("a run's stop says how its step stands", async (t) => {
  const cases = [
    { name: "a step that succeeded", step: { state: "succeeded", ...ran }, look: "done", says: "Succeeded", note: "1m 12s" },
    { name: "one that failed", step: { state: "failed", reason: "exit code 2", ...ran }, look: "failed", says: "Failed: exit code 2", note: "1m 12s" },
    { name: "one that runs", step: { state: "running" }, look: "now", says: "Running" },
    { name: "one that waits", step: { state: "waiting" }, look: "next", says: "Not started" },
    { name: "one whose state was never kept", step: { state: "unknown" }, look: "next", says: "Ran before runs kept their steps' states" },
    { name: "one in a state that this page doesn't know yet", step: { state: "paused" }, look: "next", says: "Ran before runs kept their steps' states" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.deepEqual(saidBy(stepsCard({ definition: { kind: "script" } }, [{ name: "go test", ...c.step }], null, () => {})), { look: look(c.look), says: c.says, word: "go test", note: c.note, href: "?step=go%20test" }));
  }
});

test("an agent's run's stop says how its task stands", async (t) => {
  const cases = [
    { name: "a task that waits for its agent", state: "queued", look: "next", says: "Not started" },
    { name: "one that its agent works on", state: "running", look: "agent", says: "Running" },
    { name: "one that waits for an answer", state: "waiting", look: "agent", says: "Running" },
    { name: "one that succeeded", state: "succeeded", look: "done", says: "Succeeded" },
    { name: "one that failed", state: "failed", look: "failed", says: "Failed" },
    { name: "one that was cancelled", state: "cancelled", look: "failed", says: "Failed" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.deepEqual(saidBy(taskCard({ task: { t: { agent: { displayName: "Builder" }, number: 12, state: c.state } } }, () => {})), { look: look(c.look), says: c.says, word: "Builder #12", note: undefined, href: "?" }));
  }
});

test("a delivery's stop says how its root stands", async (t) => {
  const cases = [
    { name: "a root that waits", root: { state: "waiting" }, look: "next", says: "Not started" },
    { name: "one whose pod runs", root: { state: "running" }, look: "now", says: "Running" },
    { name: "one that applies", root: { state: "applying" }, look: "now", says: "Applying" },
    { name: "one that succeeded", root: { state: "succeeded", ...ran }, look: "done", says: "Succeeded", note: "Terraform \u00b7 1m 12s" },
    { name: "one that failed", root: { state: "failed", reason: "\u001b[31mno such bucket\u001b[0m", ...ran }, look: "failed", says: "Failed: no such bucket", note: "Terraform \u00b7 1m 12s" },
    { name: "one that was skipped", root: { state: "skipped" }, look: "next", says: "Skipped" },
    { name: "the only root of a target that lists none", root: { name: "*", state: "waiting" }, look: "next", says: "Not started", word: "All roots", href: "?root=*" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.deepEqual(saidBy(rootsCard({}, [{ name: "gcp", kind: "terraform", ...c.root }], null, () => {})), { look: look(c.look), says: c.says, word: c.word || "gcp", note: c.note, href: c.href || "?root=gcp" }));
  }
});
