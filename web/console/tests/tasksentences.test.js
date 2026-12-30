// Tests of what a task's page says (lib/sentences/task.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { endingWords, mayPush, startsItself, taskNotice, taskOrigin, taskStands, taskTime } = await import("../public/assets/lib/sentences/task.js");
const { forTime } = await import("../public/assets/lib/sentences/words.js");

// cases runs each of rows, a name, what a sentence is asked with and what it says, as a test of its own.
const cases = (t, says, rows) => Promise.all(rows.map(([name, asked, want]) => t.test(name, () => assert.deepEqual(says(...asked), want))));
const now = new Date("2026-12-29T10:06:00Z").getTime(), createdAt = "2026-12-29T10:00:00Z", startedAt = "2026-12-29T10:02:00Z";
const noa = { id: "u1", displayName: "Noa" }, agent = { id: "a1", displayName: "Builder" };
const issue = { number: 65, identifier: "KF-65", taskIndex: 4 }, onBranch = { repositorySlug: "web", branch: "fix-cost", branchNumber: 424 };
const task = { agent, assignedBy: noa, kind: "assigned", state: "running", createdAt, startedAt, ...onBranch };
const pod = (reason, more) => ({ startedAt: undefined, state: "queued", startProblem: { reason, ...more } }), stalled = { stalled: true, since: createdAt, attemptCount: 0 };

test("forTime", (t) => cases(t, (seconds) => forTime(createdAt, new Date(createdAt).getTime() + 1000 * seconds), [
  ["no time at all", [0], "a second"], ["seconds", [40], "40 seconds"], ["a minute", [60], "a minute"], ["minutes, whole ones", [6 * 60 + 40], "6 minutes"], ["an hour", [3600], "an hour"],
  ["an hour and a minute", [3660], "an hour and a minute"], ["hours", [2 * 3600 + 300], "2 hours and 5 minutes"], ["a day", [86400], "a day"], ["days", [3 * 86400 + 7200], "3 days"],
]));

test("taskStands", (t) => cases(t, (more, directs = true) => { const { word, tone } = taskStands({ ...task, ...more }, directs); return word + ", " + tone; }, [
  ["queued", [{ state: "queued" }], "Queued, neutral"], ["working", [{}], "Working, ai"], ["finished", [{ state: "succeeded" }], "Finished, success"], ["failed", [{ state: "failed" }], "Failed, danger"],
  ["at its cap", [{ state: "failed", capReached: true }], "Ended at its cap, danger"], ["cancelled", [{ state: "cancelled" }], "Cancelled, neutral"],
  ["with a question for whoever may answer", [{ state: "waiting" }], "Needs you, warning"], ["and for one who may not", [{ state: "waiting" }, false], "Waits, warning"],
  ["with a pod that waits", [pod("The cluster has no node for its pod")], "Queued, neutral"], ["with one that can't start", [pod("The cluster can't pull an image of its pod", stalled)], "Can\u2019t start, warning"],
]));

test("who started a task, and whether it may have pushed", (t) => {
  assert.equal(startsItself({ ...task, assignedBy: agent }), true);
  assert.equal(startsItself(task), false);
  assert.equal(startsItself({ ...task, assignedBy: undefined }), false);
  return cases(t, (more) => mayPush({ ...task, ...more }), [["in a repository", [{}], true], ["before it starts", [{ startedAt: undefined }], false], ["in none", [{ repositorySlug: undefined }], false],
    ["at a commit", [{ sha: "2f81c07" }], false], ["planning", [{ kind: "plan" }], false]]);
});

test("taskOrigin", (t) => cases(t, (more) => taskOrigin({ ...task, ...more }).join(""), [
  ["an issue", [{ issue }], "Its fourth task on KF-65, which Noa assigned."], ["an issue that the agent took by itself", [{ issue, assignedBy: agent }], "Its fourth task on KF-65."],
  ["an issue that somebody who left assigned", [{ issue, assignedBy: undefined }], "Its fourth task on KF-65."],
  ["a branch", [{}], "Noa gave it this task on #424."], ["a branch without a number", [{ branchNumber: undefined }], "Noa gave it this task on fix-cost."],
  ["a repository", [{ branch: undefined, branchNumber: undefined }], "Noa gave it this task in web."], ["nothing", [{ branch: undefined, repositorySlug: undefined }], "Noa gave it this task."],
  ["somebody who left", [{ assignedBy: undefined }], "Someone since gone gave it this task on #424."],
  ["a branch's chat", [{ kind: "chat" }], "Noa asked for it in the chat of #424."], ["a conversation", [{ kind: "chat", branch: undefined }], "Noa asked for it in a conversation."],
  ["an issue's chat", [{ kind: "issue_chat", issue }], "Noa asked for it in the chat of KF-65."], ["the chat of an issue that is gone", [{ kind: "issue_chat" }], "Noa asked for it in the chat of an issue that is gone."],
  ["the viewer's own conversation", [{ private: true, kind: "chat" }], "You asked for it in private, so only you read it."],
  ["a review", [{ kind: "review", assignedBy: agent }], "A review of #424."], ["the review of a branch that is gone", [{ kind: "review", branch: undefined }], "A review of a branch that is gone."],
  ["a job", [{ kind: "job", run: 8841, assignedBy: { displayName: "ci/review" } }], "The task of run #8841, which the job ci/review started."], ["a job's run that is gone", [{ kind: "job", assignedBy: undefined }], "The task of a run that is gone."],
]));

