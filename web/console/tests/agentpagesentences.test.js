// Tests of what an agent's page says (lib/sentences/agent.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { agentMore, agentNow, deedOf, driveStops, issuesNote, issueStands, issueStory, monthOutcomes, nowNote, nth, placedBy, setupNote, spentFacts, taskEnded, taskGiven, tasksNote, taskStops, taskStory } = await import("../public/assets/lib/sentences/agent.js");

// cases runs each of rows, a name, what a sentence is asked with and what it says, as a test of its own.
const cases = (t, says, rows) => Promise.all(rows.map(([name, asked, want]) => t.test(name, () => assert.deepEqual(says(...asked), want))));
const now = new Date("2026-12-29T10:06:00Z").getTime(), startedAt = "2026-12-29T10:00:00Z";
const noa = { id: "u1", displayName: "Noa" }, theo = { id: "u2", displayName: "Theo" };
const issue = { number: 61, identifier: "KF-61", title: "Rotate API keys", kind: "issue" }, onIssue = { ...issue, taskIndex: 4 };
const builder = { name: "Builder", description: "Works issues", model: "large", cap: "8.00" };
const review = { title: "Review of #423", kind: "assigned", state: "running", assignedBy: noa };

test("agentNow", (t) => {
  const standing = (state, more) => ({ agent: builder, state, task: null, issue: null, queuedCount: 0, ...more }), at = (task, state = "working") => [standing(state, { task: { ...review, ...task } })];
  const on = (state, needs, more) => [standing(state, { issue: { ...issue, drive: { needs }, ...more } })];
  return cases(t, agentNow, [
    ["on an issue", at({ issue: onIssue, title: "KF-61 Rotate API keys" }), "Builder is working on KF-61."], ["planning one", at({ issue: onIssue, title: "Plan KF-61 Rotate API keys" }), "Builder is writing its plan for KF-61."],
    ["answering on one", at({ issue: onIssue, kind: "issue_chat" }), "Builder is answering on KF-61."], ["answering on a branch", at({ kind: "chat", repositorySlug: "web", branch: "fix", branchNumber: 7 }), "Builder is answering on #7 of web."],
    ["on a branch that has no number", at({ repositorySlug: "web", branch: "fix" }), "Builder is working on fix of web."], ["in a repository", at({ repositorySlug: "web" }), "Builder is working on web."],
    ["on a task of its own", at({}), "Builder is working."], ["running a job", at({ kind: "job", repositorySlug: "web" }), "Builder is running a job of web."],
    ["in the viewer's private conversation", at({ private: true }), "Builder is answering in a private conversation."], ["in another's", at({ private: true, title: "" }), "Builder is answering somebody in private."],
    ["with a question", at({ state: "waiting", issue: onIssue }, "needs_you"), "Builder asked a question on KF-61, and waits for the answer."],
    ["with one task that waits", [standing("queued", { task: { ...review, state: "queued" }, queuedCount: 1 })], "Builder has a task that waits to start."],
    ["with more", [standing("queued", { task: { ...review, state: "queued" }, queuedCount: 3 })], "Builder has three tasks that wait to start."],
    ["with a plan to read", on("needs_you", "approval"), "Builder waits for a yes to its plan for KF-61."], ["with an answer to give", on("needs_you", "answer"), "Builder waits for an answer on KF-61."],
    ["stopped", on("needs_you", "resume"), "Builder stopped on KF-61 before it was done."], ["paused", on("paused"), "Builder is paused on KF-61."],
    ["asleep on an issue", on("asleep"), "Builder has nothing left to do on KF-61."], ["asleep on an epic", on("asleep", undefined, { kind: "epic" }), "Builder leads KF-61, and has nothing to do on it now."],
    ["free", [standing("free")], "Builder is free."], ["without a model", [standing("free", { agent: { name: "Builder" } })], "Builder has no model yet."], ["retired", [standing("retired")], "Builder is retired."],
  ]);
});

