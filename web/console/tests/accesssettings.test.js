// Tests of the Access of a repository's Settings (pages/repo/settings/access.js): what each row says of who holds a role that
// reaches the repository (lib/sentences/access.js), whose roles change there and which they may be given, what a change and
// giving access send, and the filter. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, app, sent, settled, statuses } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/web/settings/access");
const { h } = await import("../public/assets/lib/dom.js");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { setAgents, setConfig, setMe } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/repo/settings/access.js");

setConfig({ restURL: "" });
setMe({ id: "olivia", username: "olivia", displayName: "Olivia Owner", emails: [] });
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T12:00:00Z") });
const acme = { id: "o1", slug: "acme", name: "Acme" }, web = { id: "r1", slug: "web" };
const path = "/orgs/acme/repos/web";
const role = (name, permissions = ["repo.read"], more) => ({ id: name, name, permissions, builtIn: true, ...more });
const reader = role("Reader"), developer = role("Developer", ["repo.read", "repo.push"]), maintainer = role("Maintainer", ["repo.read", "repo.push", "repo.manage"]), secretReader = role("Secret reader", ["secrets.read"]);
const owner = role("Owner"), member = role("Member"), automation = role("Automation");
const here = (held, since) => ({ role: held, through: "repository", since }), there = (held, since) => ({ role: held, through: "organization", since });
const holder = (kind, principalID, displayName, ...grants) => ({ kind, principalID, displayName, username: kind === "user" ? principalID : undefined, grants, roles: grants.filter((grant) => grant.through === "repository").map((grant) => grant.role) });
const olivia = holder("user", "olivia", "Olivia Owner", there(owner, "2026-09-04T12:00:00Z")), dana = holder("user", "dana", "Dana Mor", there(member, "2026-10-04T12:00:00Z"));
const noa = holder("user", "noa", "Noa Levi", here(maintainer, "2026-12-12T12:00:00Z"), there(developer, "2026-11-12T12:00:00Z"));
const builder = holder("agent", "builder", "Builder", here(developer, "2026-10-04T12:00:00Z")), pip = holder("agent", "pip", "Pip", here(secretReader, "2026-11-20T12:00:00Z"));
const publisher = holder("api_key", "publisher", "ci-publisher", here(developer, "2026-12-20T12:00:00Z"), here(automation, "2026-12-01T12:00:00Z"));
beforeEach(() => {
  sent.length = 0;
  for (const refused of Object.keys(statuses)) delete statuses[refused];
  setAgents(acme, [{ id: "builder", name: "Builder" }, { id: "pip", name: "Pip", repositorySlug: "web" }, { id: "mole", name: "Mole", repositorySlug: "docs" }, { id: "old", name: "Old", retiredAt: "2026-12-01T00:00:00Z" }], true);
  Object.assign(answers, { [path + "/access"]: { access: [olivia, builder, publisher, dana, noa, pip] }, [path + "/roles"]: { roles: [reader, developer, maintainer, secretReader] },
    "/orgs/acme/members": { members: [olivia, dana, noa].map((p) => ({ userID: p.principalID, displayName: p.displayName })) }, "/orgs/acme/api-keys": { apiKeys: [{ id: "publisher", name: "ci-publisher" }, { id: "export", name: "export" }] } });
  for (const id of ["noa", "dana", "pip", "publisher"]) for (const granted of ["", "/Reader", "/Developer", "/Maintainer", "/Secret reader"].map(encodeURI)) answers[path + "/access/" + id + "/roles" + granted] = {};
});

