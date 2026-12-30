// Tests of the labels' dialog (lib/labels.js): what it says of the labels to whom may change them and to whom may not,
// where each leads, and how one is made, changed and deleted. How a Dialog lists things is in overlay.test.js. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, hold, problemCodes, sent, settled, statuses } from "./support/shell.js";

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { labelsLink, openLabels } = await import("../public/assets/lib/labels.js");
const { closeMenu } = await import("../public/assets/lib/menu.js");

const { body } = document, org = { slug: "acme", name: "Acme" }, path = "/orgs/acme/labels";
const bug = { id: "l1", name: "bug", color: "red", description: "What is wrong", version: 3, issues: 2 }, docs = { id: "l2", name: "docs", color: "gray", description: "", version: 1, issues: 1 };
const gifts = { id: "l3", name: "gifts", color: "blue", description: "", version: 1, issues: 0 };
// pageOf is a page of issues that holds labels, whose viewer holds held at the organization, and every permission on its issue.
const pageOf = (labels, ...held) => ({ org, can: (p, about = { number: 1 }) => held.includes(p) || !!about, choices: { labels: [...labels] } });
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
const rowsOf = (el) => el.querySelectorAll(".dialog-row");
const listed = (el) => rowsOf(el).map((row) => [".dialog-row-tag", ".dialog-row-words", ".dialog-row-aside"].map((part) => wordsOf(row.querySelector(part))));
const saidIn = (el) => wordsOf(el.querySelector(".dialog-body > p"));
const refusalOf = (el) => (el.querySelector("[role=alert]").hidden ? null : wordsOf(el.querySelector("[role=alert]")));
const until = async () => { for (let turn = 0; turn < 6; turn++) await settled(); };
// opened is the dialog over page once it read the labels.
async function opened(page, changed) {
  const el = openLabels(page, changed);
  await until();
  return el;
}
const submit = async (form) => { form.requestSubmit(); await until(); };
// choose picks color in el.
const choose = (el, color) => el.querySelectorAll(".swatch > input").forEach((input) => {
  input.checked = input.value === color;
  if (input.checked) input.dispatchEvent({ type: "change", bubbles: true });
});
// openMore picks the row of words in the menu of the label at n, and answers the dialog that it opens.
function openMore(el, n, words) {
  rowsOf(el)[n].querySelector("button").click();
  body.querySelector(".menu").querySelectorAll(".menu-item").find((row) => wordsOf(row) === words).click();
  return body.querySelectorAll("dialog").at(-1);
}

beforeEach(() => {
  closeMenu();
  body.querySelectorAll("dialog").forEach((el) => el.close());
  sent.length = 0;
  for (const known of [statuses, problemCodes]) for (const path of Object.keys(known)) delete known[path];
  answers[path] = { labels: [bug, docs], id: "l3" };
});

test("the labels, to whom may change them, to whom may not, and before there is one", async (t) => {
  const rows = [["bug", "What is wrong", "2 issues"], ["docs", "", "1 issue"]];
  const cases = [
    { name: "a manager", labels: [bug, docs], held: ["issues.manage"], says: "Two labels, shared by every repository. Click one to see its issues.", rows, names: ["More for bug", "More for docs"], adds: true },
    { name: "a reader", labels: [bug, docs], held: [], says: "Two labels, shared by every repository. Click one to see its issues.", rows, names: [], adds: false },
    { name: "a single one", labels: [bug], held: [], says: "One label, shared by every repository. Click it to see its issues.", rows: rows.slice(0, 1), names: [], adds: false },
    { name: "none yet, to a manager", labels: [], held: ["issues.manage"], says: "No labels yet. A label tags issues to find them by: make the first.", rows: [], names: [], adds: true },
    { name: "none yet, to a reader", labels: [], held: [], says: "Nobody has made a label yet.", rows: [], names: [], adds: false },
  ];
  for (const { name, labels, held, says, rows, names, adds } of cases) {
    await t.test(name, async () => {
      answers[path] = { labels };
      const el = await opened(pageOf([], ...held));
      assert.deepEqual([wordsOf(el.querySelector(".dialog-title")), saidIn(el), listed(el)], ["Labels of Acme", says, rows]);
      assert.deepEqual(rowsOf(el).flatMap((row) => row.querySelectorAll("button").map((button) => button.getAttribute("aria-label"))), names);
      assert.deepEqual([!!el.querySelector(".dialog-add"), el.querySelector(".dialog-rows").hidden, !!el.querySelector(".dialog-actions")], [adds, !labels.length, false]);
    });
  }
});

