// Tests of an issue's relations to others (lib/issuerelations.js): on its page and in the side panel, with what adds one and takes
// one off; and of the Status menu's Duplicate, which relates it too (lib/issues.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, sent, settled } from "./support/shell.js";

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { relationsInPanel, relationsOnPage } = await import("../public/assets/lib/issuerelations.js");
const { statusItems } = await import("../public/assets/lib/issues.js");
const { setMe } = await import("../public/assets/lib/state.js");
setMe({ id: "u1", displayName: "Noa Levi" });

const { body } = document;
const issue = { id: "i2", identifier: "ACME-2", number: 2, title: "Fix the footer", status: "todo", blockedBy: [], labels: [], version: 1 };
const writer = ["issues.read", "issues.write"], reader = ["issues.read"];
// page is what the issue's page hands its parts, for a viewer who holds permissions.
const page = (permissions, changes = {}) => {
  const refreshed = [];
  return { org: { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, issue: { ...issue, ...changes }, can: (p) => permissions.includes(p), fail: (err) => assert.fail(err), path: "/orgs/acme/issues/2", tag: '"1"', refreshed,
    refresh: () => refreshed.push(true), save() {} };
};
const relation = (kind, status, number = 5) => ({ kind, issue: { id: "i" + number, identifier: "ACME-" + number, number, title: "Write docs", status } });
const byClass = (el, name) => el.querySelectorAll("." + name), textsOf = (el, selector) => el.querySelectorAll(selector).map((x) => x.textContent);
const buttonNamed = (el, name) => el.querySelectorAll("button").find((x) => (x.getAttribute("aria-label") || x.textContent) === name);
for (const path of ["blocks/1", "blocks/5", "blocked_by/5", "duplicates/1"]) answers["/orgs/acme/issues/2/relations/" + path] = {};

// cases are relations, each as the issue names it, and whether it holds the issue back.
const cases = [
  { name: "blocked by an open one", relation: relation("blocked_by", "in_progress"), word: "Blocked by", blocks: true, status: "In progress" },
  { name: "blocked by one that closed", relation: relation("blocked_by", "delivered"), word: "Blocked by", blocks: false, status: "Delivered" },
  { name: "blocks", relation: relation("blocks", "todo"), word: "Blocks", blocks: false, status: "Todo" },
  { name: "related to", relation: relation("related", "delivered"), word: "Related to", blocks: false, status: "Delivered" },
  { name: "duplicates", relation: relation("duplicates", "backlog"), word: "Duplicates", blocks: false, status: "Backlog" },
  { name: "duplicated by", relation: relation("duplicated_by", "duplicate"), word: "Duplicated by", blocks: false, status: "Duplicate" },
];

test("the page's Relations show how each issue relates, the issue and its status in words", async (t) => {
  for (const c of cases) {
    await t.test(c.name, () => {
      const section = relationsOnPage(page(reader), [c.relation]), [row] = byClass(section, "issue-relation"), link = row.querySelector("a");
      assert.deepEqual(row.textContent.trim().split(/\s{2,}/), [c.word, "ACME-5 Write docs " + c.status]);
      assert.deepEqual([link.textContent, link.getAttribute("href")], ["Write docs", "/acme/issues/ACME-5"]);
      assert.equal(row.classList.contains("issue-relation-blocks"), c.blocks);
      assert.deepEqual(textsOf(section, ".issue-section-meta"), ["1 issue"]);
      assert.deepEqual(section.querySelectorAll("button"), [], "a reader changes nothing");
    });
  }
  await t.test("without one, a writer reads what one is, and a reader sees no section", () => {
    assert.match(textsOf(relationsOnPage(page(writer), []), ".issue-section-note")[0], /^No relation yet\./);
    assert.equal(relationsOnPage(page(reader), []), null);
  });
});

test("a writer adds a relation from the page, with the focus on the other issue, and takes one off", async () => {
  sent.length = 0;
  const p = page(writer);
  buttonNamed(relationsOnPage(p, []), "Add a relation").click();
  const dialog = body.querySelector("dialog"), other = dialog.querySelector("[name=other]");
  assert.equal(document.activeElement, other);
  dialog.querySelector("[name=kind]").value = "blocks";
  other.value = "ACME-1";
  dialog.querySelector("form").requestSubmit();
  await settled();
  buttonNamed(relationsOnPage(p, [relation("blocked_by", "todo")]), "Remove the relation to ACME-5").click();
  await settled();
  assert.deepEqual(sent, [["PUT", "/orgs/acme/issues/2/relations/blocks/1", undefined], ["DELETE", "/orgs/acme/issues/2/relations/blocked_by/5", undefined]]);
  assert.equal(p.refreshed.length, 2);
});

test("the side panel's Relations say how each issue relates, in red while it blocks this one", async (t) => {
  for (const c of cases) {
    await t.test(c.name, () => {
      const [line] = byClass(relationsInPanel(page(writer), [c.relation]), "side-line"), [before] = byClass(line, "side-line-before"), [name] = byClass(line, "side-line-name");
      assert.deepEqual([before.textContent, before.classList.contains("side-line-danger")], [c.word, c.blocks]);
      assert.deepEqual([name.textContent, name.getAttribute("href")], ["ACME-5 Write docs", "/acme/issues/ACME-5"]);
      assert.ok(line.querySelectorAll("[aria-label]").some((x) => x.getAttribute("aria-label") === c.status), "its status, by the icon's name");
    });
  }
  await t.test("a writer adds one and takes one off, and a reader does neither", async () => {
    sent.length = 0;
    const p = page(writer), section = relationsInPanel(p, [relation("blocks", "todo")]);
    buttonNamed(section, "Remove the relation to ACME-5").click();
    await settled();
    assert.deepEqual([sent, p.refreshed.length], [[["DELETE", "/orgs/acme/issues/2/relations/blocks/5", undefined]], 1]);
    buttonNamed(section, "Add relation").click();
    assert.ok(body.querySelector("dialog [name=other]"));
    assert.deepEqual(relationsInPanel(page(reader), [relation("blocks", "todo")]).querySelectorAll("button"), []);
  });
  await t.test("without one, a writer adds the first, and a reader sees no section", () => {
    assert.deepEqual(textsOf(relationsInPanel(page(writer), []), "button"), ["Add relation"]);
    assert.equal(relationsInPanel(page(reader), []), null);
  });
});

test("the Status menu's Duplicate asks which issue the issue duplicates", async (t) => {
  await t.test("every other status saves at once", () => {
    const chosen = [];
    const items = statusItems(page(["issues.write"]), (value, patch) => chosen.push([value.map((x) => x.textContent ?? x).join(""), patch]));
    assert.deepEqual(items.map((x) => x.textContent), ["Backlog", "Todo", "In progress", "Blocked", "In review", "Merged", "Delivered", "Canceled", "Duplicate of…"]);
    items.find((x) => x.textContent === "In review").click();
    assert.deepEqual(chosen, [["In review", { status: "in_review" }]]);
  });
  await t.test("Duplicate opens the dialog, which relates the issue to the one named", async () => {
    sent.length = 0;
    const chosen = [];
    const p = page(["issues.write"]);
    statusItems(p, (word, patch) => chosen.push([word, patch])).find((x) => x.textContent === "Duplicate of…").click();
    assert.deepEqual(chosen, []);
    const dialog = body.children.at(-1);
    assert.equal(byClass(dialog, "dialog-title")[0].textContent, "Mark ACME-2 a duplicate");
    dialog.querySelector("input").value = "ACME-1";
    dialog.querySelector("form").dispatchEvent({ type: "submit" });
    await settled();
    assert.deepEqual(sent, [["PUT", "/orgs/acme/issues/2/relations/duplicates/1", undefined]]);
    assert.equal(p.refreshed.length, 1);
    assert.equal(body.children.includes(dialog), false);
  });
  await t.test("a Duplicate's Duplicate opens nothing", () => {
    const before = body.children.length;
    statusItems(page(["issues.write"], { status: "duplicate" }), () => assert.fail("saved")).find((x) => x.textContent === "Duplicate").click();
    assert.equal(body.children.length, before);
  });
});
