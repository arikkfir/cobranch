// Tests of an agent's Setup (lib/agentsetup.js) and of the dialogs that change it (lib/agentchanges.js): what its sentences
// say of agents that stand differently, which of their words change for viewers who may do more and less, and what each
// change sends. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, problemCodes, sent, settled, statuses } from "./support/shell.js";

const { h } = await import("../public/assets/lib/dom.js");
const { setMe, setRoles } = await import("../public/assets/lib/state.js");
const { setupPart } = await import("../public/assets/lib/agentsetup.js");

const everything = ["org.view", "agents.assign", "org.manage", "org.principals.manage", "org.grants.manage", "secrets.read", "secrets.manage"];
const org = { slug: "acme", name: "Acme", viewerPermissions: everything }, prefix = "/orgs/acme", path = prefix + "/agents/a1", noa = { id: "u1", kind: "user", displayName: "Noa", username: "noa" };
const builder = { id: "a1", name: "Builder", username: "builder", description: "Works issues.", instructions: "Be brief", model: "large", provider: "anthropic", secrets: {}, version: 4, createdBy: noa, createdAt: "2026-12-01T10:00:00Z",
  grants: [{ roleID: "g", roleName: "Guest" }, { roleID: "d", roleName: "Developer", repositoryID: "r1", repositorySlug: "web" }] };
const declared = { ...builder, repositoryID: "r1", repositorySlug: "web", permissions: ["repo.read", "repo.push"], grants: [], createdBy: undefined, description: "Checks links" };
setMe({ id: "u9", displayName: "Rosa" });
setRoles([{ id: "g", name: "Guest", permissions: ["org.view"] }, { id: "m", name: "Member", permissions: ["org.view", "secrets.read"] }, { id: "o", name: "Owner", permissions: ["org.delete"] }]);

beforeEach(() => {
  sent.length = 0;
  for (const refused of Object.keys(statuses)) { delete statuses[refused]; delete problemCodes[refused]; }
  Object.assign(answers, { [path]: builder, [path + "/model"]: builder, [path + "/image"]: builder, [path + "/secrets"]: builder, [prefix + "/model-providers"]: { modelProviders: [{ name: "anthropic", secretName: "KEY", secretID: "s1" }, { name: "openai", secretID: "s2" }] },
    [prefix + "/model-providers/openai"]: { name: "openai", secretID: "s2" }, [prefix + "/models"]: { models: [{ provider: "anthropic", name: "large" }, { provider: "openai", name: "gpt" }] }, "/permissions": { labels: [{ id: "repo.read", label: "Read code" }, { id: "repo.push", label: "Push branches" }] },
    [prefix + "/repos"]: { repositories: [{ id: "r1", name: "Web", slug: "web" }] }, [prefix + "/repos/web/roles"]: { roles: [{ id: "d", name: "Developer" }, { id: "t", name: "Triager" }] },
    [prefix + "/secrets"]: { secrets: [{ id: "n", name: "npm-token", access: [{ principalID: "a1" }] }] }, [prefix + "/repos/web/secrets"]: { secrets: [{ id: "x", name: "proxy", access: [] }] },
    ...Object.fromEntries(["/secrets/s2/access", "/secrets/x/access", "/agents/a1/roles", "/agents/a1/roles/g", "/agents/a1/roles/m", "/repos/web/access/a1/roles", "/repos/web/access/a1/roles/d"].map((at) => [prefix + at, {}])) });
});

const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
// setup draws the Setup of agent, for a viewer who holds permissions.
async function setup(agent = builder, permissions = everything) {
  const main = h("main");
  document.body.replaceChildren(main);
  main.append(await setupPart({ org, can: (p) => permissions.includes(p), agent: structuredClone(agent), refresh() {} }));
  return { main, said: main.querySelectorAll(".sentence-words").map(wordsOf), words: main.querySelectorAll("button.editable-word").map((el) => el.getAttribute("aria-label")),
    word: (name) => main.querySelectorAll("button.editable-word").find((el) => el.getAttribute("aria-label").startsWith(name + ": ")), button: (words) => main.querySelectorAll("button").find((el) => wordsOf(el) === words) };
}
// opened is the dialog that a press on el opens, with its rows and its fields.
async function opened(el) {
  el.click();
  await settled();
  await settled();
  const dialog = document.body.querySelectorAll("dialog").at(-1);
  return { dialog, title: wordsOf(dialog.querySelector(".dialog-title")), rows: () => dialog.querySelectorAll(".agent-row").map((row) => row.querySelectorAll(":is(input, select)")), refusal: () => dialog.querySelector(".notice-danger:not([hidden])")?.textContent,
    press: (words) => dialog.querySelectorAll("button").find((button) => (button.getAttribute("aria-label") ?? wordsOf(button)) === words).click() };
}
const choose = (select, value) => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); return settled(); };
const submit = async (within) => { within.querySelector("form").dispatchEvent(new Event("submit")); for (let i = 0; i < 6; i++) await settled(); };

