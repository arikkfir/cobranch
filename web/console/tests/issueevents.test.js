// Tests of what happened to an issue, as a line of its activity (lib/issueevents.js) and in the words of
// lib/sentences/issueevents.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { eventLine } = await import("../public/assets/lib/issueevents.js");
const { eventMark, eventParts, whoDid } = await import("../public/assets/lib/sentences/issueevents.js");
const { setMe } = await import("../public/assets/lib/state.js");
setMe({ id: "u9" });

const dana = { id: "u1", displayName: "Dana" }, builder = { id: "a1", displayName: "Builder" };
const year = new Date().getFullYear() - 1; // whose dates say their year
const at = (day) => new Date(year, 11, day, 12).toISOString();
// said is what e says after who did it: a branch, or the code of one, between backticks, and a subject line between asterisks.
const said = (e) => eventParts(e).map((part) => (part.code ? "`" + part.code + "`" : part.branch ? "`" + part.branch.repository + "/" + part.branch.name + "`" : part.subject ? "*" + part.subject + "*" : part.strong ?? part.issue ?? part)).join("");
const changed = (...changes) => ({ kind: "issue.changed", actor: dana, changes: changes.map(([field, from, to]) => ({ field, from, to })) });
const branch = (fields) => ({ repository: "website", name: "feature", ...fields }), linked = (fields) => ({ kind: "issue.branch_linked", branch: branch(fields) });
const drive = (kind, more = {}, actor = dana) => ({ kind: "issue.drive_" + kind, actor, drive: { agentName: "Builder", ...more } });
const movedBy = (cause, from = "in_progress", to = "in_review") => ({ kind: "issue.changed", changes: [{ field: "status", from, to }], cause: { repository: "website", branch: "feature", ...cause } });

