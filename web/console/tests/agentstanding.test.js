// Tests of where an organization's agents stand, worked out from what its pages read (lib/agentstanding.js). Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { directing, eventsSince, latestOfEach, needCounts, standingOf, startOfDay, waitingIssues } = await import("../public/assets/lib/agentstanding.js");

const dayStart = new Date("2026-12-29T00:00:00Z").getTime(), at = (clock, day = 29) => "2026-12-" + day + "T" + clock + ":00Z";
const builder = { id: "a1", name: "Builder" }, who = { id: "a1", displayName: "Builder" }, other = { id: "a2", displayName: "Reviewer" };
// task is one of Builder's tasks, given at 08:00 and, but while it is queued, started at 09:00.
const task = (number, state, more = {}) => ({ number, agent: who, kind: "assigned", title: "Task " + number, state, createdAt: at("08:00"), ...(state === "queued" ? {} : { startedAt: at("09:00") }), ...more });
const ended = (number, clock, more = {}) => task(number, "succeeded", { endedAt: at(clock), ...more });
// issue is one that Builder holds, whose agent stands as drive says.
const issue = (number, drive, more = {}) => ({ number, identifier: "KF-" + number, title: "Issue " + number, assignee: who, drive: { paused: false, ...drive }, ...more });
const asks = (number, needs) => issue(number, { state: "needs_you", needs });
const nothing = { tasks: [], issues: [], spend: null };

test("startOfDay is midnight on the browser's clock", () => assert.equal(startOfDay(new Date(2026, 11, 29, 15, 4)), new Date(2026, 11, 29).getTime()));

test("standingOf", async (t) => {
  const running = task(5, "running"), first = task(6, "queued"), second = task(7, "queued"), theirs = { ...task(8, "running"), agent: other };
  const plan = asks(61, "approval"), epic = issue(60, { state: "asleep" }), paused = issue(88, { state: "working", paused: true }), held = issue(65, { state: "working" });
  const theirs61 = issue(61, { state: "needs_you", needs: "approval" }, { isTheirs: true });
  const report = { agents: [{ agent: other, tasks: 9, spentUSD: "9" }, { agent: who, tasks: 2, spentUSD: "3" }] };
  const cases = [
    { name: "nothing to do", read: nothing, want: { state: "free", task: null, issue: null, waiting: null, last: null, month: null } },
    { name: "another agent's task isn't its own", read: { ...nothing, tasks: [theirs] }, want: { state: "free", task: null } },
    { name: "at work, with more behind it", read: { ...nothing, tasks: [second, first, running], issues: [held] }, want: { state: "working", task: running, queuedCount: 2, alsoWorkingCount: 0, heldCount: 1 } },
    { name: "at work on two at once: the newer", read: { ...nothing, tasks: [running, task(9, "running")] }, want: { state: "working", alsoWorkingCount: 1, task: task(9, "running") } },
    { name: "at work while an issue waits", read: { ...nothing, tasks: [running], issues: [plan] }, want: { state: "working", task: running, issue: null, waiting: plan } },
    { name: "a task that asked something", read: { ...nothing, tasks: [task(5, "waiting")] }, want: { state: "needs_you", task: task(5, "waiting"), waiting: null } },
    { name: "an issue that waits, before what is queued", read: { ...nothing, tasks: [first], issues: [epic, plan] }, want: { state: "needs_you", task: null, issue: plan, waiting: plan, queuedCount: 1 } },
    { name: "an issue that waits for the viewer, before another that waits for somebody else", read: { ...nothing, issues: [theirs61, asks(62, "answer")] }, want: { state: "needs_you", issue: asks(62, "answer"), waiting: asks(62, "answer"), isDirected: true } },
    { name: "one that waits for somebody else alone", read: { ...nothing, issues: [theirs61] }, want: { state: "needs_you", waiting: theirs61, isDirected: false } },
    { name: "queued: what it takes next", read: { ...nothing, tasks: [second, first] }, want: { state: "queued", task: first, queuedCount: 2 } },
    { name: "a paused issue, before one that sleeps", read: { ...nothing, issues: [epic, paused] }, want: { state: "paused", issue: paused, waiting: null, heldCount: 2 } },
    { name: "an epic that waits for its issues", read: { ...nothing, issues: [epic] }, want: { state: "asleep", issue: epic } },
    { name: "what it did last, and today", read: { ...nothing, tasks: [ended(4, "10:00"), ended(3, "09:00"), ended(2, "11:00", { endedAt: at("23:00", 28) }), task(1, "failed", { endedAt: at("10:00") })] }, want: { state: "free", doneCount: 2, last: ended(4, "10:00") } },
    { name: "its month", read: { ...nothing, spend: report }, want: { month: report.agents[1] } },
    { name: "a month without it", read: { ...nothing, spend: { agents: [] } }, want: { month: { tasks: 0, spentUSD: "0" } } },
    { name: "retired, whatever it left", agent: { ...builder, retiredAt: at("10:00") }, read: { ...nothing, tasks: [first], issues: [plan] }, want: { state: "retired", task: null, issue: null } },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const standing = standingOf(c.agent ?? builder, c.read, dayStart, (of) => !of?.isTheirs);
      assert.deepEqual(Object.fromEntries(Object.keys(c.want).map((key) => [key, standing[key]])), c.want);
    });
  }
});