test("agentMore", (t) => {
  const waits = (needs, ...numbers) => numbers.map((number) => ({ identifier: "KF-" + number, drive: { needs } })), says = (agent, heldCount, waiting, on, task) => agentMore({ agent, heldCount, issue: on, task }, waiting).join("");
  const asks = { state: "waiting", issue: { identifier: "KF-3" } };
  return cases(t, says, [
    ["what it is for", [builder, 0, []], "Works issues."], ["what it holds", [{ ...builder, description: "It works." }, 5, []], "It works. It holds five issues."], ["nothing to say", [{ model: "large" }, 0, []], ""],
    ["without a model", [{}, 0, []], "It can\u2019t take a task without one."],
    ["a plan and a question", [builder, 2, [...waits("answer", 3), ...waits("approval", 1)]], "Works issues. It holds two issues. One of its plans waits for a yes: KF-1. It waits for an answer on KF-3."],
    ["a plan that its first sentence names", [builder, 1, waits("approval", 1), { identifier: "KF-1" }], "Works issues. It holds one issue."],
    ["a question of its task, which its first sentence names", [builder, 1, waits("answer", 3), null, asks], "Works issues. It holds one issue."],
    ["the plan of the issue that its task asked a question on", [builder, 1, waits("approval", 3), null, asks], "Works issues. It holds one issue. One of its plans waits for a yes: KF-3."],
    ["a question on the issue that it works on again", [builder, 1, waits("answer", 3), null, { ...asks, state: "running" }], "Works issues. It holds one issue. It waits for an answer on KF-3."],
    ["that plan and another", [builder, 2, waits("approval", 1, 2), { identifier: "KF-1" }], "Works issues. It holds two issues. Two of its plans wait for a yes: KF-1 and KF-2."],
    ["more plans than it names, and two that stopped", [{ model: "large" }, 0, [...waits("approval", 1, 2, 3, 4), ...waits("resume", 5, 6)]], " Four of its plans wait for a yes: KF-1, KF-2, KF-3 and one more. It stopped, and waits to go on, with KF-5 and KF-6."],
    ["retired", [{ ...builder, retiredAt: startedAt, repositorySlug: "docs" }, 0, []], "The file /cobranch.yaml on main of docs no longer declares it, so it takes no new task. Declared there again under its name, it comes back."],
  ]);
});

test("the notes under the names of an agent's Tiles", (t) => cases(t, (note) => note, [
  ["on an issue", [nowNote({ state: "working", task: { ...review, issue: onIssue } }, true)], "On KF-61"], ["on a branch", [nowNote({ state: "working", task: { ...review, repositorySlug: "web", branchNumber: 7 } }, true)], "On #7 of web"],
  ["at work on what somebody keeps private", [nowNote({ state: "working", task: { private: true, title: "", issue: onIssue } }, true)], "At work"],
  ["waiting for one who may answer", [nowNote({ state: "needs_you" }, true)], "Waits for you"], ["and for one who may not", [nowNote({ state: "needs_you" }, false)], "Waits for an answer"],
  ["with a task behind", [nowNote({ state: "queued", queuedCount: 1 }, true)], "One task waits"], ["with two", [nowNote({ state: "queued", queuedCount: 2 }, true)], "Two tasks wait"],
  ["paused", [nowNote({ state: "paused", issue }, true)], "Paused on KF-61"], ["asleep", [nowNote({ state: "asleep", issue }, true)], "Nothing left to do"], ["retired", [nowNote({ state: "retired" }, true)], "Takes no task"], ["free", [nowNote({ state: "free" }, true)], "Nothing right now"],
  ["its issues", [issuesNote(3)], "3 that it holds"], ["no issue", [issuesNote(0)], "None now"],
  ["its tasks, where the month can't be read", [tasksNote(null)], "What it did"], ["none this month", [tasksNote({ tasks: 0 })], "None this month"], ["some that succeeded", [tasksNote({ tasks: 1200, outcomes: { succeededCount: 38 } })], "1,200 this month, 38 succeeded"], ["none that did", [tasksNote({ tasks: 1, outcomes: { succeededCount: 0 } })], "1 this month"],
  ["its model and its cap", [setupNote(builder)], "large \u00b7 $8.00 a task"], ["without a cap", [setupNote({ model: "large" })], "large \u00b7 no cap"], ["without a model", [setupNote({})], "No model yet"], ["retired, without one", [setupNote({ retiredAt: "2026-12-20T10:00:00Z" })], "As it was"],
]));