test("each event says what was done, in a sentence", async (t) => {
  const artifact = { id: "a1", title: "crash.log" };
  const cases = [
    { name: "opened", e: { kind: "issue.created" }, want: "opened it" },
    { name: "imported", e: { kind: "issue.imported" }, want: "imported it" },
    { name: "a kind this Console doesn't know", e: { kind: "issue.sang" }, want: "issue.sang" },
    { name: "a status by hand", e: changed(["status", "todo", "in_review"]), want: "moved it to In review" },
    { name: "a status by hand, back", e: changed(["status", "in_review", "todo"]), want: "moved it back to Todo" },
    { name: "what was set, together", e: changed(["priority", "none", "urgent"], ["estimate", "m", "l"]), want: "set the priority to Urgent and the size to L" },
    { name: "what was taken off", e: changed(["priority", "high", "none"], ["estimate", "m", "none"]), want: "took off the priority and the size" },
    { name: "a new subject line", e: changed(["title", "Fix `it`", "Fix the footer"]), want: "renamed it to “*Fix the footer*”" },
    { name: "several, as a list", e: changed(["description", "", ""], ["assignee", "", "Alice"], ["labels", "", "bug, docs"]), want: "edited the description, assigned Alice, and labeled it bug, docs" },
    { name: "nobody any more, and no label", e: changed(["assignee", "Alice", ""], ["labels", "bug", ""]), want: "unassigned Alice, and took off its labels" },
    { name: "a field this Console doesn't know", e: changed(["mood", "", "fine"]), want: "changed its mood" },
    { name: "moved from one repository to another", e: changed(["repository", "web", "api"]), want: "moved it from web to api" },
    { name: "moved to a repository, from one they don't read", e: changed(["repository", "", "api"]), want: "moved it to api" },
    { name: "moved to a repository they don't read", e: changed(["repository", "web", ""]), want: "moved it out of web" },
    { name: "moved between two they don't read", e: changed(["repository", "", ""]), want: "moved it to another repository" },
    { name: "put in an epic", e: changed(["epic", "", "ACME-4"]), want: "put it in epic ACME-4" },
    { name: "moved to another epic", e: changed(["epic", "ACME-4", "ACME-7"]), want: "moved it from epic ACME-4 to ACME-7" },
    { name: "taken out of an epic", e: changed(["epic", "ACME-4", ""]), want: "took it out of epic ACME-4" },
    { name: "a task", e: { kind: "issue.task_started", task: { number: 5 } }, want: "started task #5" },
    { name: "a task on a branch", e: { kind: "issue.task_started", task: { number: 5, branch: "feature" } }, want: "started task #5 on `feature`" },
    { name: "linked by its name", e: linked({ origin: "name", verb: "fixes" }), want: "linked `website/feature`, which fixes it, by its name" },
    { name: "linked by its description as part of it", e: linked({ origin: "description", verb: "part-of" }), want: "linked `website/feature`, which is part of it, by its description" },
    { name: "linked by hand", e: linked({ origin: "hand", verb: "fixes" }), want: "linked `website/feature`, which fixes it, by hand" },
    { name: "its verb changed", e: linked({ origin: "description", verb: "part-of", previousVerb: "fixes" }), want: "changed `website/feature` from fixes to part of, by its description" },
    { name: "linked by its name before verbs", e: linked({ origin: "name" }), want: "linked `website/feature` by its name" },
    { name: "linked by hand before verbs", e: linked({ origin: "hand" }), want: "linked `website/feature`" },
    { name: "a branch they can't read", e: { kind: "issue.branch_linked", branch: { origin: "name", verb: "fixes" } }, want: "linked a branch of a repository you don’t read, which fixes it, by its name" },
    { name: "unlinked by hand", e: { kind: "issue.branch_unlinked", branch: branch({ origin: "hand" }) }, want: "unlinked `website/feature`" },
    { name: "unlinked by its description", e: { kind: "issue.branch_unlinked", branch: branch({ origin: "description" }) }, want: "unlinked `website/feature`, whose description no longer names it" },
    { name: "blocked by another", e: { kind: "issue.relation_added", relation: { kind: "blocked_by", identifier: "ACME-5" } }, want: "marked it blocked by ACME-5" },
    { name: "no duplicate any more", e: { kind: "issue.relation_removed", relation: { kind: "duplicates", identifier: "ACME-1" } }, want: "unmarked it a duplicate of ACME-1" },
    { name: "a relation to one deleted since", e: { kind: "issue.relation_removed", relation: { kind: "related", identifier: "ACME-3", deleted: true } }, want: "unrelated it from ACME-3, since deleted" },
    { name: "a relation to one they don't read", e: { kind: "issue.relation_added" }, want: "changed its relations" },
    { name: "a file added", e: { kind: "issue.artifact_added", artifact }, want: "added “crash.log”" },
    { name: "a file opened", e: { kind: "issue.artifact_opened", artifact }, want: "opened “crash.log” to everyone who reads this" },
    { name: "a file closed", e: { kind: "issue.artifact_closed", artifact }, want: "closed “crash.log” to those it isn’t shared with" },
    { name: "a file removed, which names it no more", e: { kind: "issue.artifact_removed", artifact: { id: "a1" } }, want: "removed an artifact" },
    { name: "a plan", e: drive("needs_you", { needs: "approval", plan: 2 }, builder), want: "posted plan 2" },
    { name: "a question", e: drive("needs_you", { needs: "answer" }, builder), want: "asked a question" },
    { name: "a task that stopped by itself", e: drive("needs_you", { needs: "resume" }, null), want: "stopped before the work was done" },
    { name: "a task a person cancelled", e: drive("needs_you", { needs: "resume" }), want: "stopped Builder’s task" },
    { name: "a yes", e: drive("approved", { plan: 2 }), want: "approved plan 2" },
    { name: "changes", e: drive("changes_asked", { plan: 1 }), want: "asked for changes to plan 1" },
    { name: "a pause", e: drive("paused"), want: "paused Builder" },
    { name: "going on", e: drive("resumed"), want: "resumed Builder" },
  ];
  for (const { name, e, want } of cases) await t.test(name, () => assert.equal(said(e), want));
});

