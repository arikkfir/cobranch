// Tests of the Labels of a repository's Settings (pages/repo/settings/labels.js): its labels, each with its issues, to whom
// may change them and to whom may not, and what adding, changing and deleting one send. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, problemCodes, sent, settled, statuses } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/web/settings/labels");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const { allowed, default: show } = await import("../public/assets/pages/repo/settings/labels.js");

setConfig({ restURL: "" });
const { body } = document, org = { slug: "acme", name: "Acme" }, repo = { id: "r1", slug: "web" }, path = "/orgs/acme/labels", listPath = path + "?repository=r1";
const bug = { id: "l1", name: "Bug", color: "red", description: "What is wrong", repositoryID: "r1", version: 3, issues: 2 }, speed = { id: "l2", name: "Speed", color: "orange", description: "", repositoryID: "r1", version: 1, issues: 1 };
const unused = { ...speed, id: "l3", name: "Unused", issues: 0 };
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
const buttonOf = (el, words) => el.querySelectorAll("button").find((button) => (button.getAttribute("aria-label") ?? wordsOf(button)) === words);
// shown is the card of labels, to a viewer who holds held, and followed what its page follows.
async function shown(labels, ...held) {
  const followed = [];
  answers[path] = { labels, id: "l9" };
  const [card] = await show({ org, repo, can: (p) => held.includes(p), follow: (...list) => followed.push(list) });
  body.replaceChildren(card);
  return { card, followed };
}
const opened = () => body.querySelector("dialog");
const fieldOf = (name) => opened().querySelector(`[name="${name}"]`);
const confirm = async () => { opened().querySelector("form").requestSubmit(); for (let turn = 0; turn < 6; turn++) await settled(); };
const choose = (color) => opened().querySelectorAll(".swatch > input").forEach((input) => {
  input.checked = input.value === color;
  if (input.checked) input.dispatchEvent({ type: "change", bubbles: true });
});
// openMore picks the row of words in the menu of the label of name.
function openMore(card, name, words) {
  buttonOf(card, "More for " + name).click();
  body.querySelectorAll(".menu .menu-item").find((row) => wordsOf(row) === words).click();
}

beforeEach(() => {
  closeMenu();
  body.querySelectorAll("dialog").forEach((el) => el.close());
  sent.length = 0;
  for (const known of [statuses, problemCodes]) for (const refused of Object.keys(known)) delete known[refused];
  for (const label of ["l1", "l2", "l3"]) answers[path + "/" + label] = {};
});

test("each label leads to its issues, and what may be done with it is there for whoever may", async (t) => {
  const cases = [
    { name: "a manager", held: ["issues.read", "issues.write", "issues.manage"], buttons: ["New label", "More for Bug", "More for Speed"] },
    { name: "a writer, who adds one alone", held: ["issues.read", "issues.write"], buttons: ["New label"] },
    { name: "a reader", held: ["issues.read"], buttons: [] },
  ];
  for (const { name, held, buttons } of cases) {
    await t.test(name, async () => {
      const { card, followed } = await shown([bug, speed], ...held);
      assert.deepEqual(card.querySelectorAll(".list-row").map((row) => [".list-row-title", ".list-row-meta", ".list-row-aside"].map((part) => wordsOf(row.querySelector(part) ?? { textContent: "" }))),
        [["Bug", "What is wrong", "2 issues"], ["Speed", "", "1 issue"]]);
      const { pathname, searchParams } = new URL(card.querySelector(".list-row a").getAttribute("href"), location.href);
      assert.deepEqual([pathname, JSON.parse(searchParams.get("filter")).conditions], ["/acme/web/issues", [{ property: "labels", operator: "is", values: ["bug"] }]]);
      assert.deepEqual([card.querySelectorAll("button").map((button) => button.getAttribute("aria-label") ?? wordsOf(button)), followed.map(([followedPath]) => followedPath)], [buttons, [listPath]]);
    });
  }
  assert.deepEqual([["issues.read"], []].map((held) => allowed((p) => held.includes(p))), [true, false]);
});

test("a repository without labels says what one is for", async () => {
  const { card } = await shown([], "issues.read");
  assert.match(wordsOf(card), /No labels yet\. A label tags issues, to find them by\./);
});

test("New label makes one in the repository, and says what it couldn't", async () => {
  const { card } = await shown([bug], "issues.write");
  buttonOf(card, "New label").click();
  assert.deepEqual([wordsOf(opened().querySelector(".dialog-title")), opened().querySelectorAll(".swatch > input").map((input) => input.getAttribute("aria-label"))],
    ["New label", ["Gray", "Red", "Orange", "Yellow", "Green", "Teal", "Blue", "Pink"]]);
  fieldOf("name").value = " Gifts ";
  choose("teal");
  Object.assign(statuses, { [path]: 409 });
  Object.assign(problemCodes, { [path]: "label.taken" });
  await confirm();
  assert.equal(wordsOf(opened().querySelector("[role=alert]")).includes("There is a label of that name already."), true);
  delete statuses[path];
  await confirm();
  assert.deepEqual([sent.at(-1), opened()], [["POST", path, { name: "Gifts", color: "teal", description: "", repositoryID: "r1" }], null]);
});

test("Edit changes a label, and says its colour", async () => {
  const { card } = await shown([bug], "issues.manage");
  openMore(card, "Bug", "Edit");
  assert.deepEqual([wordsOf(opened().querySelector(".dialog-title")), fieldOf("name").value, fieldOf("description").value], ["Edit label", "Bug", "What is wrong"]);
  assert.match(wordsOf(opened()), /Red/);
  choose("pink");
  assert.match(wordsOf(opened()), /Pink/);
  fieldOf("name").value = "Defect";
  await confirm();
  assert.deepEqual(sent, [["PATCH", path + "/l1", { name: "Defect", color: "pink", description: "What is wrong" }]]);
});

test("Delete says which issues lose the label", async (t) => {
  const cases = [{ label: bug, asks: "It comes off its 2 issues." }, { label: speed, asks: "It comes off its issue." }, { label: unused, asks: "No issue carries it." }];
  for (const { label, asks } of cases) {
    await t.test(label.name, async () => {
      sent.length = 0;
      const { card } = await shown([label], "issues.manage");
      openMore(card, label.name, "Delete");
      assert.deepEqual([wordsOf(opened().querySelector(".dialog-title")), wordsOf(opened().querySelector(".dialog-body > p"))], ["Delete " + label.name + "?", asks]);
      await confirm();
      assert.deepEqual(sent, [["DELETE", path + "/" + label.id, undefined]]);
    });
  }
});
