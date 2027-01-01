// Tests of what a run's own page says (lib/sentences/run.js): the sentence that is its title, what each step says at its
// stop and over its log, how its job's last runs went, and what stands where there is no log. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./support/shell.js";

const { attemptWords, idTokenWords, lastRunsTitle, lastRunsWords, noLog, nothingYet, outcomeWords, queuedStop, runLead, stepStop, stepWords } = await import("../public/assets/lib/sentences/run.js");

// The clock stands still, so that however slow the machine is, a time that is said in seconds is the one that a test names.
mock.timers.enable({ apis: ["Date"], now: Date.now() });
const ago = (secondCount) => new Date(Date.now() - secondCount * 1000).toISOString();
const run = (state, more) => ({ number: 40, ref: "refs/heads/feature/a", state, reason: "", job: { displayName: "ci/test" }, definition: { kind: "pod" }, queuedAt: ago(300), startedAt: state === "waiting" || state === "queued" ? undefined : ago(290),
  stepsStartedAt: ["succeeded", "failed", "cancelled"].includes(state) ? ago(290) : undefined, endedAt: ["succeeded", "failed", "cancelled"].includes(state) ? ago(225) : undefined, ...more });
const step = (name, state, more) => ({ name, state, exitCode: 0, reason: "", ...(state === "waiting" ? {} : { startedAt: ago(290) }), ...(state === "succeeded" || state === "failed" ? { endedAt: ago(225) } : {}), ...more });

