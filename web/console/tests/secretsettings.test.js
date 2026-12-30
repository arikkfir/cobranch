// Tests of the Secrets of an organization's Settings and of a repository's (lib/secrets.js, over pages/org/settings/secrets.js
// and pages/repo/settings/secrets.js): what adding, changing and deleting a secret send, for whoever picks who reads it and
// for whoever doesn't; that a refused step can be tried again from where it stopped; and the filters. What a row says of who
// reads its secret is in settingsentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, asked, change, problemCodes, sent, settled, statuses } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/secrets");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/org/settings/secrets.js");
const { default: showRepository } = await import("../public/assets/pages/repo/settings/secrets.js");

setConfig({ restURL: "" });
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T12:00:00Z") });
const acme = { id: "o1", slug: "acme", name: "Acme" }, website = { id: "w1", slug: "website" };
const path = "/orgs/acme/secrets", sitePath = "/orgs/acme/repos/website/secrets";
const reader = (kind, displayName, repository) => ({ principalID: kind + "-" + displayName, kind, displayName, repository });
const release = reader("job", "release", "website"), build = reader("job", "build", "website"), production = reader("target", "production", "website"), pip = reader("agent", "Pip");
const secret = (name, access, more) => ({ id: name, name, version: 3, updatedAt: "2026-12-02T12:00:00Z", updatedBy: "user-Rosa", access, ...more });
const npm = secret("npm-token", [release, pip]), idle = secret("slack-url", []);
beforeEach(() => {
  sent.length = asked.length = 0;
  for (const refused of Object.keys(statuses)) delete statuses[refused];
  for (const refused of Object.keys(problemCodes)) delete problemCodes[refused];
  Object.assign(answers, { [path]: { secrets: [npm, idle], ...secret("made", undefined) }, [sitePath]: { secrets: [secret("signing-key", [production, release]), idle] }, [path + "/npm-token"]: { ...npm, version: 4 },
    "/orgs/acme/repos": { repositories: [website] }, "/orgs/acme/repos/website/jobs": { jobs: [build, release] }, "/orgs/acme/members": { members: [{ userID: "user-Rosa", displayName: "Rosa" }] },
    "/orgs/acme/agents": { agents: [{ id: "agent-Pip", name: "Pip" }, { id: "agent-Old", name: "Old", retiredAt: "2026-12-01T00:00:00Z" }] }, "/orgs/acme/api-keys": { apiKeys: [{ id: "api_key-export", name: "export" }] } });
  for (const granted of ["made/access", "npm-token/access", "npm-token/access/agent-Pip", "npm-token/access/job-release"]) answers[path + "/" + granted] = {};
});

