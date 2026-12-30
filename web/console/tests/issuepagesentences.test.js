// Tests of what an issue's page says of how far the issue is (lib/sentences/issue.js): its history, its six stops and the
// sentence over them. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

// What lib/sentences/issue.js imports listens to the page as it loads, which this test doesn't look at.
Object.assign(globalThis, { window: globalThis, location: new URL("https://console.test/acme/issues"), matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} },
  addEventListener() {}, setInterval: () => 0 });
const { issueSentence, issueStops, statusHistory } = await import("../public/assets/lib/sentences/issue.js");

const now = new Date(2026, 10, 7, 15, 0);
// on is noon of a day of November 2026, or of October for one past 20, as the API writes a moment.
const on = (day) => new Date(2026, day > 20 ? 9 : 10, day, 12, 0).toISOString();
const noa = { id: "u2", displayName: "Noa Levi" }, app = { id: "r1", slug: "app" }, cli = { id: "r2", slug: "cli" };
// issueOf is an issue of repository app, opened on October 27.
const issueOf = (status, more = {}) => ({ identifier: "ACME-42", number: 42, status, statusOrigin: "branches", createdAt: on(27), createdBy: noa, repository: app, blockedBy: [], ...more });
// moved is an event that moved an issue: by a branch where cause says what it did, or else by Noa.
const moved = (from, to, day, cause) => ({ kind: "issue.changed", at: on(day), actor: noa, changes: [{ field: "status", from, to }], ...(cause ? { cause: { repository: "app", branch: "push-worker", event: cause } } : {}) });
// branchOf is one of its branches.
const branchOf = (stage, { number = 412, name = "push-worker", repository = app, verb = "fixes", ...stops } = {}) => ({ number, name, repository, stage, verb, stops: { review: { state: "done", approvalCount: 1, requiredCount: 1 }, ...stops } });
const second = { number: 88, name: "push-timing", repository: cli, verb: "part-of" };

const planned = moved("backlog", "todo", 2), started = moved("todo", "in_progress", 3, "linked"), reviewed = moved("in_progress", "in_review", 4, "reviewed"), merged = moved("in_review", "merged", 5, "merged");
const delivered = moved("merged", "delivered", 6, "delivered");

test("statusHistory", () => {
  const events = [{ kind: "issue.created", at: on(27), changes: [] }, planned, { kind: "issue.changed", at: on(3), changes: [{ field: "priority", from: "none", to: "high" }] }, started];
  assert.deepEqual(statusHistory(issueOf("in_progress"), events).map(({ status, from, at }) => [status, from, at]), [["backlog", undefined, on(27)], ["todo", "backlog", on(2)], ["in_progress", "todo", on(3)]]);
  assert.deepEqual(statusHistory(issueOf("todo"), []), [{ status: "todo", at: on(27) }], "one that never moved has the status it was opened with");
});