test("a move that a branch made, or an epic's issue, leads with what made it", async (t) => {
  const cases = [
    { name: "a review", e: movedBy({ event: "reviewed" }), want: "`website/feature` got a review, so it moved to In review" },
    { name: "a push after its merge", e: movedBy({ event: "pushed" }, "merged", "in_progress"), want: "`website/feature` got new commits after its merge, so it moved back to In progress" },
    { name: "a first push", e: movedBy({ event: "pushed" }, "todo", "in_progress"), want: "`website/feature` was pushed, so it moved to In progress" },
    { name: "a merge", e: movedBy({ event: "merged" }, "in_review", "merged"), want: "`website/feature` merged, so it moved to Merged" },
    { name: "a change of the verb", e: movedBy({ event: "verb_changed" }, "merged", "in_progress"), want: "`website/feature` changed what it does for it, so it moved back to In progress" },
    { name: "a branch they can't read", e: movedBy({ event: "archived", branch: undefined }, "in_review", "canceled"), want: "A branch of a repository you don’t read was archived, so it moved to Canceled" },
    { name: "an issue that joined an epic", e: movedBy({ event: "joined", issue: "ACME-5" }, "delivered", "in_progress"), want: "ACME-5 joined, so it moved back to In progress" },
    { name: "an epic's issue they can't read", e: movedBy({ event: "deleted" }, "in_progress", "delivered"), want: "An issue you don’t read was deleted, so it moved to Delivered" },
  ];
  for (const { name, e, want } of cases) await t.test(name, () => assert.deepEqual([said(e), whoDid(e)], [want, null]));
});

test("an event names who did it, and its mark says what it did, or where it took the issue", () => {
  assert.deepEqual([changed(["status", "todo", "merged"]), drive("needs_you", { needs: "resume" }, null), { kind: "issue.created" }].map(whoDid), [{ principal: dana }, { name: "Builder" }, { name: "Someone since gone" }]);
  const cases = [
    [changed(["status", "todo", "merged"]), "pencil", "success"], [changed(["priority", "none", "high"]), "pencil", null], [movedBy({ event: "reviewed" }), "eye", null], [movedBy({ event: "pushed" }, "todo", "in_progress"), "git-branch", null],
    [{ kind: "issue.relation_added", relation: { kind: "blocked_by" } }, "link", null], [drive("needs_you", { needs: "resume" }), "circle-pause", "danger"], [drive("needs_you", { needs: "approval" }), "hand", null], [drive("approved"), "check", "success"],
    [{ kind: "issue.task_started" }, "sparkles", "ai"], [{ kind: "issue.sang" }, "pencil", null],
  ];
  for (const [e, glyph, tone] of cases) assert.deepEqual(eventMark(e), { glyph, tone }, e.kind);
});

test("a line says who did it, through which app and when, and leads to what it names", async (t) => {
  const feature = { number: 12, name: "feature", repository: { slug: "website" } }, linksOf = (el) => el.querySelectorAll("a").map((a) => [a.textContent, a.getAttribute("href")]);
  const cases = [
    { name: "a person, through an app", e: { ...changed(["title", "", "Fix `footer`"]), app: { name: "Linear" } }, want: "Dana via Linear renamed it to “Fix footer”", links: [] },
    { name: "a branch of the issue", e: movedBy({ event: "reviewed" }), want: "#12 got a review, so it moved to In review", links: [["#12", "/acme/website/branches/feature"]] },
    { name: "a branch that it no longer has", e: movedBy({ event: "reviewed", branch: "other" }), want: "website/other got a review, so it moved to In review", links: [] },
    { name: "another issue", e: { kind: "issue.relation_added", actor: dana, relation: { kind: "duplicated_by", identifier: "ACME-5" } }, want: "Dana marked ACME-5 a duplicate of it", links: [["ACME-5", "/acme/issues/ACME-5"]] },
  ];
  for (const { name, e: { actor, app, ...event }, want, links } of cases) {
    await t.test(name, () => {
      const line = eventLine({ slug: "acme" }, { event, actor, app, at: at(3) }, [feature]);
      assert.deepEqual([line.querySelector(".activity-line-words").textContent, line.querySelector("time").textContent, linksOf(line)], [want, "Dec 3, " + year, links]);
    });
  }
});
