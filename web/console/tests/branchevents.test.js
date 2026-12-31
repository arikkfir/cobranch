// Tests of what happened to a branch, as a line of its activity (lib/branchevents.js) and in the words of
// lib/sentences/branchevents.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { eventLine } = await import("../public/assets/lib/branchevents.js");
const { eventMark, eventParts, whoDid } = await import("../public/assets/lib/sentences/branchevents.js");
const { setMe } = await import("../public/assets/lib/state.js");
setMe({ id: "u9" });

const dana = { id: "u1", displayName: "Dana" }, build = { id: "j1", displayName: "build" }, production = { id: "t1", displayName: "production" };
const sha = "9f3c2e1".padEnd(40, "0"), previousSHA = "e41b6a2".padEnd(40, "0");
// said is what e says after who did it: a commit and code between backticks, and what opens a page in brackets.
const said = (e, options) => eventParts(e, options).map((part) => (part.commit ? "`" + part.commit.slice(0, 7) + "`" : part.code ? "`" + part.code + "`" : part.words ? "[" + part.words + "]" : part.issue ? "[" + part.issue + "]" : part.principal?.displayName ?? part)).join("");
const pushed = (push) => ({ kind: "branch.pushed", actor: dana, sha, push });
const ran = (state, actor = build) => ({ kind: "run.ended", actor, sha, run: { number: 7, state } });
const delivered = (kind, delivery) => ({ kind: "delivery." + kind, actor: production, sha, delivery: { environmentID: "e1", number: 4, kind: "deliver", ...delivery } });
const linked = (issueLink) => ({ kind: "issue.branch_linked", actor: dana, issueLink: { issue: { identifier: "ACME-2" }, ...issueLink } });
const autoMerge = (action, fields, actor = dana) => ({ kind: "auto_merge.changed", actor, autoMerge: { action, ...fields } });

test("each event says what was done, in a sentence", async (t) => {
  const cases = [
    { name: "a branch's first push", e: pushed({ commitCount: 2 }), want: "opened it from `main`" },
    { name: "main's first push", e: pushed({ commitCount: 1 }), isMain: true, want: "pushed 1 commit, up to `9f3c2e1`" },
    { name: "a later push", e: pushed({ previousSHA, commitCount: 2 }), want: "pushed 2 commits, up to `9f3c2e1`" },
    { name: "a push that brings no commit", e: pushed({ previousSHA, commitCount: 0 }), want: "moved it to `9f3c2e1`" },
    { name: "a merge", e: { kind: "branch.merged", actor: dana, sha }, want: "merged it into `main`" },
    { name: "the end of its delivery", e: { kind: "branch.delivered", sha }, want: "It was delivered, up to `9f3c2e1`" },
    { name: "a conflict", e: { kind: "branch.conflicted", sha }, want: "It conflicts with `main` at `9f3c2e1`" },
    { name: "a description by somebody", e: { kind: "branch.description_changed", actor: dana }, want: "changed its description" },
    { name: "a description by nobody known", e: { kind: "branch.description_changed" }, want: "Its description changed" },
    { name: "archived by hand", e: { kind: "branch.archived", actor: dana, archiveCause: "request" }, want: "archived it" },
    { name: "archived with a push", e: { kind: "branch.archived", actor: dana, archiveCause: "push" }, want: "deleted it with a push, which archived it" },
    { name: "archived after its merge", e: { kind: "branch.archived", archiveCause: "merged" }, want: "It was archived, some time after its merge" },
    { name: "archived for lack of work", e: { kind: "branch.archived", archiveCause: "inactive" }, want: "It was archived, since nobody worked on it for long" },
    { name: "restored", e: { kind: "branch.restored", actor: dana }, want: "restored it" },
    { name: "restored under another name", e: { kind: "branch.restored", actor: dana, archivedName: "old" }, want: "restored it, archived as `old`" },
    { name: "a push past its requirements", e: { kind: "branch.bypassed", actor: dana, brokenRequirements: ["one approval is missing", "ci/test failed"] }, want: "pushed past what `main` requires: one approval is missing; ci/test failed" },
    { name: "a run that passed", e: ran("succeeded"), want: "[build] passed on `9f3c2e1`" },
    { name: "a run of a job since gone, that failed", e: ran("failed", null), want: "[A job] failed on `9f3c2e1`" },
    { name: "a run that was cancelled", e: ran("cancelled"), want: "[build] was cancelled on `9f3c2e1`" },
    { name: "a check", e: { kind: "check.ended", sha, check: { name: "coverage", status: "successful" } }, want: "`coverage` passed on `9f3c2e1`" },
    { name: "a delivery that starts", e: delivered("started"), want: "[Delivery 4] started to bring `9f3c2e1` to production" },
    { name: "a delivery that succeeded", e: delivered("ended", { state: "succeeded" }), want: "[Delivery 4] brought `9f3c2e1` to production" },
    { name: "a delivery that failed", e: delivered("ended", { state: "failed" }), want: "[Delivery 4] failed to bring `9f3c2e1` to production" },
    { name: "a dry run", e: delivered("ended", { state: "succeeded", dryRun: true }), want: "[Delivery 4] compared `9f3c2e1` with production" },
    { name: "a teardown", e: delivered("ended", { state: "succeeded", kind: "teardown" }), want: "[Delivery 4] took down production" },
    { name: "an issue it says it fixes", e: linked({ verb: "fixes" }), want: "said it fixes [ACME-2]" },
    { name: "an issue it says something else of", e: linked({ verb: "part-of", previousVerb: "fixes" }), want: "now says it is part of [ACME-2]" },
    { name: "an issue linked before verbs", e: linked({}), want: "linked it to [ACME-2]" },
    { name: "an issue unlinked", e: { ...linked({}), kind: "issue.branch_unlinked" }, want: "unlinked it from [ACME-2]" },
    { name: "auto-merge on", e: autoMerge("on"), want: "asked for its merge once it is ready" },
    { name: "auto-merge off by hand", e: autoMerge("off", { reason: "turned_off" }), want: "took back the ask to merge it" },
    { name: "in the merge queue", e: autoMerge("queued", {}, null), want: "It joined the merge queue" },
    { name: "out of the merge queue", e: autoMerge("unqueued", { message: "ci/test failed" }, null), want: "It left the merge queue: ci/test failed" },
    { name: "a kind this Console doesn't know", e: { kind: "branch.sang", actor: dana }, want: "branch.sang" },
  ];
  for (const { name, e, isMain, want } of cases) await t.test(name, () => assert.equal(said(e, { isMain }), want));
});