test("the sentence that a run's page opens with", async (t) => {
  const passed = (number, more) => run("succeeded", { number, ref: "refs/heads/main", endedAt: ago(7200), ...more });
  const cases = [
    { name: "one that waits for its viewer", r: run("waiting"), options: { mayStart: true }, now: "ci/test waits for you to start it.", rest: "It was pushed from outside the organization, so a member looks at it first.", tone: "warning" },
    { name: "one that waits for someone else", r: run("waiting"), now: "ci/test waits for a member to start it.", rest: "It was pushed from outside the organization, so a member looks at it first.", tone: "warning" },
    { name: "one in its queue", r: run("queued", { reason: "waits for run #38 of queue terraform" }), now: "ci/test waits its turn.", rest: "It waits for run #38 of queue terraform.", tone: "info", runNumber: 38 },
    { name: "one whose start failed, before it can't start", r: run("queued", { reason: "Cobranch couldn't reach the cluster", startProblem: { stalled: false, since: ago(60), reason: "Cobranch couldn't reach the cluster" } }), now: "ci/test waits its turn.", rest: "Cobranch couldn't reach the cluster.", tone: "info" },
    { name: "a webhook's, to be posted again", r: run("queued", { reason: "its webhook's receiver failed (it answered 503): trying again at 2026-12-30T07:20:00Z" }), now: "ci/test waits its turn.", rest: "Its webhook's receiver failed (it answered 503): trying again at 2026-12-30T07:20:00Z.", tone: "info" },
    { name: "one that the installation has no room for yet", r: run("queued"), now: "ci/test waits its turn.", rest: "", tone: "info" },
    { name: "one that can't start", r: run("queued", { startProblem: { stalled: true, since: ago(600), reason: "secret NPM_TOKEN has no value" } }), now: "ci/test can't start.", rest: /^Secret NPM_TOKEN has no value/, tone: "warning" },
    { name: "one whose pod starts", r: run("running"), steps: [step("test", "waiting")], now: "ci/test is starting.", rest: "", tone: "info" },
    { name: "one whose pod waits for a node", r: run("running", { startProblem: { stalled: false, since: ago(60), reason: "The cluster has no node for its pod" } }), steps: [step("test", "waiting")], now: "ci/test is starting.", rest: "The cluster has no node for its pod.", tone: "info" },
    { name: "one whose pod waits after its checkout", r: run("running", { startProblem: { stalled: false, since: ago(60), reason: "The cluster can't pull an image of its pod" } }), steps: [step("clone", "succeeded"), step("test", "waiting")], now: "ci/test has run for 4 min 50 s.", rest: "The cluster can't pull an image of its pod.", tone: "info" },
    { name: "one that runs", r: run("running"), steps: [step("test", "running")], now: "ci/test has run for 4 min 50 s.", rest: "", tone: "info" },
    { name: "one that lost its pod, queued again", r: run("queued", { reason: "its machine went away, so it starts again", lostPodCount: 1 }), now: "ci/test waits its turn.", rest: "Its machine went away, so it starts again.", tone: "info" },
    { name: "one that lost its pod, and waits for room", r: run("queued", { reason: "waits for room in the organization's quota", lostPodCount: 1 }), now: "ci/test waits its turn.", rest: "It waits for room in the organization's quota. Its machine went away, so it starts again.", tone: "info" },
    { name: "one that started again", r: run("running", { lostPodCount: 1 }), steps: [step("test", "running")], now: "ci/test has run for 4 min 50 s.", rest: "Its machine went away, so it started again.", tone: "info" },
    { name: "one that started again twice and passed", r: run("succeeded", { reason: "Succeeded", lostPodCount: 2 }), now: "ci/test passed in 1 min 05 s.", rest: "Its machine went away twice, so it started again.", tone: "success" },
    { name: "one that started again and failed by itself", r: run("failed", { reason: "container test exited 1", lostPodCount: 1 }), now: "ci/test failed after 1 min 05 s.", rest: "Container test exited 1. Its machine went away, so it started again.", tone: "danger" },
    { name: "one that lost three pods", r: run("failed", { reason: "its machine went away 3 times; the last time, its pod vanished", lostPodCount: 2 }), now: "ci/test failed after 1 min 05 s.", rest: "Its machine went away 3 times; the last time, its pod vanished.", tone: "danger" },
    { name: "one that passed", r: run("succeeded", { reason: "Succeeded" }), now: "ci/test passed in 1 min 05 s.", rest: "", tone: "success" },
    { name: "one that passed and said how", r: run("succeeded", { reason: "3 packages were published" }), now: "ci/test passed in 1 min 05 s.", rest: "3 packages were published.", tone: "success" },
    { name: "one that failed on a branch", r: run("failed", { reason: "container test exited 1: Error" }), options: { pass: passed(35) }, now: "ci/test failed after 1 min 05 s.", rest: "Container test exited 1. The same job passed on main 2 hours ago.", tone: "danger" },
    { name: "one that ran out of memory", r: run("failed", { reason: "container test exited 137: OOMKilled" }), now: "ci/test failed after 1 min 05 s.", rest: "Container test exited 137: OOMKilled.", tone: "danger" },
    { name: "one that failed on main and passed since", r: run("failed", { ref: "refs/heads/main" }), options: { pass: passed(41) }, now: "ci/test failed after 1 min 05 s.", rest: "It passed since, 2 hours ago.", tone: "danger" },
    { name: "one that failed on main and passed before", r: run("failed", { ref: "refs/heads/main" }), options: { pass: passed(35) }, now: "ci/test failed after 1 min 05 s.", rest: "It last passed 2 hours ago.", tone: "danger" },
    { name: "one that someone cancelled", r: run("cancelled", { reason: "cancelled by Noa Levi" }), now: "ci/test was cancelled after 1 min 05 s.", rest: "Noa Levi cancelled it.", tone: undefined },
    { name: "one that a later push replaced", r: run("cancelled", { reason: "replaced by run #41", startedAt: undefined, stepsStartedAt: undefined }), now: "ci/test was cancelled before it started.", rest: "Replaced by run #41.", tone: undefined, runNumber: 41 },
  ];
  for (const { name, r, steps, options, now, rest, tone, runNumber } of cases) {
    await t.test(name, () => {
      const lead = runLead(r, steps, options);
      assert.deepEqual([lead.now, lead.tone, lead.runNumber], [now, tone, runNumber]);
      (rest instanceof RegExp ? assert.match : assert.equal)(lead.rest, rest);
    });
  }
});

