// Tests of an organization's Settings · Models (pages/org/settings/models.js): its rows, what each offers, and what connecting
// a provider, putting it on another key, removing it, picking the default and turning written overviews on or off send. What a line says is in
// modelsentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, change, sent, settled, statuses } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/models");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/org/settings/models.js");

setConfig({ restURL: "" });
const acme = { id: "o1", slug: "acme", name: "Acme", writesOverviews: true, version: 3 }, providersPath = "/orgs/acme/model-providers", modelsPath = "/orgs/acme/models", secretsPath = "/orgs/acme/secrets";
const agent = (name) => ({ id: name.toLowerCase(), kind: "agent", displayName: name, username: name.toLowerCase() });
const model = (provider, name, agents, more) => ({ provider, name, agents: agents.map(agent), listed: true, default: false, inputPrice: "5.00", cacheReadPrice: "0.50", outputPrice: "25.00", version: 2, ...more });
const anthropic = { name: "anthropic", secretID: "s1", secretName: "ANTHROPIC_KEY", broken: false, version: 4 }, openai = { name: "openai", secretID: "s2", secretName: "OPENAI_KEY", broken: false, version: 1 };
const haiku = model("anthropic", "claude-haiku", ["Scribe"]), opus = model("anthropic", "claude-opus", ["Builder"], { default: true });
const instant = model("anthropic", "claude-instant", ["Scribe"], { listed: false }), mini = model("openai", "gpt-mini", [], { deprecationDate: "2020-02-01" });
const costs = " · $5.00 in, $0.50 cached, $25.00 out";
beforeEach(() => {
  closeMenu();
  document.querySelector("dialog")?.remove();
  sent.length = 0;
  for (const p of Object.keys(statuses)) delete statuses[p];
  Object.assign(answers, { [providersPath]: { modelProviders: [openai, anthropic], availableProviders: ["xai", "anthropic", "openai", "deepseek"] }, [modelsPath]: { models: [haiku, instant, opus, mini] },
    [secretsPath]: { secrets: [{ id: "s1", name: "ANTHROPIC_KEY" }, { id: "s2", name: "OPENAI_KEY" }] }, [providersPath + "/anthropic"]: {}, [providersPath + "/openai"]: {}, [providersPath + "/xai"]: {}, [modelsPath + "/anthropic/claude-haiku"]: {} });
});

