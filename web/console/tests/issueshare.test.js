// Tests of sharing one issue in the Console: the dialog that shares it (lib/issueshare.js) and what opens it on the issue's page,
// what the viewer may do with an issue they hold a role on alone (lib/issues.js issueCan and mayMove), and the repository it
// doesn't name to them. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, sent, settled, statuses } from "./support/shell.js";

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { factsRow, issueFacts } = await import("../public/assets/lib/issuefacts.js");
const { shareDialog } = await import("../public/assets/lib/issueshare.js");
const { issueCan, mayMove } = await import("../public/assets/lib/issues.js");
const { subject } = await import("../public/assets/pages/org/issues.js");
const { setMe } = await import("../public/assets/lib/state.js");
setMe({ id: "u9" });

const { body } = document;
const web = { id: "r1", slug: "web", viewerPermissions: ["issues.read", "issues.write", "issues.manage"], summary: {} };
const api = { id: "r2", slug: "api", viewerPermissions: ["issues.read", "issues.write"], summary: {} };
const docs = { id: "r3", slug: "docs", viewerPermissions: ["issues.read"], summary: {} };
const choices = { members: [{ userID: "u2", displayName: "Sam Lee" }, { userID: "u1", displayName: "Alice" }], repositories: [web, api, docs], labels: [], epics: [],
  agents: [{ id: "a1", name: "Builder" }, { id: "a2", name: "Old one", retiredAt: "2026-12-01T10:00:00Z" }] };
const issue = { id: "i2", identifier: "ACME-2", number: 2, kind: "issue", title: "Fix the footer", status: "todo", priority: "none", estimate: "none", assignee: null, blockedBy: [], labels: [],
  repository: web, createdAt: "2026-12-01T10:00:00Z", version: 1 };
// page is what the issue's page hands its parts, for a viewer who holds permissions on the issue itself.
const page = (permissions, changes = {}, repositories = choices.repositories) => {
  const refreshed = [];
  const shown = { ...issue, viewerPermissions: permissions, ...changes };
  const can = issueCan(() => false, repositories);
  return { org: { id: "o1", slug: "acme", name: "Acme" }, issue: shown, can: (p, other = shown) => can(p, other), choices: { ...choices, repositories }, path: "/orgs/acme/issues/2",
    fail: (err) => assert.fail(err), refreshed, refresh: () => refreshed.push(true), save() {} };
};
const grants = [{ principalID: "a1", kind: "agent", displayName: "Builder", role: "editor" }, { principalID: "u2", kind: "user", displayName: "Sam Lee", role: "reader" }];
const manage = ["issues.read", "issues.write", "issues.manage"];

const buttonNamed = (el, name) => el.querySelectorAll("button").find((x) => (x.getAttribute("aria-label") || x.textContent) === name);
// opened is the dialog that the issue's Shared with opens, for a viewer who holds permissions.
const opened = (p, held) => {
  body.querySelectorAll("dialog").forEach((el) => el.close());
  shareDialog(p, held);
  return body.querySelector("dialog");
};
const rowsOf = (el) => el.querySelectorAll(".list-row").map((row) => row.querySelector(".list-row-name").textContent + ": " + row.querySelector(".list-row-aside").textContent);

test("the dialog shows who holds the issue alone, and who reads it by their role, and only who manages it changes that", async (t) => {
  const byRole = "Whoever reads web’s issues: By role";
  const cases = [
    { name: "a manager", permissions: manage, grants, title: "Share ACME-2", rows: ["Builder: Editor", "Sam Lee: Reader", byRole], stops: ["Stop sharing with Builder", "Stop sharing with Sam Lee"] },
    { name: "a manager, shared with nobody", permissions: manage, grants: [], title: "Share ACME-2", rows: [byRole], stops: [], says: "Nobody else, by name" },
    { name: "an editor", permissions: ["issues.read", "issues.write"], grants, title: "Who reads ACME-2", rows: ["Builder: Editor", "Sam Lee: Reader", byRole], stops: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const el = opened(page(c.permissions, {}, []), c.grants);
      assert.equal(el.querySelector(".dialog-title").textContent, c.title);
      assert.deepEqual(rowsOf(el), c.rows);
      assert.deepEqual(el.querySelectorAll("button").map((x) => x.getAttribute("aria-label")).filter((name) => name?.startsWith("Stop")), c.stops);
      assert.equal(el.querySelectorAll("select").length, c.title.startsWith("Share") ? 2 : 0);
      assert.equal(el.textContent.includes("Nobody else, by name"), Boolean(c.says));
    });
  }
});

