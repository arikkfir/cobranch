// Tests of a task's page (lib/task.js): what its header, its Notice, its facts and its buttons say in each state, where
// they lead, and that End this task asks before it ends the task. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, sent, settled } from "./support/shell.js";

const { frame } = await import("../public/assets/lib/layout.js");
const { setMe } = await import("../public/assets/lib/state.js");
const { showTask } = await import("../public/assets/lib/task.js");

const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, path = "/orgs/acme/tasks/231";
const ago = (minutes) => new Date(Date.now() - 60000 * minutes - 5000).toISOString();
const noa = { id: "u1", displayName: "Noa", kind: "user", username: "noa" }, agent = { id: "a1", displayName: "Builder", kind: "agent" };
const issue = { id: "i65", number: 65, identifier: "KF-65", title: "Show a run's cost", taskIndex: 4 };
const running = { number: 231, version: 7, title: "Fix the failed check of #424", kind: "assigned", state: "running", agent, assignedBy: noa, issue, repositorySlug: "web", branch: "fix-cost", branchNumber: 424,
  createdAt: ago(7), startedAt: ago(6), spentUSD: "0.74", cap: "8.00", inputTokens: 412806, cacheReadTokens: 371204, cacheWriteTokens: 38115, outputTokens: 9341 };
const ended = { state: "succeeded", endedAt: ago(1) };
setMe({ id: "u2", username: "theo", displayName: "Theo" });

// drawn is the page of the task that running is with more, as a viewer who holds permissions at the organization, and held on its
// issue and its repository, sees it.
async function drawn(more, permissions = [], held = []) {
  Object.assign(answers, { [path]: { ...running, ...more }, [path + "/transcript"]: { entries: [{ seq: 1, kind: "started", createdAt: ago(6) }] },
    "/orgs/acme/issues/65": { viewerPermissions: held }, "/orgs/acme/repos/web": { viewerPermissions: held } });
  const main = frame({ org: null, can: () => false, crumbs: [], subject: null });
  await Promise.race([showTask(org, main, (permission) => permissions.includes(permission), "a1", "231"), settled().then(settled).then(settled)]);
  await settled();
  return main;
}
const wordsOf = (el) => el?.textContent.replace(/\s+/g, " ").trim() ?? null;
// buttonsOf are the buttons and the links that el's actions are, each with the address it leads to.
const buttonsOf = (el) => (el?.querySelectorAll(".button") ?? []).map((button) => wordsOf(button) + (button.getAttribute("href") ? " → " + button.getAttribute("href") : ""));
const factsOf = (main) => Object.fromEntries(main.querySelector(".side-card").querySelectorAll(".fact").map((fact) => [wordsOf(fact.querySelector(".fact-label")), wordsOf(fact.querySelector(".fact-value"))]));