test("directing takes giving agents work, and writing on the issue, or posting there where its agent asked something", () => {
  const written = { viewerPermissions: ["issues.read", "issues.write"] }, read = { viewerPermissions: ["issues.read"] }, named = { number: 61, identifier: "KF-61" };
  const directs = (viewerIssuePermissions, ...held) => [written, read, named, undefined].map(directing({ viewerIssuePermissions }, (p) => held.includes(p)));
  assert.deepEqual(directs(["issues.read", "issues.write"], "agents.assign"), [true, false, true, true]);
  assert.deepEqual(directs(["issues.read"], "agents.assign"), [true, false, false, false]);
  assert.deepEqual(directs(["issues.read", "issues.write"], "issues.write"), [false, false, false, false]);
  const asked = (needs, more) => ({ ...asks(61, needs), viewerPermissions: ["issues.read", "messages.post"], ...more }), posts = directing({ viewerIssuePermissions: ["issues.read"] }, () => true);
  assert.deepEqual([asked("answer"), asked("approval"), asked("resume"), asked("answer", written)].map(posts), [true, false, false, false]);
});

test("what waits for somebody is counted by what each needs, and what is paused waits for nobody", () => {
  const issues = [asks(1, "approval"), asks(2, "approval"), asks(3, "answer"), asks(4, "resume"), issue(5, { state: "needs_you", needs: "answer", paused: true }), issue(6, { state: "working" })];
  assert.deepEqual(waitingIssues(issues).map(({ number }) => number), [1, 2, 3, 4]);
  assert.deepEqual(needCounts(issues), { planCount: 2, questionCount: 1, stoppedCount: 1 });
});

test("eventsSince", async (t) => {
  const plan = asks(61, "approval"), of = (number) => ({ issue: { number } });
  const kinds = (events) => events.map(({ kind, task: { number }, waiting }) => [number, kind, waiting?.number ?? null]);
  const cases = [
    { name: "newest first, and none from before", tasks: [ended(2, "10:00"), task(1, "queued", { createdAt: at("23:00", 28) })], issues: [], want: [[2, "succeeded", null], [2, "started", null], [2, "queued", null]] },
    { name: "an issue waits since its newest task ended", tasks: [ended(3, "11:00", of(61)), ended(2, "10:00", of(61))], issues: [plan], want: [[3, "succeeded", 61], [2, "succeeded", null], [3, "started", null], [2, "started", null], [3, "queued", null], [2, "queued", null]] },
    { name: "what was asked in its conversation isn't work on it", tasks: [ended(3, "11:00", { ...of(61), kind: "issue_chat" }), ended(2, "10:00", of(61))], issues: [plan], want: [[3, "succeeded", null], [2, "succeeded", 61], [3, "started", null], [2, "started", null], [3, "queued", null], [2, "queued", null]] },
    { name: "another agent's task on it", tasks: [{ ...ended(3, "11:00", of(61)), agent: other }], issues: [plan], want: [[3, "succeeded", null], [3, "started", null], [3, "queued", null]] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(kinds(eventsSince(c.tasks, c.issues, dayStart)), c.want));
});

test("latestOfEach keeps the newest event of each task", () => {
  const tasks = [ended(2, "10:00"), task(3, "running", { startedAt: at("12:00") })];
  assert.deepEqual(latestOfEach(eventsSince(tasks, [], dayStart)).map(({ task: { number }, kind }) => [number, kind]), [[3, "started"], [2, "succeeded"]]);
});