test("nth", () => assert.deepEqual([1, 4, 10, 11, 12, 13, 21, 22, 23, 111, 1001].map(nth), ["first", "fourth", "tenth", "11th", "12th", "13th", "21st", "22nd", "23rd", "111th", "1,001st"]));

test("taskStory", (t) => cases(t, (...asked) => taskStory(...asked).join(""), [
  ["on an issue it holds, in an epic", [{ ...review, issue: onIssue }, { ...issue, epic: { identifier: "KF-60" } }, { assignedBy: theo }], "Its fourth task on KF-61, which Theo assigned it in epic KF-60. It may do no more than Theo may."],
  ["on one whose work can't be read", [{ ...review, issue: onIssue }, null, null], "Noa gave it this task on KF-61. It may do no more than they may."],
  ["asked on an issue", [{ ...review, kind: "issue_chat", issue: onIssue }, issue, { assignedBy: theo }], "Noa asked for it on KF-61. It may do no more than they may."],
  ["asked in a conversation", [{ ...review, kind: "chat" }], "Noa asked for it. It may do no more than they may."], ["of nobody who is left", [{ ...review, assignedBy: undefined }], ""],
  ["of a job", [{ ...review, kind: "job", run: 88, assignedBy: { displayName: "nightly" } }], "The task of run #88, which the job nightly started."], ["of a job that is gone", [{ kind: "job", run: 88 }], "The task of run #88."],
  ["of a run that is gone", [{ kind: "job", assignedBy: { displayName: "nightly" } }], "The task of a run that is gone, which the job nightly started."], ["of a run and a job that are gone", [{ kind: "job" }], "The task of a run that is gone."],
]));

test("issueStory", (t) => {
  const says = (drive, work, more) => issueStory({ ...issue, drive, ...more }, work).join("");
  return cases(t, says, [
    ["a plan", [{ state: "needs_you", needs: "approval" }, { assignedBy: noa }], "Noa assigned it. Nothing starts until its plan gets a yes."],
    ["a question, in an epic", [{ state: "needs_you", needs: "answer" }, { assignedBy: noa }, { epic: { identifier: "KF-60" } }], "Noa assigned it in epic KF-60. It asked a question, and goes on once somebody answers it."],
    ["stopped, its work unread", [{ state: "needs_you", needs: "resume" }, null], "Its task ended before the work was done. It goes on once somebody lets it."],
    ["paused by somebody", [{ state: "working", paused: true }, { assignedBy: noa, pausedBy: theo }], "Noa assigned it. Theo paused it, and it starts nothing until somebody lets it go on."],
    ["paused by somebody gone", [{ state: "working", paused: true }, {}], "It is paused, and starts nothing until somebody lets it go on."], ["asleep", [{ state: "asleep" }, {}], "It ended its last task with nothing left to do."],
  ]);
});

// stopsOf are stops as a line says them: each its state, its word and its note.
const stopsOf = (stops) => stops.map(({ state, word, note }) => [state, word, note].filter(Boolean).join(" | "));

test("taskStops", (t) => {
  const given = { ...review, createdAt: "2026-12-20T10:00:00Z", startedAt }, ends = "next | Ends | and says what it did";
  return cases(t, (task) => stopsOf(taskStops({ ...given, ...task }, now)), [
    ["one that waits", [{ state: "queued" }], ["done | Given | Dec 20, by Noa", "next | Waits to start | Its turn comes", ends]], ["one at work, asked for", [{ kind: "chat", assignedBy: undefined }], ["done | Asked | Dec 20", "agent | Works | for 6 min", ends]],
    ["one that asks", [{ state: "waiting", kind: "job" }], ["done | Started | Dec 20, by Noa", "needs-you | Asks | Waits for the answer", ends]],
  ]);
});

