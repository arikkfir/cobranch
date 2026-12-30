// Tests of what the pages of an organization's agents say (lib/sentences/agents.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { agentShare, agentsNow, askWords, beforeTask, declaredLimit, declaredNow, declaredRetired, didWords, doneWords, firstLine, holdsWords, lastDay, modelShare, monthWords, nowOf, ofRepositories, planTask, retiredOnes, waitingWords, workTitle } = await import("../public/assets/lib/sentences/agents.js");

const needs = (planCount = 0, questionCount = 0, stoppedCount = 0) => ({ planCount, questionCount, stoppedCount });
// cases runs each of rows, a name, what a sentence is asked with and what it says, as a test of its own.
const cases = (t, says, rows) => Promise.all(rows.map(([name, asked, want]) => t.test(name, () => assert.deepEqual(says(...asked), want))));

test("agentsNow", (t) => cases(t, (agentCount, workingCount, waits, retiredCount = 0) => agentsNow({ agentCount, workingCount, retiredCount }, waits), [
  ["no agent", [0, 0, needs()], ["No agents yet.", "An agent is a member that works. It gets a role like anyone, and its work is reviewed like anyone\u2019s.", false]],
  ["none but a retired one", [0, 0, needs(), 1], ["No agent works here now.", "An agent is a member that works. It gets a role like anyone, and its work is reviewed like anyone\u2019s.", false]],
  ["one at work", [1, 1, needs()], ["One agent. It is working.", "", false]],
  ["one at rest", [1, 0, null], ["One agent. It isn\u2019t working right now.", "", false]],
  ["some at work, and one plan", [4, 2, needs(1)], ["Four agents. Two are working,", "and one plan waits for a yes.", true]],
  ["one of some at work, and of each need more", [12, 1, needs(2, 2, 2)], ["12 agents. One is working,", "two plans wait for a yes, two ask a question, and two stopped and wait to go on.", true]],
  ["none at work, and two needs", [3, 0, needs(0, 1, 1)], ["Three agents. None is working right now,", "one asks a question, and one stopped and waits to go on.", true]],
  ["what waits isn't said to who can't answer it", [4, 2, null], ["Four agents. Two are working.", "", false]],
]));

test("lastDay", (t) => cases(t, (eventCount, endedCount, failedCount, spentUSD, waits = null) => lastDay({ eventCount, endedCount, failedCount, spentUSD }, waits), [
  ["nothing", [0, 0, 0, 0, needs(1)], ["Nothing in the last 24 hours.", "A task shows here when it is given, starts or ends.", false]],
  ["some ended", [9, 3, 0, 15.584], ["Three tasks ended in 24 hours, for $15.58.", "", false]],
  ["one failed", [9, 3, 1, 2], ["Three tasks ended in 24 hours, for $2.00.", "One of them failed.", false]],
  ["what waits comes before what failed", [9, 1, 1, 0, needs(1, 1)], ["One task ended in 24 hours.", "One plan waits for a yes, and one asks a question.", true]],
  ["none ended yet", [2, 0, 0, 0, needs()], ["No tasks ended in 24 hours.", "", false]],
]));

test("declaredNow", (t) => cases(t, (agentCount, workingCount, waits = null) => {
  const [lead, parts] = declaredNow({ agentCount, workingCount }, waits, "FILE");
  return [lead, parts.map((part) => part.words ?? part).join(""), parts.filter((part) => part.waits).map((part) => part.words)];
}, [
  ["one at work", [1, 1], ["One agent works for this repository alone.", "It is working now. It changes only when main\u2019s FILE does.", []]],
  ["one at rest", [1, 0, needs()], ["One agent works for this repository alone.", "It isn\u2019t working right now. It changes only when main\u2019s FILE does.", []]],
  ["one of three at work", [3, 1], ["Three agents work for this repository alone.", "One is working now. They change only when main\u2019s FILE does.", []]],
  ["none at work, and one plan", [2, 0, needs(1)], ["Two agents work for this repository alone.", "None is working right now, and one plan waits for a yes. They change only when main\u2019s FILE does.", ["and one plan waits for a yes"]]],
  ["two at work, and two needs", [2, 2, needs(1, 1)],
    ["Two agents work for this repository alone.", "Two are working now, one plan waits for a yes, and one asks a question. They change only when main\u2019s FILE does.", ["one plan waits for a yes, and one asks a question"]]],
]));