test("a link to the labels opens them over the page, and shows those it knows until the API answers", async () => {
  const page = pageOf([docs]), link = labelsLink(page);
  assert.equal(link.href, "/acme/issues/labels");
  link.onclick({ preventDefault() {} });
  const el = body.querySelector("dialog");
  assert.deepEqual(listed(el).map(([name]) => name), ["docs"]);
  await until();
  assert.deepEqual([listed(el).map(([name]) => name), page.choices.labels], [["bug", "docs"], [bug, docs]]);
});

test("the focus starts on the first label, or on the name of the first to make", async () => {
  const focused = async (...held) => { await opened(pageOf(answers[path].labels, ...held)); return document.activeElement; };
  assert.equal(wordsOf(await focused("issues.manage")), "bug");
  assert.equal(wordsOf(await focused()), "bug");
  answers[path] = { labels: [] };
  assert.equal((await focused("issues.manage")).getAttribute("aria-label"), "Name of a new label");
});

test("what has the focus keeps it as the labels are read, also where one was added over it", async () => {
  const el = openLabels(pageOf([docs], "issues.manage"));
  rowsOf(el)[0].querySelector("button").focus();
  await until();
  assert.deepEqual([listed(el).map(([name]) => name), document.activeElement === rowsOf(el)[1].querySelector("button")], [["bug", "docs"], true]);
});

test("a slow read's answer never takes the place of a later one's, in the dialog that asked or in the next", async () => {
  const page = pageOf([bug, docs], "issues.manage"), release = hold(path, 1), el = openLabels(page), form = el.querySelector(".dialog-add");
  await settled();
  form.querySelector(".dialog-add-name").value = "gifts";
  answers[path] = { labels: [bug, docs, gifts], id: "l3" };
  await submit(form);
  el.close();
  const next = await opened(page);
  release();
  await until();
  assert.deepEqual([listed(el).length, listed(next).length, page.choices.labels], [3, 3, [bug, docs, gifts]]);
});

test("the labels' address opens them over the view All issues, which then has its own", async (t) => {
  const { allowed, crumbs, default: draw } = await import("../public/assets/pages/org/issues.js");
  const member = { ...org, viewerPermissions: ["org.read"], viewerIssuePermissions: ["issues.read"] }, main = document.createElement("main"), from = location.href;
  const all = { id: "all", name: "All issues", builtIn: true, shared: true, definition: { layout: "table", filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: ["status"], groupLayout: "grids", emptyGroupsShown: false } };
  Object.assign(answers, { "/orgs/acme/members": { members: [] }, "/orgs/acme/agents": { agents: [] }, "/orgs/acme/repos": { repositories: [] }, "/orgs/acme/issues": { issues: [] }, "/orgs/acme/issues/groups": { count: 0, groups: [] },
    "/orgs/acme/issue-views": { views: [all] }, "/orgs/acme/issue-views/all": all });
  t.mock.method(history, "replaceState", (state, title, address) => { location.href = new URL(address, location.href).href; }); // the view names itself
  body.append(main);
  t.after(() => { main.remove(); location.href = from; });

  location.href = "https://cobranch.test/acme/issues/labels";
  await draw({ org: member, main, can: () => false, sub: "labels", rest: [], head: null });
  await until();
  const el = body.querySelector("dialog");
  assert.deepEqual([location.pathname + location.search, wordsOf(el.querySelector(".dialog-title")), listed(el).length], ["/acme/issues", "Labels of Acme", 2]);
  assert.deepEqual(crumbs({ org: member, sub: "labels" }), crumbs({ org: member, sub: "new" }));
  assert.deepEqual([member, { ...member, viewerIssuePermissions: [] }].map((who) => allowed(() => false, "labels", who)), [true, false]);
});