test("a task's page says how it stands in each state", async (t) => {
  const branch = "Open branch → /acme/web/branches/fix-cost", cases = [
    { name: "working", more: {}, word: "Working", story: "Its fourth task on KF-65, which Noa assigned. It has worked for 6 minutes.", buttons: [branch] },
    { name: "working, for one who may end it", more: {}, permissions: ["org.principals.manage"], word: "Working", story: "Its fourth task on KF-65, which Noa assigned. It has worked for 6 minutes.", buttons: [branch, "End this task"] },
    { name: "queued", more: { state: "queued", startedAt: undefined }, word: "Queued", story: "Its fourth task on KF-65, which Noa assigned. It has waited for 7 minutes.", buttons: [branch] },
    { name: "unable to start", more: { state: "queued", startedAt: undefined, startProblem: { stalled: true, reason: "The cluster can't pull an image of its pod", since: ago(7), attemptCount: 0, retryAt: ago(-3) } },
      word: "Can\u2019t start", story: "Its fourth task on KF-65, which Noa assigned. It has waited for 7 minutes.", buttons: [branch], notice: /^It can’t start yetThe cluster can't pull an image of its pod/ },
    { name: "waiting for an answer", more: { state: "waiting", threadID: "t9" }, permissions: ["messages.post", "agents.assign"], word: "Needs you", story: "Its fourth task on KF-65, which Noa assigned. It started 6 minutes ago.",
      buttons: [branch], notice: /^It waits for an answerIt asked in the chat of KF-65, and goes on once somebody answers\.Answer it$/, answers: ["Answer it → /acme/issues/KF-65#thread-t9"] },
    { name: "waiting for an answer that the viewer may not give", more: { state: "waiting", threadID: "t9" }, permissions: ["messages.post"], word: "Waits", story: "Its fourth task on KF-65, which Noa assigned. It started 6 minutes ago.",
      buttons: [branch], notice: /^It waits for an answerIt asked in the chat of KF-65, and goes on once somebody answers\.$/ },
    { name: "waiting for an answer, for one who posts on its repository's issues alone", more: { state: "waiting", threadID: "t9" }, permissions: ["agents.assign"], held: ["issues.read", "messages.post"], word: "Needs you",
      story: "Its fourth task on KF-65, which Noa assigned. It started 6 minutes ago.", buttons: [branch], notice: /somebody answers\.Answer it$/, answers: ["Answer it → /acme/issues/KF-65#thread-t9"] },
    { name: "waiting for an answer, for one who doesn't post on its issue", more: { state: "waiting", threadID: "t9" }, permissions: ["agents.assign"], held: ["issues.read", "issues.write"], word: "Waits",
      story: "Its fourth task on KF-65, which Noa assigned. It started 6 minutes ago.", buttons: [branch], notice: /somebody answers\.$/ },
    { name: "waiting in its branch's chat, for one who posts there", more: { kind: "chat", issue: undefined, state: "waiting", threadID: "t9" }, permissions: ["agents.assign"], held: ["messages.post"], word: "Needs you",
      story: "Noa asked for it in the chat of #424. It started 6 minutes ago.", buttons: [branch], notice: /^It waits for an answerIt asked in the chat of #424, and goes on once somebody answers\.Answer it$/, answers: ["Answer it → /acme/web/branches/fix-cost#thread-t9"] },
    { name: "waiting in private", more: { state: "waiting", private: true }, word: "Waits", story: "You asked for it in private, so only you read it. It started 6 minutes ago.", buttons: [branch], notice: /It asked in your private conversation, and goes on once you answer\.$/, answers: [] },
    { name: "finished", more: { ...ended, summary: "Pushed 2f81c07." }, word: "Finished", story: "Its fourth task on KF-65, which Noa assigned. It worked for 5 minutes.", buttons: [branch], notice: /^FinishedPushed 2f81c07\.$/ },
    { name: "failed", more: { ...ended, state: "failed", reason: "Timed out after 30m0s." }, word: "Failed", story: "Its fourth task on KF-65, which Noa assigned. It worked for 5 minutes.", buttons: [branch], notice: /^It failedTimed out after 30m0s\. What it pushed stays on its branch\.$/ },
    { name: "at its cap", more: { ...ended, state: "failed", capReached: true, reason: "It spent $8.02, reaching its cap of $8.00 a task." }, word: "Ended at its cap", story: "Its fourth task on KF-65, which Noa assigned. It worked for 5 minutes.",
      buttons: [branch], notice: /^It ended at its capIt spent \$8\.02/ },
    { name: "cancelled", more: { ...ended, state: "cancelled", cancelledBy: noa, reason: "Cancelled" }, word: "Cancelled", story: "Its fourth task on KF-65, which Noa assigned. It worked for 5 minutes.", buttons: [branch], notice: /^Noa ended itWhat it pushed stays on its branch\.$/ },
    { name: "a job's", more: { ...ended, kind: "job", issue: undefined, run: 8841, sha: "2f81c0712345", assignedBy: { id: "j1", displayName: "ci/review", kind: "machine" } }, word: "Finished",
      story: "The task of run #8841, which the job ci/review started. It worked for 5 minutes at 2f81c07.", buttons: ["Open run → /acme/web/runs/8841"] },
  ];
  for (const { name, more, permissions, held, word, story, buttons, notice, answers: replies = [] } of cases) {
    await t.test(name, async () => {
      const main = await drawn(more, permissions, held), header = main.querySelector(".page-header"), said = main.querySelector(".notice");
      assert.deepEqual([wordsOf(header.querySelector(".page-header-title")), wordsOf(header.querySelector(".pill")), wordsOf(header.querySelector(".page-header-story")), buttonsOf(header.querySelector(".page-header-actions"))], [running.title, word, story, buttons]);
      if (notice) assert.match(wordsOf(said), notice); else assert.equal(said, null);
      assert.deepEqual(buttonsOf(said), replies);
    });
  }
});

test("a task's facts", async (t) => {
  const given = { Agent: "Builder", Repository: "web", Started: "6 min ago" }, cases = [
    { name: "on an issue", more: {}, want: { ...given, Kind: "Issue KF-65", Branch: "#424", "Assigned by": "Noa" } },
    { name: "in an issue's chat, before it starts", more: { kind: "issue_chat", state: "queued", startedAt: undefined }, want: { Agent: "Builder", Repository: "web", Kind: "Chat of KF-65", Branch: "#424", "Asked by": "Noa", Queued: "7 min ago" } },
    { name: "a review", more: { ...ended, kind: "review", issue: undefined, assignedBy: agent, sha: "2f81c0712345" }, want: { ...given, Kind: "Review", Branch: "#424", Commit: "2f81c07", "Started by": "Cobranch", Ended: "1 min ago" } },
    { name: "a job's run", more: { ...ended, kind: "job", issue: undefined, run: 8841, sha: "2f81c0712345", assignedBy: { id: "j1", displayName: "ci/review", kind: "machine" } },
      want: { ...given, Kind: "Job run", Run: "ci/review #8841", Commit: "2f81c07", "Started by": "ci/review", Ended: "1 min ago" } },
    { name: "without a repository, from somebody who left", more: { issue: undefined, repositorySlug: undefined, branch: undefined, branchNumber: undefined, assignedBy: undefined }, want: { Agent: "Builder", Kind: "Assigned", "Assigned by": "Someone since gone", Started: "6 min ago" } },
  ];
  for (const { name, more, want } of cases) {
    await t.test(name, async () => {
      const main = await drawn(more);
      assert.equal(wordsOf(main.querySelector(".side-card-title")), "Task #" + running.number);
      assert.deepEqual(factsOf(main), want);
    });
  }
});

test("End this task asks first, and then the page shows the task as it ended", async () => {
  const main = await drawn({}, ["org.principals.manage"]);
  main.querySelector(".page-header-actions").querySelectorAll(".button").at(-1).click();
  const dialog = document.querySelectorAll("dialog").at(-1);
  assert.match(wordsOf(dialog), /End this task\?.*Builder stops where it is\. What it pushed stays on its branch, and its transcript stays here\./);
  assert.deepEqual(sent, []);
  answers[path + "/cancel"] = { ...running, state: "cancelled", endedAt: ago(0), cancelledBy: noa, reason: "Cancelled" };
  dialog.querySelector("form").requestSubmit();
  await settled();
  await settled();
  assert.deepEqual(sent, [["POST", path + "/cancel", undefined]]);
  assert.equal(wordsOf(main.querySelector(".page-header .pill")), "Cancelled");
});
