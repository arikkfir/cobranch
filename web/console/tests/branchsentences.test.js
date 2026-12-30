// Tests of what a branch's page says (lib/sentences/branch.js).
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { sinceWhen } from "../public/assets/lib/format.js";
import { aheadWords, checksNote, dayWhen, endedOf, mergeAsks, previewNote, purposeOf, pushSays, queueNote, queueSays, reviewNote, stopNamed, wayOf } from "../public/assets/lib/sentences/branch.js";

const now = new Date(2026, 11, 29, 16, 0), today = new Date(2026, 11, 29, 14, 20).toISOString(), clock = sinceWhen(today, now);
const head = "9f3c2e1".padEnd(40, "0"), merge = "050b646".padEnd(40, "0"), tip = "e41b6a2".padEnd(40, "0");
const dana = { id: "p1", displayName: "Dana" }, noa = { id: "p2", displayName: "Noa Levi" }, reviewer = { id: "a1", displayName: "Reviewer" };

// said is parts as one string: code in backticks, and what opens something in brackets, with what it opens.
const said = (parts) => [parts].flat().map((part) => (part.code !== undefined ? "`" + part.code + "`" : part.words !== undefined ? "[" + part.words + "](" + [part.opens, part.number].filter(Boolean).join(" ") + ")" : part)).join("");

const annotation = (name, status) => ({ kind: "annotation", name, status, met: status === "successful" });
const approvals = (count, required) => ({ kind: "approvals", count, required, met: count >= required });
const threads = (count) => ({ kind: "threads", count, met: !count });
const approval = (principal, reviewerState, reason) => ({ kind: "reviewer", name: principal.displayName.toLowerCase(), principalID: principal.id, reviewerState, reason, met: reviewerState === "approved" });
const stops = {
  push: { state: "done", commitCount: 4, issueMissing: false }, checks: { state: "done", count: 3, passedCount: 3, runningCount: 0, requiredCount: 3, requiredPassedCount: 3, failedNames: [] },
  preview: { state: "done", environments: [{ name: "preview" }], paused: false, tornDown: false }, review: { state: "done", approvalCount: 1, requiredCount: 1, openThreadCount: 0 },
  queue: { state: "waiting", autoMergeOn: false, testing: false }, live: { state: "not_started", environments: [{ name: "production" }], paused: false } };
// branch is a Ready branch, changed by changes, whose stops, each over the ready one's fields, and whose stop at say how far it is.
const branch = ({ at = "queue", stops: changed = {}, ...changes } = {}) => ({ name: "feature/x", number: 412, head, base: "main", status: "ready", checks: [], ahead: 4, behind: 0, reviewTasks: [], ...changes,
  stops: { ...Object.fromEntries(Object.entries(stops).map(([name, stop]) => [name, { ...stop, ...changed[name] }])), ...(changed.queue === null ? { queue: undefined } : {}), at } });
const itself = { autoMerge: { holder: dana, since: today, version: 1 } };
const inQueue = (position, candidate) => ({ autoMerge: { holder: dana, since: today, version: 1, queue: { position, candidate } } });
const mergedBranch = (live, changes = {}) => branch({ at: "live", status: "merged", ahead: 0, merge: { head, by: dana, at: today }, stops: { queue: { state: "done" }, live, ...changes.stops }, autoMergeEnded: { reason: "merged", at: today, by: dana, candidate: { number: 17, commit: merge } }, ...changes });
const failedProduction = { target: { displayName: "production" }, state: "error", latestDelivery: { state: "failed", sha: merge, reason: "a pod never became ready" } };
const checking = (checks, changes) => branch({ at: "checks", status: "blocked", checks, stops: { checks: changes } });
const reviewing = (state, checks, { by, ...changes } = {}) => branch({ at: "review", status: "blocked", checks, stops: { review: { state, by } }, ...changes });
const conflicted = (paths) => branch({ at: "push", status: "blocked", checks: [{ kind: "conflict", met: false, paths }], stops: { push: { conflicting: true, state: "failed" } } });