test("issueStops", async (t) => {
  const cases = [
    { name: "in the backlog", status: "backlog", events: [], branches: [],
      want: ["Backlog now Since Oct 27", "Todo next When someone plans it", "In progress next When a branch works on it", "In review next When its branch gets a review", "Merged next When its branch merges", "Delivered next When main is delivered"] },
    { name: "in review", status: "in_review", events: [planned, started, reviewed], branches: [branchOf("reviewed")],
      want: ["Backlog done Oct 27", "Todo done Planned Nov 2", "In progress done Nov 3", "In review now Since Nov 4", "Merged next When its branch merges", "Delivered next When main is delivered"] },
    { name: "with several branches", status: "in_progress", events: [planned, started], branches: [branchOf("active"), branchOf("active", second)],
      want: ["Backlog done Oct 27", "Todo done Planned Nov 2", "In progress now Since Nov 3", "In review next When its branches get a review", "Merged next When its branches merge", "Delivered next When main is delivered"] },
    { name: "with branches of which none fixes it", status: "in_progress", events: [started], branches: [branchOf("active", second)],
      want: ["Backlog done", "Todo done Planned Oct 27", "In progress now Since Nov 3", "In review next When its branch gets a review", "Merged next When a branch that fixes it merges", "Delivered next When main is delivered"] },
    { name: "back from its merge, today", status: "in_progress", events: [planned, started, reviewed, merged, moved("merged", "in_progress", 7, "pushed")], branches: [branchOf("active")],
      want: ["Backlog done Oct 27", "Todo done Planned Nov 2", "In progress now Again since 12:00 PM", "In review next Was here Nov 4", "Merged next Was here Nov 5", "Delivered next When main is delivered"] },
    { name: "blocked", status: "blocked", events: [planned, moved("todo", "blocked", 6)], branches: [],
      want: ["Backlog done Oct 27", "Todo done Planned Nov 2", "Blocked failed Since yesterday", "In review next When its branch gets a review", "Merged next When its branch merges", "Delivered next When main is delivered"] },
    { name: "delivered", status: "delivered", events: [planned, started, reviewed, merged, delivered], branches: [branchOf("delivered")],
      want: ["Backlog done Oct 27", "Todo done Planned Nov 2", "In progress done Nov 3", "In review done Nov 4", "Merged done Nov 5", "Delivered live Yesterday"] },
    { name: "canceled once it was in progress", status: "canceled", events: [planned, started, moved("in_progress", "canceled", 5)], branches: [],
      want: ["Backlog done Oct 27", "Todo done Planned Nov 2", "In progress done Nov 3", "In review next minus", "Merged next minus", "Delivered next minus"] },
    { name: "opened as canceled", status: "canceled", events: [], branches: [], want: ["Backlog next minus", "Todo next minus", "In progress next minus", "In review next minus", "Merged next minus", "Delivered next minus"] },
    { name: "a dropped branch, which counts for nothing", status: "in_review", events: [reviewed], branches: [branchOf("reviewed"), branchOf("abandoned", second)],
      want: ["Backlog done", "Todo done", "In progress done Oct 27", "In review now Since Nov 4", "Merged next When its branch merges", "Delivered next When main is delivered"] },
  ];
  for (const { name, status, events, branches, want } of cases) await t.test(name, () => {
    const issue = issueOf(status), stops = issueStops(issue, statusHistory(issue, events), branches, now);
    // Some versions of Node write a narrow no-break space before PM.
    assert.deepEqual(stops.map(({ word, state, note, glyph }) => [word, state, glyph === "minus" ? glyph : note].filter(Boolean).join(" ").replace("\u202f", " ")), want);
  });
});

// said is the sentence in one text: its tone, then what it starts with, starred, and what a part opens in brackets.
const partsOf = (parts) => parts.map((p) => (p.words === undefined ? p : p.issue || p.branch ? "[" + p.words + "]" : p.isBlocking ? "!" + p.words : p.words)).join("");
const said = ({ tone, lead, rest }) => (tone + ": *" + partsOf(lead) + "* " + partsOf(rest)).replace("\u202f", " ").trim();

