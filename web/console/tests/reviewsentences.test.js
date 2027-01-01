// Tests of what the page of a change's review says (lib/sentences/review.js), a table for each of its sentences. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { changeOpening, changeStanding, checksLine, goesWith, mergeNeeds, previewSaid, pushedMeanwhile, verdictSaid } from "../public/assets/lib/sentences/review.js";

const noa = { id: "p1", displayName: "Noa Levi", username: "noa" }, dana = { id: "p3", displayName: "Dana Paz", username: "dana" }, avi = { id: "p4", displayName: "Avi Bar", username: "avi" };
const approvals = (count, required) => ({ kind: "approvals", count, required, met: count >= required });
const reviewer = (person, reviewerState = "unreviewed") => ({ kind: "reviewer", principalID: person.id, name: person.username, reviewerState, met: reviewerState === "approved" });
const check = (name, status) => ({ kind: "annotation", name, status, met: status === "successful" });
const threads = (count) => ({ kind: "threads", count, met: count === 0 }), issue = { kind: "issue", met: false }, conflict = { kind: "conflict", met: false, paths: ["go.mod", "go.sum"] };
const review = (person, state) => ({ state, reviewer: person });
const branchOf = (checks, reviews = [], extra = {}) => ({ base: "main", head: "h1h1h1h1h1", status: "blocked", checks, commit: { reviews }, ...extra });
// words are parts as they read, code between backticks.
const words = (parts) => [parts].flat().map((part) => (part.code === undefined ? part : "`" + part.code + "`")).join("");
const linesOf = (lines) => lines.map(({ tone, words: parts }) => tone + ": " + words(parts));

test("what the page opens with", async (t) => {
  const cases = [
    { ahead: 5, files: 12, want: "Five commits change 12 files." },
    { ahead: 1, files: 1, want: "One commit changes 1 file." },
    { ahead: undefined, files: 3, want: "This branch changes 3 files." },
    { ahead: 2, files: 0, want: "This branch changes no file." },
    { ahead: 2, files: undefined, want: "Two commits to review." },
    { ahead: undefined, files: undefined, want: "A change to review." },
    { ahead: 2, archivedAt: "2026-12-28T10:00:00Z", files: undefined, want: "Two commits." },
    { ahead: 0, archivedAt: "2026-12-28T10:00:00Z", files: 3, want: "It changed 3 files." },
    { ahead: undefined, archivedAt: "2026-12-28T10:00:00Z", files: undefined, want: "Its change." },
  ];
  for (const { files, want, ...b } of cases) await t.test(want, () => assert.equal(changeOpening(b, files), want));
});

test("where its review stands", async (t) => {
  const mine = { viewerID: noa.id, mayApprove: true };
  const cases = [
    { name: "merged", b: branchOf([], [], { status: "merged" }), standing: { verdict: "approved" }, want: ["It’s merged."] },
    { name: "archived without a merge", b: branchOf([approvals(0, 1)], [], { archivedAt: "2026-12-28T10:00:00Z" }), standing: mine, want: ["It was archived without merging."] },
    { name: "the viewer approved it", b: branchOf([approvals(1, 2)]), standing: { ...mine, verdict: "approved" }, want: ["You approved it.", "success"] },
    { name: "they asked for changes", b: branchOf([approvals(0, 1)]), standing: { ...mine, verdict: "changes_requested" }, want: ["You asked for changes.", "warning"] },
    { name: "it needs theirs by name", b: branchOf([reviewer(dana), reviewer(noa)]), standing: mine, want: ["It waits for your review.", "warning"] },
    { name: "it needs others'", b: branchOf([reviewer(dana), reviewer(avi)], [], { reviewTasks: [{ agent: dana }, { agent: avi }] }), standing: mine, want: ["It waits for Dana Paz and Avi Bar."] },
    { name: "it needs one it knows by username alone", b: branchOf([reviewer(dana)]), standing: mine, want: ["It waits for dana."] },
    { name: "theirs would be the last", b: branchOf([approvals(1, 2)]), standing: mine, want: ["Yours is the last review.", "warning"] },
    { name: "theirs would be one of several", b: branchOf([approvals(0, 2)]), standing: mine, want: ["It waits for two more approvals.", "warning"] },
    { name: "theirs wouldn't count", b: branchOf([approvals(0, 1)]), standing: { viewerID: noa.id }, want: ["It waits for one more approval.", undefined] },
    { name: "they only commented", b: branchOf([approvals(0, 1)]), standing: { ...mine, verdict: "neutral" }, want: ["It waits for one more approval.", "warning"] },
    { name: "it has them all", b: branchOf([approvals(1, 1), reviewer(dana, "approved")]), standing: mine, want: ["It has the approvals it needs."] },
    { name: "it needs none", b: branchOf([]), standing: mine, want: [] },
    { name: "it needs theirs by name, which can’t count", b: branchOf([reviewer(noa, "cannot_approve")]), standing: { viewerID: noa.id }, want: ["You can’t approve it."] },
    { name: "it needs one who can’t approve it", b: branchOf([reviewer(dana, "cannot_approve")]), standing: mine, want: ["Dana can’t approve it."] },
    { name: "it needs one who can’t, and one who hasn’t yet", b: branchOf([reviewer(dana, "cannot_approve"), reviewer(avi)]), standing: mine, want: ["It waits for avi."] },
    { name: "it needs one who can’t, and the viewer’s approval", b: branchOf([reviewer(dana, "cannot_approve"), approvals(0, 1)]), standing: mine, want: ["It waits for one more approval.", "warning"] },
    { name: "it needs an agent that doesn’t review it", b: branchOf([reviewer(dana, "not_reviewing")]), standing: mine, want: ["Dana doesn’t review this branch."] },
    { name: "a visitor", b: branchOf([approvals(0, 1)]), standing: undefined, want: ["It waits for one more approval.", undefined] },
  ];
  for (const { name, b, standing, want } of cases) await t.test(name, () => assert.deepEqual(changeStanding(b, standing), want));
});