test("taskTime", (t) => cases(t, (more) => taskTime({ ...task, ...more }, {}, now).join(""), [
  ["working", [{}], "It has worked for 4 minutes."], ["queued", [{ state: "queued", startedAt: undefined }], "It has waited for 6 minutes."], ["waiting for an answer", [{ state: "waiting" }], "It started 4 minutes ago."],
  ["ended", [{ state: "succeeded", endedAt: "2026-12-29T10:05:30Z" }], "It worked for 3 minutes."], ["at a commit", [{ kind: "job", state: "succeeded", endedAt: now, sha: "2f81c0712345" }], "It worked for 4 minutes at 2f81c07."],
  ["ended before it started", [{ state: "cancelled", startedAt: undefined, endedAt: now }], "It never started."],
  ["waiting for a node", [pod("The cluster has no node for its pod")], "It has waited for 6 minutes: the cluster has no node for its pod."],
  ["with a reason that starts with a name", [pod("Cobranch couldn't start it")], "It has waited for 6 minutes: Cobranch couldn't start it."],
  ["with a pod that can't start, which its Notice says", [pod("The cluster can't pull an image of its pod", stalled)], "It has waited for 6 minutes."],
  ["working, its new pod waiting for a node", [{ startProblem: { reason: "The cluster has no node for its pod" } }], "It has worked for 4 minutes. The cluster has no node for its pod."],
  ["working at a commit, its new pod waiting", [{ kind: "job", sha: "2f81c0712345", startProblem: { reason: "Its pod waits for the cluster" } }], "It has worked for 4 minutes at 2f81c07. Its pod waits for the cluster."],
  ["waiting for an answer, its new pod waiting", [{ state: "waiting", startProblem: { reason: "Its pod waits for the cluster" } }], "It started 4 minutes ago. Its pod waits for the cluster."],
  ["working, its new pod unable to start, which its Notice says", [{ startProblem: { reason: "The cluster has no node for its pod", ...stalled } }], "It has worked for 4 minutes."],
]));

test("taskNotice", (t) => {
  const says = (more) => {
    const notice = taskNotice({ ...task, ...more }, {}, now);
    return notice && [notice.tone, [notice.title].flat().join(""), [notice.text].flat().join("")];
  };
  const stays = "What it pushed stays on its branch.", ended = { endedAt: now };
  assert.equal(taskNotice({ ...task, state: "waiting" }).asked, true);
  return cases(t, says, [
    ["working", [{}], null], ["queued", [{ state: "queued", startedAt: undefined }], null], ["finished without a word", [{ ...ended, state: "succeeded" }], null],
    ["finished", [{ ...ended, state: "succeeded", summary: "Pushed 2f81c07." }], ["success", "Finished", "Pushed 2f81c07."]],
    ["failed", [{ ...ended, state: "failed", reason: "Timed out after 30m0s." }], ["danger", "It failed", "Timed out after 30m0s. " + stays]],
    ["failed before it could push", [{ ...ended, state: "failed", startedAt: undefined, reason: "branch fix is gone" }], ["danger", "It failed", "Branch fix is gone."]],
    ["at its cap", [{ ...ended, state: "failed", capReached: true, reason: "It spent $8.02, reaching its cap of $8.00 a task." }], ["danger", "It ended at its cap", "It spent $8.02, reaching its cap of $8.00 a task. " + stays]],
    ["ended by somebody", [{ ...ended, state: "cancelled", cancelledBy: noa, reason: "Cancelled" }], ["neutral", "Noa ended it", stays]],
    ["ended by a newer push", [{ ...ended, state: "cancelled", kind: "review", sha: "2f81c07", reason: "A newer push to the branch superseded it." }], ["neutral", "It was cancelled", "A newer push to the branch superseded it."]],
    ["a question on its issue", [{ state: "waiting", issue }], ["warning", "It waits for an answer", "It asked in the chat of KF-65, and goes on once somebody answers."]],
    ["a question on its branch", [{ state: "waiting" }], ["warning", "It waits for an answer", "It asked in the chat of #424, and goes on once somebody answers."]],
    ["a question in a conversation", [{ state: "waiting", branch: undefined }], ["warning", "It waits for an answer", "It asked in its conversation, and goes on once somebody answers."]],
    ["a question in private", [{ state: "waiting", private: true, issue }], ["warning", "It waits for an answer", "It asked in your private conversation, and goes on once you answer."]],
  ]);
});

test("taskNotice of a task that can't start", () => {
  const { tone, title, text } = taskNotice({ ...task, ...pod("The cluster can't pull an image of its pod", stalled) }, {}, now);
  assert.deepEqual([tone, title], ["warning", "It can\u2019t start yet"]);
  assert.match(text, /^The cluster can't pull an image of its pod/);
});

test("endingWords", (t) => cases(t, (more) => endingWords({ ...task, ...more }), [
  ["one that may have pushed", [{}], "Builder stops where it is. What it pushed stays on its branch, and its transcript stays here."],
  ["one that didn't start", [{ startedAt: undefined }], "Builder stops where it is. Its transcript stays here."],
]));