test("declaredLimit and declaredRetired", () => {
  assert.deepEqual([1, 3].map(declaredLimit), ["It may do no more than the jobs of this repository may.", "Each may do no more than the jobs of this repository may."]);
  assert.deepEqual([1, 2].map(declaredRetired), [["One is retired", "The file no longer declares it, so only its history is left."], ["Two are retired", "The file no longer declares them, so only their history is left."]]);
});

test("ofRepositories", (t) => cases(t, ofRepositories, [
  ["three beside others", [3, true], "Three more belong to one repository each"], ["one beside others", [1, true], "One more belongs to one repository"],
  ["two alone", [2, false], "They belong to one repository each"], ["one alone", [1, false], "It belongs to one repository"],
]));

test("retiredOnes", (t) => cases(t, retiredOnes, [["one", [1], "One agent is retired"], ["two", [2], "Two agents are retired"]]));

const issue = { number: 61, identifier: "KF-61", title: "Rotate API keys" };
const planning = { title: "Plan KF-61 Rotate API keys", issue }, review = { title: "Review of #423" };

test("workTitle and planTask", () => {
  assert.equal(workTitle({ title: "KF-61 Rotate API keys", issue }), "Rotate API keys");
  assert.equal(workTitle(review), "Review of #423");
  assert.deepEqual([planning, { title: "Plan KF-610 Other", issue }, review].map(planTask), [true, false, false]);
});

test("nowOf", (t) => {
  const now = new Date("2026-12-29T10:06:00Z").getTime(), startedAt = "2026-12-29T10:00:00Z", none = { agent: {}, task: null, issue: null, last: null, queuedCount: 0, alsoWorkingCount: 0 };
  const held = (drive, more) => ({ ...issue, drive, ...more });
  return cases(t, (standing) => nowOf({ ...none, ...standing }, now), [
    ["at work on an issue", [{ state: "working", task: { title: "KF-61 Rotate API keys", issue, repositorySlug: "web", startedAt } }], { title: "Rotate API keys", line: "KF-61 \u00b7 web \u00b7 for 6 min" }],
    ["at work on two, with one behind", [{ state: "working", task: { ...review, startedAt }, queuedCount: 1, alsoWorkingCount: 1 }], { title: "Review of #423", line: "For 6 min \u00b7 one more at work \u00b7 one more waits" }],
    ["a repository\u2019s agent at work in it", [{ agent: { repositoryID: "r1" }, state: "working", task: { ...review, repositorySlug: "web", startedAt } }], { title: "Review of #423", line: "For 6 min" }],
    ["queued before two", [{ state: "queued", task: review, queuedCount: 3 }], { title: "Review of #423", line: "Waits to start \u00b7 two more wait" }],
    ["queued alone", [{ state: "queued", task: review, queuedCount: 1 }], { title: "Review of #423", line: "Waits to start" }],
    ["a task that asked", [{ state: "needs_you", task: review }], { title: "Review of #423", line: "Waits for an answer" }],
    ["a plan", [{ state: "needs_you", issue: held({ needs: "approval" }) }], { title: "KF-61 Rotate API keys", line: "Its plan waits for a yes" }],
    ["a question", [{ state: "needs_you", issue: held({ needs: "answer" }) }], { title: "KF-61 Rotate API keys", line: "It asked a question, and waits for the answer" }],
    ["stopped", [{ state: "needs_you", issue: held({ needs: "resume" }) }], { title: "KF-61 Rotate API keys", line: "It stopped before it was done" }],
    ["paused", [{ state: "paused", issue: held({}) }], { title: "KF-61 Rotate API keys", line: "Paused until somebody resumes it" }],
    ["leading an epic", [{ state: "asleep", issue: held({}, { kind: "epic", progress: { issueCount: 5, deliveredCount: 2 } }) }], { title: "Leads KF-61", line: "Rotate API keys \u00b7 2 of 5 issues done" }],
    ["leading an epic without issues", [{ state: "asleep", issue: held({}, { kind: "epic", progress: { issueCount: 0, deliveredCount: 0 } }) }], { title: "Leads KF-61", line: "Rotate API keys" }],
    ["asleep on an issue", [{ state: "asleep", issue: held({}, { kind: "issue" }) }], { title: "KF-61 Rotate API keys", line: "Nothing left to do on it now" }],
    ["free", [{ state: "free", last: planning }], { title: "Nothing right now", line: "Last: Plan KF-61 Rotate API keys" }],
    ["free, and new", [{ state: "free" }], { title: "Nothing right now", line: "No task of late" }],
  ]);
});

