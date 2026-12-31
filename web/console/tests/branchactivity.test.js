// Tests of a branch's activity (lib/branchactivity.js) on its page: the results of its reviews, the comments of each, where one
// of them has a card of its own, what shows only the open ones, and how the activity goes on from one stop's page to the next.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, settled } from "./support/review.js";
import { archivedFrom, archivedPageOf, branchPageOf, dana, head, mainOf, member, noa, omer, since, stoppedAt, visitor } from "./support/branch.js";

const critic = { id: "01a2c93a-9b33-7efd-b206-bffc289da36a", displayName: "Critic", username: "critic" }, older = "e41b6a2".padEnd(40, "0");
const said = (id, author, words, answers) => ({ id, version: 1, author, body: words, html: `<p>${words}</p>`, createdAt: since, ...(answers ? { answeredMessageID: answers } : null) });
const minute = (n) => new Date(Date.parse(since) + n * 60000).toISOString();
// comment is a comment that the review of reviewID left on line startLine of file path, and talk a message of the branch's.
const comment = (id, n, path, startLine, messages, fields) => ({ id: "e-" + id, type: "review_comment", at: minute(n), thread: { id, version: 1, createdAt: since, startedBy: critic, reviewID: "r1", anchor: { sha: head, path, startLine, endLine: startLine }, messages, ...fields } });
const talk = (id, n, ...messages) => ({ id: "e-" + id, type: "message", at: minute(n), thread: { id, version: 1, createdAt: since, startedBy: dana, messages } });
const review = (fields) => ({ id: "e-r1", type: "review", at: minute(5), review: { id: "r1", sha: head, state: "changes_requested", body: "It loses pushes.", html: "<p>It loses pushes.</p>", reviewer: critic, reviewerKind: "agent", byPerson: false, submittedAt: minute(5), ...fields } });
const ran = { id: "a1", type: "action", at: minute(1), actor: { id: "j1", displayName: "build" }, event: { kind: "run.ended", sha: head, run: { number: 7, state: "succeeded" } } };
const answered = comment("t1", 9, "src/worker.go", 141, [said("m1", critic, "Write the graph first."), said("m2", omer, "Agreed.", "m1")]);
const unanswered = comment("t2", 5, "src/worker_test.go", 88, [said("m3", critic, "No test covers this.")]);
const settledOne = comment("t3", 5, "src/queue.go", 12, [said("m4", critic, "This name says how it is used.")], { resolvedAt: minute(8), resolvedBy: omer });
const entries = [answered, settledOne, unanswered, review(), talk("t4", 2, said("m5", dana, "When does it ship?")), ran];
const timelineOf = (list) => ({ entries: list, updatesCursor: "c", counts: { types: ["message", "review_comment", "review", "action", "change"].map((type) => ({ type, entryCount: list.filter((e) => e.type === type).length })), authors: [], keptCount: list.length, openCommentCount: 2 } });
const answers = { "/timeline": timelineOf(entries), "/blob": { path: "src/worker.go", text: "a\n".repeat(200) } }, moderator = { ...member, allowed: [...member.allowed, "messages.moderate"] };

const wordsOf = (el) => el?.textContent.replace(/\s+/g, " ").trim() ?? null;
// shownIn are the entries that page shows, each by what it is, its place or its first words.
const shownIn = ({ page }) => page.querySelectorAll(".activity-entry").map((el) => (el.querySelector(".activity-review") ? "result" : el.querySelector(".thread-resolved") ? "resolved " + wordsOf(el.querySelector(".thread-resolved-words > code"))
  : el.querySelector(".thread-place-name") ? "comment " + wordsOf(el.querySelector(".thread-place-name")) : wordsOf(el.querySelector(".message-body") ?? el.querySelector(".activity-line-words"))));
const rowsIn = ({ page }) => page.querySelectorAll(".activity-comment").map((el) => [wordsOf(el.querySelector(".activity-comment-place > code")), wordsOf(el.querySelector(".activity-comment-place > span")), wordsOf(el.querySelector(".activity-comment-text"))]);
const reads = () => api.reads.filter((path) => path.includes("/timeline")).map((path) => path.replace("/v1/orgs/acme/repos/web/", ""));

test("a review's comments are rows of its result, and one that somebody answered has a card of its own", async () => {
  const page = await branchPageOf(stoppedAt("review"), { viewer: moderator, answers });
  assert.deepEqual(shownIn(page), ["comment src/worker.go", "result", "When does it ship?", "build passed on 9f3c2e1"]);
  assert.deepEqual(rowsIn(page), [["worker.go:141", "1 reply", "Write the graph first."], ["worker_test.go:88", "No reply yet", "No test covers this."], ["queue.go:12", "Resolved", "This name says how it is used."]]);
  assert.match(wordsOf(page.page.querySelector(".activity-review")), /^Critic ?Agent.*Reviewed 9f3c2e1Changes requestedIt loses pushes\.3 comments, 2 open/);
  const [card] = page.page.querySelectorAll(".activity-entry");
  assert.match(wordsOf(card), /src\/worker\.goLine 141, reviewed at 9f3c2e1Open/);
  assert.deepEqual(page.page.querySelectorAll(".activity-entry").map((el) => el.querySelectorAll("button").some((button) => wordsOf(button) === "Resolve")), [true, false, false, false], "a message isn't resolved");
});

test("a press on a row opens the comment, folded or not", async () => {
  const page = await branchPageOf(stoppedAt("review"), { answers });
  for (const n of [1, 2]) {
    page.page.querySelectorAll(".activity-comment")[n].click();
    await settled();
  }
  assert.deepEqual(shownIn(page), ["comment src/worker.go", "resolved queue.go:12", "comment src/worker_test.go", "result", "When does it ship?", "build passed on 9f3c2e1"]);
  assert.equal(page.page.querySelector(".thread-resolved button").getAttribute("aria-expanded"), "true");
});

