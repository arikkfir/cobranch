// Tests of an agent's plan that waits, on its issue's page (lib/plancard.js): what a viewer who may answer it, a reader and one
// whose plan was deleted see, what each answer sends, and what an answer that came second or was refused says. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, problemCodes, sent, settled, statuses } from "./support/shell.js";
import "./support/messagewords.js";

let tellSeen = null;
globalThis.IntersectionObserver = class { constructor(tell) { tellSeen = tell; } observe() {} disconnect() { tellSeen = null; } };
const { planCard } = await import("../public/assets/lib/plancard.js");

const at = "2026-12-27T10:00:00Z", dana = { id: "u1", displayName: "Dana" }, noa = { id: "u2", displayName: "Noa" }, builder = { id: "a1", displayName: "Builder" };
const place = "/orgs/acme/issues/2", directs = ["issues.write", "agents.assign"];
const waiting = { number: 1, state: "waiting", messageID: "m1", threadID: "t1", body: "What I will do", postedAt: at };
const driveOf = (more) => ({ id: "d1", agent: builder, assignedBy: dana, state: "needs_you", needs: "approval", task: { number: 4, state: "done" }, threadID: "t1", plans: [waiting], createdAt: at, updatedAt: at, version: 1, ...more });
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim(), buttonsOf = (el) => el.querySelectorAll("button").map(wordsOf);
const press = (el, words) => el.querySelectorAll("button").find((b) => wordsOf(b) === words).click();

// shown is the card of drive's plan in the page, for a viewer who holds permissions, with what the page was asked to say as it
// drew itself again.
function shown(drive = driveOf(), permissions = directs, message = { html: "<p>What I will do</p>" }) {
  const told = [], kept = {}, page = { org: { id: "o1", slug: "acme" }, issue: { number: 2, identifier: "ACME-2" }, path: place, tag: '"3"', can: (p) => permissions.includes(p), refresh: (words) => { told.push(words); } };
  const { els: [el], actions } = planCard(page, drive, message, kept);
  app.replaceChildren(el);
  return { el, actions, told, kept, card: () => app.children[0] };
}
// writes opens the card's form and writes words in it.
function writes(el, words) {
  press(el, "Answer or ask for changes");
  const text = el.querySelector("textarea");
  text.value = words;
  return text;
}
const submit = (el, how = "Ask for changes") => el.querySelector("form").requestSubmit(el.querySelectorAll("button").find((b) => wordsOf(b) === how));
const answersPath = place + "/drive/plans/1/";

beforeEach(() => {
  for (const kept of [answers, statuses, problemCodes]) for (const path of Object.keys(kept)) delete kept[path];
  sent.length = 0;
});

test("a plan that waits shows what it says and what the viewer may do with it", async (t) => {
  const before = { ...waiting, state: "changes_asked", answeredBy: noa, answeredAt: at, request: "Leave the button." }, second = { ...waiting, number: 2, messageID: "m2" };
  const cases = [
    { name: "for whoever may answer it", title: "Plan 1 waits for a yes", buttons: ["Approve", "Answer or ask for changes"], says: /What I will do.*The plan binds it/, phone: ["Approve", "Answer or ask for changes"] },
    { name: "for a reader", permissions: [], title: "Plan 1 waits for a yes", buttons: [], says: /Whoever may give agents work here can say yes/, phone: null },
    { name: "while its agent is paused", drive: driveOf({ pausedAt: at, pausedBy: dana }), title: "Plan 1 waits for a yes", buttons: ["Approve", "Answer or ask for changes"], says: /Builder starts on it once someone resumes it/, phone: ["Approve", "Answer or ask for changes"] },
    { name: "whose message was deleted", drive: driveOf({ plans: [{ ...waiting, body: "" }] }), message: null, title: "Plan 1 waits, and nobody can read it", buttons: ["Ask for another plan"], says: /there is nothing to say yes to/, phone: ["Ask for another plan"] },
    { name: "the second, over what was asked of the first", drive: driveOf({ plans: [before, second] }), title: "Plan 2 waits for a yes", buttons: ["Approve", "Answer or ask for changes"], says: /Noa asked for changes to plan 1 .*Leave the button\..*What I will do/, phone: ["Approve", "Answer or ask for changes"] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { el, actions } = shown(c.drive, c.permissions, c.message);
      assert.equal(wordsOf(el.querySelector("h2")), c.title);
      assert.match(wordsOf(el), c.says);
      assert.deepEqual([buttonsOf(el), actions?.map(wordsOf) ?? null], [c.buttons, c.phone]);
    });
  }
});

