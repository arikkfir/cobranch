// Tests of the line of a branch's stops (lib/stops.js) and of what each says (lib/sentences/stops.js).
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { when } from "../public/assets/lib/format.js";
import { stopNotes, stopsLine } from "../public/assets/lib/sentences/stops.js";
import { branchStops, issueStops } from "../public/assets/lib/stops.js";

const now = new Date(2026, 11, 29, 16, 0), today = new Date(2026, 11, 29, 14, 20).toISOString(), earlier = new Date(2026, 11, 9, 14, 20).toISOString();
const clock = new Date(today).toLocaleTimeString(undefined, { timeStyle: "short" });
const dana = { displayName: "Dana" }, reviewer = { displayName: "Reviewer" };
// ready is a branch that met every requirement, as the API answers its stops.
const ready = {
  at: "queue", push: { state: "done", commitCount: 4, pushedAt: today, issueMissing: false, conflicting: false },
  checks: { state: "done", count: 3, passedCount: 3, runningCount: 0, requiredCount: 2, requiredPassedCount: 2, failedNames: [] },
  preview: { state: "done", environments: [{ name: "preview" }], paused: false, tornDown: false },
  review: { state: "done", approvalCount: 1, requiredCount: 1, openThreadCount: 0, by: dana },
  queue: { state: "waiting", autoMergeOn: false, testing: false }, live: { state: "not_started", environments: [{ name: "production" }], paused: false },
};
// changed is ready with what changes says of its stops, each over the stop's own fields.
const changed = (changes) => Object.fromEntries(Object.entries({ ...ready, ...changes }).map(([name, value]) => [name, typeof value === "object" ? { ...ready[name], ...value } : value]));
const merged = (live, changes = {}) => changed({ at: "live", queue: { state: "done", mergedBy: dana, mergedAt: today }, live, ...changes });