test("what the Setup says", async (t) => {
  const limit = " In a task it does no more than whoever gave it the task.", rule = "Assigned an issue, it writes a plan first and waits for a person\u2019s yes.";
  const image = "It works in the installation\u2019s image.", cap = "One task may spend as much as it takes.", none = "It receives no secrets.", called = "It is called Builder, and answers to @builder.", purpose = "What it is for: Works issues.";
  const roles = "It may do what a Developer may in web, and a Guest in the whole organization." + limit;
  const cases = [
    { name: "of an agent as New agent makes it", agent: {}, want: [called, purpose, "It thinks with large from Anthropic, and pays with the key KEY.", image, cap, roles, none, rule] },
    { name: "of one with an image, a cap and a secret", agent: { image: "ghcr.io/acme/go:1", cap: "8.00", secrets: { NPM: "n" } }, want: [called, purpose, "It thinks with large from Anthropic, and pays with the key KEY.", "It works in the image ghcr.io/acme/go:1.", "One task may spend $8.00, and fails once it has.", roles, "It receives the secret NPM, and no other.", rule] },
    { name: "of one with nothing yet", agent: { model: undefined, provider: undefined, description: "", grants: [] }, want: [called, "What it is for: nobody has said yet.", "It thinks with no model yet, so it takes no task.", image, cap, "It may do nothing: it holds no role.", none, rule] },
    { name: "of one whose provider lost its key", agent: { provider: "openai", model: "gpt" }, answered: { modelProviders: [{ name: "openai", broken: true }] }, want: [called, purpose, "It thinks with gpt from OpenAI. The provider\u2019s key is gone, so its tasks fail until Models has another.", image, cap, roles, none, rule] },
    { name: "of a repository's agent", agent: declared, want: [called, "What it is for: Checks links.", "It thinks with large from Anthropic, and pays with the key KEY.", image, cap, "It may read code and push branches in web, where it works." + limit, none] },
    { name: "of one whose name somebody holds, and whose file lets it do nothing", agent: { ...declared, username: undefined, permissions: [] }, want: ["It is called Builder. Somebody else has that username, so it answers to none until its file calls it something else.", "What it is for: Checks links.",
      "It thinks with large from Anthropic, and pays with the key KEY.", image, cap, "It may do nothing in web: its file gives it no permission there.", none] },
    { name: "of one that is retired", agent: { ...declared, username: undefined, model: undefined, provider: undefined, retiredAt: "2026-12-20T10:00:00Z" }, want: ["It was called Builder.", "What it was for: Checks links.", "It worked in the installation\u2019s image.", "One task could spend as much as it took.",
      "It could read code and push branches in web.", "It received no secrets."] },
  ];
  for (const { name, agent, answered, want } of cases) {
    await t.test(name, async () => {
      if (answered) answers[prefix + "/model-providers"] = answered;
      const { said } = await setup({ ...builder, ...agent });
      assert.deepEqual(said, want);
    });
  }
});

