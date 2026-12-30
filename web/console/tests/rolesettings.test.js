// Tests of an organization's Settings · Roles (pages/org/settings/roles.js): what each row says and offers, to whoever
// manages roles and to whoever doesn't; what a role may do, by area; and what defining, changing and deleting one sends.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, sent, settled } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/roles");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/org/settings/roles.js");

setConfig({ restURL: "" });
const acme = { id: "o1", slug: "acme", name: "Acme", membershipRoleID: "r2" };
const labels = [["org.read", "Organization", "See the organization"], ["org.manage", "Organization", "Change the organization"], ["org.delete", "Organization", "Delete the organization"],
  ["repo.create", "Repositories", "Create repositories"], ["repo.merge", "Repositories", "Merge branches"], ["repo.deliver", "Repositories", "Start and stop deliveries"]].map(([id, group, label]) => ({ id, group, label }));
const idsOf = (...groups) => labels.filter((p) => groups.includes(p.group)).map((p) => p.id);
const held = (memberCount, agentCount, apiKeyCount) => ({ holderCount: memberCount + agentCount + apiKeyCount, holders: { memberCount, agentCount, apiKeyCount } });
const roles = [
  { id: "r3", name: "Release manager", builtIn: false, ...held(1, 1, 0), description: "Merges and delivers.", permissions: idsOf("Repositories") },
  { id: "r2", name: "Member", builtIn: true, ...held(2, 1, 1), description: "Sees the organization.", permissions: ["org.read"] },
  { id: "r5", name: "Auditor", builtIn: false, ...held(0, 0, 0), description: "", permissions: ["org.read"] },
  { id: "r4", name: "Everything", builtIn: false, ...held(0, 0, 2), description: "", permissions: labels.map((p) => p.id) },
  { id: "r1", name: "Owner", builtIn: true, ...held(1, 0, 0), description: "Everything in the organization.", permissions: labels.map((p) => p.id) },
];
beforeEach(() => {
  sent.length = 0;
  Object.assign(answers, { "/orgs/acme/roles": { roles }, "/permissions": { labels }, "/orgs/acme/roles/r3": {}, "/orgs/acme/roles/r5": {} });
});

