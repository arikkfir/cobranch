// Tests of what an epic's page says of how far the epic is (lib/sentences/epic.js): how its issues stand, the sentence, what needs
// somebody, and what the epic waits for. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";

const { epicSentence, epicStanding } = await import("../public/assets/lib/sentences/epic.js");
const { statusHistory } = await import("../public/assets/lib/sentences/issue.js");

const now = new Date(2026, 10, 7, 15, 0);
// on is noon of a day of November 2026, or of October for one past 20, as the API writes a moment.
const on = (day) => new Date(2026, day > 20 ? 9 : 10, day, 12, 0).toISOString();
const noa = { id: "u2", displayName: "Noa Levi" }, builder = { id: "a1", displayName: "Builder" }, planner = { id: "a2", displayName: "Planner", isAgent: true };
const working = { drive: { state: "working" }, assignee: builder }, needs = (what) => ({ drive: { state: "needs_you", needs: what }, assignee: builder });
const issue = (number, status, more) => ({ number, identifier: "ACME-" + number, status, assignee: null, blockedBy: [], ...more });
const several = (from, status, count) => Array.from({ length: count }, (_, i) => issue(from + i, status));
const moved = (from, to, day, cause) => ({ kind: "issue.changed", at: on(day), actor: noa, changes: [{ field: "status", from, to }], ...(cause ? { cause } : {}) });
// said are the parts' words, with [ ] around the key of an issue that they open.
const said = (parts) => parts.map((part) => (part.words ? "[" + part.words + "]" : part)).join("");

// saysOf is everything that an epic says, as one text: its lead, then what needs somebody, in its tone, then each sentence, then its foot.
function saysOf({ status = "in_progress", origin = "issues", issues, groups, events = [], assignee = noa, directs = true, isWriter = true }) {
  const epic = { status, statusOrigin: origin, assignee, createdAt: on(27), createdBy: noa };
  const { tone, lead, ask, rest, foot } = epicSentence(epic, epicStanding(issues, groups), statusHistory(epic, events), { directs, isWriter }, now);
  return [(tone === "neutral" ? "" : tone + ": ") + lead, ask && ask.tone + ": " + said(ask.parts), ...rest.map(said), foot && "(" + foot + ")"].filter(Boolean);
}
const once = "(It is delivered once every issue is.)";

test("an epic says how far its issues are", async (t) => {
  const two = [issue(1, "delivered"), issue(2, "delivered")], five = [...two, issue(3, "in_progress", working), issue(4, "todo"), issue(5, "in_progress", needs("approval"))];
  const cases = [
    { name: "a plan waits for a yes", issues: five, want: ["Two of five issues are delivered,", "warning: [ACME-5] waits for a yes", "Builder works on [ACME-3].", "[ACME-4] is next, and nobody has it.", once] },
    { name: "to a reader", issues: five, directs: false, isWriter: false, want: ["Two of five issues are delivered.", "Builder works on [ACME-3].", "[ACME-5] waits for a person."] },
    { name: "a question", issues: [issue(1, "in_progress", needs("answer"))], want: ["Its one issue isn\u2019t delivered,", "warning: [ACME-1] waits for an answer", once] },
    { name: "two wait", issues: [issue(1, "in_progress", needs("answer")), issue(2, "in_progress", needs("resume"))], want: ["None of its two issues is delivered,", "warning: two wait for a person", once] },
    { name: "one is blocked by another", issues: [...two, issue(3, "in_progress", working), issue(4, "blocked", { blockedBy: ["ACME-9"] }), issue(5, "in_progress", working)],
      want: ["Two of five issues are delivered,", "danger: [ACME-4] is blocked by [ACME-9]", "Builder works on the other two.", once] },
    { name: "one is delivered, and one is in review", issues: [issue(1, "delivered"), issue(2, "in_review"), issue(3, "backlog", { assignee: noa })], want: ["One of three issues is delivered.", "[ACME-2] is in review.", "[ACME-3] is next.", once] },
    { name: "one canceled counts for nothing", issues: [issue(1, "delivered"), issue(2, "canceled"), issue(3, "in_progress")], want: ["One of two issues is delivered.", "[ACME-3] is in progress.", once] },
    { name: "none has started, and nobody leads it", status: "todo", assignee: null, issues: [issue(1, "todo"), issue(2, "backlog"), issue(3, "backlog")],
      want: ["None of its three issues has started, and nobody leads it.", "[ACME-1] is planned, and the others are in the backlog.", once] },
    { name: "none has started, and an agent leads it", status: "backlog", assignee: planner, issues: several(1, "backlog", 2),
      want: ["None of its two issues has started.", "Planner is its lead by name.", "(An agent starts nothing on an epic yet. Give its issues to agents, one by one.)"] },
    { name: "no issue", status: "backlog", issues: [], want: ["No issue yet.", "An epic is as far as its issues are."] },
    { name: "none left to do", issues: [issue(1, "canceled"), issue(2, "duplicate")], want: ["None of its issues is left to do.", "Each is canceled, or a duplicate."] },
    { name: "an issue that the viewer may not see", issues: two, want: ["All two issues that you may see are delivered.", "One that you may not see keeps the epic open."] },
    { name: "more than seven, in numbers", issues: [...several(1, "delivered", 3), ...several(4, "in_progress", 2), issue(6, "in_review"), issue(7, "todo"), issue(8, "blocked")],
      want: ["Three of eight issues are delivered,", "danger: [ACME-8] is blocked", "Two are being built, one waits for a review, and one hasn\u2019t started.", once] },
    { name: "too many to list, by the API's counts", issues: several(1, "delivered", 61), groups: [{ value: "delivered", count: 70, groups: [] }, { value: "in_progress", count: 9, groups: [{ value: "needs_you", count: 2 }] }, { value: "canceled", count: 4, groups: [] }],
      want: ["70 of 79 issues are delivered,", "warning: two wait for a person", "Nine are being built.", once] },
    { name: "delivered", status: "delivered", issues: two, events: [moved("backlog", "in_progress", 1), moved("in_progress", "delivered", 6, { event: "status_changed", issue: "ACME-2" })],
      want: ["success: Delivered yesterday at 12:00 PM,", "10 days after it was opened. A new issue opens it again.", "(All two issues are live.)"] },
    { name: "canceled by a person", status: "canceled", origin: "hand", issues: [...two, issue(3, "todo")], events: [moved("in_progress", "canceled", 6)],
      want: ["Canceled yesterday at 12:00 PM by Noa Levi.", "Two of its issues are delivered. The other one stays as it is.", "(It stays Canceled until a person changes it.)"] },
    { name: "canceled as its issues were", status: "canceled", issues: [issue(1, "canceled")], events: [moved("todo", "canceled", 6, { event: "status_changed", issue: "ACME-1" })], want: ["Canceled yesterday at 12:00 PM,", "as every issue in it was."] },
    { name: "a status set by hand", status: "in_review", origin: "hand", issues: five, events: [moved("in_progress", "in_review", 6)], want: ["In review since yesterday.", "Noa Levi set it by hand. It holds until one of its issues moves."] },
    { name: "a status set by hand that its issues give it too", status: "in_progress", origin: "hand", issues: [issue(1, "in_progress")], events: [moved("todo", "in_progress", 6)], want: ["Its one issue isn\u2019t delivered.", "[ACME-1] is in progress.", once] },
  ];
  for (const { name, want, ...c } of cases) await t.test(name, () => assert.deepEqual(saysOf(c), want));
});
