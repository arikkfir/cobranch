// Tests of what the rows of a branch's page say (lib/sentences/branchrows.js).
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { checksIn, environmentRow, holdingReview, liveNote, openCommentsSaid, passedOf, reviewersIn } from "../public/assets/lib/sentences/branchrows.js";

const head = "9f3c2e1".padEnd(40, "0"), merge = "050b646".padEnd(40, "0"), older = "e41b6a2".padEnd(40, "0");
const ago = (minutes, seconds = 0) => new Date(Date.now() - (minutes * 60 + seconds) * 1000).toISOString();
// said is parts as one string: code in backticks, and what opens something in brackets, with what it opens.
const said = (parts) => parts && parts.map((part) => (part.code !== undefined ? "`" + part.code + "`" : part.words !== undefined ? "[" + part.words + "](" + part.opens + " " + part.number + ")" : part)).join("");

// delivery is one of environment's, which delivered head 14 minutes ago in 22 seconds, changed by more.
const delivery = (more) => ({ number: 7, kind: "deliver", trigger: "push", state: "succeeded", sha: head, queuedAt: ago(15), startedAt: ago(14, 22), endedAt: ago(14), ...more });
const environment = ({ latestDelivery = {}, ...more } = {}) => ({ id: "e1", target: { displayName: "preview" }, branch: "feature/x", url: "https://kf-412.preview.test/", revision: head, state: "sync", sync: "synced", health: "healthy", paused: false, latestDelivery: latestDelivery && delivery(latestDelivery), ...more });
const address = "`kf-412.preview.test`";

const rows = [
  { name: "delivered", e: environment(), title: "Preview, delivered 14 minutes ago in 22 seconds", note: address },
  { name: "looked at since", e: environment({ latestDelivery: { kind: "resync", trigger: "resync" } }), title: "Preview runs `9f3c2e1`", note: address },
  { name: "with no address", e: environment({ url: undefined }), title: "Preview, delivered 14 minutes ago in 22 seconds", note: "It has no address" },
  { name: "main's", e: environment({ target: { displayName: "production" }, branch: "main", latestDelivery: { kind: "resync" } }), isLive: true, title: "Production runs `9f3c2e1`", note: address },
  { name: "being applied", e: environment({ url: undefined, revision: older, latestDelivery: { state: "applying", endedAt: undefined } }), title: "Preview, applying its manifests", note: "It has no address" },
  { name: "being rendered, which says what it does", e: environment({ latestDelivery: { state: "rendering", reason: "Copying images", endedAt: undefined } }), title: "Preview, copying images", note: address },
  { name: "with a time to go", e: environment({ latestDelivery: { state: "applying", queuedAt: ago(1), startedAt: ago(0, 20), endedAt: undefined, estimate: { waitSeconds: 5, runSeconds: 135 } } }), title: "Preview, applying its manifests", note: "About 2 min left" },
  { name: "failed, to be tried again", e: environment({ state: "drift", failureReason: "a pod never became ready", retryAt: new Date(Date.now() + 90_000).toISOString(), latestDelivery: { state: "failed" } }), title: "Preview failed to take `9f3c2e1`", note: "A pod never became ready. It tries again in 2 minutes." },
  { name: "failed for good", e: environment({ state: "error", latestDelivery: { state: "failed" } }), title: "Preview failed to take `9f3c2e1`", note: "Nothing tries it again until someone delivers it, or pushes a fix." },
  { name: "paused behind a push", e: environment({ paused: true, state: "paused", sync: "out_of_sync" }), title: "Preview is paused", note: "A push waits until it resumes." },
  { name: "paused", e: environment({ paused: true, state: "paused" }), title: "Preview is paused", note: "It keeps `9f3c2e1` until it resumes." },
  { name: "waiting for a member", e: environment({ revision: undefined, latestDelivery: { state: "waiting", endedAt: undefined } }), title: "Preview waits to take `9f3c2e1`", note: "Waits for a member to start it." },
  { name: "queued", e: environment({ latestDelivery: { state: "queued", reason: "waiting for ci/build", endedAt: undefined } }), title: "Preview takes `9f3c2e1` next", note: "Waiting for ci/build." },
  { name: "queued with nothing to say", e: environment({ latestDelivery: { state: "queued", endedAt: undefined } }), title: "Preview takes `9f3c2e1` next", note: "It waits its turn." },
  { name: "that can't start", e: environment({ latestDelivery: { state: "queued", startProblem: { stalled: true, reason: "no room for its pod" }, endedAt: undefined } }), title: "Preview can’t take `9f3c2e1` yet", note: "No room for its pod." },
  { name: "new", e: environment({ revision: undefined, latestDelivery: null }), title: "Preview holds nothing yet", note: "Its first delivery hasn’t started." },
  { name: "being deleted", e: environment({ latestDelivery: { kind: "teardown", state: "deleting" } }), title: "Preview is being deleted", note: "Deletes everything it holds." },
  { name: "drifted", e: environment({ state: "drift" }), title: "Preview has drifted", note: "It differs from what feature/x renders." },
  { name: "degraded", e: environment({ health: "degraded" }), title: "Preview runs `9f3c2e1`, and is degraded", note: address },
  { name: "with a part missing", e: environment({ health: "missing" }), title: "Preview runs `9f3c2e1`, and part of it is missing", note: address },
  { name: "starting", e: environment({ health: "progressing" }), title: "Preview runs `9f3c2e1`, and is starting", note: address },
  { name: "in dry mode", e: environment({ dryRun: true, latestDelivery: { dryRun: true, reason: "dry run: 2 objects would change" } }), title: "Preview compares `9f3c2e1`, and applies nothing", note: "2 objects would change." },
];
test("the row of an environment", async (t) => {
  for (const { name, e, isLive, title, note } of rows) await t.test(name, () => {
    const row = environmentRow(e, { isLive });
    assert.deepEqual([said(row.title), said(row.note)], [title, note]);
  });
});