test("issueSentence", async (t) => {
  const byHand = { statusOrigin: "hand" }, blocked = { blockedBy: ["ACME-57"] }, arik = { assignee: { id: "u1", displayName: "Arik Kfir" } };
  const review = (state, more) => ({ review: { state, approvalCount: 0, requiredCount: 1, openThreadCount: 0, ...more } });
  const cases = [
    { name: "in the backlog", status: "backlog", events: [], want: "neutral: *In the backlog.* Nobody has it, and no branch works on it yet." },
    { name: "planned, for someone", status: "todo", more: arik, events: [planned], want: "neutral: *Planned.* Arik Kfir has it, and no branch works on it yet." },
    { name: "in progress without a branch", status: "in_progress", more: arik, events: [started], want: "info: *In progress.* Arik Kfir has it, and no branch works on it yet." },
    { name: "in progress", status: "in_progress", events: [started], branches: [branchOf("active")], want: "info: *In progress.* Its one branch has no review yet." },
    { name: "in progress, with two branches", status: "in_progress", events: [started], branches: [branchOf("active"), branchOf("active", second)], want: "info: *In progress.* Its two branches have no review yet." },
    { name: "as far as the slowest of its branches", status: "in_progress", events: [started], branches: [branchOf("active"), branchOf("reviewed", second), branchOf("merged", { number: 9 })],
      want: "info: *In progress.* One of its three branches has no review yet. An issue is as far as its slowest branch." },
    { name: "merged by a branch that is a part of it", status: "in_progress", events: [started], branches: [branchOf("merged", second)], want: "info: *In progress.* Its one branch merged, and is only a part of it. More work is still to come." },
    { name: "after a dropped try", status: "in_progress", events: [started], branches: [branchOf("active", second), branchOf("abandoned")], want: "info: *In progress.* [cli#88] has no review yet." },
    { name: "back, because of its branch", status: "in_progress", events: [started, reviewed, merged, moved("merged", "in_progress", 6, "pushed")], branches: [branchOf("active")],
      want: "info: *Back in progress since yesterday,* because [#412] got new commits after its merge. They need a review of their own." },
    { name: "back, because of a push during its review", status: "in_progress", events: [started, reviewed, moved("in_review", "in_progress", 6, "pushed")], branches: [branchOf("active")],
      want: "info: *Back in progress since yesterday,* because [#412] got new commits. They need a review of their own." },
    { name: "back, because of a branch linked since", status: "in_progress", events: [started, reviewed, moved("in_review", "in_progress", 5, "linked")], branches: [branchOf("active"), branchOf("reviewed", second)],
      want: "info: *Back in progress since Nov 5,* because [#412] was linked to it. One of its two branches has no review yet. An issue is as far as its slowest branch." },
    { name: "back, because of a branch it lost, and blocked", status: "in_progress", more: blocked, events: [reviewed, { ...moved("in_review", "in_progress", 5, "unlinked"), cause: { event: "unlinked" } }], branches: [branchOf("active")],
      want: "info: *Back in progress since Nov 5,* and !blocked by [ACME-57]. A branch of a repository you don’t read was unlinked from it. Its one branch has no review yet." },
    { name: "back by hand", status: "backlog", more: byHand, events: [planned, moved("todo", "backlog", 5)], want: "neutral: *Back in the backlog since Nov 5.* Nobody has it, and no branch works on it yet." },
    { name: "in review, and blocked", status: "in_review", more: blocked, events: [reviewed], branches: [branchOf("reviewed", review("failed"))], want: "info: *In review,* and !blocked by [ACME-57]. The review of its one branch asks for changes." },
    { name: "blocked by two", status: "in_review", more: { blockedBy: ["ACME-57", "ACME-8"] }, events: [reviewed], branches: [branchOf("reviewed", review("running"))], want: "info: *In review,* and !blocked by [ACME-57] and [ACME-8]. An agent reviews its one branch now." },
    { name: "blocked by more", status: "in_review", more: { blockedBy: ["ACME-57", "ACME-8", "ACME-9"] }, events: [reviewed], branches: [branchOf("reviewed", review("waiting"))],
      want: "info: *In review,* and !blocked by [ACME-57] and two others. Its one branch got a review, and needs an approval." },
    { name: "in review, with comments open", status: "in_review", events: [reviewed], branches: [branchOf("reviewed", review("waiting", { approvalCount: 1, openThreadCount: 2 }))], want: "info: *In review.* Its one branch is approved, and has open comments." },
    { name: "in review, approved", status: "in_review", events: [reviewed], branches: [branchOf("reviewed")], want: "info: *In review.* Its one branch is approved." },
    { name: "in review, in the queue", status: "in_review", events: [reviewed], branches: [branchOf("reviewed", { queue: { state: "running" } })], want: "info: *In review.* Its one branch is approved, and in the merge queue." },
    { name: "in review, the review not required", status: "in_review", events: [reviewed], branches: [branchOf("reviewed", review("skipped"))], want: "info: *In review.* Its one branch got a review." },
    { name: "in review, with a dropped branch", status: "in_review", events: [reviewed], branches: [branchOf("reviewed"), branchOf("reviewed", second), branchOf("abandoned", { number: 397 })],
      want: "info: *In review.* Two of its branches got a review, and another was archived. An issue is as far as its slowest branch." },
    { name: "in review, with a merged branch", status: "in_review", events: [reviewed], branches: [branchOf("reviewed"), branchOf("merged", second)],
      want: "info: *In review.* One of its two branches merged, and one is in review. An issue is as far as its slowest branch." },
    { name: "put in review against its branch", status: "in_review", more: byHand, events: [moved("in_progress", "in_review", 5)], branches: [branchOf("active")], want: "info: *In review.* Noa Levi put it there. Its one branch takes it on with its next step." },
    { name: "put in review without one", status: "in_review", more: byHand, events: [moved("in_progress", "in_review", 5)], want: "info: *In review.* Noa Levi put it there. No branch works on it." },
    { name: "opened as merged", status: "merged", more: byHand, events: [], want: "success: *Merged.* Noa Levi opened it there. No branch works on it." },
    { name: "put where its branch has it", status: "in_progress", more: byHand, events: [started], branches: [branchOf("active")], want: "info: *In progress.* Its one branch has no review yet." },
    { name: "blocked by hand", status: "blocked", more: byHand, events: [moved("in_progress", "blocked", 4)], branches: [branchOf("active")], want: "danger: *Blocked since Nov 4.* Noa Levi marked it so. Its one branch takes it on with its next step." },
    { name: "opened blocked", status: "blocked", more: byHand, events: [], want: "danger: *Blocked since Oct 27.* Noa Levi opened it blocked." },
    { name: "blocked by hand and by issues", status: "blocked", more: { ...byHand, blockedBy: ["ACME-57", "ACME-8"] }, events: [moved("in_progress", "blocked", 4)], want: "danger: *Blocked since Nov 4.* Noa Levi marked it so, and [ACME-57] and [ACME-8] block it." },
    { name: "merged", status: "merged", more: blocked, events: [merged], branches: [branchOf("merged")], want: "success: *Merged.* It is delivered once every environment of main runs the merge." },
    { name: "delivered", status: "delivered", events: [merged, delivered], branches: [branchOf("delivered")], want: "success: *Delivered yesterday at 12:00 PM,* 10 days after it was opened." },
    { name: "canceled by a person", status: "canceled", more: byHand, events: [started, moved("in_progress", "canceled", 5)], want: "neutral: *Canceled on Nov 5* by Noa Levi. It got as far as In progress." },
    { name: "canceled by someone since gone", status: "canceled", more: byHand, events: [{ ...moved("backlog", "canceled", 5), actor: undefined }], want: "neutral: *Canceled on Nov 5.* It never left the backlog." },
    { name: "canceled with its branch", status: "canceled", events: [started, moved("in_progress", "canceled", 5, "archived")], branches: [branchOf("abandoned")], want: "neutral: *Canceled on Nov 5,* because [#412] was archived. It got as far as In progress." },
    { name: "a duplicate", status: "duplicate", events: [moved("backlog", "duplicate", 5)], relations: [{ kind: "blocks", issue: { identifier: "ACME-1", status: "todo" } }, { kind: "duplicates", issue: { identifier: "ACME-39", status: "delivered" } }],
      want: "neutral: *A duplicate of [ACME-39],* which is delivered. Without that relation, it goes back to the backlog." },
    { name: "a duplicate of one they can't read", status: "duplicate", events: [moved("backlog", "duplicate", 5)], want: "neutral: *A duplicate of another issue.* Without that relation, it goes back to the backlog." },
  ];
  for (const { name, status, more = {}, events, branches = [], relations = [], want } of cases) await t.test(name, () => {
    const issue = issueOf(status, more);
    assert.equal(said(issueSentence(issue, { history: statusHistory(issue, events), branches, relations }, now)), want);
  });
});