test("how its checks stand", async (t) => {
  const cases = [
    { name: "none asked for", checks: [approvals(0, 1)], want: null },
    { name: "all passed", checks: [check("a", "successful"), check("b", "successful")], want: "success: 2 of 2 checks passed" },
    { name: "one failed, though another runs", checks: [check("a", "successful"), check("b", "failed"), check("c", "running")], want: "danger: 1 of 3 checks passed, 1 failed" },
    { name: "one runs", checks: [check("a", "running")], want: "info: 0 of 1 check passed, 1 is running" },
    { name: "two that haven't started", checks: [check("a"), check("b")], want: "info: 0 of 2 checks passed, 2 are running" },
  ];
  for (const { name, checks, want } of cases) await t.test(name, () => assert.equal(linesOf([checksLine(branchOf(checks))].filter(Boolean))[0] ?? null, want));
});

test("where it runs", async (t) => {
  const environment = (health, url = "https://x.acme.test") => ({ url, health });
  const cases = [
    { name: "nowhere", environments: [environment("healthy", null)], want: null },
    { name: "one that is up", environments: [environment("healthy"), environment("degraded", null)], want: { isUp: true, words: "Preview is up" } },
    { name: "one that isn't", environments: [environment("progressing")], want: { isUp: false, words: "Preview" } },
    { name: "several", environments: [environment("healthy"), environment("healthy")], want: { isUp: true, words: "Two previews are up" } },
    { name: "several, one of them down", environments: [environment("healthy"), environment("degraded")], want: { isUp: false, words: "Two previews" } },
  ];
  for (const { name, environments, want } of cases) await t.test(name, () => assert.deepEqual(previewSaid(environments), want));
});

test("what a merge still needs", async (t) => {
  const cases = [
    { name: "nothing asked for", b: branchOf([]), want: ["success: `main` asks for no approval"] },
    { name: "nothing, once it merged", b: branchOf([], [], { status: "merged" }), want: [] },
    { name: "an approval of the viewer's would do", b: branchOf([check("a", "successful"), approvals(0, 1)]), mayApprove: true, want: ["success: 1 of 1 check passed", "warning: One more approval, which yours would be"] },
    { name: "theirs would be one", b: branchOf([approvals(1, 3)], [review(dana, "approved")]), mayApprove: true, want: ["success: Dana Paz approves `h1h1h1h`", "warning: Two more approvals, one of which yours would be"] },
    { name: "two who approve", b: branchOf([approvals(2, 2)], [review(dana, "approved"), review(avi, "approved")]), want: ["success: Dana Paz and Avi Bar approve `h1h1h1h`"] },
    { name: "a reviewer who approves is said once", b: branchOf([reviewer(dana, "approved")], [review(dana, "approved")]), want: ["success: Dana Paz approves `h1h1h1h`"] },
    { name: "one who asked for changes, and one at work", b: branchOf([reviewer(dana, "changes_requested"), reviewer(avi, "running")], [review(dana, "changes_requested")]), want: ["danger: Dana Paz asked for changes to `h1h1h1h`", "info: Avi reviewing"] },
    { name: "changes asked for by one it doesn't ask", b: branchOf([approvals(1, 1)], [review(avi, "approved"), review(dana, "changes_requested")]), want: ["success: Avi Bar approves `h1h1h1h`", "warning: Dana Paz asked for changes to `h1h1h1h`"] },
    { name: "open comments, and no issue", b: branchOf([approvals(1, 1), threads(1), issue]), want: ["danger: One comment is open, which holds the merge", "danger: No issue is linked, and `main` asks for one"] },
    { name: "a conflict with its base", b: branchOf([approvals(1, 1), conflict]), want: ["danger: It conflicts with `main` in `go.mod` and `go.sum`"] },
    { name: "several open comments", b: branchOf([approvals(1, 1), threads(3)]), want: ["danger: Three comments are open, which holds the merge"] },
  ];
  for (const { name, b, mayApprove, want } of cases) await t.test(name, () => assert.deepEqual(linesOf(mergeNeeds(b, { mayApprove })), want));
});