test("a run's stops", async (t) => {
  const steps = [
    { name: "one that passed", s: step("test", "succeeded"), want: ["done", "Succeeded", "1 min 05 s"] },
    { name: "one that failed", s: step("test", "failed", { reason: "OOMKilled" }), want: ["failed", "Failed: OOMKilled", "1 min 05 s"] },
    { name: "one that runs", r: run("running"), s: step("test", "running"), want: ["now", "Running", "4 min 50 s"] },
    { name: "one that has its turn to come", r: run("running"), s: step("test", "waiting"), want: ["next", "Not started", "Not started"] },
    { name: "one that its run ended before", s: step("test", "waiting"), want: ["next", "Skipped", "Skipped", "minus"] },
    { name: "one of a run older than steps", s: { name: "test", state: "unknown", exitCode: 0, reason: "" }, want: ["next", "Ran before runs kept their steps' states", undefined] },
  ];
  for (const { name, r = run("failed"), s, want } of steps) {
    await t.test(name, () => {
      const { word, state, says, note, glyph } = stepStop(r, s);
      assert.deepEqual([word, state, says, note, glyph], ["test", ...want, ...(want.length < 4 ? [undefined] : [])]);
    });
  }
  const waits = [
    { name: "a wait that is over", r: run("succeeded"), want: ["done", "Its wait is over", "10 s"] },
    { name: "a wait that a cancel ended", r: run("cancelled", { startedAt: undefined, stepsStartedAt: undefined }), want: ["done", "Its wait is over", "1 min 15 s"] },
    { name: "a wait for its turn", r: run("queued"), want: ["now", "Waits for its turn", "for 5 min 00 s"] },
    { name: "a wait for its pod", r: run("running"), want: ["now", "Waits for its pod", "for 5 min 00 s"] },
    { name: "a wait for its viewer", r: run("waiting"), mayStart: true, want: ["needs-you", "Waits for you", "for 5 min 00 s"] },
    { name: "a wait for someone else", r: run("waiting"), want: ["now", "Waits for a member", "for 5 min 00 s"] },
    { name: "a wait that needs someone", r: run("queued", { startProblem: { stalled: true, since: ago(600), reason: "no room" } }), want: ["needs-you", "It can't start", "for 5 min 00 s", "triangle-alert"] },
  ];
  for (const { name, r, mayStart = false, want } of waits) {
    await t.test(name, () => {
      const { word, state, says, note, glyph } = queuedStop(r, [], mayStart);
      assert.deepEqual([word, state, says, note, glyph], ["Queued", ...want, ...(want.length < 4 ? [undefined] : [])]);
    });
  }
});

test("how a step went, over its log", () => {
  const cases = [
    { name: "it hasn't started", s: step("test", "waiting"), want: "" },
    { name: "it runs", s: step("test", "running"), want: "Running for 4 min 50 s" },
    { name: "it passed", s: step("test", "succeeded"), want: "Ran for 1 min 05 s" },
    { name: "it failed", s: step("test", "failed", { reason: "Error", exitCode: 1 }), want: "Failed after 1 min 05 s \u00b7 exited 1" },
    { name: "it ran out of memory", s: step("test", "failed", { reason: "OOMKilled", exitCode: 137 }), want: "Failed after 1 min 05 s \u00b7 OOMKilled \u00b7 exited 137" },
    { name: "its run's end stopped it", s: step("test", "failed"), want: "Failed after 1 min 05 s" },
  ];
  for (const { name, s, want } of cases) assert.equal(stepWords(s), want, name);
});

test("what stands in place of a log", () => {
  const kept = [{ container: "clone", text: "cloned" }];
  const cases = [
    { name: "the logs can't be read", s: step("test", "succeeded"), logs: new Error("The store is down."), want: "The logs couldn't be read: The store is down." },
    { name: "a step that waits", r: run("running"), s: step("test", "waiting"), logs: [], want: "It hasn't started yet." },
    { name: "a step that never ran", s: step("test", "waiting"), logs: kept, want: "It never started." },
    { name: "a step that logs nothing so far", r: run("running"), s: step("test", "running"), logs: [], want: "Nothing logged yet." },
    { name: "a log still written", r: run("running"), s: step("test", "running"), logs: [], log: { live: true }, want: "Nothing logged yet." },
    { name: "a step that said nothing", s: step("test", "succeeded"), logs: kept, log: { live: false }, want: "It logged nothing." },
    { name: "a step whose log is gone", s: step("test", "succeeded"), logs: kept, want: "No log was kept for this step." },
    { name: "an installation without a store", s: step("test", "succeeded"), logs: [], want: "This installation keeps no logs: it has no object store for them." },
  ];
  for (const { name, r = run("failed"), s, logs, log, want } of cases) assert.equal(noLog(r, s, logs, log), want, name);

  const webhook = { definition: { kind: "webhook", webhook: { url: "https://ci.example.com/hook" } } }, agent = { definition: { kind: "agent" } };
  const places = [
    { name: "a webhook's run, posted", r: run("running", webhook), want: "Its log is not here: Cobranch posted this run to https://ci.example.com/hook, which runs the job and keeps its own log." },
    { name: "a webhook's run, to be posted", r: run("queued", webhook), want: "Its log is not here: Cobranch posts this run to https://ci.example.com/hook, which runs the job and keeps its own log." },
    { name: "an agent's run that waits", r: run("queued", agent), want: "No task yet: What its agent does shows here once the run starts." },
    { name: "an agent's run whose task is another's", r: run("running", { ...agent, taskNumber: 9 }), want: "Not yours to read: Its task's assigner, the organization's admins and whoever reads its repository see its task." },
    { name: "an agent's run that ended before", r: run("cancelled", agent), want: "No task: The run ended before it started one." },
    { name: "a run that waits", r: run("queued"), want: "Nothing to read yet: The log of each step shows here once it starts." },
    { name: "a run that ended a moment ago", r: run("succeeded"), want: "Nothing to read yet: Its steps and their logs show here once Cobranch kept them from its pod, which can take a few minutes." },
    { name: "a run that ended before it started", r: run("cancelled", { startedAt: undefined, stepsStartedAt: undefined }), want: "No log: It ended before any of its steps started." },
  ];
  for (const { name, r, want } of places) {
    const { title, text } = nothingYet(r);
    assert.equal(title + ": " + text, want, name);
  }
});

