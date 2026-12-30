// Tests of the labels' dialog (lib/labels.js): what it says of the labels to whom may change them and to whom may not,
// where each leads, and how one is made, changed and deleted. How a Dialog lists things is in overlay.test.js. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, problemCodes, sent, settled, statuses } from "./support/shell.js";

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
