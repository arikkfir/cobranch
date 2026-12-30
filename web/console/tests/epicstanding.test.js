// Tests of the card that says how far an epic is on its page (lib/epicstanding.js): what it reads of the epic's issues and follows,
// and the bar that it draws of them. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, asked } from "./support/shell.js";

const { epicCard, readEpicIssues } = await import("../public/assets/lib/epicstanding.js");
const { epicStanding } = await import("../public/assets/lib/sentences/epic.js");

const at = "2026-12-27T10:00:00Z", noa = { id: "u1", displayName: "Noa Levi" }, org = { id: "o1", slug: "acme", viewerPermissions: ["org.read", "issues.read"] };
const issue = (number, status, more) => ({ number, identifier: "ACME-" + number, status, assignee: null, blockedBy: [], ...more });
const several = (count, status) => Array.from({ length: count }, (_, i) => issue(i + 1, status));
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();

beforeEach(() => {
  for (const path of Object.keys(answers)) delete answers[path];
  asked.length = 0;
});

test("an epic's issues are read one by one, and beyond sixty counted", async () => {
  answers["/orgs/acme/issues"] = { issues: several(60, "todo") };
  const few = await readEpicIssues(org, { number: 7 });
  assert.deepEqual([few.standing.count, few.standing.issues.length, few.lists.length, asked], [60, 60, 1, ["/orgs/acme/issues"]]);
  answers["/orgs/acme/issues"] = { issues: several(61, "todo") };
  answers["/orgs/acme/issues/groups"] = { count: 90, groups: [{ value: "todo", count: 90, groups: [] }] };
  const many = await readEpicIssues(org, { number: 7 });
  assert.deepEqual([many.standing.count, many.standing.counts, many.lists.length], [90, { todo: 90 }, 1]);
});

test("the bar has a part for each issue, or for each status where they are too many", async (t) => {
  const epic = { number: 7, status: "in_progress", statusOrigin: "issues", assignee: noa, createdAt: at, createdBy: noa };
  const five = [issue(1, "delivered"), issue(2, "merged"), issue(3, "in_progress", { drive: { state: "working" } }), issue(4, "in_progress", { drive: { state: "needs_you" } }), issue(5, "todo"), issue(6, "canceled")];
  const cases = [
    { name: "a few, by name", standing: epicStanding(five), parts: ["tone-success ACME-1 Delivered", "tone-success epic-part-merged ACME-2 Merged", "epic-part-agent ACME-3 In progress", "tone-warning ACME-4 In progress", "ACME-5 Todo"], named: true, counts: ["1 Delivered", "1 Merged", "2 In progress", "1 Todo"] },
    { name: "a canceled epic's, of which only what was delivered shows", status: "canceled", standing: epicStanding(five), parts: ["tone-success ACME-1 Delivered", "tone-success epic-part-merged ACME-2 Merged", "ACME-3 In progress", "ACME-4 In progress", "ACME-5 Todo"], named: true, counts: ["1 Delivered", "1 Merged", "2 In progress", "1 Todo"] },
    { name: "more than seven, without names", standing: epicStanding(several(8, "backlog")), parts: several(8).map((i) => i.identifier + " Backlog"), named: false, counts: ["8 Backlog"] },
    { name: "more than sixty, a part a status", standing: epicStanding(several(61, "todo"), [{ value: "todo", count: 50 }, { value: "delivered", count: 40 }]), parts: ["tone-success 40 Delivered", "50 Todo"], named: false, counts: ["40 Delivered", "50 Todo"] },
    { name: "none", standing: epicStanding([]), parts: [], counts: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const el = epicCard({ org, issue: { ...epic, status: c.status ?? epic.status }, can: () => true }, { events: [], relations: [] }, c.standing), bar = el.querySelector(".epic-bar");
      assert.deepEqual(el.querySelectorAll(".epic-part").map((part) => (part.className.replace("epic-part", "") + " " + part.getAttribute("title")).trim()), c.parts);
      assert.deepEqual(el.querySelectorAll(".epic-count").map(wordsOf), c.counts);
      if (bar) assert.deepEqual([bar.classList.contains("epic-bar-named"), el.querySelectorAll(".epic-part-says").length], [c.named, c.named ? c.parts.length : 0]);
    });
  }
});

test("a duplicate says of what, as an issue does", () => {
  const relations = [{ kind: "duplicates", issue: { number: 3, identifier: "ACME-3", title: "Billing", status: "todo" }, createdAt: at }];
  const el = epicCard({ org, issue: { number: 7, status: "duplicate", statusOrigin: "hand", createdAt: at, createdBy: noa }, can: () => false }, { events: [], relations }, epicStanding([]));
  assert.match(wordsOf(el), /duplicate of ACME-3/i);
});