test("driveStops", (t) => {
  const plans = (state, number = 1) => ({ plans: [{ number, state }] }), assigned = "done | Assigned | Dec 20, by Noa", done = "next | Done";
  const says = (drive, task) => stopsOf(driveStops({ createdAt: "2026-12-20T10:00:00Z", assignedBy: noa, plans: [], state: "working", ...drive }, task, now)), running = { state: "running", startedAt };
  return cases(t, says, [
    ["planning", [{ state: "working" }, running], [assigned, "agent | Plans | for 6 min", "next | Works | Once its plan has a yes", done]], ["before its plan", [{}], [assigned, "agent | Plans | Waits to start", "next | Works | Once its plan has a yes", done]],
    ["a plan that waits", [{ state: "needs_you", needs: "approval", ...plans("waiting", 2) }], [assigned, "needs-you | Plans | Version 2 waits for a yes", "next | Works | Once its plan has a yes", done]],
    ["at work", [plans("approved"), running], [assigned, "done | Plans | Version 1, approved", "agent | Works | for 6 min", done]], ["between two tasks", [plans("approved")], [assigned, "done | Plans | Version 1, approved", "agent | Works | Waits to start", done]],
    ["a question", [{ state: "needs_you", needs: "answer", ...plans("approved") }], [assigned, "done | Plans | Version 1, approved", "needs-you | Works | Waits for an answer", done]],
    ["stopped as it planned", [{ state: "needs_you", needs: "resume" }], [assigned, "failed | Plans | Stopped before it was done", "next | Works | Once its plan has a yes", done]],
    ["done without a plan", [{ state: "asleep" }], [assigned, "done | Plans", "done | Works", "done | Done | Nothing left to do"]],
  ]);
});

test("spentFacts", (t) => cases(t, (...asked) => spentFacts(...asked).map((parts) => parts.join("")), [
  ["a task of an issue, against its cap", [{ state: "running", spentUSD: "1.12", cap: "8.00", issue: onIssue }, { spentUSD: "4.02" }], ["This task $1.12 of $8.00", "The issue $4.02"]],
  ["a task without a cap", [{ state: "running", spentUSD: "0" }, null], ["This task $0.00"]], ["one that waits", [{ state: "queued", spentUSD: "0", issue: onIssue }, { spentUSD: "0" }], []], ["an issue at rest", [null, { spentUSD: "7.3" }], ["The issue $7.30"]],
]));

test("deedOf", (t) => {
  const call = (name, args, running) => [{ kind: "call", call: { name, arguments: args } }, running];
  return cases(t, (step, running) => { const { verb, what, isCode, glyph } = deedOf(step, running); return [verb, what, Boolean(isCode), glyph]; }, [
    ["a thought", [{ kind: "think", text: "\n## The clock\nis Go's" }], ["Thought", "The clock", false, "brain"]], ["what it says", [{ kind: "say", text: "Done." }], ["Said", "Done.", false, "sparkles"]],
    ["a command, while it runs", call("shell", { command: "go test \\\n  ./..." }, true), ["Running", "go test \\ ./...", true, "square-terminal"]], ["a file it read", call("read", { filePath: "a.go" }), ["Read", "a.go", true, "file-text"]],
    ["a search", call("grep", { pattern: "clock", path: "db" }), ["Searched for", "clock", true, "search"]], ["an edit", call("edit", { filePath: "a.go", oldString: "a" }), ["Edited", "a.go", true, "pencil"]],
    ["a helper", call("subagent", { agent: "explore", description: "find the callers", prompt: "Look" }, true), ["A helper is on", "find the callers", false, "bot"]],
    ["its end", call("finish", { summary: "Two parts" }), ["Finished", "", false, "circle-check"]], ["a question", call("ask", { question: "Which\nclock?" }), ["Asked", "Which", false, "message-square"]],
    ["Cobranch's tool, by name", call("read_thread", { threadID: "t1" }), ["Read", "thread t1", false, "file-text"]],
    ["Cobranch's tool, through the one that calls them", call("cobranch", { tool: "post_branch_message", input: { body: "Fixed" } }), ["Sent", "branch message Fixed", false, "message-square"]],
    ["a tool nobody knows", call("weather", { city: "Haifa" }), ["Called", "weather Haifa", false, "wrench"]], ["one without a name", call(undefined, undefined), ["Called", "a tool", false, "wrench"]],
  ]);
});