// models draws the page for a viewer who manages the organization and its secrets, unless they hold other permissions.
async function models(permissions = ["org.manage", "secrets.manage"], org = acme) {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await show({ org, main, can: (permission) => permissions.includes(permission) });
  const button = (name) => main.querySelectorAll("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent).startsWith(name));
  return { main, rows: () => main.querySelectorAll(".list-row").map((row) => [".list-row-title", ".list-row-meta", ".list-row-ends"].map((part) => row.querySelector(part).textContent)), button };
}
const drawnAgain = async () => { for (let i = 0; i < 6; i++) await settled(); };
const items = (button) => { closeMenu(); button.click(); return document.body.querySelectorAll(".menu-item"); };
const pick = (button, words) => items(button).find((item) => item.querySelector(".menu-item-words").textContent === words).click();
const dialog = () => document.querySelector("dialog"), title = () => dialog().querySelector(".dialog-title").textContent, words = () => dialog().querySelector(".dialog-body p").textContent;
const field = (name) => dialog().querySelector("[name=" + name + "]");
const choices = (name) => field(name).querySelectorAll("option").map((el) => el.textContent);
const confirm = () => { dialog().querySelector("form").dispatchEvent({ type: "submit" }); return drawnAgain(); };

test("the providers come first, then the models, the default ahead of the others", async (t) => {
  await t.test("of several providers, which each model names", async () => {
    const { rows } = await models();
    assert.deepEqual(rows(), [["Anthropic", "On the key ANTHROPIC_KEY · 3 models", "Connected"], ["OpenAI", "On the key OPENAI_KEY · 1 model", "Connected"], ["claude-opus", "Anthropic · Builder" + costs, "Default"],
      ["claude-haiku", "Anthropic · Scribe" + costs, ""], ["claude-instant", "Anthropic · Scribe, and no other agent can pick it" + costs, "Not listed any more"], ["gpt-mini", "OpenAI · No agent" + costs, "Retired Feb 1, 2020"]]);
  });
  await t.test("of one whose key is gone, which goes without saying", async () => {
    Object.assign(answers, { [providersPath]: { modelProviders: [{ ...anthropic, secretID: undefined, secretName: undefined, broken: true }], availableProviders: ["anthropic"] }, [modelsPath]: { models: [haiku] } });
    const { rows, button } = await models();
    assert.deepEqual([rows(), button("Add a provider")], [[["Anthropic", "Its secret was deleted, so the tasks of 1 agent fail · 1 model", "Its key is gone"], ["claude-haiku", "Scribe" + costs, ""]], undefined]);
  });
});

test("without a provider, the page says what one is for, or that there is none to add", async () => {
  const said = async (availableProviders) => {
    Object.assign(answers, { [providersPath]: { modelProviders: [], availableProviders }, [modelsPath]: { models: [] } });
    const { main, button } = await models();
    return [main.querySelector(".status-sentence").textContent, !!button("Add a provider"), !!main.querySelector(".settings-card").querySelector(".settings-card-foot")];
  };
  assert.deepEqual([await said(["xai"]), await said([])], [["No provider yet. Agents think with a provider’s models, on a key of yours. Add one to pick a model for each agent.", true, true],
    ["No provider to add. This installation knows none, so its agents can’t work. Whoever runs it adds them.", false, false]]);
});

test("ten rows have a filter, by a model's name, a provider and an agent", async () => {
  answers[modelsPath] = { models: [haiku, opus, mini, ...Array.from({ length: 6 }, (_, i) => model("openai", "gpt-" + i, []))] };
  const { main } = await models(), search = main.querySelector("input[type=search]");
  const shown = (typed) => {
    search.value = typed;
    search.dispatchEvent({ type: "input" });
    return main.querySelectorAll(".list-row").filter((row) => !row.hidden).map((row) => row.querySelector(".list-row-title").textContent);
  };
  assert.deepEqual([shown("mini"), shown("ANTHROPIC"), shown("builder"), shown("llama")], [["gpt-mini"], ["Anthropic", "claude-opus", "claude-haiku"], ["claude-opus"], []]);
});

test("a provider is connected on one of the organization's secrets", async (t) => {
  await t.test("one that the installation knows and the organization hasn't", async () => {
    const { button } = await models();
    button("Add a provider").click();
    assert.deepEqual([title(), choices("provider"), choices("secret")], ["Connect a provider", ["DeepSeek", "xAI"], ["ANTHROPIC_KEY", "OPENAI_KEY"]]);
    field("provider").value = "xai";
    field("secret").value = "s2";
    await confirm();
    assert.deepEqual(sent, [["PUT", providersPath + "/xai", { secretID: "s2" }]]);
  });
  // Without a key to pick there is nothing to send, so the dialog says where one comes from.
  const cases = [
    { name: "before there is a secret", permissions: undefined, want: "Its key goes in one of the organization’s secrets first. Add a secret", href: "/acme/settings/secrets" },
    { name: "by a reader who doesn't manage secrets", permissions: ["org.manage"], want: "Its key is one of the organization’s secrets, and you don’t manage those. Somebody who does can pick it.", href: undefined },
  ];
  for (const { name, permissions, want, href } of cases) {
    await t.test(name, async () => {
      answers[secretsPath] = { secrets: [] };
      const { button } = await models(permissions);
      for (const [open, called] of [[() => button("Add a provider").click(), "Connect a provider"], [() => pick(button("More for Anthropic"), "Use another key"), "Use another key for Anthropic"]]) {
        document.querySelector("dialog")?.remove();
        open();
        assert.deepEqual([title(), words(), dialog().querySelector("a")?.getAttribute("href"), dialog().querySelectorAll(".dialog-actions button").map((el) => el.textContent)], [called, want, href, ["Close"]]);
      }
    });
  }
});

test("a provider is put on another key, from the one it is on", async () => {
  const { button } = await models();
  pick(button("More for OpenAI"), "Use another key");
  assert.deepEqual([title(), field("secret").value], ["Use another key for OpenAI", "s2"]);
  field("secret").value = "s1";
  await confirm();
  assert.deepEqual(sent, [["PUT", providersPath + "/openai", { secretID: "s1" }]]);
});

test("a provider goes only once no agent thinks with its models", async () => {
  const { button } = await models(), why = (name) => items(button("More for " + name))[1].querySelector(".menu-item-why")?.textContent;
  assert.deepEqual([why("Anthropic"), why("OpenAI")], ["Two agents think with its models. Give them another first.", undefined]);
  pick(button("More for OpenAI"), "Remove it");
  assert.deepEqual([title(), words()], ["Remove OpenAI?", "Its 1 model goes with it, and no agent can pick it. The key stays among the organization’s secrets."]);
  await confirm();
  assert.deepEqual(sent, [["DELETE", providersPath + "/openai", undefined]]);
});

test("a listed model is made the default, and why another can't be is said", async (t) => {
  const { main, button } = await models(), why = (name) => items(button("More for " + name))[0].querySelector(".menu-item-why")?.textContent;
  assert.deepEqual(["claude-opus", "claude-instant", "claude-haiku"].map(why), ["Every new agent starts on it already.", "No other agent can pick it, so none can start on it.", undefined]);
  await t.test("the page says why when the API refuses", async () => {
    statuses[modelsPath + "/anthropic/claude-haiku"] = 409;
    pick(button("More for claude-haiku"), "Make it the default");
    await drawnAgain();
    assert.equal(main.querySelector(".notice").hidden, false);
    delete statuses[modelsPath + "/anthropic/claude-haiku"];
  });
  await t.test("and is the first once it is", async () => {
    sent.length = 0;
    answers[modelsPath] = { models: [haiku, { ...opus, default: false }, instant, mini].map((m) => (m === haiku ? { ...haiku, default: true } : m)) };
    pick(button("More for claude-haiku"), "Make it the default");
    await drawnAgain();
    assert.deepEqual([sent, main.querySelectorAll(".list-row-title")[2].textContent], [[["PUT", modelsPath + "/anthropic/claude-haiku", { default: true }]], "claude-haiku"]);
  });
});

test("a page that shows follows its providers and its models", async () => {
  await models();
  await drawnAgain();
  assert.deepEqual([change(providersPath), change(modelsPath)], [true, true]);
});

test("written overviews say where the code goes, and are turned off once one is asked", async (t) => {
  const card = (main) => main.querySelectorAll(".settings-card").at(-1), said = (main) => card(main).querySelectorAll(".sentence-words, .status-sentence-words, .settings-card-foot").map((el) => el.textContent);
  const foot = "A file that seems to hold a secret is never sent. What the writing costs shows in the month in numbers, as Acme’s own.", none = { models: [haiku] };
  const cases = [
    { name: "on", isOn: true, want: ["Cobranch writes an overview for each repository without a README.", "It sends parts of their code to Anthropic, whose claude-opus is your default model.", foot] },
    { name: "off", isOn: false, want: ["Cobranch doesn’t write overviews. A repository without a README opens on its files.", "Turned on, it sends parts of their code to Anthropic, whose claude-opus is your default model.", "Nothing is sent while it is off."] },
    { name: "on, without a default model", isOn: true, list: none, want: ["Cobranch writes an overview for each repository without a README.", "No default model yet. Nothing is written or sent until one of your models is the default.", foot] },
    { name: "off, without a default model", isOn: false, list: none, want: ["Cobranch doesn’t write overviews. A repository without a README opens on its files.", "Nothing is sent while it is off."] },
  ];
  for (const { name, isOn, list, want } of cases) {
    await t.test(name, async () => {
      if (list) answers[modelsPath] = list;
      assert.deepEqual(said((await models(undefined, { ...acme, writesOverviews: isOn })).main), want);
    });
  }
  await t.test("turned off, it asks first, and Cancel changes nothing", async () => {
    const org = { ...acme }, { button } = await models(undefined, org);
    pick(button("Written overviews"), "doesn’t write");
    assert.deepEqual([title(), words(), sent], ["Stop writing overviews?", "Cobranch sends no more code to Anthropic, and deletes the overviews it wrote. Those repositories open on their files.", []]);
    dialog().remove();
    assert.equal(button("Written overviews").getAttribute("aria-label"), "Written overviews: writes");
    answers["/orgs/acme"] = { ...org, writesOverviews: false, version: 4 };
    pick(button("Written overviews"), "doesn’t write");
    await confirm();
    assert.deepEqual([sent, org.writesOverviews], [[["PATCH", "/orgs/acme", { writesOverviews: false }]], false]);
  });
  await t.test("turned on, it saves at once", async () => {
    const org = { ...acme, writesOverviews: false }, { button } = await models(undefined, org);
    answers["/orgs/acme"] = { ...org, writesOverviews: true, version: 4 };
    pick(button("Written overviews"), "writes");
    await drawnAgain();
    assert.deepEqual([dialog(), sent, org.writesOverviews], [null, [["PATCH", "/orgs/acme", { writesOverviews: true }]], true]);
  });
});