test("whose words change, and which", async (t) => {
  const own = ["Name: Builder", "Username: @builder", "What it is for: Works issues."], managed = ["Model: large", "Image: the installation\u2019s image", "Spend cap: as much as it takes"], roles = ["Roles: Developer", "Roles: Guest"], secrets = ["Secrets: no secrets"];
  const cases = [
    { name: "for whoever manages agents and grants", want: [...own, ...managed, ...roles, ...secrets], buttons: ["Delete agent", "Change"] },
    { name: "for whoever manages agents alone", permissions: ["org.principals.manage"], want: [...own, ...managed, ...secrets], buttons: ["Delete agent", "Change"] },
    { name: "for whoever manages grants alone", permissions: ["org.grants.manage"], want: roles, buttons: [] },
    { name: "for its creator", agent: { createdBy: { id: "u9", displayName: "Rosa" } }, permissions: [], want: own, buttons: ["Change"] },
    { name: "for anybody else", permissions: [], want: [], buttons: [], about: "Whoever manages the organization\u2019s agents changes this." },
    { name: "of an agent that Cobranch made", agent: { builtIn: true }, want: [...own, ...managed, ...roles, ...secrets], buttons: ["Change"] },
    { name: "of a repository's agent, for anybody", agent: declared, want: [], buttons: [], about: "/cobranch.yaml on main of web declares it, and alone changes it." },
  ];
  for (const { name, agent, permissions, want, buttons, about = "A dashed word changes on a click." } of cases) {
    await t.test(name, async () => {
      const { main, words } = await setup({ ...builder, ...agent }, permissions);
      assert.deepEqual([words, main.querySelectorAll("button.button").map(wordsOf), wordsOf(main.querySelector(".settings-card-about, .settings-card header p"))], [want, buttons, about]);
    });
  }
});

test("a typed word sends its field alone, at the agent's version", async (t) => {
  const cases = [
    { name: "Name", typed: "Mason", want: ["PATCH", path, { name: "Mason" }] }, { name: "What it is for", typed: "Builds", want: ["PATCH", path, { description: "Builds" }] },
    { name: "Username", typed: "Mason", want: ["PATCH", path, { username: "mason" }] }, { name: "Spend cap", typed: "2.50", want: ["PATCH", path, { cap: "2.50" }] },
    { name: "Spend cap", agent: { cap: "8.00" }, typed: "", want: ["PATCH", path, { cap: null }] }, { name: "Image", typed: "ghcr.io/acme/go:1", want: ["PUT", path + "/image", { image: "ghcr.io/acme/go:1" }] },
  ];
  for (const { name, agent, typed, want } of cases) {
    await t.test(name + (typed ? "" : ", emptied"), async () => {
      const { word } = await setup({ ...builder, ...agent });
      word(name).click();
      const panel = document.body.querySelectorAll("form.word-panel").at(-1);
      panel.querySelector("input").value = typed;
      panel.dispatchEvent(new Event("submit"));
      await settled();
      assert.deepEqual(sent, [want]);
    });
  }
});

test("another model is picked, with its provider's key to read", async () => {
  const { word } = await setup();
  const { dialog, title } = await opened(word("Model")), model = dialog.querySelector("select"), key = dialog.querySelector(".option");
  assert.deepEqual([title, model.value, wordsOf(key)], ["What Builder thinks with", "anthropic\nlarge", "Let it read Anthropic\u2019s keyIts tasks can\u2019t think without it."]);
  await choose(model, "openai\ngpt");
  assert.equal(wordsOf(key), "Let it read OpenAI\u2019s keyIts tasks can\u2019t think without it.");
  await submit(dialog);
  assert.deepEqual(sent, [["PUT", path + "/model", { provider: "openai", model: "gpt" }], ["POST", prefix + "/secrets/s2/access", { principalID: "a1" }]]);
});

test("a model that the catalog lost is said over the card, and stays picked, in error, until another is", async () => {
  const { main, button } = await setup({ ...builder, model: "old" });
  assert.equal(wordsOf(main.querySelector(".notice-title")), "Its model is gone");
  const { dialog } = await opened(button("Pick another"));
  assert.deepEqual([dialog.querySelector("select").value, wordsOf(dialog.querySelector(".form-field-help"))], ["anthropic\nold", "The catalog no longer has it. Pick another."]);
  await choose(dialog.querySelector("select"), "anthropic\nlarge");
  assert.match(wordsOf(dialog.querySelector(".form-field-help")), /^What a million tokens cost/);
  assert.equal((await setup({ ...builder, model: "old" }, ["org.read"])).button("Pick another"), undefined);
});