test("what a verdict did", async (t) => {
  const passed = [check("a", "successful"), approvals(1, 1)];
  const cases = [
    { name: "approved, and it can merge", b: branchOf(passed), state: "approved", want: "You approved `h1h1h1h`: It has all that `main` asks for, and waits to be merged." },
    { name: "approved, and it is in the queue", b: branchOf(passed, [], { autoMerge: { queue: { position: 1 } } }), state: "approved", want: "You approved `h1h1h1h`: It has all that `main` asks for, and is in the merge queue." },
    { name: "approved, and it merged", b: branchOf(passed, [], { status: "merged" }), state: "approved", want: "You approved `h1h1h1h`: It’s in `main`." },
    { name: "one check holds it", b: branchOf([check("ci/test", "failed"), approvals(1, 1)]), state: "approved", want: "You approved `h1h1h1h`: One thing still holds it: `ci/test` failed." },
    { name: "a conflict with its base holds it", b: branchOf([conflict, ...passed]), state: "approved", want: "You approved `h1h1h1h`: One thing still holds it: it conflicts with `main` in `go.mod` and `go.sum`." },
    { name: "many things hold it", b: branchOf([check("a", "running"), check("b"), check("c"), approvals(1, 2), reviewer(dana, "changes_requested"), reviewer(avi), threads(2), issue], [review(dana, "changes_requested"), review(avi, "neutral")]), state: "approved",
      want: "You approved `h1h1h1h`: Six things still hold it: three checks haven’t passed yet, Dana Paz asked for changes, Avi Bar hasn’t approved it, it waits for one more approval, two comments are open, and no issue is linked." },
    { name: "asked for changes, by one it asks by name", b: branchOf([reviewer(noa, "changes_requested")]), state: "changes_requested", want: "You asked for changes to `h1h1h1h`: It can’t merge until you approve it." },
    { name: "asked for changes, by one whose approval can’t count", b: branchOf([reviewer(noa, "cannot_approve")], [review(noa, "changes_requested")]), state: "changes_requested", want: "You asked for changes to `h1h1h1h`: One thing still holds it: Noa Levi hasn’t approved it." },
    { name: "asked for changes, by another", b: branchOf([approvals(0, 1)]), state: "changes_requested", want: "You asked for changes to `h1h1h1h`: `main` doesn’t ask for your approval by name, so your review holds nothing back." },
    { name: "a comment, and it waits for approvals", b: branchOf([approvals(0, 2)]), state: "neutral", want: "You commented on `h1h1h1h`: It still waits for two more approvals, and yours counts." },
    { name: "a comment, by one whose approval wouldn’t count", b: branchOf([approvals(0, 1)]), state: "neutral", mayApprove: false, want: "You commented on `h1h1h1h`: It still waits for one more approval." },
    { name: "a comment, and it has them", b: branchOf(passed), state: "neutral", want: "You commented on `h1h1h1h`: It has all that `main` asks for, and waits to be merged." },
  ];
  for (const { name, b, state, mayApprove = true, want } of cases) {
    await t.test(name, () => {
      const { title, text } = verdictSaid(b, state, { viewerID: noa.id, mayApprove });
      assert.equal(words(title) + ": " + words(text), want);
    });
  }
});

test("what goes with a review, and what a push left behind", () => {
  assert.deepEqual([[0, 0], [1, 0], [0, 1], [2, 1]].map((counts) => goesWith(...counts)), ["", "1 comment goes with it", "1 reply goes with it", "2 comments and 1 reply go with it"]);
  const cases = [
    [{ commentCount: 2, replyCount: 1 }, "Two comments and one reply you wrote on `h0h0h0h` haven’t been sent."],
    [{ commentCount: 0, replyCount: 1 }, "One reply you wrote on `h0h0h0h` hasn’t been sent."],
    [{ commentCount: 0, replyCount: 0 }, "What you wrote on `h0h0h0h` hasn’t been sent."],
  ];
  for (const [counts, want] of cases) {
    const [title, text] = pushedMeanwhile("Omer Katz", { head: "h0h0h0h0h0", ...counts });
    assert.deepEqual([title, words(text)], ["Omer Katz pushed while you were reading.", want]);
  }
});
