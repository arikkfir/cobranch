// Tests of giving an issue to an agent (lib/giveagent.js): who may take it, what each is on, what happens then, what giving it
// sends, and why an agent didn't get it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, problemCodes, sent, settled, statuses } from "./support/shell.js";

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { agentsFor, giveAgainCard, giveButton, giveCard } = await import("../public/assets/lib/giveagent.js");

const web = { id: "r1", slug: "web" }, dana = { id: "u1", displayName: "Dana" }, directs = ["issues.read", "issues.write", "agents.assign"], place = "/orgs/acme/issues/2";
const builder = { id: "a1", name: "Builder", description: "Writes code", cap: "5.00" }, reviewer = { id: "a2", name: "Reviewer", description: "Reviews branches" };
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim(), buttonsOf = (el) => el.querySelectorAll("button").filter((b) => !b.closest("[hidden]")).map(wordsOf);
const press = (el, words) => el.querySelectorAll("button").find((b) => wordsOf(b) === words).click();
const choicesOf = (el) => el.querySelectorAll(".give-agent-choice");
const pick = (el, i) => choicesOf(el)[i].querySelector("input").dispatchEvent({ type: "change" });

// pageOf is the page of an issue changed by more, for a viewer who holds permissions, with agents to give it to.
function pageOf(more, { permissions = directs, agents = [builder, reviewer] } = {}) {
  const page = { org: { id: "o1", slug: "acme", viewerIssuePermissions: permissions }, issue: { number: 2, identifier: "ACME-2", kind: "issue", status: "todo", assignee: null, repository: web, ...more }, choices: { agents }, path: place, tag: '"3"', can: (p) => permissions.includes(p), told: [], refresh: (words) => { page.told.push(words); } };
  return page;
}
const shown = (el) => { app.replaceChildren(el); return el; };

beforeEach(() => {
  for (const kept of [answers, statuses, problemCodes]) for (const path of Object.keys(kept)) delete kept[path];
  answers["/orgs/acme/issues"] = { issues: [{ assignee: { id: "a1" }, drive: { state: "working" } }, { assignee: { id: "a1" }, drive: { state: "asleep" } }] };
  sent.length = 0;
});

test("who an issue may be given to", () => {
  const elsewhere = { id: "a3", name: "Tester", repositoryID: "r9" }, retired = { id: "a4", name: "Old", retiredAt: "2026-12-01T10:00:00Z" }, agents = [builder, elsewhere, retired];
  const names = (more, options) => agentsFor(pageOf(more, { agents, ...options })).map(({ name }) => name);
  assert.deepEqual(names(), ["Builder"], "neither another repository's nor one that retired");
  assert.deepEqual(names({}, { permissions: ["issues.write"] }), []);
  assert.deepEqual(names({ kind: "epic" }), []);
  assert.deepEqual(names({ drive: { state: "working" } }), []);
});

test("the card is there while nobody has the issue and nothing works on it", async (t) => {
  const cases = [
    { name: "nobody has it", want: true }, { name: "a person has it", more: { assignee: dana }, want: false }, { name: "a branch works on it", branches: [{ stage: "active" }], want: false },
    { name: "its only branch was dropped", branches: [{ stage: "abandoned" }], want: true }, { name: "it is closed", more: { status: "canceled" }, want: false }, { name: "to a reader", permissions: ["issues.read"], want: false },
  ];
  for (const { name, more, branches = [], permissions, want } of cases) await t.test(name, () => assert.equal(Boolean(giveCard(pageOf(more, { permissions }), branches)), want));
});

test("an agent picked says what happens then, and gets the issue", async () => {
  const page = pageOf(), el = shown(giveCard(page, []));
  await settled();
  assert.deepEqual(choicesOf(el).map(wordsOf), ["BuilderWorks on one issue now. Writes code", "ReviewerFree now. Reviews branches"]);
  assert.deepEqual(buttonsOf(el), []);
  pick(el, 0);
  assert.match(wordsOf(el), /A plan first\. ACME-2 moves to In progress.*Up to \$5\.00 a task.*Within your rights/);
  pick(el, 1);
  assert.doesNotMatch(wordsOf(el), /a task\. That is/, "one without a limit");
  answers[place] = {};
  press(el, "Give it to Reviewer");
  await settled();
  assert.deepEqual([sent, page.told], [[["PATCH", place, { assigneeID: "a2" }]], [undefined]]);
});

test("an issue past Todo stays where it is, and nothing says that it moves", () => {
  const el = shown(giveCard(pageOf({ status: "blocked" }), []));
  pick(el, 0);
  assert.match(wordsOf(el), /A plan first\. Builder reads ACME-2 and the code, pushes nothing/);
  assert.doesNotMatch(wordsOf(el), /In progress/);
});

test("an agent that couldn't take it says why, and another may", async () => {
  statuses[place] = 400;
  problemCodes[place] = "assignee.readonly";
  const page = pageOf(), el = shown(giveCard(page, []));
  pick(el, 1);
  press(el, "Give it to Reviewer");
  await settled();
  assert.match(wordsOf(el), /Reviewer can’t take it.*Give it a role that writes issues in web, or pick another agent\./);
  assert.deepEqual(page.told, []);
  pick(el, 0);
  assert.deepEqual(buttonsOf(el), ["Give it to Builder"]);
  assert.match(wordsOf(el), /What happens then/);
});

test("an issue that changed meanwhile isn't given, and shows as it is now", async () => {
  statuses[place] = 412;
  const page = pageOf(), el = shown(giveCard(page, []));
  pick(el, 0);
  press(el, "Give it to Builder");
  await settled();
  assert.match(page.told[0], /^Someone changed it meanwhile/);
});

test("more than six agents show once asked for", () => {
  const agents = Array.from({ length: 14 }, (_, i) => ({ id: "a" + i, name: "Agent " + i, description: "" })), el = shown(giveCard(pageOf({}, { agents }), []));
  assert.equal(choicesOf(el).length, 6);
  press(el, "Eight more agents");
  assert.deepEqual([choicesOf(el).length, buttonsOf(el)], [14, []]);
});

test("Give it to an agent takes an issue over from whoever has it", async () => {
  const page = pageOf({ assignee: dana });
  giveButton(page).click();
  const dialog = document.querySelectorAll("dialog").at(-1);
  assert.match(wordsOf(dialog), /Dana has it now\. The agent takes it over\./);
  answers[place] = {};
  dialog.querySelector("form").requestSubmit();
  await settled();
  assert.deepEqual([sent, page.told], [[["PATCH", place, { assigneeID: "a1" }]], [undefined]]);
  assert.equal(giveButton(pageOf({}, { permissions: ["issues.read"] })), null);
});

test("an agent that has the issue is not said to be taken over from", () => {
  giveButton(pageOf({ assignee: { id: "a1", displayName: "Builder" } })).click();
  assert.doesNotMatch(wordsOf(document.querySelectorAll("dialog").at(-1)), /takes it over/);
});

test("an agent whose work ended with the issue may start over", async () => {
  const has = { id: "a1", displayName: "Builder" }, page = pageOf({ assignee: has }), el = shown(giveAgainCard(page, has));
  assert.equal(wordsOf(el.querySelector("h2")), "Have Builder start again?");
  answers[place] = {};
  press(el, "Give it to Builder again");
  await settled();
  assert.deepEqual([sent, page.told], [[["PATCH", place, { assigneeID: "a1" }]], [undefined]]);
  assert.equal(giveAgainCard(pageOf({ assignee: has }, { permissions: ["issues.read"] }), has), null);
});
