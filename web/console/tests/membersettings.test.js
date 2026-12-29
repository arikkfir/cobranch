// Tests of an organization's Settings · Members (pages/org/settings/members.js): who its rows are, what each says and what
// may be done there, to whoever manages members, roles or neither; that the last Owner stays; what each answer, change and
// invitation sends; and the filter of a long list. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, change, sent, settled } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/members");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/org/settings/members.js");

setConfig({ restURL: "" });
setMe({ id: "u1" });
const acme = { id: "o1", slug: "acme", name: "Acme", membershipRoleID: "r2" };
const owner = { id: "r1", name: "Owner", builtIn: true, holderCount: 1, description: "Everything in the organization." };
const member = { id: "r2", name: "Member", builtIn: true, holderCount: 1, description: "Sees the organization, creates repositories and agents." };
const merger = { id: "r3", name: "Release manager", builtIn: false, holderCount: 1, description: "Merges and delivers" };
const joinedAt = "2026-12-01T10:00:00Z";
const olivia = { userID: "u1", displayName: "Olivia Owner", username: "olivia", email: "olivia@example.com", joinedAt, roles: [owner] };
const max = { userID: "u2", displayName: "Max Member", username: "max", joinedAt, roles: [member, merger] };
const ines = { id: "j1", userID: "u3", userName: "Ines Ito", userUsername: "ines", note: "I start on Monday.", createdAt: "2026-12-29T08:00:00Z", expiresAt: "2027-01-05T08:00:00Z" };
const nia = { id: "i1", email: "nia@example.com", roleName: "Member", createdAt: "2026-12-29T11:00:00Z", expiresAt: "2027-01-05T11:00:00Z" };
const everything = ["org.members.manage", "org.grants.manage"];
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T12:00:00Z") });
beforeEach(() => {
  sent.length = 0;
  Object.assign(answers, { "/orgs/acme/members": { members: [max, olivia] }, "/orgs/acme/roles": { roles: [owner, member, merger] }, "/orgs/acme/invitations": { invitations: [nia] }, "/orgs/acme/join-requests": { joinRequests: [ines] } });
});