const ways = [
  { name: "its push is being worked out", b: branch({ at: "push", status: "processing", stops: { push: { state: "running" } } }), tone: "info", lead: "Processing.", rest: "Cobranch is working out what the push of `9f3c2e1` brings." },
  { name: "nothing to merge", b: branch({ at: "push", status: "empty", ahead: 0, stops: { push: { state: "not_started" } } }), tone: null, lead: "Nothing to merge.", rest: "main has every commit of it already." },
  { name: "no linked issue", b: branch({ at: "push", status: "blocked", stops: { push: { issueMissing: true, state: "waiting" } } }), viewer: { mayLink: true }, tone: "danger", lead: "Blocked at its push.", rest: "main asks for a linked issue. Name one in the description, or [link one](issue)." },
  { name: "no linked issue, for one who may not link one", b: branch({ at: "push", status: "blocked", stops: { push: { issueMissing: true, state: "waiting" } } }), tone: "danger", lead: "Blocked at its push.", rest: "main asks for a linked issue, and it has none." },
  { name: "a conflict with main in one file", b: conflicted(["go.mod"]), tone: "danger", lead: "It conflicts with main.", rest: "The two change `go.mod`. Merge main into it, resolve it, and push." },
  { name: "a conflict with main in two files, and it merges by itself", b: { ...conflicted(["go.mod", "go.sum"]), ...itself }, tone: "danger", lead: "It conflicts with main.", rest: "The two change `go.mod` and `go.sum`. Merge main into it, resolve them, and push. It merges by itself after that, for Dana." },
  { name: "a conflict with main in more files than a sentence names", b: conflicted(["a", "b", "c", "d", "e", "f"]), tone: "danger", lead: "It conflicts with main.", rest: "The two change `a`, `b`, `c`, `d` and 2 more. Merge main into it, resolve them, and push." },
  { name: "a check runs", b: checking([annotation("ci/build", "successful"), annotation("ci/lint", "successful"), annotation("ci/test", "in_progress")], { state: "running", requiredPassedCount: 2 }), tone: "info", lead: "Its checks are running.", rest: "2 of 3 passed on `9f3c2e1`, and `ci/test` is still running." },
  { name: "the only check runs", b: checking([annotation("ci/test", "in_progress")], { state: "running", requiredCount: 1, requiredPassedCount: 0 }), tone: "info", lead: "Its checks are running.", rest: "`ci/test` is still running on `9f3c2e1`." },
  { name: "checks wait to run", b: checking([annotation("ci/build", "successful"), annotation("ci/lint", "pending"), annotation("ci/test", "pending")], { state: "running", requiredPassedCount: 1 }), tone: "info", lead: "Its checks are running.", rest: "1 of 3 passed on `9f3c2e1`, and `ci/lint` and `ci/test` haven’t started." },
  { name: "more checks run than a sentence names", b: checking(["a", "b", "c", "d"].map((name) => annotation(name, "in_progress")), { state: "running", requiredCount: 5, requiredPassedCount: 1 }), tone: "info", lead: "Its checks are running.", rest: "1 of 5 passed on `9f3c2e1`, and four checks are still running." },
  { name: "a check failed", b: checking([annotation("ci/build", "in_progress"), annotation("ci/test", "failed")], { state: "failed" }), tone: "danger", lead: "Blocked at its checks.", rest: "`ci/test` failed on `9f3c2e1`. Every push is checked again." },
  { name: "a check failed, and it merges by itself", b: { ...checking([annotation("ci/test", "failed")], { state: "failed" }), ...itself }, tone: "danger", lead: "Blocked at its checks.", rest: "`ci/test` failed on `9f3c2e1`. Every push is checked again. It merges by itself after that, for Dana." },
  { name: "a check never came", b: checking([annotation("ci/license"), annotation("delivery/preview")], { state: "not_started" }), tone: "danger", lead: "Blocked at its checks.", rest: "`ci/license` hasn’t reported on `9f3c2e1`, and main asks for it." },
  { name: "two checks never came", b: checking([annotation("ci/a"), annotation("ci/b")], { state: "not_started" }), tone: "danger", lead: "Blocked at its checks.", rest: "`ci/a` and `ci/b` haven’t reported on `9f3c2e1`, and main asks for them." },
  { name: "its preview is on its way", b: branch({ at: "preview", stops: { preview: { state: "running" } } }), tone: "info", lead: "Its preview is on its way.", rest: "main asks that `9f3c2e1` be delivered first." },
  { name: "its preview is paused", b: branch({ at: "preview", stops: { preview: { state: "waiting" } } }), tone: "warning", lead: "Its preview is paused.", rest: "main asks that `9f3c2e1` be delivered first, and it waits until the preview resumes." },
  { name: "nothing delivers its preview", b: branch({ at: "preview", stops: { preview: { state: "not_started" } } }), tone: "danger", lead: "Blocked at its preview.", rest: "main asks that `9f3c2e1` be delivered first, and nothing delivers it yet." },
  { name: "its preview failed", b: branch({ at: "preview", stops: { preview: { state: "failed" } } }), tone: "danger", lead: "Blocked at its preview.", rest: "main asks that `9f3c2e1` be delivered first, and its delivery failed." },
  { name: "its preview failed, and why is known", b: branch({ at: "preview", stops: { preview: { state: "failed" } } }), viewer: { environments: [{ ...failedProduction, target: { displayName: "preview" } }] }, tone: "danger", lead: "Blocked at its preview.",
    rest: "Preview failed to take `050b646`: a pod never became ready. Nothing tries it again until someone delivers it, or pushes a fix." },
  { name: "an agent reads it", b: reviewing("running", [approval(reviewer, "running")], { by: reviewer, reviewTasks: [{ agent: reviewer, taskNumber: 88, state: "running" }] }), tone: "ai", lead: "Reviewer is reading it.", rest: "It reads `9f3c2e1` in [task #88](task 88). Its approval is the last thing main asks for." },
  { name: "an agent is about to read it, which isn't all", b: reviewing("running", [approval(reviewer, "queued"), approvals(0, 2), threads(1)], { by: reviewer, reviewTasks: [{ agent: reviewer, taskNumber: 88, state: "queued" }] }), tone: "ai", lead: "Reviewer is reading it.", rest: "It is about to read `9f3c2e1` in [task #88](task 88). One comment is open too." },
  { name: "an agent reads it, to a visitor", b: reviewing("running", [approvals(0, 2)]), tone: "ai", lead: "An agent is reading it.", rest: "It reads `9f3c2e1`." },
  { name: "it needs approvals", b: reviewing("waiting", [approvals(1, 2)], itself), tone: "warning", lead: "It needs a review.", rest: "main asks for 2 approvals, and it has 1. It merges by itself after that, for Dana." },
  { name: "it waits for the viewer's", b: reviewing("waiting", [approval(dana, "unreviewed"), approval(noa, "unreviewed")]), viewer: { viewerID: "p1" }, tone: "warning", lead: "It waits for your review.", rest: "main asks for your and noa levi’s approval." },
  { name: "it needs approvals, and one of a person named", b: reviewing("waiting", [approvals(0, 1), approval(noa, "unreviewed"), threads(3)]), tone: "warning", lead: "It needs a review.", rest: "main asks for 1 approval, and it has none. It asks for noa levi’s approval too. Three comments are open too." },
  { name: "comments are open", b: reviewing("waiting", [approvals(1, 1), threads(3)]), tone: "danger", lead: "Blocked at review.", rest: "Three comments are open. Once the last is resolved, it goes on." },
  { name: "a comment is open", b: reviewing("waiting", [threads(1)]), tone: "danger", lead: "Blocked at review.", rest: "One comment is open. Once it is resolved, it goes on." },
  { name: "a reviewer main asks for wants changes", b: reviewing("failed", [approval(reviewer, "changes_requested")], { by: reviewer, reviewTasks: [{ agent: reviewer, state: "succeeded" }] }), tone: "danger", lead: "Blocked at review.", rest: "Reviewer asked for changes to `9f3c2e1`. main asks for Reviewer’s approval." },
  { name: "another wants changes, and approvals are missing", b: reviewing("failed", [approvals(0, 1)], { by: noa }), tone: "danger", lead: "Blocked at review.", rest: "Noa Levi asked for changes to `9f3c2e1`. main asks for 1 approval, and it has none." },
  { name: "the viewer wants changes", b: reviewing("failed", [approval(dana, "changes_requested")], { by: dana }), viewer: { viewerID: "p1" }, tone: "danger", lead: "Blocked at review.", rest: "You asked for changes to `9f3c2e1`. main asks for your approval." },
  { name: "a review failed", b: reviewing("waiting", [approval(reviewer, "failed", "the model answered nothing"), approvals(0, 1)]), tone: "danger", lead: "Blocked at review.", rest: "reviewer’s review of `9f3c2e1` failed: the model answered nothing." },
  { name: "nobody holds the username main asks for", b: reviewing("waiting", [{ kind: "reviewer", name: "ghost", reviewerState: "missing", met: false }]), tone: "danger", lead: "Blocked at review.", rest: "This repository requires the approval of ghost, and no one has that username." },
  { name: "ready", b: branch(), tone: "success", lead: "Ready to merge.", rest: "It has everything that main asks for, at `9f3c2e1`." },
  { name: "ready, to a visitor", b: branch({ stops: { queue: null, review: { approvalCount: 2, requiredCount: 2 } } }), tone: null, lead: "Open.", rest: "It has 2 of the 2 approvals that main asks for, at `9f3c2e1`." },
  { name: "ready with no approval asked for, to a visitor", b: branch({ stops: { queue: null, review: { requiredCount: 0 } } }), tone: null, lead: "Open.", rest: "It has everything that main asks for, at `9f3c2e1`." },
  { name: "joining the queue", b: branch({ ...itself, stops: { queue: { state: "running" } } }), tone: "info", lead: "Joining the merge queue.", rest: "It has everything that main asks for, at `9f3c2e1`." },
  { name: "in line", b: branch({ ...inQueue(2), stops: { queue: { state: "running", position: 2 } } }), tone: "info", lead: "Second in line.", rest: "The merge queue tests it with main when its turn comes, for Dana." },
  { name: "tested with main", b: branch({ ...inQueue(1, { number: 17, base: tip }), stops: { queue: { state: "running", position: 1 } } }), tone: "info", lead: "Being tested with main.", rest: "The merge queue runs its checks once more, with main at `e41b6a2`, for Dana." },
  { name: "taken out by a check", b: branch({ stops: { queue: { state: "failed" } }, autoMergeEnded: { reason: "ejected", at: today, annotation: "ci/test", candidate: { number: 17 } } }), viewer: { failedRun: { number: 2210 } }, tone: "danger", lead: "Taken out of the merge queue.", rest: "`ci/test` failed with main merged in, [run #2210](run 2210). Fix it, or merge it again." },
  { name: "taken out by a conflict", b: branch({ stops: { queue: { state: "failed", message: "it conflicts with main" } }, autoMergeEnded: { reason: "ejected", at: today, message: "it conflicts with main" } }), tone: "danger", lead: "Taken out of the merge queue.", rest: "It conflicts with main. Fix it, or merge it again." },
  { name: "on its way to live", b: mergedBranch({ state: "running" }), viewer: { mergeSHA: merge }, tone: "info", lead: "Merged, on its way to live.", rest: "Production takes `050b646` since " + clock + "." },
  { name: "on its way to live in two places", b: mergedBranch({ state: "running", environments: [{ name: "production" }, { name: "docs" }] }), tone: "info", lead: "Merged, on its way to live.", rest: "Production and Docs take it since " + clock + "." },
  { name: "live", b: mergedBranch({ state: "done", since: today }), viewer: { mayArchive: true }, tone: "success", lead: "Live since " + clock + ".", rest: "It merged through the queue at " + clock + ", for Dana. Archive it to tear down its preview." },
  { name: "live, merged by hand", b: mergedBranch({ state: "done" }, { autoMergeEnded: undefined }), tone: "success", lead: "Merged and live.", rest: "Dana merged it at " + clock + "." },
  { name: "its delivery failed", b: mergedBranch({ state: "failed" }), viewer: { mergeSHA: merge, environments: [failedProduction] }, tone: "danger", lead: "Merged, but not live.", rest: "Production failed to take `050b646`: a pod never became ready. Nothing tries it again until someone delivers it, or pushes a fix." },
  { name: "its delivery failed, and why isn't known", b: mergedBranch({ state: "failed" }), tone: "danger", lead: "Merged, but not live.", rest: "Production failed to take it." },
  { name: "its delivery is paused", b: mergedBranch({ state: "waiting" }), tone: "warning", lead: "Merged, but not live.", rest: "Production is paused, so the merge waits until it resumes." },
  { name: "delivered nowhere", b: mergedBranch({ state: "skipped", environments: [] }), tone: null, lead: "Merged.", rest: "Nothing is delivered from main, so its way ends here." },
];