test("how main's environments stand with a branch", () => {
  const production = environment({ target: { displayName: "production" }, branch: "main", revision: older }), withMerge = { ...production, revision: merge };
  const merged = (state) => ({ status: "merged", stops: { live: { state } } }), open = (state) => ({ status: "ready", stops: { live: { state } } });
  const cases = [[open("skipped"), [], "This stop is skipped"], [open("not_started"), [production], "Takes it after the merge"], [open("not_started"), [production, production], "They take it after the merge"],
    [merged("skipped"), [], "This stop is skipped"], [merged("done"), [], "Delivered"], [merged("done"), [withMerge], "Runs `050b646`, the merge"], [merged("done"), [{ ...production, revision: head }], "Runs the merge"], [merged("done"), [withMerge, withMerge], "All of them run the merge"],
    [merged("running"), [production], "Takes `050b646`, the merge"], [merged("running"), [production, production], "They take `050b646`, the merge"], [merged("failed"), [production], "Still runs `e41b6a2`"], [merged("waiting"), [production], "Still runs `e41b6a2`"]];
  for (const [b, environments, want] of cases) assert.equal(said(liveNote(b, environments, merge)), want);
  assert.equal(said(liveNote(merged("running"), [production], undefined)), "Takes the merge");
});

const run = (name, state, number = 1) => ({ number, state, job: { id: "job-" + name, displayName: name } }), annotation = (name, status = "successful") => ({ name, status });
test("the checks of a commit, in their order", () => {
  const order = (input, options) => checksIn(input, options).map((c) => c.name + (c.isRequired ? " required" : "") + (c.isManual ? " by hand" : "") + (c.run ? " #" + c.run.number : "") + (c.annotation ? " " + c.annotation.status : ""));
  const requiredNames = ["ci/build", "ci/test", "ci/license"];
  assert.deepEqual(order({ runs: [run("ci/test", "failed", 9), run("ci/build", "succeeded", 8), run("ci/test", "succeeded", 7), run("bench", "running", 6)], annotations: [annotation("ci/test", "failed"), annotation("coverage"), annotation("delivery/preview")], requiredNames, manualJobs: ["load", "bench"] }),
    ["ci/test required #9 failed", "ci/build required #8", "ci/license required", "bench #6", "coverage successful", "load by hand"]);
  assert.deepEqual(order({ runs: [], annotations: [annotation("delivery/production"), annotation("ci/build")] }, { withDeliveries: true }), ["ci/build successful", "delivery/production successful"]);
  assert.deepEqual(order({ runs: [], annotations: [] }), []);
});

test("how many checks passed on a commit without stops", () => {
  const checks = checksIn({ runs: [run("a", "succeeded"), run("b", "running")], annotations: [annotation("c"), annotation("d", "failed")], manualJobs: ["e"] });
  assert.deepEqual(passedOf(checks), { count: 4, passedCount: 2, requiredCount: 0, requiredPassedCount: 0 });
  assert.deepEqual(passedOf(checksIn({ runs: [run("a", "succeeded")], annotations: [], requiredNames: ["a", "b"] })), { count: 2, passedCount: 1, requiredCount: 0, requiredPassedCount: 0 }, "with one that hasn’t started");
});

const reviewer = { id: "a1", displayName: "Reviewer", username: "reviewer" }, noa = { id: "p2", displayName: "Noa Levi", username: "noa" };
const review = (id, principal, state, more) => ({ id, state, body: "", reviewer: principal, byPerson: principal !== reviewer, reviewerKind: principal === reviewer ? "agent" : "user", submittedAt: ago(3), ...more });
const check = (principal, reviewerState, more) => ({ kind: "reviewer", name: principal.username, principalID: principal.id, reviewerKind: principal === reviewer ? "agent" : "user", reviewerState, met: false, ...more });
const task = (state, more) => ({ agent: reviewer, taskNumber: 88, state, ...more });
const branch = ({ reviews = [], state = "waiting", by, ...more } = {}) => ({ name: "x", head, status: "blocked", checks: [], reviewTasks: [], commit: { reviews }, stops: { review: { state, by } }, ...more });
const standing = (b) => reviewersIn(b).map((r) => [r.reviewer?.displayName ?? null, r.isRequired, said(r.says), r.pill.word, r.asks]);