// drawn is the card for someone who holds every permission but those lacked, here and at the organization, with what it says
// went wrong.
async function drawn(...lacked) {
  closeMenu();
  const can = (permission) => !lacked.includes(permission), failures = [];
  const [card] = await show({ org: acme, repo: web, path, can, orgCan: can, fail: (err) => failures.push(err.message), follow() {} });
  document.body.replaceChildren(app, card);
  const rows = card.querySelectorAll(".list-row");
  const row = (name) => rows.find((el) => el.querySelector(".list-row-title").textContent === name);
  return { card, failures, row, says: rows.map((el) => [el.querySelector(".list-row-title").textContent, el.querySelector(".list-row-meta").textContent, el.querySelector(".list-row-ends").textContent]),
    editable: rows.filter((el) => el.querySelector(".list-row-ends button")).map((el) => el.querySelector(".list-row-title").textContent),
    give: () => card.querySelectorAll("button").find((el) => el.textContent === "Give access") };
}
const items = () => document.body.querySelectorAll(".menu-item").map((item) => [item.querySelector(".menu-item-words").textContent, item.getAttribute("aria-checked") === "true", item.querySelector(".menu-item-why")?.textContent ?? null]);
const pick = (words) => document.body.querySelectorAll(".menu-item").find((item) => item.querySelector(".menu-item-words").textContent === words).click();
const passed = async () => { for (let i = 0; i < 8; i++) await settled(); };

test("everybody with a role, those given one here first, with since when, what they are and what they hold", async () => {
  const { card, says, editable } = await drawn();
  assert.deepEqual(says, [
    ["Builder", "Since Oct 4 · an agent of Acme", "Developer"],
    ["ci-publisher", "Since Dec 1 · an API key", "Developer, Automation"],
    ["Noa Levi", "Since Dec 12 · Developer at Acme too", "Maintainer"],
    ["Pip", "Since Nov 20 · an agent of this repository", "Secret reader"],
    ["Olivia Owner", "Through Acme: Owner, since Sep 2026", "Same here"],
    ["Dana Mor", "Through Acme: Member, since Oct 2026", "Same here"],
  ]);
  assert.deepEqual(editable, ["Builder", "ci-publisher", "Noa Levi", "Pip", "Dana Mor"], "nobody changes their own");
  assert.equal(card.querySelector(".settings-card-foot a").getAttribute("href"), "/acme/settings/members");
});

test("a member who manages no roles reads the same, with nothing to change", async () => {
  const { says, editable, give } = await drawn("org.grants.manage");
  assert.deepEqual([says.length, editable, give()], [6, [], undefined]);
});

test("the machines that may read the repository's secrets are said by what they are", async () => {
  answers[path + "/access"] = { access: ["job", "target", "mirror"].map((kind) => holder(kind, kind, "the " + kind, here(secretReader, "2026-12-28T09:00:00Z"))) };
  assert.deepEqual((await drawn()).says.map(([, meta]) => meta), ["Since yesterday · a job of this repository", "Since yesterday · a delivery target of this repository", "Since yesterday · a mirror of this repository"]);
});

test("the roles of a row are the repository's, but Secret reader alone for what its own file declares, and none that the viewer lacks a part of", async (t) => {
  const why = "Only someone who holds all it allows here gives it.";
  const cases = [
    { name: "a person's", who: "Noa Levi", want: [["Reader", false, null], ["Developer", false, null], ["Maintainer", true, null], ["Secret reader", false, null]] },
    { name: "the repository's own agent's", who: "Pip", want: [["Secret reader", true, null]] },
    { name: "one that the repository no longer grants, still to take back", who: "ci-publisher", want: [["Reader", false, null], ["Developer", true, null], ["Maintainer", false, null], ["Secret reader", false, null], ["Automation", true, null]] },
    { name: "for a viewer who doesn't manage the repository", who: "Noa Levi", lacked: ["repo.manage", "secrets.read"], want: [["Reader", false, null], ["Developer", false, null], ["Maintainer", true, "Only someone who holds all it allows here takes it back."], ["Secret reader", false, why]] },
  ];
  for (const { name, who, lacked = [], want } of cases) {
    await t.test(name, async () => {
      (await drawn(...lacked)).row(who).querySelector("button").click();
      assert.deepEqual(items(), want);
    });
  }
});