test("how a job's last runs went", async (t) => {
  const on = (branch, ...states) => states.map((state) => run(state, { ref: "refs/heads/" + branch }));
  const cases = [
    { name: "none ended", runs: on("main", "running", "queued"), want: "None of them ended yet." },
    { name: "the only one passed", runs: on("main", "succeeded"), want: "It passed." },
    { name: "all passed", runs: on("main", "succeeded", "succeeded", "running"), want: "All of them passed." },
    { name: "the only one failed", runs: on("feature/a", "failed"), want: "It failed." },
    { name: "all failed", runs: on("main", "failed", "failed"), want: "All of them failed." },
    { name: "some failed", runs: [...on("main", "failed"), ...on("feature/b", "failed", "succeeded", "succeeded")], want: "Two passed and two failed." },
    { name: "the only one was cancelled", runs: on("main", "cancelled", "running"), want: "It was cancelled." },
    { name: "all were cancelled", runs: on("main", "cancelled", "cancelled"), want: "All of them were cancelled." },
    { name: "some passed and one was cancelled", runs: on("main", "cancelled", "succeeded", "succeeded"), want: "Two passed and one was cancelled." },
    { name: "some went each way", runs: [...on("main", "failed", "cancelled", "cancelled"), ...on("feature/b", "succeeded")], want: "One passed, one failed and two were cancelled." },
    { name: "more than words count to", runs: [...on("main", "failed", "failed"), ...on("feature/b", ...Array(11).fill("succeeded"))], want: "11 passed and 2 failed." },
    { name: "only this branch's one run", runs: [...on("feature/a", "failed"), ...on("main", "succeeded")], want: "It fails on this branch only: its one run." },
    { name: "both runs of this branch", runs: [...on("feature/a", "failed", "failed"), ...on("main", "succeeded")], want: "It fails on this branch only: both of its runs." },
    { name: "every run of this branch", runs: [...on("feature/a", "failed", "failed", "failed"), ...on("main", "succeeded")], want: "It fails on this branch only: all three of its runs." },
    { name: "some runs of this branch", runs: [...on("feature/a", "failed", "succeeded"), ...on("main", "succeeded")], want: "It fails on this branch only: one of its two runs." },
    { name: "a cancelled run of this branch", runs: [...on("feature/a", "failed", "cancelled"), ...on("main", "succeeded")], want: "It fails on this branch only: one of its two runs." },
    { name: "a branch beside which nothing passed", runs: [...on("feature/a", "failed", "succeeded"), ...on("main", "cancelled")], want: "One passed, one failed and one was cancelled." },
  ];
  for (const { name, runs, want } of cases) await t.test(name, () => assert.equal(lastRunsWords(run("failed"), runs), want));
  assert.deepEqual([1, 14].map(lastRunsTitle), ["This job\u2019s only run", "This job\u2019s last 14 runs"]);
});

test("the small words beside a run's log", () => {
  assert.equal(outcomeWords(run("failed", { endedAt: ago(7200) })), "#40 failed 2 hours ago, on feature/a");
  assert.equal(outcomeWords(run("running")), "#40 runs now, on feature/a");
  assert.equal(outcomeWords(run("succeeded", { ref: "refs/tags/v1", endedAt: ago(7200) })), "#40 passed 2 hours ago");
  assert.deepEqual([{ attempt: 1 }, { attempt: 2, rerunOf: 38 }].map(attemptWords), ["First attempt", "Attempt 2 of"]);
  assert.deepEqual([{ idTokensIssued: 1 }, { idTokensIssued: 3, idTokenAudiences: ["vault", "npm"] }].map(idTokenWords), ["1 ID token", "3 ID tokens, for vault, npm"]);
});