test("who did it leads the line, unless the sentence tells it whole", () => {
  for (const [e, want] of [[pushed({}), { principal: dana }], [{ ...pushed({}), actor: null }, { name: "Someone since gone" }], [ran("succeeded"), null], [delivered("started"), null], [{ kind: "branch.description_changed" }, null],
    [{ kind: "branch.archived", archiveCause: "merged" }, null], [autoMerge("on"), { principal: dana }], [autoMerge("off", { reason: "ejected" }), null], [autoMerge("off", { reason: "turned_off" }), { principal: dana }]]) assert.deepEqual(whoDid(e), want, JSON.stringify(e));
});

test("its mark says what it was, and how it went", () => {
  for (const [e, glyph, tone, options] of [[pushed({}), "git-branch", null], [pushed({}), "git-commit-horizontal", null, { isMain: true }], [pushed({ previousSHA }), "git-commit-horizontal", null], [ran("succeeded"), "check", "success"], [ran("failed"), "circle-x", "danger"], [ran("cancelled"), "ban", null],
    [delivered("started"), "rocket", null], [delivered("ended", { state: "succeeded" }), "rocket", "success"], [delivered("ended", { state: "failed" }), "circle-x", "danger"], [{ kind: "branch.merged" }, "git-merge", "success"], [autoMerge("unqueued"), "circle-x", "danger"], [{ kind: "branch.sang" }, "pencil", null]])
    assert.deepEqual(eventMark(e, options), { glyph, tone }, JSON.stringify(e));
});

test("its line links what it names", () => {
  const at = { commit: (of) => "/commit/" + of, run: (number) => "/runs/" + number, delivery: (id, number) => `/environments/${id}/deliveries/${number}` }, org = { slug: "acme" };
  const linksOf = (event, pages = at) => eventLine({ org, at: pages }, { event, actor: event.actor, at: "2026-12-28T10:00:00Z" }).querySelectorAll("a").map((a) => a.getAttribute("href"));
  assert.deepEqual(linksOf(ran("failed")), ["/runs/7", "/commit/" + sha]);
  assert.deepEqual(linksOf(delivered("started")), ["/environments/e1/deliveries/4", "/commit/" + sha]);
  assert.deepEqual(linksOf(linked({ verb: "fixes" })), ["/acme/issues/ACME-2"]);
  assert.deepEqual(linksOf(ran("failed"), { ...at, commit: null }), ["/runs/7"], "a commit that the viewer can't read isn't one");
});