test("how a branch stands", async (t) => {
  for (const { name, b, viewer, ...way } of ways) await t.test(name, () => {
    const { tone, lead, rest } = wayOf(b, { now, ...viewer });
    assert.deepEqual({ tone, lead, rest: said(rest) }, way);
  });
});

const archived = (changes = {}) => branch({ status: "blocked", archivedAt: today, archivedBy: dana, ...changes, stops: { queue: { state: "skipped" }, live: { state: "skipped" } } });

test("how an archived branch ended", async (t) => {
  const merged = { status: "merged", ahead: 0, merge: { by: dana, at: today } }, noBody = { archivedBy: undefined };
  for (const { name, b, lead = "Never merged.", rest } of [
    { name: "its commits are lost", b: archived(), rest: `Dana archived it at ${clock}. Its 4 commits are on no branch.` },
    { name: "its only commit is", b: archived({ ahead: 1 }), rest: `Dana archived it at ${clock}. Its commit is on no branch.` },
    { name: "main has all of it", b: archived({ ahead: 0, status: "empty" }), rest: `Dana archived it at ${clock}. main has every commit of it.` },
    { name: "nobody counted its commits", b: archived({ ahead: undefined }), rest: `Dana archived it at ${clock}. The commits that main lacks are on no branch.` },
    { name: "by nobody known", b: archived(noBody), rest: `It was archived at ${clock}. Its 4 commits are on no branch.` },
    { name: "whoever merged it archived it", b: archived(merged), lead: "Merged, then archived.", rest: `Dana merged it at ${clock}, and archived it at ${clock}.` },
    { name: "another did", b: archived({ ...merged, archivedBy: noa }), lead: "Merged, then archived.", rest: `Dana merged it at ${clock}, and Noa Levi archived it at ${clock}.` },
    { name: "nobody known did", b: archived({ ...merged, ...noBody }), lead: "Merged, then archived.", rest: `Dana merged it at ${clock}, and it was archived at ${clock}.` }]) await t.test(name, () => {
    const ended = endedOf(b, now);
    assert.deepEqual([ended.tone, ended.lead, said(ended.rest)], [null, lead, rest]);
  });
});

