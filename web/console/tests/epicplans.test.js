// Tests of the plans that wait for a yes on an epic's page (lib/epicplans.js): the line under the issue's row, for who may answer and for
// a reader, the plan that it opens, and an answer from there. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, asked, problemCodes, sent, settled, statuses } from "./support/shell.js";
import "./support/messagewords.js";

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { planRow } = await import("../public/assets/lib/epicplans.js");

const at = "2026-12-27T10:00:00Z", noa = { id: "u1", displayName: "Noa" }, builder = { id: "a1", displayName: "Builder" }, place = "/orgs/acme/issues/5", message = place + "/chat/threads/t1/messages/m1";
const issue = { number: 5, identifier: "ACME-5", status: "in_progress", assignee: builder, drive: { state: "needs_you", needs: "approval", waitingPlan: 1 } };
const drive = { id: "d1", agent: builder, assignedBy: noa, state: "needs_you", needs: "approval", task: { number: 4, state: "done" }, threadID: "t1", plans: [{ number: 1, state: "waiting", messageID: "m1", threadID: "t1", body: "What I will do", postedAt: at }], createdAt: at, updatedAt: at, version: 1 };
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim(), buttonsOf = (el) => el.querySelectorAll("button").map(wordsOf);
const press = (el, words) => el.querySelectorAll("button").find((b) => wordsOf(b) === words).click();
const tableFor = (permissions) => ({ org: { id: "o1", slug: "acme" }, can: (p) => permissions.includes(p), fail: (err) => assert.fail(err) });
const directs = ["issues.write", "agents.assign"];

beforeEach(() => {
  for (const kept of [answers, statuses, problemCodes]) for (const path of Object.keys(kept)) delete kept[path];
  asked.length = sent.length = 0;
  Object.assign(answers, { [place + "/drive"]: drive, [message]: { id: "m1", html: "<p>What I will do</p>" } });
});

// shown is the row under issue's in the table t, in the page.
function shown(t, changes) {
  const row = planRow(t, { ...issue, ...changes }, 5);
  app.replaceChildren(...[row].filter(Boolean));
  return row;
}

test("a plan that waits has a line under its issue's row", async (t) => {
  const cases = [
    { name: "for who may answer it", permissions: directs, says: "Builder\u2019s plan 1 waits for a yes", tone: true },
    { name: "for a reader", permissions: [], says: "Builder\u2019s plan 1 waits for a person", tone: false },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const row = shown(tableFor(c.permissions)), line = row.querySelector(".epic-plan-line");
      assert.deepEqual([wordsOf(line.querySelector("p")), line.classList.contains("tone-warning"), buttonsOf(row), row.querySelector("td").getAttribute("colspan"), asked], [c.says, c.tone, ["Read the plan"], "5", []]);
    });
  }
  assert.equal(shown(tableFor(directs), { drive: { state: "working" } }), null, "no plan waits");
});

test("the plan opens in the row, stays open as the row is drawn again, and closes", async () => {
  const t = tableFor(directs);
  press(shown(t), "Read the plan");
  await settled();
  assert.deepEqual([wordsOf(app.querySelector("h2")), buttonsOf(app)], ["Builder\u2019s plan 1 for ACME-5 waits for a yes", ["Approve", "Answer or ask for changes", "Close"]]);
  assert.match(wordsOf(app), /What I will do/);
  const again = shown(t);
  assert.equal(buttonsOf(again).length, 3);
  press(again, "Close");
  assert.deepEqual(buttonsOf(app), ["Read the plan"]);
});

test("a yes from the row is sent, and the row says that the plan is answered", async () => {
  press(shown(tableFor(directs)), "Read the plan");
  await settled();
  answers[place + "/drive/plans/1/approve"] = { ...drive, state: "working" };
  press(app, "Approve");
  await settled();
  assert.equal(sent.length, 1);
  assert.deepEqual([wordsOf(app), buttonsOf(app)], ["Plan 1 is answered.", []]);
});

test("the first plan of the issue's next agent opens too, after the plan with its number was answered", async () => {
  const t = tableFor(directs);
  press(shown(t), "Read the plan");
  await settled();
  answers[place + "/drive/plans/1/approve"] = { ...drive, state: "working" };
  press(app, "Approve");
  await settled();
  assert.equal(shown(t, { drive: { state: "working" } }), null);
  assert.deepEqual(buttonsOf(shown(t)), ["Read the plan"]);
});

test("what the viewer wrote stays under the row once somebody else answered, until they are done with it", async () => {
  const t = { ...tableFor(directs), leaves: new Map(), root: document.createElement("div") }, moved = { drive: { state: "working" } };
  press(shown(t), "Read the plan");
  await settled();
  statuses[place + "/drive/plans/1/request-changes"] = 409;
  problemCodes[place + "/drive/plans/1/request-changes"] = "plan.answered";
  answers[place + "/drive"] = { ...drive, state: "working", needs: undefined, plans: [{ ...drive.plans[0], state: "approved", answeredBy: noa, answeredAt: at }] };
  press(app, "Answer or ask for changes");
  const sheet = document.querySelectorAll("dialog").at(-1);
  sheet.querySelector("textarea").value = "Leave the button.";
  press(sheet, "Ask for changes");
  await settled();
  await settled();
  assert.match(wordsOf(shown(t, moved)), /Noa approved plan 1 while you wrote/);
  assert.equal(app.querySelector("textarea").value, "Leave the button.");
  press(app, "Let it go");
  assert.equal(shown(t, moved), null);
});

test("a plan that was answered before it opened says so", async () => {
  answers[place + "/drive"] = { ...drive, state: "working", needs: undefined, plans: [{ ...drive.plans[0], state: "approved" }] };
  press(shown(tableFor(directs)), "Read the plan");
  await settled();
  assert.equal(wordsOf(app), "Plan 1 was answered meanwhile.");
});

test("a reader reads the plan, and only closes it", async () => {
  press(shown(tableFor([])), "Read the plan");
  await settled();
  assert.deepEqual(buttonsOf(app), ["Close"]);
});
