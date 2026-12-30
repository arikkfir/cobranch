// Tests of what happened to an issue (lib/issueevents.js): each event in a sentence (lib/sentences/issueevents.js), and the
// events on the issue's page and in the side panel, newest first. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { happenedInPanel, happenedOnPage } = await import("../public/assets/lib/issueevents.js");
const { eventParts, eventTone, whoDid } = await import("../public/assets/lib/sentences/issueevents.js");
const { setMe } = await import("../public/assets/lib/state.js");
setMe({ id: "u9" });

const issue = { id: "i2", identifier: "ACME-2", number: 2, kind: "issue", title: "Fix the footer" };
const dana = { id: "u1", displayName: "Dana" }, builder = { id: "a1", displayName: "Builder", isAgent: true };
const year = new Date().getFullYear() - 1; // whose dates say their year
const at = (day) => new Date(year, 11, day, 12).toISOString();
// said is what e says after who did it: `code` between backticks, and a subject line between asterisks.
const said = (e, about = issue) => eventParts(about, e).map((part) => (part.code ? "`" + part.code + "`" : part.subject ? "*" + part.subject + "*" : part)).join("");
const changed = (...changes) => ({ kind: "issue.changed", actor: dana, changes: changes.map(([field, from, to]) => ({ field, from, to })) });
const branch = (fields) => ({ repository: "website", name: "feature", ...fields }), linked = (fields) => ({ kind: "issue.branch_linked", branch: branch(fields) });
const drive = (kind, more = {}, actor = dana) => ({ kind: "issue.drive_" + kind, actor, drive: { agentName: "Builder", ...more } });
const movedBy = (cause, from = "in_progress", to = "in_review") => ({ kind: "issue.changed", changes: [{ field: "status", from, to }], cause: { repository: "website", branch: "feature", ...cause } });

test("each event says what was done, in a sentence", async (t) => {
  const artifact = { id: "a1", title: "crash.log" };
  const cases = [
    { name: "opened", e: { kind: "issue.created" }, want: "opened the issue" },
    { name: "an epic opened", e: { kind: "issue.created" }, about: { ...issue, kind: "epic" }, want: "opened the epic" },
    { name: "imported", e: { kind: "issue.imported" }, want: "imported the issue" },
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
  for (const { name, e, about, want } of cases) await t.test(name, () => assert.equal(said(e, about), want));
});

test("a move that a branch made, or an epic's issue, leads with what made it", async (t) => {
  const epic = { ...issue, kind: "epic" };
  const cases = [
    { name: "a review", e: movedBy({ event: "reviewed" }), want: "`website/feature` got a review, so the issue moved to In review" },
    { name: "a push after its merge", e: movedBy({ event: "pushed" }, "merged", "in_progress"), want: "`website/feature` got new commits after its merge, so the issue moved back to In progress" },
    { name: "a first push", e: movedBy({ event: "pushed" }, "todo", "in_progress"), want: "`website/feature` was pushed, so the issue moved to In progress" },
    { name: "a merge", e: movedBy({ event: "merged" }, "in_review", "merged"), want: "`website/feature` merged, so the issue moved to Merged" },
    { name: "a change of the verb", e: movedBy({ event: "verb_changed" }, "merged", "in_progress"), want: "`website/feature` changed what it does for it, so the issue moved back to In progress" },
    { name: "a branch they can't read", e: movedBy({ event: "archived", branch: undefined }, "in_review", "canceled"), want: "A branch of a repository you don’t read was archived, so the issue moved to Canceled" },
    { name: "an issue that joined an epic", e: movedBy({ event: "joined", issue: "ACME-5" }, "delivered", "in_progress"), about: epic, want: "ACME-5 joined, so the epic moved back to In progress" },
    { name: "an epic's issue they can't read", e: movedBy({ event: "deleted" }, "in_progress", "delivered"), about: epic, want: "An issue you don’t read was deleted, so the epic moved to Delivered" },
  ];
  for (const { name, e, about, want } of cases) await t.test(name, () => assert.deepEqual([said(e, about), whoDid(e)], [want, null]));
});

test("an event names who did it, and stands in the tone of where it took the issue", () => {
  assert.deepEqual([changed(["status", "todo", "merged"]), drive("needs_you", { needs: "resume" }, null), { kind: "issue.created" }].map(whoDid), [{ principal: dana }, { name: "Builder" }, { name: "Someone since gone" }]);
  const cases = [
    [changed(["status", "todo", "merged"]), "success"], [changed(["priority", "none", "high"]), null], [{ kind: "issue.relation_added", relation: { kind: "blocked_by" } }, "danger"],
    [{ kind: "issue.relation_added", relation: { kind: "blocks" } }, null], [{ kind: "issue.relation_removed", relation: { kind: "blocked_by" } }, null],
  ];
  for (const [e, want] of cases) assert.equal(eventTone(e), want, e.kind);
});

test("the page and the panel show the events newest first, with who did each and when", () => {
  const events = [{ kind: "issue.created", actor: dana, at: at(1) }, { ...changed(["title", "", "Fix `footer`"]), app: { name: "Linear" }, at: at(2) }, { ...movedBy({ event: "reviewed" }), at: at(3) }];
  const onPage = happenedOnPage(issue, events), rows = onPage.querySelectorAll(".issue-event");
  assert.equal(onPage.querySelector("h2").textContent, "What happened");
  assert.deepEqual(rows.map((row) => [row.querySelector(".issue-event-words").textContent, row.querySelector("time").textContent]), [
    ["website/feature got a review, so the issue moved to In review", "Dec 3, " + year], ["Dana via Linear renamed it to “Fix footer”", "Dec 2, " + year], ["Dana opened the issue", "Dec 1, " + year]]);
  assert.deepEqual(rows.map((row) => row.className), ["issue-event tone-warning", "issue-event", "issue-event"]);
  assert.deepEqual(happenedInPanel(issue, events).querySelectorAll(".event-words").map((el) => el.textContent), rows.map((row) => row.querySelector(".issue-event-words").textContent));
});