test("what an archived branch's parts say", () => {
  const lost = archived(), uncounted = archived({ ahead: undefined }), empty = archived({ ahead: 0, status: "empty" }), taken = archived({ autoMergeEnded: { reason: "ejected", at: today } });
  assert.deepEqual([lost, empty].map((b) => said(purposeOf(b, now).words)), ["wanted to merge 4 commits into `main`", "had nothing to merge into `main`"]);
  assert.deepEqual([aheadWords(uncounted), said(pushSays(uncounted, true)), said(pushSays(empty, true))], ["Its commits were never counted", "It was archived before Cobranch worked out what it brought.", "main has every commit of it already."]);
  assert.deepEqual([said(queueNote(lost)), said(queueSays(lost)), said(queueSays(taken))], ["Not merged", "It was archived before anyone merged it.", "It was archived before anyone queued it again."]);
});

test("the stop that an address names", async (t) => {
  const main = { name: "main" };
  for (const [name, b, tab, stop] of [["an old tab", branch(), "jobs", "checks"], ["another", branch(), "environment", "preview"], ["a stop's own name", branch(), "queue", "queue"], ["none", branch(), "", undefined], ["what no stop is called", branch(), "constructor", undefined],
    ["main's old tab", main, "environment", "live"], ["main's jobs", main, "jobs", "checks"], ["a stop that main hasn't", main, "review", undefined]]) await t.test(name, () => assert.equal(stopNamed(b, tab), stop));
});