// members draws the page for a viewer who holds these permissions, everything unless it says.
async function members(permissions = everything) {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await show({ org: acme, main, can: (permission) => permissions.includes(permission) });
  const rows = () => main.querySelectorAll(".list-row");
  const button = (name) => main.querySelectorAll("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent).startsWith(name));
  return { main, rows, button };
}
// ends are the words of what a row ends in, a menu's by the name of its button.
const ends = (row) => row.querySelector(".list-row-ends").children.map((el) => el.getAttribute("title") === "More" ? el.getAttribute("aria-label") : el.textContent);
const says = (row) => [row.querySelector(".list-row-title").textContent, row.querySelector(".list-row-meta").textContent, ...ends(row)];
// menuOf opens button's menu and answers its rows, each its words and why it can't be taken.
const items = () => document.body.querySelectorAll(".menu-item");
function menuOf(button) {
  closeMenu();
  button.click();
  return items().map((item) => [item.querySelector(".menu-item-words").textContent, item.querySelector(".menu-item-why")?.textContent ?? null]);
}
const pick = (words) => items().find((item) => item.querySelector(".menu-item-words").textContent === words).click();
const pressOutside = () => document.body.dispatchEvent({ type: "pointerdown" });
const changes = () => sent.map(([method, path, body]) => [method, path.replace("/orgs/acme", ""), body]);

test("a row says who someone is and what they may do, and offers what the viewer may do about it", async (t) => {
  const asks = ["Ines Ito", "ines · asked to join 4 h ago, until Jan 5, 2027 · “I start on Monday.”", "Approve as Member", "More for Ines Ito"];
  const invited = ["nia@example.com", "Invited 1 h ago as Member, until Jan 5, 2027", "Invited", "More for the invitation of nia@example.com"];
  const maxSays = ["Max Member", "max · joined Dec 2026", "Member, Release manager"], oliviaSays = ["Olivia Owner", "olivia · you · olivia@example.com · joined Dec 2026", "Owner"];
  const cases = [
    { name: "to whoever manages members and roles", want: [asks, [...maxSays, "More for Max Member"], [...oliviaSays, "More for Olivia Owner"], invited], values: 2, invites: true },
    { name: "to whoever manages members alone", permissions: ["org.members.manage"], want: [asks, [...maxSays, "More for Max Member"], [...oliviaSays, "More for Olivia Owner"], invited], values: 0, invites: true },
    { name: "to whoever manages roles alone", permissions: ["org.grants.manage"], want: [maxSays, [...oliviaSays, "More for Olivia Owner"]], values: 2, invites: false },
    { name: "to a member", permissions: [], want: [maxSays, [...oliviaSays, "More for Olivia Owner"]], values: 0, invites: false },
  ];
  for (const { name, permissions, want, values, invites } of cases) {
    await t.test(name, async () => {
      const { main, rows, button } = await members(permissions);
      assert.deepEqual(rows().map(says), want);
      assert.equal(main.querySelectorAll(".list-row-ends > .button-value").length, values, "the roles that a menu changes");
      assert.equal(!!button("Invite someone"), invites);
    });
  }
});

test("someone without a username, one with no role, and an invitation whose role is gone", async () => {
  Object.assign(answers, { "/orgs/acme/members": { members: [{ ...max, username: undefined, roles: [] }] }, "/orgs/acme/invitations": { invitations: [{ ...nia, roleName: undefined }] }, "/orgs/acme/join-requests": { joinRequests: [{ ...ines, userUsername: undefined, note: "" }] } });
  const { rows } = await members(["org.members.manage"]);
  assert.deepEqual(rows().map((row) => says(row).slice(1, 3)), [["asked to join 4 h ago, until Jan 5, 2027", "Approve as Member"], ["joined Dec 2026", "No role"], ["Invited 1 h ago with a role since gone, until Jan 5, 2027", "Invited"]]);
});

test("the last Owner keeps the role, and stays", async (t) => {
  const why = "Acme keeps an Owner: make someone else one first.";
  for (const [holderCount, want] of [[1, why], [2, null]]) {
    await t.test(holderCount + " holding it", async () => {
      answers["/orgs/acme/roles"] = { roles: [{ ...owner, holderCount }, member, merger] };
      const { button } = await members();
      assert.deepEqual(menuOf(button("Owner")), [["Owner", want], ["Member", null], ["Release manager", null]]);
      assert.deepEqual(menuOf(button("More for Olivia Owner")), [["Leave Acme", want]]);
      assert.deepEqual(menuOf(button("More for Max Member")), [["Remove from Acme", null]]);
    });
  }
});

test("each answer and change sends what it says, and the page draws again", async (t) => {
  const roles = "/members/u2/roles";
  const cases = [
    { name: "approving who asked", act: ({ button }) => button("Approve as Member").click(), want: [["POST", "/join-requests/j1/approve", { roleID: "r2" }]] },
    { name: "declining them", menu: "More for Ines Ito", item: "Decline", want: [["POST", "/join-requests/j1/decline", undefined]] },
    { name: "cancelling an invitation", menu: "More for the invitation of", item: "Cancel the invitation", want: [["DELETE", "/invitations/i1", undefined]] },
    { name: "granting a role and taking another", act({ button }) { menuOf(button("Member, Release manager")); pick("Owner"); pick("Member"); pressOutside(); }, want: [["POST", roles, { roleID: "r1" }], ["DELETE", roles + "/r2", undefined]] },
  ];
  for (const path of ["/join-requests/j1/approve", "/join-requests/j1/decline", "/invitations/i1", roles, roles + "/r2"]) answers["/orgs/acme" + path] = {};
  for (const { name, act, menu, item, want } of cases) {
    await t.test(name, async () => {
      const drawn = await members(), card = drawn.main.querySelector(".card");
      if (act) act(drawn);
      else { menuOf(drawn.button(menu)); pick(item); }
      for (let i = 0; i < 5; i++) await settled();
      assert.deepEqual(changes(), want);
      assert.notEqual(drawn.main.querySelector(".card"), card);
    });
  }
});

test("a change that is refused says so over the members as they are", async () => {
  delete answers["/orgs/acme/join-requests/j1/approve"];
  const { main, rows, button } = await members();
  button("Approve as Member").click();
  for (let i = 0; i < 5; i++) await settled();
  assert.deepEqual([main.firstElementChild.hidden, main.firstElementChild.textContent.includes("Not found"), rows().length], [false, true, 4]);
});

// confirmed opens a dialog, says what it holds, and sends it.
async function confirmed(open) {
  await open();
  const dialog = document.querySelector("dialog");
  const said = [dialog.querySelector(".dialog-title").textContent, ...dialog.querySelectorAll(".dialog-body p").map((el) => el.textContent)];
  dialog.querySelector("form").dispatchEvent({ type: "submit" });
  for (let i = 0; i < 5; i++) await settled();
  dialog.close();
  return said;
}

test("removing someone, and leaving, say what goes and what stays", async () => {
  Object.assign(answers, { "/orgs/acme/roles": { roles: [{ ...owner, holderCount: 2 }, member] }, "/orgs/acme/members/u2": {}, "/orgs/acme/leave": {} });
  const { button } = await members();
  assert.deepEqual(await confirmed(() => { menuOf(button("More for Max")); pick("Remove from Acme"); }), ["Remove Max Member?", "Max Member loses every role in Acme and its repositories, and can be invited again.", "What they wrote stays, their branches stay open, and issues stay assigned to them."]);
  const opened = [];
  location.replace = (address) => opened.push(address);
  assert.deepEqual(await confirmed(() => { menuOf(button("More for Olivia")); pick("Leave Acme"); }), ["Leave Acme?", "You lose every role you hold in Acme and its repositories. Whoever manages its members can invite you again.", "What you wrote stays, your branches stay open, and issues stay assigned to you."]);
  assert.deepEqual([changes(), opened], [[["DELETE", "/members/u2", undefined], ["POST", "/leave", undefined]], ["/"]]);
});

test("an invitation starts with the role that members do, and says what the picked one may do", async () => {
  const { button } = await members();
  const said = await confirmed(() => {
    button("Invite someone").click();
    const dialog = document.querySelector("dialog"), role = dialog.querySelector("select"), help = dialog.querySelector(".form-row > .form-field-help");
    assert.deepEqual([role.value, help.textContent], ["r2", "They accept on their welcome page once they sign in with it, or through the invitation’s link. Member: " + member.description]);
    role.value = "r3";
    role.dispatchEvent({ type: "change" });
    dialog.querySelector("input").value = "pat@example.com";
  });
  assert.equal(said.at(-1), "They accept on their welcome page once they sign in with it, or through the invitation’s link. Release manager: Merges and delivers");
  assert.deepEqual(changes(), [["POST", "/invitations", { email: "pat@example.com", roleID: "r3" }]]);
});

test("the page follows its members, invitations and requests, and holds no request open for the roles", async () => {
  await members();
  await settled();
  assert.deepEqual(["/members", "/invitations", "/join-requests", "/roles"].map((list) => change("/orgs/acme" + list)), [true, true, true, false]);
});

test("a list too long to read at a glance has a filter, by name, username and email", async () => {
  const people = (count) => ({ members: Array.from({ length: count }, (_, i) => ({ ...max, userID: "p" + i, displayName: "Person " + i, username: "handle" + i, email: "mail" + i + "@example.com" })) });
  answers["/orgs/acme/members"] = people(7);
  assert.equal((await members()).main.querySelector("input[type=search]"), null, "nine rows, with who asked and who is invited");
  answers["/orgs/acme/members"] = people(8);
  const { main, rows } = await members();
  const search = main.querySelector("input[type=search]"), none = main.querySelector(".status-sentence");
  const find = (words) => { search.value = words; search.dispatchEvent({ type: "input" }); return rows().filter((row) => !row.hidden).map((row) => row.querySelector(".list-row-title").textContent); };
  assert.deepEqual([find("PERSON 3"), find("handle4"), find("mail5@"), find("ines"), find("nia@"), none.hidden], [["Person 3"], ["Person 4"], ["Person 5"], ["Ines Ito"], ["nia@example.com"], true]);
  assert.deepEqual([find("nobody here"), none.hidden, none.textContent], [[], false, "Nobody matches. Look for another name, username or email."]);
});