// drawnRoles draws the page of org, whose viewer manages its roles unless they only read.
async function drawnRoles({ org = {}, reads = false } = {}) {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await show({ org: { ...acme, ...org }, main, can: (permission) => !reads && permission === "org.grants.manage" });
  return main;
}
const buttonOf = (main, name) => main.querySelectorAll("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent) === name);
const items = () => document.body.querySelectorAll(".menu-item");
function menuOf(main, name) {
  closeMenu();
  buttonOf(main, "More for " + name).click();
  return items().map((item) => [item.querySelector(".menu-item-words").textContent, item.querySelector(".menu-item-why")?.textContent ?? null]);
}
// opened opens the dialog that a role's menu leads to by its words, or New role without them.
function opened(main, name, words) {
  if (name) { menuOf(main, name); items().find((item) => item.querySelector(".menu-item-words").textContent === words).click(); } else buttonOf(main, "New role").click();
  return document.querySelector("dialog");
}
async function submitted(dialog) {
  dialog.querySelector("form").dispatchEvent({ type: "submit" });
  for (let i = 0; i < 5; i++) await settled();
}

test("each role says what it is for and who holds it, by kind, those that hold most first and the organization's own after", async () => {
  const main = await drawnRoles();
  assert.deepEqual(main.querySelectorAll(".list-row").map((row) => [".list-row-title", ".list-row-meta", ".list-row-aside"].map((part) => row.querySelector(part).textContent)), [
    ["Owner", "Everything in the organization", "1 member"],
    ["Member", "Sees the organization", "2 members, 1 agent, 1 API key"],
    ["Auditor", "Yours: see the organization", "Nobody yet"],
    ["Everything", "Yours: see the organization, change the organization, delete the organization and 3 more", "2 API keys"],
    ["Release manager", "Yours: Merges and delivers", "1 member, 1 agent"],
  ]);
});

test("a role's menu changes the organization's own, and shows what any other may do", async (t) => {
  const see = [["See what it may do", null]], change = ["Change the role", null];
  const cases = [
    { name: "one that is built in", role: "Owner", want: see },
    { name: "one that some hold", role: "Release manager", want: [change, ["Delete the role", "Take it from everyone who holds it first."]] },
    { name: "one that nobody holds", role: "Auditor", want: [change, ["Delete the role", null]] },
    { name: "the one that whoever joins starts with", org: { membershipRoleID: "r5" }, role: "Auditor", want: [change, ["Delete the role", "Whoever joins starts with it: pick another under General first."]] },
    { name: "the organization's own, to whoever doesn't manage roles", reads: true, role: "Auditor", want: see },
  ];
  for (const { name, org, reads, role, want } of cases) {
    await t.test(name, async () => {
      const main = await drawnRoles({ org, reads });
      assert.deepEqual([menuOf(main, role), !!buttonOf(main, "New role")], [want, !reads]);
    });
  }
});

test("a role shown says what it may do, by area", async (t) => {
  const says = (el) => [...el.querySelectorAll(".dialog-body > p").map((line) => line.textContent), ...el.querySelectorAll(".form-field").map((field) => field.textContent)];
  const main = await drawnRoles({ reads: true });
  for (const [role, want] of [
    ["Owner", ["Everything in the organization. It is built in, so nobody changes it.", "OrganizationSee the organization, change the organization and delete the organization", "RepositoriesCreate repositories, merge branches and start and stop deliveries"]],
    ["Release manager", ["Merges and delivers.", "RepositoriesCreate repositories, merge branches and start and stop deliveries"]]]) {
    await t.test(role, () => {
      const dialog = opened(main, role, "See what it may do");
      const said = says(dialog);
      dialog.close();
      assert.deepEqual(said, want);
    });
  }
});

test("defining a role sends its name, what it is for and what it may do", async () => {
  const dialog = opened(await drawnRoles());
  const [name, description] = dialog.querySelectorAll(".form-row input");
  assert.deepEqual(dialog.querySelectorAll(".role-permissions > .form-field").map((area) => [area.querySelector(".form-field-label").textContent, area.querySelectorAll("input").length]), [["Organization", 3], ["Repositories", 3]]);
  assert.match(dialog.textContent, /Give it only what you hold here yourself\. Changing it later changes it for everyone who holds it\./);
  [name.value, description.value] = ["Merger", "Merges"];
  dialog.querySelectorAll("input").find((box) => box.getAttribute("value") === "repo.merge").checked = true;
  await submitted(dialog);
  assert.deepEqual(sent, [["POST", "/orgs/acme/roles", { name: "Merger", description: "Merges", permissions: ["repo.merge"] }]]);
});

test("changing a role sends what changed alone, and says whom it changes for", async (t) => {
  const main = await drawnRoles();
  const cases = [
    { name: "its description", role: "Release manager", act: (dialog) => { dialog.querySelectorAll(".form-row input")[1].value = "Ships"; }, says: /It changes at once for the 2 who hold it\./, want: ["PATCH", "/orgs/acme/roles/r3", { description: "Ships" }] },
    { name: "what it may do", role: "Auditor", act: (dialog) => { dialog.querySelectorAll("input").find((box) => box.getAttribute("value") === "repo.merge").checked = true; }, says: /Changing it later changes it for everyone who holds it\./,
      want: ["PATCH", "/orgs/acme/roles/r5", { permissions: ["org.read", "repo.merge"] }] },
  ];
  for (const { name, role, act, says, want } of cases) {
    await t.test(name, async () => {
      const dialog = opened(main, role, "Change the role");
      const text = dialog.textContent;
      act(dialog);
      await submitted(dialog);
      dialog.close();
      assert.match(text, says);
      assert.deepEqual(sent, [want]);
    });
  }
});

test("deleting a role asks first, then draws the roles that are left", async () => {
  const main = await drawnRoles(), dialog = opened(main, "Auditor", "Delete the role");
  assert.equal(dialog.querySelector(".dialog-body p").textContent, "Nobody holds it, so nothing changes for anyone. Invitations that offer it are cancelled.");
  answers["/orgs/acme/roles"] = { roles: roles.filter((r) => r.id !== "r5") };
  await submitted(dialog);
  assert.deepEqual([sent, main.querySelectorAll(".list-row").length], [[["DELETE", "/orgs/acme/roles/r5", undefined]], 4]);
});