test("askWords leads to what waits", (t) => cases(t, askWords, [
  ["a plan", [{ ...issue, drive: { needs: "approval" } }], "Read its plan for KF-61"], ["a question", [{ ...issue, drive: { needs: "answer" } }], "Answer it on KF-61"],
  ["what stopped", [{ ...issue, drive: { needs: "resume" } }], "See why KF-61 stopped"], ["a task on no issue", [null], "Answer it"],
]));

test("a card's figures", () => {
  assert.deepEqual([[3, 1], [1, 0], [0, 2], [0, 1], [0, 0]].map(([heldCount, queuedCount]) => holdsWords({ heldCount, queuedCount })), ["Holds 3 issues", "Holds 1 issue", "Two tasks wait", "One task waits", "Nothing waits"]);
  assert.deepEqual([0, 9].map((doneCount) => doneWords({ doneCount })), ["None done today", "9 done today"]);
  assert.deepEqual([[24, "28.1"], [1, "0"], [0, "0"]].map(([tasks, spentUSD]) => monthWords({ tasks, spentUSD })), ["$28.10 over 24 tasks", "$0.00 over 1 task", "Nothing yet"]);
});

test("didWords", (t) => {
  const agent = { displayName: "Builder" }, noa = { displayName: "Noa" }, of = (kind, task, waiting = null) => [{ kind, waiting, task: { agent, title: "Sort", reason: "", summary: "", ...task } }];
  const did = (verb, more = {}) => ({ who: agent, verb, whom: null, after: "", more: "", ...more });
  return cases(t, didWords, [
    ["given by somebody", of("queued", { assignedBy: noa }), did("gave", { who: noa, whom: agent })], ["given by nobody", of("queued", {}), did("was given")], ["started", of("started", {}), did("started")],
    ["finished, with what it said", of("succeeded", { summary: "## Done.\n\nMore." }), did("finished", { more: "Done." })], ["planned", of("succeeded", planning), did("wrote its plan for")],
    ["asked", of("succeeded", { issue }, { drive: { needs: "answer" } }), did("asked a question on")], ["failed", of("failed", { reason: "The key is gone." }), did("failed on", { more: "The key is gone." })],
    ["failed at its cap", of("failed", { capReached: true, reason: "It reached its cap." }), did("failed on", { after: ", at its cap", more: "It reached its cap." })],
    ["cancelled by somebody", of("cancelled", { cancelledBy: noa }), did("stopped", { after: ": Noa cancelled it", more: "Noa cancelled it." })], ["cancelled by Cobranch", of("cancelled", { reason: "The branch merged." }), did("stopped", { more: "The branch merged." })],
  ]);
});

test("waitingWords say what an issue that waits came to", () => {
  assert.deepEqual(["approval", "answer", "resume"].map((need) => waitingWords({ drive: { needs: need } }).verb), ["wrote its plan for", "asked a question on", "stopped on"]);
});

test("firstLine", (t) => cases(t, firstLine, [
  ["a heading", ["\n## Three left\n\nMore"], "Three left"], ["an item", ["- [x] one\n- two"], "[x] one"], ["a quote of a numbered item", ["> 2. second"], "second"], ["a rule before words", ["---\nWords"], "Words"],
  ["emphasis stays", ["**Done**, all of it"], "**Done**, all of it"], ["no words", ["---\n\n"], ""], ["nothing", [undefined], ""],
]));

test("what a spend went to", () => {
  assert.deepEqual([{ tasks: 24, cap: "8.00" }, { tasks: 1, cap: "5" }, { tasks: 2 }].map(agentShare), ["24 tasks, each up to $8.00", "1 task, up to $5.00", "2 tasks, with no cap"]);
  assert.equal(modelShare({ inputTokens: 5000, cacheReadTokens: 4000, cacheWriteTokens: 1000, outputTokens: 90 }), "5 K tokens read, 4 K of them from the cache \u00b7 90 written, 1 K into the cache");
  assert.equal(modelShare({ inputTokens: 5000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 90 }), "5 K tokens read \u00b7 90 written");
});

test("beforeTask", (t) => cases(t, beforeTask, [
  ["nothing, and no cap", [0, undefined], "Nothing waits before it. Nothing limits what it spends."], ["one", [1, "8.00"], "One task waits before it. It may spend up to $8.00."], ["many", [12, "0.50"], "12 tasks wait before it. It may spend up to $0.50."],
]));