const cases = [
  { name: "Ready", stops: ready, line: "Every requirement is met",
    notes: { push: "4 commits", checks: "3 of 3 passed", preview: "Delivered", review: "Approved by Dana", queue: "Ready to merge", live: "After the merge" } },
  { name: "nothing to merge", line: "No commits ahead of main", notes: { push: "Nothing pushed", checks: "On every push", preview: "Not delivered yet", review: "Not asked yet", queue: "After the review" },
    stops: changed({ at: "push", push: { state: "not_started", commitCount: 0 }, checks: { state: "not_started", requiredCount: 0 }, preview: { state: "not_started" }, review: { state: "not_started" }, queue: { state: "not_started" } }) },
  { name: "a push that isn't worked out", stops: changed({ at: "push", push: { state: "running", commitCount: undefined }, checks: { state: "skipped" } }), line: "Processing", notes: { push: "Processing", checks: "No checks" } },
  { name: "no linked issue", stops: changed({ at: "push", push: { state: "waiting", issueMissing: true }, queue: { state: "not_started", autoMergeOn: true } }), line: "Needs a linked issue",
    notes: { push: "No linked issue", queue: "Merges by itself" } },
  { name: "a conflict with main", stops: changed({ at: "push", push: { state: "failed", conflicting: true }, queue: { state: "not_started" } }), line: "Conflicts with main", notes: { push: "Conflicts with main" } },
  { name: "an unknown count of commits", stops: changed({ push: { commitCount: undefined } }), line: "Every requirement is met", notes: { push: "Pushed" } },
  { name: "checks that run", stops: changed({ at: "checks", checks: { state: "running", passedCount: 1, runningCount: 2, requiredPassedCount: 1 } }), line: "Checks running, 1 of 2", notes: { checks: "1 of 3 passed" } },
  { name: "a check that failed", stops: changed({ at: "checks", checks: { state: "failed", passedCount: 2, failedNames: ["ci/test"] } }), line: "ci/test failed", notes: { checks: "ci/test failed" } },
  { name: "checks that failed", stops: changed({ at: "checks", checks: { state: "failed", passedCount: 1, failedNames: ["ci/test", "ci/lint"] } }), line: "2 checks failed", notes: { checks: "2 checks failed" } },
  { name: "a check that hasn't reported", stops: changed({ at: "checks", checks: { state: "not_started", passedCount: 1 } }), line: "Waits for its checks", notes: { checks: "Not reported yet" } },
  { name: "a failed check that isn't required", stops: changed({ checks: { passedCount: 2, failedNames: ["ci/lint"] } }), line: "Every requirement is met", notes: { checks: "2 required passed" } },
  { name: "a preview on its way", stops: changed({ at: "preview", preview: { state: "running" } }), line: "Its preview is on its way", notes: { preview: "Delivering" } },
  { name: "a paused preview", stops: changed({ at: "preview", preview: { state: "waiting", paused: true } }), line: "Its preview is paused", notes: { preview: "Paused" } },
  { name: "a preview that failed", stops: changed({ at: "preview", preview: { state: "failed" } }), line: "Its preview failed", notes: { preview: "Delivery failed" } },
  { name: "a preview that hasn't started", stops: changed({ at: "preview", preview: { state: "not_started" } }), line: "Waits for its preview", notes: { preview: "Not delivered yet" } },
  { name: "no preview and no review", stops: changed({ preview: { state: "skipped" }, review: { state: "skipped" } }), line: "Every requirement is met", notes: { preview: "No preview", review: "Not required" } },
  { name: "nobody's review", stops: changed({ at: "review", review: { state: "waiting", approvalCount: 0 } }), line: "Needs a review", notes: { review: "Needs a review" } },
  { name: "one approval of two", stops: changed({ at: "review", review: { state: "waiting", requiredCount: 2 } }), line: "1 of 2 approvals", notes: { review: "1 of 2 approvals" } },
  { name: "an approval, but not of the reviewer its base names", stops: changed({ at: "review", review: { state: "waiting" } }), line: "Needs a review", notes: { review: "Needs a review" } },
  { name: "an open comment", stops: changed({ at: "review", review: { state: "waiting", openThreadCount: 1 } }), line: "1 open comment", notes: { review: "1 open comment" } },
  { name: "changes requested", stops: changed({ at: "review", review: { state: "failed" } }), line: "Changes requested", notes: { review: "Changes requested" } },
  { name: "an agent that reads it", stops: changed({ at: "review", review: { state: "running", by: reviewer } }), line: "Reviewer is reading it", notes: { review: "Reviewer is reading" } },
  { name: "an agent that a visitor doesn't read of", stops: changed({ at: "review", review: { state: "running", by: undefined } }), line: "An agent is reading it", notes: { review: "An agent is reading" } },
  { name: "two approvals", stops: changed({ review: { approvalCount: 2 } }), line: "Every requirement is met", notes: { review: "2 approvals" } },
  { name: "a review that isn't an approval", stops: changed({ review: { approvalCount: 0, requiredCount: 0 } }), line: "Every requirement is met", notes: { review: "Reviewed" } },
  { name: "first in the queue", stops: changed({ queue: { state: "running", position: 1 } }), line: "First in line", notes: { queue: "First in line" } },
  { name: "twelfth in the queue", stops: changed({ queue: { state: "running", position: 12 } }), line: "12th in line", notes: { queue: "12th in line" } },
  { name: "about to enter the queue", stops: changed({ queue: { state: "running", autoMergeOn: true } }), line: "Joining the queue", notes: { queue: "Joining the queue" } },
  { name: "taken out of the queue", stops: changed({ queue: { state: "failed", message: "It conflicts with main." } }), line: "Taken out of the merge queue", notes: { queue: "Taken out" } },
  { name: "a visitor's", stops: { ...ready, queue: undefined }, line: "Every requirement is met", notes: { queue: "After the review" } },
  { name: "live today", stops: merged({ state: "done", since: today }), line: "Live since " + clock, notes: { queue: "Merged by Dana", live: "Production, " + clock } },
  { name: "live since a day before, in two environments", stops: merged({ state: "done", since: earlier, environments: [{ name: "production" }, { name: "docs" }] }), line: "Live since " + when(earlier),
    notes: { live: "2 environments, " + when(earlier) } },
  { name: "live where nothing follows main any more", stops: merged({ state: "done", since: today, environments: [] }), line: "Live since " + clock, notes: { live: "Live, " + clock } },
  { name: "live since nobody knows when", stops: merged({ state: "done" }), line: "Merged and live", notes: { live: "Delivered" } },
  { name: "merged by whoever is gone", stops: merged({ state: "running" }, { queue: { state: "done" } }), line: "Merged, on its way to live", notes: { queue: "Merged", live: "Delivering" } },
  { name: "merged, its delivery paused", stops: merged({ state: "waiting", paused: true }), line: "Merged, its delivery is paused", notes: { live: "Paused" } },
  { name: "merged, its delivery failed", stops: merged({ state: "failed" }), line: "Merged, its delivery failed", notes: { live: "Delivery failed" } },
  { name: "merged where nothing follows main", stops: merged({ state: "skipped", environments: [] }), line: "Merged", notes: { live: "Not delivered anywhere" } },
  { name: "nothing follows main", stops: changed({ live: { state: "skipped", environments: [] } }), line: "Every requirement is met", notes: { live: "Nothing follows main" } },
  { name: "archived without a merge", stops: changed({ at: "checks", preview: { tornDown: true }, queue: { state: "skipped" }, live: { state: "skipped" } }), line: "Archived without a merge", notes: { preview: "Torn down", queue: "Not merged", live: "Not merged" } },
];