// drawn is what the page drew into main, for a viewer who holds every permission but those lacked.
function drawn(main) {
  const button = (name) => main.querySelectorAll("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent).startsWith(name));
  return { main, button, rows: () => main.querySelectorAll(".list-row") };
}
const holds = (lacked) => (permission) => !lacked.includes(permission);
async function secrets(...lacked) {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await show({ org: acme, main, can: holds(lacked) });
  return drawn(main);
}
async function secretsOfWebsite(followed = []) {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  main.replaceChildren(...await showRepository({ org: acme, repo: website, path: "/orgs/acme/repos/website", orgCan: () => true, fail: assert.fail, follow: (...list) => followed.push(list) }));
  return drawn(main);
}
const says = (row) => [row.querySelector(".list-row-title").textContent, row.querySelector(".list-row-meta")?.textContent ?? null, ...row.querySelector(".list-row-ends").children.slice(0, -1).map((el) => el.textContent)];
const opened = () => document.querySelector("dialog");
const drawnAgain = async () => { for (let i = 0; i < 8; i++) await settled(); };
// confirm submits the open dialog as a browser does, which refuses to while a field that is required is empty.
const isRequired = (field) => field.required ?? field.hasAttribute("required");
const confirm = () => {
  for (const field of opened().querySelectorAll("input, textarea")) assert.ok(field.value || !isRequired(field), field.getAttribute("name") + " is required");
  opened().querySelector("form").dispatchEvent({ type: "submit" });
  return drawnAgain();
};
const changes = () => sent.map(([method, sentPath, body]) => [method, sentPath.replace(path, ""), body]);
const pickItem = (words) => document.body.querySelectorAll(".menu-item").find((item) => item.querySelector(".menu-item-words").textContent === words).click();
async function open(page, name, item) {
  closeMenu();
  page.button(name).click();
  if (item) pickItem(item);
  await drawnAgain();
}
const wordsOf = () => [opened().querySelector(".dialog-title").textContent, ...opened().querySelectorAll(".dialog-body > p").map((el) => el.textContent)];
const field = () => opened().querySelector("button.field");
// readers opens the field of who reads the secret, checks or unchecks those names, and answers all it offers, as it stood.
function readers(...names) {
  field().click();
  const offered = document.querySelectorAll(".popover [role=group]").map((group) => [group.getAttribute("aria-label"), ...group.querySelectorAll("[role=checkbox]").map((row) => (row.getAttribute("aria-checked") === "true" ? "✓ " : "") + row.textContent)]);
  names.forEach(pickItem);
  closeMenu();
  return offered;
}

test("a secret's row says who reads it and when it last changed", async () => {
  assert.deepEqual((await secrets()).rows().map(says), [["npm-token", "Job release of website · Pip", "Dec 2, 2026"], ["slack-url", "Only those whose role reads every secret here", "Dec 2, 2026"]]);
  assert.deepEqual((await secretsOfWebsite()).rows().map(says), [["signing-key", "Job release · Deliveries to production", "Dec 2, 2026"], ["slack-url", "Only those whose role reads every secret here", "Dec 2, 2026"]]);
  answers[path] = { secrets: [secret("npm-token", undefined)] };
  assert.deepEqual((await secrets()).rows().map(says), [["npm-token", null, "Dec 2, 2026"]], "from a server that doesn't say who reads one");
});

test("the page asks for its secrets alone, and follows them", async () => {
  await secrets();
  await settled();
  assert.deepEqual(asked, [path]);
  assert.equal(change(path), true);
  const followed = [];
  await secretsOfWebsite(followed);
  assert.deepEqual([asked, followed], [[path, sitePath], [[sitePath, '"1"']]]);
});

test("without a secret, the page says what one is for", async () => {
  answers[path] = { secrets: [] };
  const { main } = await secrets();
  assert.equal(main.querySelector(".status-sentence").textContent, "No secrets yet. Add a token or a password that jobs and agents need, and say which of them read it.");
  assert.equal(main.querySelector(".settings-card-foot"), null);
});

test("adding a secret sends it, then lets those picked read it", async (t) => {
  const cases = [
    { name: "by whoever picks them", lacked: [], offered: [["Jobs of website", "build", "release"], ["Agents", "Pip"], ["Members", "Rosa"], ["API keys", "export"]], picked: ["build", "Pip"], want: [["POST", "/made/access", { principalID: "job-build" }], ["POST", "/made/access", { principalID: "agent-Pip" }]] },
    { name: "by whoever doesn't list API keys", lacked: ["org.principals.manage"], offered: [["Jobs of website", "build", "release"], ["Agents", "Pip"], ["Members", "Rosa"]], picked: [], want: [] },
    { name: "by whoever doesn't pick them", lacked: ["org.grants.manage"], want: [] },
  ];
  for (const { name, lacked, offered, picked, want } of cases) {
    await t.test(name, async () => {
      sent.length = 0;
      const page = await secrets(...lacked), card = page.main.querySelector(".card");
      await open(page, "New secret");
      opened().querySelector("input[name=name]").value = "made";
      opened().querySelector("textarea").value = "s3cret";
      if (offered) {
        assert.equal(field().textContent, "Nobody yet");
        assert.deepEqual(readers(...picked), offered);
        assert.equal(field().textContent, picked.length ? "Job build of website · Pip" : "Nobody yet");
      } else assert.equal(field(), null);
      await confirm();
      assert.deepEqual([changes(), opened()], [[["POST", "", { name: "made", value: "s3cret" }], ...want], null]);
      assert.notEqual(page.main.querySelector(".card"), card);
    });
  }
});

test("changing a secret sends what changed", async (t) => {
  const cases = [
    { name: "its name", type: ["NPM_TOKEN", ""], want: [["PUT", "/npm-token", { name: "NPM_TOKEN" }]] },
    { name: "its value", type: ["npm-token", "n3w"], want: [["PUT", "/npm-token", { name: "npm-token", value: "n3w" }]] },
    { name: "who reads it", type: ["npm-token", ""], picked: ["build", "Pip"], want: [["POST", "/npm-token/access", { principalID: "job-build" }], ["DELETE", "/npm-token/access/agent-Pip", undefined]] },
    { name: "nothing, once who reads it is as it was", type: ["npm-token", ""], picked: ["Pip", "Pip"], want: [] },
  ];
  for (const { name, type, picked = [], want } of cases) {
    await t.test(name, async () => {
      sent.length = 0;
      const page = await secrets();
      await open(page, "More for npm-token", "Change it");
      assert.deepEqual([wordsOf().at(0), wordsOf().at(-1)], ["Change npm-token", "Last changed Dec 2, 2026, 12:00 PM by Rosa."]);
      const [nameInput, value] = [opened().querySelector("input[name=name]"), opened().querySelector("textarea")];
      assert.deepEqual([nameInput.value, isRequired(value), field().textContent], ["npm-token", false, "Job release of website · Pip"]);
      [nameInput.value, value.value] = type;
      if (picked.length) assert.deepEqual(readers(...picked)[0], ["Jobs of website", "build", "✓ release"]);
      await confirm();
      assert.deepEqual([changes(), opened()], [want, null]);
    });
  }
});

test("a reader who can't be picked anew stands among the others, to be taken away", async () => {
  answers[path + "/signing-key/access/target-production"] = {};
  const page = await secretsOfWebsite();
  await open(page, "More for signing-key", "Change it");
  assert.deepEqual(readers("production"), [["Jobs of website", "build", "✓ release"], ["Deliveries of website", "✓ production"], ["Agents", "Pip"], ["Members", "Rosa"], ["API keys", "export"]]);
  assert.equal(field().textContent, "Job release");
  opened().close();
});

test("delivery targets of the same name are told apart by their repositories", async () => {
  const other = { ...reader("target", "production", "api"), principalID: "target-api" };
  answers[path] = { secrets: [secret("npm-token", [production, other])] };
  await open(await secrets(), "More for npm-token", "Change it");
  assert.deepEqual(readers().slice(1, 3), [["Deliveries of website", "✓ production"], ["Deliveries of api", "✓ production"]]);
  opened().close();
});

test("agents of the same name are told apart by their repositories", async () => {
  const own = { ...reader("agent", "Pip", "website"), principalID: "agent-website-Pip" };
  answers["/orgs/acme/agents"] = { agents: [{ id: "agent-Pip", name: "Pip" }, { id: own.principalID, name: "Pip", repositorySlug: "website" }] };
  answers[path] = { secrets: [secret("npm-token", [own])] };
  await open(await secrets(), "More for npm-token", "Change it");
  assert.equal(field().textContent, "Pip of website");
  assert.deepEqual(readers().slice(1, 3), [["Agents", "Pip"], ["Agents of website", "✓ Pip"]]);
  opened().close();
});

test("a reader whom somebody else took away meanwhile is gone, and the rest is still done", async () => {
  const page = await secrets(), gone = path + "/npm-token/access/job-release";
  await open(page, "More for npm-token", "Change it");
  readers("release", "Pip");
  Object.assign(statuses, { [gone]: 404 });
  Object.assign(problemCodes, { [gone]: "grant.not_found" });
  await confirm();
  assert.deepEqual([changes(), opened()], [[["DELETE", "/npm-token/access/job-release", undefined], ["DELETE", "/npm-token/access/agent-Pip", undefined]], null]);
});

test("a refused step says why, and trying again goes on from what is kept", async () => {
  const page = await secrets();
  await open(page, "New secret");
  opened().querySelector("input[name=name]").value = "made";
  opened().querySelector("textarea").value = "s3cret";
  readers("build", "Pip");
  statuses[path + "/made/access"] = 403;
  answers[path + "/made"] = secret("made", undefined);
  await confirm();
  assert.match(opened().querySelector(".notice").textContent, /Refused/);
  assert.equal(opened().querySelector("textarea").value, "");
  delete statuses[path + "/made/access"];
  sent.length = 0;
  await confirm();
  assert.deepEqual([changes(), opened()], [[["POST", "/made/access", { principalID: "job-build" }], ["POST", "/made/access", { principalID: "agent-Pip" }]], null]);
});

test("a dialog whose readers can't be read doesn't open, and the page says why", async () => {
  statuses["/orgs/acme/members"] = 403;
  const page = await secrets();
  await open(page, "New secret");
  assert.equal(opened(), null);
  assert.match(page.main.querySelector(".notice").textContent, /Refused/);
  assert.equal(page.button("New secret").disabled, false);
});

test("deleting a secret says who reads it, then sends it", async (t) => {
  for (const [name, said] of [["npm-token", ["Who reads it now: Job release of website · Pip."]], ["slack-url", []]]) {
    await t.test(name, async () => {
      sent.length = 0;
      answers[path + "/" + name] = {};
      await open(await secrets(), "More for " + name, "Delete it");
      assert.deepEqual(wordsOf(), ["Delete " + name + "?", "Its value is gone for good. Whatever still uses it stops working until it is given another: a job, a mirror or a model provider.", ...said]);
      await confirm();
      assert.deepEqual([changes(), opened()], [[["DELETE", "/" + name, undefined]], null]);
    });
  }
});

test("lists too long to read at a glance have a filter", async (t) => {
  await t.test("the secrets, by name and by who reads them", async () => {
    answers[path] = { secrets: [npm, ...Array.from({ length: 9 }, (_, i) => secret("Key-" + i, []))] };
    const { main, rows } = await secrets(), search = main.querySelector("input[type=search]"), none = main.querySelector(".status-sentence");
    const find = (words) => { search.value = words; search.dispatchEvent({ type: "input" }); return [rows().filter((row) => !row.hidden).length, none.hidden]; };
    assert.deepEqual([find("key-3"), find("RELEASE"), find("other")], [[1, true], [1, true], [0, false]]);
  });
  await t.test("those who may read one, by name and by what they are, with their headings", async () => {
    answers["/orgs/acme/members"] = { members: ["Rosa", "Theo", "Ines", "Maya", "Noa", "Dan"].map((name) => ({ userID: "user-" + name, displayName: name })) };
    await open(await secrets(), "New secret");
    field().click();
    const popover = document.querySelector(".popover"), search = popover.querySelector("input[type=search]"), none = popover.querySelector("p");
    const find = (words) => {
      search.value = words;
      search.dispatchEvent({ type: "input" });
      return [popover.querySelectorAll("[role=group]").filter((group) => !group.hidden).map((group) => [group.getAttribute("aria-label"), group.querySelectorAll("[role=checkbox]").filter((row) => !row.hidden).length]), none.hidden];
    };
    assert.deepEqual([find("ROSA"), find("jobs"), find("other")], [[[["Members", 1]], true], [[["Jobs of website", 2]], true], [[], false]]);
    opened().close();
  });
});