test("roles are given before others are taken away, and a refusal leaves the rest for the next Save", async () => {
  const { word } = await setup();
  const { dialog, title, rows, press, refusal } = await opened(word("Roles"));
  assert.deepEqual([title, rows().map((row) => row.map((select) => select.value))], ["What Builder may do", [["g", ""], ["d", "r1"]]]);
  assert.deepEqual(rows()[0][0].querySelectorAll("option").map(wordsOf), ["No role", "Guest", "Member"]);
  await choose(rows()[0][0], "m");
  press("Add another role");
  await choose(rows()[2][1], "r1");
  await choose(rows()[2][0], "t");
  statuses[prefix + "/agents/a1/roles/g"] = 409;
  await submit(dialog);
  assert.deepEqual(sent, [["POST", prefix + "/agents/a1/roles", { roleID: "m" }], ["POST", prefix + "/repos/web/access/a1/roles", { roleID: "t" }], ["DELETE", prefix + "/agents/a1/roles/g", undefined]]);
  assert.match(refusal(), /Refused/);
  sent.length = 0;
  delete statuses[prefix + "/agents/a1/roles/g"];
  await submit(dialog);
  assert.deepEqual(sent, [["DELETE", prefix + "/agents/a1/roles/g", undefined]]);
});

test("secrets are sent by their variables, and the agent may read those it couldn't", async () => {
  const { word } = await setup({ ...builder, secrets: { NPM: "n", OLD: "gone" } });
  const { dialog, title, rows, press, refusal } = await opened(word("Secrets"));
  assert.deepEqual([title, rows().map(([variable, secret]) => [variable.value, secret.value])], ["What Builder receives", [["NPM", "n"], ["OLD", "gone"]]]);
  assert.deepEqual(rows()[1][1].querySelectorAll("option").map(wordsOf), ["npm-token", "web / proxy", "A secret you don\u2019t manage"]);
  press("Add another secret");
  rows()[2][0].value = "NPM";
  await choose(rows()[2][1], "x");
  await submit(dialog);
  assert.deepEqual([sent, refusal()], [[], "Two secrets can\u2019t go in NPM. Name another variable for one of them."]);
  rows()[2][0].value = "GO";
  await submit(dialog);
  assert.deepEqual(sent, [["PUT", path + "/secrets", { secrets: { GO: "x", NPM: "n", OLD: "gone" } }], ["POST", prefix + "/secrets/x/access", { principalID: "a1" }]]);
});

test("whoever manages grants may let it read a secret, and hears when they can't read that secret themselves", async () => {
  const { word } = await setup(builder, everything.filter((permission) => permission !== "secrets.read"));
  assert.equal((await opened(word("Model"))).dialog.querySelector(".form-field-options").hidden, false);
  const { dialog, rows, press, refusal } = await opened(word("Secrets"));
  press("Add a secret");
  rows()[0][0].value = "GO";
  await choose(rows()[0][1], "x");
  statuses[prefix + "/secrets/x/access"] = 403;
  await submit(dialog);
  delete statuses[prefix + "/secrets/x/access"];
  assert.match(refusal(), /^Its tasks receive them, but Builder may not read proxy: /);
});

test("nobody lets an agent read a secret that a role of it reads already", async () => {
  const reader = answers[path + "/secrets"] = { ...builder, grants: [{ roleID: "m", roleName: "Member" }] };
  const { word } = await setup(reader);
  const { dialog, rows, press } = await opened(word("Secrets"));
  assert.equal(rows().length, 0);
  press("Add a secret");
  rows()[0][0].value = "GO";
  await choose(rows()[0][1], "x");
  await submit(dialog);
  assert.deepEqual(sent, [["PUT", path + "/secrets", { secrets: { GO: "x" } }]]);
});

test("its instructions change in a dialog, and its end is asked for first", async () => {
  const { button } = await setup();
  const { dialog, title } = await opened(button("Change"));
  dialog.querySelector("textarea").value = "Be kind";
  await submit(dialog);
  assert.deepEqual([title, sent.shift()], ["Builder\u2019s instructions", ["PATCH", path, { instructions: "Be kind" }]]);
  const { dialog: end, title: asks } = await opened(button("Delete agent"));
  assert.deepEqual([asks, sent], ["Delete Builder?", []]);
  await submit(end);
  assert.deepEqual(sent, [["DELETE", path, undefined]]);
});