test("Hide puts a comment opened from its row back there, resolved or not", async () => {
  for (const [n, name] of [[1, "worker_test.go:88"], [2, "queue.go:12"]]) {
    const page = await branchPageOf(stoppedAt("review"), { answers }), before = shownIn(page);
    page.page.querySelectorAll(".activity-comment")[n].click();
    await settled();
    assert.equal(shownIn(page).length, before.length + 1);
    await page.press("Hide");
    assert.deepEqual(shownIn(page), before);
    assert.equal(wordsOf(document.activeElement.querySelector(".activity-comment-place > code")), name, "the focus goes back to the row");
    page.page.querySelectorAll(".activity-comment")[n].click();
    await settled();
    assert.equal(shownIn(page).length, before.length + 1, "the row opens it again");
  }
});

test("a comment with a card of its own has no Hide, answered or without its review", async () => {
  const hides = ({ page }) => page.querySelectorAll(".activity-entry button").filter((button) => wordsOf(button) === "Hide").length;
  const page = await branchPageOf(stoppedAt("review"), { answers });
  page.page.querySelector(".activity-comment").click();
  await settled();
  assert.equal(hides(page), 0);
  assert.equal(hides(await branchPageOf(stoppedAt("review"), { search: "?types=review_comment&open=true", answers: { ...answers, "/timeline": timelineOf([answered, unanswered]) } })), 0);
});

test("a review of an older head", async (t) => {
  for (const [name, state, pill, note] of [["an approval counts no more", "approved", "No longer counts", "Approved, before 9f3c2e1 was pushed."], ["nor a request for changes", "changes_requested", "No longer counts", "Asked for changes, before 9f3c2e1 was pushed."], ["one without a verdict never did", "neutral", "Commented", null]]) await t.test(name, async () => {
    const { page } = await branchPageOf(stoppedAt("review"), { answers: { "/timeline": timelineOf([review({ sha: older, state })]) } });
    assert.deepEqual([wordsOf(page.querySelector(".activity-review .pill")), wordsOf(page.querySelector(".activity-review-note"))], [pill, note]);
  });
});

test("only the open comments, in the address too", async () => {
  const page = await branchPageOf(stoppedAt("review", { stops: { review: { openThreadCount: 2 } } }), { answers });
  Object.assign(api.answers, { "/timeline": timelineOf([answered, unanswered]) });
  await page.press("Show the 2 open comments");
  assert.deepEqual(shownIn(page), ["comment src/worker.go", "comment src/worker_test.go"], "without its review's result, each has its card");
  assert.match(api.address, /\?types=review_comment&open=true$/);
  assert.deepEqual(reads().filter((path) => !path.includes("/updates")), ["branches/feature%2Fx/timeline?counts=true", "branches/feature%2Fx/timeline?types=review_comment&open=true&counts=true"]);
});

test("a comment resolved among the open ones leaves them", async () => {
  const resolved = { ...answered.thread, version: 2, resolvedAt: minute(10), resolvedBy: dana };
  const page = await branchPageOf(stoppedAt("review"), { viewer: moderator, search: "?types=review_comment&open=true", answers: { ...answers, "/timeline": timelineOf([answered, unanswered]), "/chat/threads/t1": resolved } });
  await page.press("Resolve");
  assert.deepEqual(shownIn(page), ["comment src/worker_test.go"]);
  assert.equal(wordsOf(document.activeElement), "Activity");
});

test("what somebody wrote, of what nobody writes", async () => {
  const { page } = await branchPageOf(stoppedAt("review"), { search: "?types=action&authors=" + critic.id, answers: { "/timeline": { ...timelineOf([]), counts: { ...timelineOf([]).counts, authors: [{ author: critic, entryCount: 0 }] } } } });
  assert.match(wordsOf(page.querySelector(".page-activity")), /Critic wrote nothing on #7\./);
});

test("the activity goes on from one stop's page to the next, and starts anew on another branch's", async () => {
  const b = stoppedAt("review"), first = await branchPageOf(b, { answers }), el = first.page.querySelector(".page-activity").firstElementChild;
  const next = await branchPageOf(b, { answers, search: "?tab=push", again: true });
  assert.equal(next.page.querySelector(".page-activity").firstElementChild, el);
  assert.deepEqual([reads(), next.page.querySelectorAll(".activity-tabs").length], [[], 1]);
  const other = await branchPageOf({ ...b, id: "b8", name: "other" }, { answers, again: true });
  assert.notEqual(other.page.querySelector(".page-activity").firstElementChild, el);
});

test("main and an archived branch have theirs", async () => {
  await branchPageOf(mainOf(), { answers });
  assert.equal(reads()[0], "branches/main/timeline?counts=true");
  const page = await archivedPageOf(archivedFrom(stoppedAt("review")), { answers });
  assert.deepEqual([reads()[0], page.page.querySelectorAll(".composer-text").length], ["archived-branches/b7/timeline?counts=true", 1]);
});

test("who may only read it is told so", async () => {
  const wordsFor = async (viewer) => {
    const { page } = await branchPageOf(stoppedAt("checks"), { viewer, answers });
    return [page.querySelectorAll(".composer-text").length, wordsOf(page.querySelector(".page-activity")).match(/Members of Acme write here\.|Writing here takes the permission to post messages in web\./)?.[0]];
  };
  assert.deepEqual(await wordsFor(visitor), [0, "Members of Acme write here."]);
  assert.deepEqual(await wordsFor({ ...member, viewer: noa, allowed: [] }), [0, "Writing here takes the permission to post messages in web."]);
});