test("a menu of roles saves what was picked as it closes, granting before it takes back", async () => {
  const { row, failures } = await drawn(), rolesPath = path + "/access/noa/roles";
  row("Noa Levi").querySelector("button").click();
  pick("Developer");
  pick("Maintainer");
  assert.deepEqual(sent, []);
  closeMenu();
  await passed();
  assert.deepEqual([sent, failures], [[["POST", rolesPath, { roleID: "Developer" }], ["DELETE", rolesPath + "/Maintainer", undefined]], []]);
});

test("a change that is refused says why, and the row says what they hold still", async () => {
  const { row, failures } = await drawn();
  statuses[path + "/access/dana/roles"] = 403;
  row("Dana Mor").querySelector("button").click();
  pick("Reader");
  closeMenu();
  await passed();
  assert.deepEqual([failures, row("Dana Mor").querySelector(".list-row-ends").textContent], [["Refused"], "Same here"]);
});

test("giving access offers whoever a role is left for, and the roles left for them", async (t) => {
  const dialog = () => document.querySelector("dialog"), fields = () => dialog().querySelectorAll("select");
  const offered = (el) => el.querySelectorAll("optgroup").map((group) => [group.getAttribute("label"), ...group.children.map((option) => option.textContent)]);
  const roles = () => fields()[1].children.map((option) => option.textContent);
  const opened = async (...lacked) => {
    dialog()?.close();
    (await drawn(...lacked)).give().click();
    await passed();
  };
  const choose = (id) => {
    fields()[0].value = id;
    fields()[0].dispatchEvent({ type: "change" });
  };
  await t.test("to an Owner", async () => {
    await opened();
    assert.deepEqual(offered(fields()[0]), [["Members", "Dana Mor", "Noa Levi"], ["API keys", "ci-publisher", "export"], ["Agents", "Builder"]], "Pip has all it may hold, Mole is another repository's, Old is retired, and the viewer has their own");
    assert.deepEqual(roles(), ["Pick a role", "Reader", "Developer", "Maintainer", "Secret reader"]);
    choose("noa");
    assert.deepEqual(roles(), ["Pick a role", "Reader", "Developer", "Secret reader"]);
  });
  await t.test("to someone who holds less, and lists no API key", async () => {
    await opened("org.principals.manage", "repo.manage", "secrets.read");
    assert.deepEqual([offered(fields()[0]), roles()], [[["Members", "Dana Mor", "Noa Levi"], ["Agents", "Builder"]], ["Pick a role", "Reader", "Developer"]]);
  });
  await t.test("and gives it", async () => {
    await opened();
    choose("dana");
    fields()[1].value = "Maintainer";
    dialog().querySelector("form").dispatchEvent({ type: "submit" });
    await passed();
    assert.deepEqual(sent, [["POST", path + "/access/dana/roles", { roleID: "Maintainer" }]]);
  });
  await t.test("but not where the viewer holds all of no role", async () => assert.equal((await drawn("repo.read", "secrets.read")).give(), undefined));
});

test("more than nine have a filter, by name and by role", async () => {
  answers[path + "/access"] = { access: [...Array(9).keys()].map((i) => holder("user", "u" + i, "Person " + i, here(i ? reader : maintainer, "2026-12-12T12:00:00Z"))) };
  assert.equal((await drawn()).card.querySelector("input"), null);
  answers[path + "/access"].access.push(dana);
  const { card } = await drawn(), field = card.querySelector("input"), rows = card.querySelectorAll(".list-row");
  const kept = (typed) => {
    field.value = typed;
    field.dispatchEvent({ type: "input" });
    return rows.filter((el) => !el.hidden).map((el) => el.querySelector(".list-row-title").textContent);
  };
  assert.deepEqual([kept("MAINT"), kept("dana"), kept("member"), kept("nobody"), card.querySelector(".status-sentence").hidden], [["Person 0"], ["Dana Mor"], ["Dana Mor"], [], false]);
});