test("Approve is one press, and the page shows what came of it", async () => {
  answers[answersPath + "approve"] = driveOf({ version: 2 });
  const { el, told } = shown();
  press(el, "Approve");
  assert.ok(el.querySelectorAll("button").every((b) => b.disabled), "no second press meanwhile");
  await settled();
  assert.deepEqual(sent, [["POST", answersPath + "approve", undefined]]);
  assert.deepEqual(told, [undefined]);
});

test("what the viewer writes goes with a yes, or asks for changes, and Cancel leaves it", async (t) => {
  for (const [how, path] of [["Approve with answers", "approve"], ["Ask for changes", "request-changes"]]) {
    await t.test(how, async () => {
      sent.length = 0;
      answers[answersPath + path] = driveOf({ version: 2 });
      const { el, told } = shown();
      writes(el, "Half a thought");
      assert.match(wordsOf(el), /With a yes, Builder works by both\. Asked for changes, it answers with plan 2\./);
      press(el, "Cancel");
      assert.deepEqual([buttonsOf(el), sent.length], [["Approve", "Answer or ask for changes"], 0]);
      writes(el, "Option A.");
      submit(el, how);
      await settled();
      assert.deepEqual([sent, told], [[["POST", answersPath + path, { body: "Option A." }]], [undefined]]);
    });
  }
});

test("a plan whose message was deleted takes only what another should hold", async () => {
  answers[answersPath + "request-changes"] = driveOf({ version: 2 });
  const { el } = shown(driveOf({ plans: [{ ...waiting, body: "" }] }), directs, null);
  press(el, "Ask for another plan");
  assert.deepEqual(buttonsOf(el), ["Ask for another plan", "Cancel"]);
  el.querySelector("textarea").value = "Say what goes first.";
  submit(el, "Ask for another plan");
  await settled();
  assert.deepEqual(sent, [["POST", answersPath + "request-changes", { body: "Say what goes first." }]]);
});

test("the answers say which plan they are for while they stand at the window's foot", () => {
  const { el } = shown(), isStuck = () => el.querySelector(".plan-card-answers").classList.contains("plan-card-answers-stuck");
  tellSeen([{ isIntersecting: false, boundingClientRect: { top: 900 } }]);
  assert.ok(isStuck());
  tellSeen([{ isIntersecting: true, boundingClientRect: { top: 700 } }]);
  assert.ok(!isStuck());
  tellSeen([{ isIntersecting: false, boundingClientRect: { top: -20 } }]);
  assert.ok(!isStuck(), "the viewer read past it");
});

test("a yes after somebody else's answer says who was first", async (t) => {
  const cases = [
    { name: "who asked for changes", plan: { ...waiting, state: "changes_asked", answeredBy: noa, answeredAt: at }, told: ["Noa asked for changes first"] },
    { name: "who said yes too: nothing to say", plan: { ...waiting, state: "approved", answeredBy: noa, answeredAt: at }, told: [undefined] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      statuses[answersPath + "approve"] = 409;
      problemCodes[answersPath + "approve"] = "plan.answered";
      answers[place + "/drive"] = driveOf({ plans: [c.plan] });
      const { el, told } = shown();
      press(el, "Approve");
      await settled();
      await settled();
      assert.deepEqual(told.map((words) => words?.title), c.told);
    });
  }
});

test("a refused answer says why, keeps what the viewer wrote, and may be given again", async () => {
  statuses[answersPath + "request-changes"] = 503;
  const { el, told } = shown(), text = writes(el, "Leave the button.");
  submit(el);
  await settled();
  assert.match(wordsOf(el), /Your answer didn’t get through.*what you wrote is still here/);
  assert.deepEqual([text.value, el.querySelectorAll("button").some((b) => b.disabled), told], ["Leave the button.", false, []]);
});

test("a plan whose agent has nobody's rights to work within offers to take the issue", async () => {
  statuses[answersPath + "approve"] = 409;
  problemCodes[answersPath + "approve"] = "drive.assigner_gone";
  const { el } = shown();
  press(el, "Approve");
  await settled();
  assert.match(wordsOf(el), /Builder can’t start on it/);
  assert.deepEqual(buttonsOf(el), ["Assign to me"]);
});