test("a label opens its issues, and the dialog is over", async () => {
  const el = await opened(pageOf([]));
  const tag = rowsOf(el)[0].querySelector("a");
  const { pathname, searchParams } = new URL(tag.getAttribute("href"), location.href);
  assert.deepEqual([pathname, JSON.parse(searchParams.get("filter")).conditions], ["/acme/issues", [{ property: "labels", operator: "is", values: ["l1"] }]]);
  tag.dispatchEvent({ type: "click", metaKey: true });
  assert.equal(body.contains(el), true);
  tag.click();
  assert.equal(body.contains(el), false);
});

test("the row at the foot makes a label, says why it couldn't, and is ready for the next", async () => {
  let changedCount = 0;
  const page = pageOf([], "issues.manage"), el = await opened(page, () => changedCount++), form = el.querySelector(".dialog-add"), name = form.querySelector(".dialog-add-name");
  await submit(form);
  assert.deepEqual([refusalOf(el), sent, document.activeElement], ["Write the name of the label.", [], name]);

  name.value = "Gifts";
  name.dispatchEvent({ type: "input" });
  assert.equal(name.value, "gifts");
  Object.assign(statuses, { [path]: 409 });
  Object.assign(problemCodes, { [path]: "label.taken" });
  await submit(form);
  assert.deepEqual([refusalOf(el), name.value, changedCount], ["There is a label of that name already.", "gifts", 0]);

  delete statuses[path];
  sent.length = 0;
  answers[path] = { labels: [bug, docs, gifts], id: "l3" };
  choose(form, "green");
  await submit(form);
  assert.deepEqual(sent, [["POST", path, { name: "gifts", color: "green", description: "" }]]);
  assert.deepEqual([refusalOf(el), name.value, document.activeElement, listed(el).length, changedCount], [null, "", name, 3, 1]);
  assert.deepEqual(page.choices.labels, [bug, docs, gifts]);
});

test("Edit changes a label from the version read, and says what its colour reads as", async () => {
  let changedCount = 0;
  const el = await opened(pageOf([], "issues.manage"), () => changedCount++), edit = openMore(el, 0, "Edit");
  assert.equal(wordsOf(edit.querySelector(".dialog-title")), "Edit label");
  const [name, description] = ["name", "description"].map((field) => edit.querySelector(`[name="${field}"]`));
  assert.deepEqual([name.value, description.value], ["bug", "What is wrong"]);
  assert.match(wordsOf(edit), /Red reads as a bug\./);
  choose(edit, "yellow");
  assert.match(wordsOf(edit), /Yellow reads as a warning\./);
  name.value = "defect";
  answers[path] = { labels: [{ ...bug, name: "defect" }, docs] };
  answers[path + "/l1"] = {};
  await submit(edit.querySelector("form"));
  assert.deepEqual(sent, [["PATCH", path + "/l1", { name: "defect", color: "yellow", description: "What is wrong" }]]);
  assert.deepEqual([body.contains(edit), listed(el)[0][0], changedCount, document.activeElement], [false, "defect", 1, rowsOf(el)[0].querySelector("button")]);
});

test("Delete says which issues lose the label, and the focus goes to the one in its place", async (t) => {
  const cases = [
    { name: "the first, on two issues", labels: [bug, docs], n: 0, asks: "It comes off its 2 issues.", focused: "More for docs" },
    { name: "the last, on one", labels: [bug, docs], n: 1, asks: "It comes off its issue.", focused: "More for bug" },
    { name: "the only one, on none", labels: [gifts], n: 0, asks: "No issue carries it.", focused: "Name of a new label" },
  ];
  for (const { name, labels, n, asks, focused } of cases) {
    await t.test(name, async () => {
      answers[path] = { labels };
      sent.length = 0;
      const el = await opened(pageOf([], "issues.manage")), asked = openMore(el, n, "Delete");
      assert.deepEqual([wordsOf(asked.querySelector(".dialog-title")), saidIn(asked)], ["Delete " + labels[n].name + "?", asks]);
      answers[path] = { labels: labels.filter((l) => l !== labels[n]) };
      answers[path + "/" + labels[n].id] = {};
      await submit(asked.querySelector("form"));
      assert.deepEqual([sent, listed(el).length, document.activeElement.getAttribute("aria-label")], [[["DELETE", path + "/" + labels[n].id, undefined]], labels.length - 1, focused]);
    });
  }
});