test("who wants what", async (t) => {
  const cases = [
    ["some commits", branch(), "wants to merge 4 commits into `main`"], ["one", branch({ ahead: 1 }), "wants to merge 1 commit into `main`"], ["none", branch({ ahead: 0 }), "has nothing to merge into `main`"],
    ["not counted yet", branch({ ahead: undefined }), "pushed `9f3c2e1`, to merge into `main`"], ["merged through the queue", mergedBranch({}), "4 commits merged into `main` through the queue, for Dana, today " + clock],
    ["merged by itself, past the queue", mergedBranch({}, { autoMergeEnded: { reason: "merged", by: dana, at: today }, stops: { push: { commitCount: undefined } } }), "Merged into `main` automatically, for Dana, today " + clock],
    ["merged by hand", mergedBranch({}, { autoMergeEnded: undefined, stops: { push: { commitCount: undefined } } }), "merged it into `main`, today " + clock]];
  for (const [name, b, words] of cases) await t.test(name, () => {
    const { lead, principal, words: after } = purposeOf(b, now);
    assert.equal((lead ? said(lead) + principal.displayName : "") + said(after), words);
  });
});

test("what stands beside each part's title", async (t) => {
  const e = (revision) => ({ revision }), queued = branch({ ...inQueue(2), stops: { queue: { state: "running", position: 2 } } }), tested = branch(inQueue(1, { number: 17, base: tip, since: today }));
  const left = (reason, more) => branch({ autoMergeEnded: { reason, at: today, by: noa, ...more } });
  const cases = [
    ["behind main", aheadWords(branch({ ahead: 37, behind: 5 })), "37 commits ahead of main, 5 behind"], ["nothing ahead", aheadWords(branch({ ahead: 0 })), "Nothing ahead of main"], ["not counted", aheadWords(branch({ ahead: undefined })), "Cobranch is counting what it brings"],
    ["merged", aheadWords(mergedBranch({})), "4 commits merged into main"], ["merged before anyone counted", aheadWords(mergedBranch({}, { stops: { push: { commitCount: undefined } } })), "Merged into main"], ["merged, below", pushSays(mergedBranch({}), true), "main has every commit of it."],
    ["not counted, below", pushSays(branch({ ahead: undefined }), true), "Its commits and files show here once Cobranch has worked out the push."], ["nothing ahead, below", pushSays(branch({ ahead: 0 }), true), "main has every commit of it already. Push one more, or archive it."],
    ["checks main asks for", checksNote({ requiredCount: 3, requiredPassedCount: 1, count: 5, passedCount: 2 }, head), "1 of 3 required passed on `9f3c2e1`"], ["checks nobody asks for", checksNote({ requiredCount: 0, count: 2, passedCount: 2 }, head), "2 of 2 passed on `9f3c2e1`"], ["no checks", checksNote({ count: 0 }, head), ""],
    ["a preview", previewNote([e(head)], head), "Runs `9f3c2e1`"], ["a preview behind", previewNote([e(tip)], head), "Still runs `e41b6a2`"], ["a first preview", previewNote([e()], head), "Takes `9f3c2e1` for the first time"],
    ["two previews", previewNote([e(head), e(head)], head), "2 environments run `9f3c2e1`"], ["three, one behind", previewNote([e(head), e(head), e(tip)], head), "2 environments run `9f3c2e1`, and one doesn’t yet"], ["two, one behind", previewNote([e(head), e(tip)], head), "1 environment runs `9f3c2e1`, and one doesn’t yet"], ["two, both behind", previewNote([e(), e(tip)], head), "None of its 2 environments runs `9f3c2e1` yet"],
    ["approvals asked for", reviewNote(branch({ stops: { review: { approvalCount: 1, requiredCount: 2, openThreadCount: 3 } } })), "1 of 2 approvals on `9f3c2e1` · 3 comments are open"], ["approvals nobody asks for", reviewNote(branch({ stops: { review: { approvalCount: 2, requiredCount: 0 } } })), "2 approvals"],
    ["no approval asked for", reviewNote(branch({ stops: { review: { approvalCount: 0, requiredCount: 0 } } })), "main asks for no approval"], ["a reviewer asked for by name", reviewNote(branch({ checks: [approval(noa, "unreviewed")], stops: { review: { approvalCount: 0, requiredCount: 0 } } })), "main asks for a review"],
    ["outside the queue", queueNote(branch(), { now }), "Not in the queue yet"], ["to a visitor", queueNote(branch({ stops: { queue: null } }), { now }) ?? "", ""], ["merged, to a visitor", queueNote(mergedBranch({}, { autoMergeEnded: undefined }), { now }), "Merged today " + clock],
    ["to a visitor, below", queueSays(branch({ stops: { queue: null } }), { now }), "Only members see whether it is in the merge queue. The queue merges main in, runs the checks again, and then moves main."],
    ["in line", queueNote(queued, { length: 4, now }), "Second of 4"], ["in line, of an unknown length", queueNote(queued, { now }), "Second in line"],
    ["tested", queueNote(tested, { checks: { count: 4, passedCount: 2 }, now }), "Candidate #17 · 2 of 4 checks passed"], ["taken out", queueNote(left("ejected"), { now }), "Taken out today " + clock], ["left", queueNote(left("turned_off"), { now }), "Left today " + clock], ["merged", queueNote(mergedBranch({}), { now }), "Merged today " + clock],
    ["merges by itself, below", queueSays(branch(itself), { now }), "It joins the merge queue once it is ready, for Dana, who asked today " + clock + ". The queue merges main in, runs the checks again, and then moves main."],
    ["in line, below", queueSays(queued, { timeoutSeconds: 3600, now }), "Dana added it today " + clock + ". The queue tests one branch at a time, each with main as it then is, and takes out one that doesn’t finish within 1 hour."],
    ["tested, below", queueSays(tested, { now }), "Built today " + clock + " with main at `e41b6a2`, for Dana. main moves to it once every check has ended well."],
    ["taken out, below", queueSays(left("ejected"), { now }), "The branch keeps its checks and its reviews. Merge it again once this is fixed, or if it wasn’t the branch’s fault."],
    ["taken out by someone", queueSays(left("turned_off"), { now }), "Noa Levi took it out. Nothing else changed."], ["a push of someone who may not merge", queueSays(left("pushed", { head }), { now }), "Noa Levi pushed `9f3c2e1` and may not merge the branch. Nothing else changed."],
    ["merged by the queue", queueSays(mergedBranch({}), { now }), "The queue merged it into main for Dana, as `050b646`."], ["merged by hand", queueSays(mergedBranch({}, { autoMergeEnded: undefined }), { now }), "Dana merged it into main."], ["nobody asked", queueSays(branch(), { now }), "Once someone merges it, the queue merges main in, runs the checks again, and then moves main."]];
  for (const [name, parts, words] of cases) await t.test(name, () => assert.equal(said(parts), words));
});