test("issueStands", (t) => {
  const says = (drive, task) => issueStands({ ...issue, drive }, task && { startedAt: new Date(Date.now() - 360000).toISOString(), ...task });
  return cases(t, says, [
    ["a plan to read", [{ state: "needs_you", needs: "approval" }], "Its plan waits for a yes"], ["a question", [{ state: "needs_you", needs: "answer" }], "It asked a question"], ["stopped", [{ state: "needs_you", needs: "resume" }], "It stopped before it was done"],
    ["paused", [{ state: "working", paused: true }], "Starts nothing until it goes on"], ["asleep", [{ state: "asleep" }], "Nothing left to do on it now"],
    ["at work", [{ state: "working" }, { state: "running" }], "At work, for 6 min"], ["asking in its task", [{ state: "working" }, { state: "waiting" }], "Waits for an answer"], ["between two tasks", [{ state: "working" }], "Its next task waits to start"],
    ["planning", [{ state: "planning" }, { state: "running" }], "Writing its plan, for 6 min"], ["before it plans", [{ state: "planning" }], "Its plan is next"],
  ]);
});

test("why it holds an issue, and how a task came to it", (t) => cases(t, (parts) => parts.join(""), [
  ["in an epic", [placedBy({ ...issue, epic: { identifier: "KF-60" } }, { assignedBy: noa })], "In epic KF-60"], ["assigned", [placedBy(issue, { assignedBy: noa })], "Assigned by Noa"], ["not known", [placedBy(issue, null)], ""],
  ["given", [taskGiven(review)], "From Noa"], ["asked", [taskGiven({ ...review, kind: "issue_chat" })], "Asked by Noa"], ["asked in the viewer's private conversation", [taskGiven({ ...review, private: true })], "Asked by Noa"],
  ["asked in another's", [taskGiven({ private: true, title: "" })], "Asked in private"], ["a job's", [taskGiven({ kind: "job", title: "x", run: 88, assignedBy: { displayName: "nightly" } })], "nightly #88"], ["a job's that is gone", [taskGiven({ kind: "job", title: "x", run: 88 })], "Run #88"], ["nobody's", [taskGiven({ title: "x" })], ""],
]));

test("taskEnded", () => assert.deepEqual([{ state: "failed", capReached: true }, { state: "failed" }, { state: "cancelled", capReached: true }].map((task) => taskEnded(task, "Failed")), ["Ended at its cap", "Failed", "Failed"]));

test("monthOutcomes", (t) => {
  const outcomes = (succeededCount, failedCount, cappedCount, cancelledCount, activeCount) => ({ succeededCount, failedCount, cappedCount, cancelledCount, activeCount });
  return cases(t, (tasks, of) => monthOutcomes({ tasks, outcomes: of }), [
    ["none", [0], "No task this month."], ["not counted", [2], "2 tasks this month."], ["one", [1, outcomes(1, 0, 0, 0, 0)], "1 task this month: 1 succeeded."],
    ["of each kind", [42, outcomes(36, 3, 1, 1, 2)], "42 tasks this month: 36 succeeded, 3 failed, 1 of them at the cap, 1 was cancelled and 2 go on."], ["all that failed at the cap", [4, outcomes(0, 2, 2, 2, 0)], "4 tasks this month: 2 failed at the cap and 2 were cancelled."],
  ]);
});