test("the issue's page opens it for a manager, and for anyone it is shared before", () => {
  const cases = [
    { permissions: manage, held: [], says: "Share" }, { permissions: manage, held: grants, says: "Shared with 2" },
    { permissions: ["issues.read"], held: grants, says: "Shared with 2" }, { permissions: ["issues.read", "issues.write"], held: [], says: undefined },
  ];
  for (const { permissions, held, says } of cases) assert.equal(factsRow(page(permissions, {}, []), held).querySelectorAll("button").find((x) => x.textContent.startsWith("Share"))?.textContent, says);
});

test("Stop sharing takes the role back at once, and says why it couldn't", async () => {
  sent.length = 0;
  const p = page(manage, {}, []), el = opened(p, grants), access = "/orgs/acme/issues/2/access/";
  answers[access + "u2"] = {};
  statuses[access + "a1"] = 403;
  buttonNamed(el, "Stop sharing with Sam Lee").click();
  await settled();
  assert.deepEqual([rowsOf(el), p.refreshed.length], [["Builder: Editor", "Whoever reads web’s issues: By role"], 1]);
  buttonNamed(el, "Stop sharing with Builder").click();
  await settled();
  assert.deepEqual(rowsOf(el), ["Builder: Editor", "Whoever reads web’s issues: By role"]);
  assert.ok(el.querySelectorAll("[role=alert]").some((x) => !x.hidden && x.textContent));
  assert.deepEqual(sent, [["DELETE", access + "u2", undefined], ["DELETE", access + "a1", undefined]]);
});

test("Share gives a member or an agent a role on the issue", async () => {
  sent.length = 0;
  answers["/orgs/acme/issues/2/access"] = {};
  const p = page(manage, {}, []), el = opened(p, []), [who, role] = el.querySelectorAll("select");
  assert.deepEqual(who.children.map((x) => x.textContent), ["Choose someone", "Alice", "Builder (agent)", "Sam Lee"]);
  assert.deepEqual(role.children.map((x) => x.textContent), ["Reader", "Editor"]);
  [who.value, role.value] = ["u2", "editor"];
  el.querySelector("form").requestSubmit();
  await settled();
  assert.deepEqual([sent, p.refreshed.length], [[["POST", "/orgs/acme/issues/2/access", { principalID: "u2", role: "editor" }]], 1]);
});

test("a role on the issue alone changes it, and moves it nowhere", async (t) => {
  const editor = { ...issue, viewerPermissions: ["issues.read", "issues.write"], repository: null };
  const cases = [
    { name: "an editor of the issue alone", issue: editor, writes: true, moves: [] },
    { name: "a reader of the issue alone", issue: { ...editor, viewerPermissions: ["issues.read"] }, writes: false, moves: [] },
    { name: "an editor of the issue who reads its repository", issue: { ...editor, repository: docs }, writes: true, moves: [] },
    { name: "a writer of its repository", issue: { ...editor, repository: api }, writes: true, moves: ["web", "api"] },
  ];
  const can = issueCan(() => false, choices.repositories);
  for (const c of cases) {
    await t.test(c.name, () => {
      assert.equal(can("issues.write", c.issue), c.writes);
      assert.deepEqual(choices.repositories.filter((r) => mayMove(can, c.issue, r)).map((r) => r.slug), c.moves);
    });
  }
});

test("an issue whose repository the viewer can't read says so", () => {
  const facts = issueFacts(page(["issues.read"], { repository: null }));
  assert.ok(facts.some((f) => f && f.textContent === "RepositoryOne you can’t read"), facts.map((f) => f?.textContent).join(" | "));
});

test("whoever posts on the issue comments on it, with a role on it alone too", async (t) => {
  const org = { slug: "acme", viewerPermissions: ["org.view", "org.read"], viewerIssuePermissions: ["issues.read"] };
  for (const [name, permissions, post] of [["an editor", ["issues.read", "issues.write", "messages.post"], true], ["a reader", ["issues.read"], false]]) {
    await t.test(name, async () => {
      answers["/orgs/acme/issues/2"] = { ...issue, viewerPermissions: permissions };
      const conversation = await subject({ org, can: () => false, sub: "ACME-2" });
      assert.deepEqual([conversation.post, conversation.moderate], [post, false]);
    });
  }
});
