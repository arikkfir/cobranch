// Tests of what the Console says of a repository's runs (lib/sentences/runs.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { noRunMatches, noRuns, repositoryRuns, runWords } from "../public/assets/lib/sentences/runs.js";

const none = { waitingCount: 0, queuedCount: 0, runningCount: 0, succeededCount: 0, failedCount: 0, cancelledCount: 0 };

test("repositoryRuns", async (t) => {
  const cases = [
    { name: "nothing now, nothing in the last day", counts: {}, want: ["Nothing is running.", "No run ended in the last day."] },
    { name: "one goes", counts: { runningCount: 1, succeededCount: 1 }, want: ["One run is going.", "In the last day one ran, and it passed."] },
    { name: "one was cancelled", counts: { cancelledCount: 1 }, want: ["Nothing is running.", "In the last day one ran, and it was cancelled."] },
    { name: "many go, one queued", counts: { runningCount: 2, queuedCount: 1, succeededCount: 38, failedCount: 3 }, want: ["Two runs are going, and one waits its turn.", "In the last day 41 ran: 38 passed and 3 failed."] },
    { name: "one goes, many queued", counts: { runningCount: 1, queuedCount: 12, failedCount: 2 }, want: ["One run is going, and 12 wait their turn.", "In the last day two ran, and both failed."] },
    { name: "one queued alone", counts: { queuedCount: 1, succeededCount: 3 }, want: ["One run waits its turn.", "In the last day three ran, and all passed."] },
    { name: "many queued alone", counts: { queuedCount: 3, succeededCount: 1, failedCount: 1 }, want: ["Three runs wait their turn.", "In the last day two ran: one passed and one failed."] },
    { name: "one waits for a member", counts: { waitingCount: 1 }, want: ["Nothing is running.", "One waits for a member to start it. No run ended in the last day."] },
    { name: "many wait for a member", counts: { waitingCount: 2, runningCount: 1, succeededCount: 1200 }, want: ["One run is going.", "Two wait for a member to start them. In the last day 1,200 ran, and all passed."] },
    { name: "every outcome", counts: { succeededCount: 6, failedCount: 3, cancelledCount: 1 }, want: ["Nothing is running.", "In the last day ten ran: six passed, three failed and one was cancelled."] },
    { name: "every outcome, in figures", counts: { succeededCount: 7, failedCount: 2, cancelledCount: 2 }, want: ["Nothing is running.", "In the last day 11 ran: 7 passed, 2 failed and 2 were cancelled."] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(repositoryRuns({ ...none, ...c.counts }), c.want));
  await t.test("unknown", () => assert.equal(repositoryRuns(undefined), null));
});

test("runWords", async (t) => {
  const dan = { id: "d1", displayName: "Dan Cohen" };
  const cases = [
    { name: "pushed", want: "Dan Cohen pushed" },
    { name: "pushed by someone since gone", run: { causedBy: undefined }, want: "Someone since gone pushed" },
    { name: "a tag", run: { trigger: { kind: "tag" } }, want: "Dan Cohen pushed the tag" },
    { name: "an annotation passed", run: { trigger: { kind: "annotation", name: "ci/build", state: "successful" } }, want: "After ci/build passed" },
    { name: "an annotation failed", run: { trigger: { kind: "annotation", name: "ci/build", state: "failed" } }, want: "After ci/build failed" },
    { name: "an annotation without a status", run: { trigger: { kind: "annotation", name: "ci/build" } }, want: "After ci/build was set" },
    { name: "an approval", run: { trigger: { kind: "review", state: "approved" } }, want: "Dan Cohen approved it" },
    { name: "a review that asks for changes", run: { trigger: { kind: "review", state: "changes_requested" } }, want: "Dan Cohen asked for changes" },
    { name: "a neutral review", run: { trigger: { kind: "review", state: "neutral" } }, want: "Dan Cohen reviewed it" },
    { name: "an event", run: { trigger: { kind: "event", name: "deploy" } }, want: "Dan Cohen posted deploy" },
    { name: "a schedule", run: { trigger: { kind: "schedule", name: "nightly" }, causedBy: undefined }, want: "On its schedule" },
    { name: "by hand", run: { trigger: { kind: "manual" } }, want: "Dan Cohen started it" },
    { name: "a trigger that this Console doesn't know", run: { trigger: { kind: "comment" } }, want: "Comment" },
    { name: "started once it waited", run: { startedBy: dan }, want: "Dan Cohen started it" },
    { name: "ran again", run: { startedBy: dan, attempt: 2 }, want: "Dan Cohen ran it again" },
    { name: "ran again by someone since gone", run: { causedBy: undefined, attempt: 3 }, want: "Someone since gone ran it again" },
    { name: "waits", run: { state: "waiting", reason: "pushed from outside" }, want: "Waits for a member to start it" },
    { name: "queued, and why", run: { state: "queued", reason: "waits for #12 to end" }, want: "Waits for #12 to end" },
    { name: "failed, with all that Kubernetes says of an exit code", run: { state: "failed", reason: "container test exited 1: Error" }, want: "Container test exited 1" },
    { name: "failed, with more than that", run: { state: "failed", reason: "container test exited 137: OOMKilled" }, want: "Container test exited 137: OOMKilled" },
    { name: "passed, saying nothing", run: { state: "succeeded", reason: "Succeeded" }, want: "Dan Cohen pushed" },
    { name: "passed, in its job's words", run: { state: "succeeded", reason: "\u001b[32m312 tests passed\u001b[0m" }, want: "312 tests passed" },
    { name: "failed", run: { state: "failed", reason: "step lint exited 1" }, want: "Step lint exited 1" },
    { name: "can't start", run: { state: "queued", reason: "x", startProblem: { stalled: true, reason: "secret NPM_TOKEN isn't granted to it" } }, want: "Secret NPM_TOKEN isn't granted to it" },
    { name: "a start that failed a moment ago", run: { state: "queued", startProblem: { stalled: false, reason: "no room" } }, want: "Dan Cohen pushed" },
    { name: "cancelled by someone", run: { state: "cancelled", reason: "cancelled by Rosa Diaz" }, want: "Cancelled by Rosa Diaz" },
    { name: "cancelled by a newer run", run: { state: "cancelled", reason: "superseded by #1459" }, want: "Cancelled: superseded by #1459" },
    { name: "cancelled with its branch", run: { state: "cancelled", reason: "The branch was archived." }, want: "Cancelled: the branch was archived." },
    { name: "cancelled, without a reason", run: { state: "cancelled", reason: "" }, want: "Cancelled" },
  ];
  const pushed = { state: "running", reason: "", attempt: 1, trigger: { kind: "push" }, causedBy: dan };
  for (const c of cases) await t.test(c.name, () => assert.equal(runWords({ ...pushed, ...c.run }), c.want));
});

test("noRunMatches", async (t) => {
  const cases = [
    { name: "every filter", filters: { words: "9f3", job: "ci/test", branch: "add-sbom", status: "failed" }, want: "No run of ci/test on add-sbom has failed, matching \u201c9f3\u201d." },
    { name: "a job on a branch", filters: { job: "ci/test", branch: "add-sbom" }, want: "No run of ci/test on add-sbom is here." },
    { name: "a status", filters: { status: "pending" }, want: "No run waits or is queued." },
    { name: "a status that runs don't have", filters: { status: "green" }, want: "No run is here." },
    { name: "words", filters: { words: "lint", branch: "main" }, want: "No run on main matches \u201clint\u201d." },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(noRunMatches(c.filters), c.want));
});

test("noRuns", async (t) => {
  const cases = [
    { name: "without a cobranch.yaml", configured: false, want: ["No runs yet.", "billing has no cobranch.yaml, so a push starts nothing."] },
    { name: "with one", configured: true, want: ["No runs yet.", "A job runs once what it names under on happens, such as a push."] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(noRuns("billing", c.configured), c.want));
});