test("what main asks of every merge", async (t) => {
  const none = { annotations: [], reviews: { approvals: 0, reviewers: [] }, resolvedThreads: false, linkedIssue: false, mergeQueue: { timeoutSeconds: 3600 } };
  const queue = "Every merge goes through it, and has 1 hour to pass";
  const cases = [
    ["nothing", {}, { checks: "None", reviews: "None", issue: null, queue }],
    ["checks and an issue", { annotations: ["ci/build", "ci/test"], linkedIssue: true }, { checks: "`ci/build` and `ci/test`", reviews: "None", issue: "One that the branch works on", queue }],
    ["approvals", { reviews: { approvals: 2, reviewers: [] } }, { reviews: "Two approvals" }], ["one of them of a reviewer named", { reviews: { approvals: 2, reviewers: ["critic"] } }, { reviews: "Two approvals, critic’s among them" }],
    ["only a reviewer's", { reviews: { approvals: 0, reviewers: ["critic", "noa"] }, resolvedThreads: true }, { reviews: "Critic’s and noa’s approval, and every comment resolved" }], ["comments resolved", { resolvedThreads: true }, { reviews: "Every comment resolved" }],
  ];
  for (const [name, asked, words] of cases) await t.test(name, () => {
    const asks = mergeAsks({ ...none, ...asked });
    for (const [part, says] of Object.entries(words)) assert.equal(asks[part] && said(asks[part]), says);
  });
});

test("when something happened, of itself", () => {
  assert.equal(dayWhen(today, now), "today " + clock);
  assert.equal(dayWhen(new Date(2026, 11, 28, 14, 20), now), "yesterday at " + clock);
});