test("a plan answered while the viewer writes keeps their words, to post or let go", async () => {
  const { el, kept, told, card } = shown();
  writes(el, "Leave the button.");
  answers[place + "/drive"] = driveOf({ plans: [{ ...waiting, state: "approved", answeredBy: noa, answeredAt: at }] });
  await kept.check();
  assert.equal(wordsOf(card().querySelector("h2")), "Noa approved plan 1 while you wrote");
  assert.equal(card().querySelector("textarea").value, "Leave the button.");
  answers[place + "/chat/threads/t1/messages"] = {};
  card().requestSubmit();
  await settled();
  assert.deepEqual([sent, told], [[["POST", place + "/chat/threads/t1/messages", { body: "Leave the button." }]], [undefined]]);
});

test("the viewer's own answer is never somebody else's", async () => {
  const mine = driveOf({ version: 2, plans: [{ ...waiting, state: "changes_asked", answeredBy: dana, answeredAt: at }] });
  const { el, kept, told, card } = shown();
  writes(el, "Leave the button.");
  answers[answersPath + "request-changes"] = answers[place + "/drive"] = mine;
  submit(el);
  await kept.check();
  await settled();
  assert.deepEqual([card(), told], [el, [undefined]]);
});

// writesOnPhone writes words in the sheet that a phone's foot opens, sends them as what should change unless how is another
// button, and answers the sheet and the foot.
async function writesOnPhone(actions, words, how = "Ask for changes") {
  const foot = document.createElement("div");
  foot.append(...actions);
  press(foot, "Answer or ask for changes");
  const sheet = document.querySelectorAll("dialog").at(-1);
  sheet.querySelector("textarea").value = words;
  if (how === "Ask for changes") press(sheet, how);
  else submit(sheet, how);
  await settled();
  await settled();
  return { sheet, foot };
}

test("on a phone, what the viewer writes goes with a yes, or asks for changes", async (t) => {
  for (const [how, path] of [["Approve with answers", "approve"], ["Ask for changes", "request-changes"]]) {
    await t.test(how, async () => {
      sent.length = 0;
      answers[answersPath + path] = driveOf({ version: 2 });
      const { actions, told } = shown(), { sheet } = await writesOnPhone(actions, "Option A.", how);
      assert.deepEqual([sheet.isConnected, sent, told], [false, [["POST", answersPath + path, { body: "Option A." }]], [undefined]]);
    });
  }
});

test("on a phone too, a plan answered while the viewer writes keeps their words", async () => {
  statuses[answersPath + "request-changes"] = 409;
  problemCodes[answersPath + "request-changes"] = "plan.answered";
  answers[place + "/drive"] = driveOf({ plans: [{ ...waiting, state: "approved", answeredBy: noa, answeredAt: at }] });
  const { actions, card } = shown(), { sheet, foot } = await writesOnPhone(actions, "Leave the button.");
  assert.ok(!sheet.isConnected);
  assert.equal(wordsOf(card().querySelector("h2")), "Noa approved plan 1 while you wrote");
  assert.equal(card().querySelector("textarea").value, "Leave the button.");
  assert.ok(foot.querySelectorAll("button").every((b) => b.disabled), "the plan takes no more answers");
});

test("on a phone too, a plan whose agent has nobody's rights offers to take the issue", async () => {
  statuses[answersPath + "request-changes"] = 409;
  problemCodes[answersPath + "request-changes"] = "drive.assigner_gone";
  const { el, actions } = shown(), { sheet, foot } = await writesOnPhone(actions, "Leave the button.");
  assert.ok(!sheet.isConnected);
  assert.match(wordsOf(el), /Builder can’t start on it/);
  assert.deepEqual(buttonsOf(foot), ["Assign to me"]);
});

test("a sheet whose words didn't get through stays, with them", async () => {
  statuses[answersPath + "request-changes"] = 503;
  const { actions, told } = shown(), { sheet } = await writesOnPhone(actions, "Leave the button.");
  assert.ok(sheet.isConnected);
  assert.deepEqual([sheet.querySelector("textarea").value, told], ["Leave the button.", []]);
  sheet.close();
});

test("an issue that changes while nobody writes leaves the plan to the page", async () => {
  const { el, kept, card } = shown();
  answers[place + "/drive"] = driveOf({ plans: [{ ...waiting, state: "approved", answeredBy: noa, answeredAt: at }] });
  await kept.check();
  assert.equal(card(), el);
});