test("what a branch's stops say", async (t) => {
  for (const c of cases) await t.test(c.name, () => {
    const notes = stopNotes(c.stops, now);
    assert.deepEqual({ line: stopsLine(c.stops, now), notes: Object.fromEntries(Object.keys(c.notes).map((name) => [name, notes[name]])) }, { line: c.line, notes: c.notes });
    assert.deepEqual(Object.entries(notes).filter(([, note]) => !note), [], "every stop says something");
  });
});

test("branchStops", async (t) => {
  const dots = (stops) => [...branchStops("#412", stops).querySelectorAll(".line-stop")].map((dot) => dot.className.replace(/.*line-stop-/, "")).join(" ");
  const shown = [
    { name: "Ready", stops: ready, want: "done done done done ready next" },
    { name: "at work", stops: changed({ checks: { state: "running" }, review: { state: "running" }, preview: { state: "failed" }, queue: { state: "running" } }), want: "done now failed agent now next" },
    { name: "live", stops: merged({ state: "done" }, { preview: { state: "skipped" } }), want: "done done next done done live" },
    { name: "a visitor's", stops: { ...ready, queue: undefined }, want: "done done done done next next" },
  ];
  for (const c of shown) await t.test(c.name, () => assert.equal(dots(c.stops), c.want));
  await t.test("in one picture, it says every stop", () => assert.equal(branchStops("#412", merged({ state: "done" }, { preview: { state: "skipped" } })).getAttribute("aria-label"),
    "#412: Push, Done; Checks, Done; Preview, Skipped; Review, Done; Queue, Done; Live, Live"));
  await t.test("large, it links its stops and says more of each", () => {
    const line = branchStops("The line of #412", ready, { size: "large", linkOf: (name) => ({ href: "/" + name }), selected: "review", now });
    const stops = [...line.querySelectorAll("a.line-stop")];
    assert.deepEqual(stops.map((stop) => stop.getAttribute("href")), ["/push", "/checks", "/preview", "/review", "/queue", "/live"]);
    assert.deepEqual(stops.map((stop) => stop.querySelector(".line-stop-note").textContent), ["4 commits", "3 of 3 passed", "Delivered", "Approved by Dana", "Ready to merge", "After the merge"]);
    assert.deepEqual(stops.filter((stop) => stop.getAttribute("aria-current")).map((stop) => stop.getAttribute("href")), ["/review"]);
  });
  await t.test("slim, it says more of the stop it stands at alone", () => assert.deepEqual([...branchStops("#412", ready, { size: "slim" }).querySelectorAll(".line-stop-note")].map((note) => note.textContent), ["Ready to merge"]));
  await t.test("none for a branch without stops", () => assert.equal(branchStops("main", undefined), null));
});

test("issueStops", async (t) => {
  const said = (issue) => [...issueStops({ identifier: "KF-61", ...issue }).querySelectorAll(".line-stop")].map((stop) => [stop.className.replace(/.*line-stop-/, ""), stop.querySelector(".line-stop-note")?.textContent].filter(Boolean).join(": "));
  const shown = [
    { name: "not begun", issue: { status: "backlog" }, want: ["now", "next", "next", "next", "next", "next"] },
    { name: "in review", issue: { status: "in_review" }, want: ["done", "done", "done", "now", "next", "next"] },
    { name: "blocked, where its work stands", issue: { status: "blocked" }, want: ["done", "done", "now", "next", "next", "next"] },
    { name: "delivered", issue: { status: "delivered" }, want: ["done", "done", "done", "done", "done", "live"] },
    { name: "a plan that waits", issue: { status: "todo", drive: { needs: "approval" } }, want: ["done", "agent: The plan waits for you", "next", "next", "next", "next"] },
    { name: "a question", issue: { status: "in_progress", drive: { needs: "answer" } }, want: ["done", "done", "agent: Its question waits for you", "next", "next", "next"] },
    { name: "an agent that stopped", issue: { status: "in_progress", drive: { needs: "resume" } }, want: ["done", "done", "agent: It waits for you to go on", "next", "next", "next"] },
    { name: "an agent at work", issue: { status: "in_progress", drive: { state: "working" } }, want: ["done", "done", "now", "next", "next", "next"] },
  ];
  for (const { name, issue, want } of shown) await t.test(name, () => assert.deepEqual(said(issue), want));
  await t.test("none for one that went another way", () => assert.equal(issueStops({ identifier: "KF-61", status: "duplicate" }), null));
});