test("how each reviewer stands", async (t) => {
  const cases = [
    { name: "nobody", b: branch(), want: [] },
    { name: "waiting for a member", b: branch({ reviewTasks: [task("waiting")] }), want: [["Reviewer", false, "Its task waits for a member to start it", "Waiting", "Start review"]] },
    { name: "queued", b: branch({ reviewTasks: [task("queued")] }), want: [["Reviewer", false, "It is about to read `9f3c2e1`, in [task #88](task 88)", "Queued", null]] },
    { name: "reading, though it reviewed the head before", b: branch({ reviews: [review("r1", reviewer, "approved")], reviewTasks: [task("running")], checks: [check(reviewer, "running")] }), want: [["Reviewer", true, "It reads `9f3c2e1`, in [task #88](task 88)", "Reading", null]] },
    { name: "failed", b: branch({ reviewTasks: [task("failed", { reason: "the model answered nothing" })] }), want: [["Reviewer", false, "Failed: the model answered nothing, in [task #88](task 88)", "Failed", "Review again"]] },
    { name: "cancelled", b: branch({ reviewTasks: [task("cancelled")] }), want: [["Reviewer", false, "Cancelled, in [task #88](task 88)", "Cancelled", "Review again"]] },
    { name: "with a review", b: branch({ reviews: [review("r1", reviewer, "neutral")], reviewTasks: [task("succeeded")] }), want: [["Reviewer", false, null, "Commented", "Review again"]] },
    { name: "a person's comment, and their approval before it", b: branch({ reviews: [review("r1", noa, "approved"), review("r2", noa, "neutral")] }), want: [["Noa Levi", false, null, "Commented", null]] },
    { name: "a required person and agent who gave none", b: branch({ checks: [check(noa, "unreviewed"), check(reviewer, "unreviewed")] }), want: [["noa", true, "Hasn’t reviewed `9f3c2e1`", "Not yet", null], ["reviewer", true, "It hasn’t read `9f3c2e1`", "Not yet", "Start review"]] },
    { name: "those who can't approve it", b: branch({ checks: [check(noa, "cannot_approve", { reason: "wrote or pushed this head" }), check(reviewer, "not_reviewing"), { kind: "reviewer", name: "ghost", reviewerState: "missing", met: false }] }),
      want: [["ghost", true, "No one has that username.", "Missing", null], ["noa", true, "Wrote or pushed this head.", "Can’t approve", null], ["reviewer", true, "None of its reviewers takes this branch’s push.", "Doesn’t review it", null]] },
    { name: "one since gone", b: branch({ reviews: [review("r1", undefined, "approved")] }), want: [[null, false, null, "Approved", null]] },
    { name: "one since gone, and one after them", b: branch({ reviews: [review("r1", undefined, "approved"), review("r2", noa, "neutral")] }), want: [[null, false, null, "Approved", null], ["Noa Levi", false, null, "Commented", null]] },
  ];
  for (const { name, b, want } of cases) await t.test(name, () => assert.deepEqual(standing(b), want));
});

test("a reviewer's last review is the one that counts", () => {
  const [only] = reviewersIn(branch({ reviews: [review("r1", noa, "approved"), review("r2", reviewer, "approved"), review("r3", noa, "neutral"), review("r4", noa, "approved")] }));
  assert.equal(only.review.id, "r4");
});

test("a username nobody has takes no review of someone since gone", () => {
  const b = branch({ reviews: [review("r1", undefined, "approved")], checks: [{ kind: "reviewer", name: "ghost", reviewerState: "missing", met: false }] });
  assert.deepEqual(reviewersIn(b).map((r) => [r.reviewer?.displayName ?? null, r.pill.word, r.review?.id ?? null]), [[null, "Approved", "r1"], ["ghost", "Missing", null]]);
});

test("the review that holds a merge", () => {
  const asks = review("r1", reviewer, "changes_requested"), held = (b) => holdingReview(b, reviewersIn(b))?.review.id ?? null;
  assert.equal(held(branch({ reviews: [asks], state: "failed", by: reviewer })), "r1");
  assert.equal(held(branch({ reviews: [asks], state: "failed", by: reviewer, status: "merged" })), null, "of a branch that merged");
  assert.equal(held(branch({ reviews: [asks], state: "waiting", by: reviewer })), null, "that holds nothing");
  assert.equal(held(branch({ reviews: [asks], state: "failed", by: reviewer, reviewTasks: [task("running")] })), null, "of an agent that reads it again");
});

test("the comments left open, which hold the merge where the base asks for them to be resolved", () => {
  const left = (openThreadCount, kinds) => openCommentsSaid({ checks: kinds.map((kind) => ({ kind })), stops: { review: { openThreadCount } } });
  assert.deepEqual([left(2, ["approvals", "threads"]), left(1, ["threads"]), left(2, ["approvals"])], ["2 open comments hold the merge", "1 open comment holds the merge", "2 open comments"]);
});
