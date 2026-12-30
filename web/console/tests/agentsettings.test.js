// Tests of an organization's Settings · Agents (pages/org/settings/agents.js): what each agent's row says and offers, to
// whoever manages agents and to whoever only makes them; the agents that repositories declare; and what deleting one sends.
// What a line says is in agentlistsentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, change, sent, settled, statuses } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/agents");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/org/settings/agents.js");

setConfig({ restURL: "" });
setMe({ id: "u1" });
const acme = { id: "o1", slug: "acme", name: "Acme" };
const agent = (id, name, more) => ({ id, name, username: id, provider: "anthropic", model: "opus", version: 3, secrets: {}, grants: [{ roleName: "Guest" }], ...more });
const builder = agent("a1", "Builder", { createdBy: { id: "u1" }, secrets: { NPM_TOKEN: "s1" } }), critic = agent("a2", "Critic", { builtIn: true, createdBy: { id: "u2" }, provider: undefined, model: undefined });
const linker = agent("a3", "Linker", { repositoryID: "r1", repositorySlug: "web", line: 12, permissions: ["repo.read"], grants: [] }), retired = agent("a4", "Old", { repositoryID: "r1", repositorySlug: "web", retiredAt: "2026-12-01T00:00:00Z" });
const everything = ["agents.create", "org.principals.manage"];
beforeEach(() => {
  sent.length = 0;
  for (const path of Object.keys(statuses)) delete statuses[path];
  Object.assign(answers, { "/orgs/acme/agents": { agents: [builder, critic, linker, retired] }, "/orgs/acme/models": { models: [{ provider: "anthropic", name: "opus" }] },
    "/orgs/acme/model-providers": { modelProviders: [{ name: "anthropic", broken: false }] }, "/orgs/acme/spend": { agents: [{ agent: { id: "a1" }, tasks: 12 }] }, "/permissions": { labels: [{ id: "repo.read", label: "Read code" }] }, "/orgs/acme/agents/a1": {} });
});

// agents draws the page for a viewer who holds these permissions, everything unless it says.
async function agents(permissions = everything) {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await show({ org: acme, main, can: (permission) => permissions.includes(permission) });
  const cards = () => main.querySelectorAll(".card").map((card) => [card.querySelector("h2").textContent, ...card.querySelectorAll(".list-row").map(says)]);
  const button = (name) => main.querySelectorAll("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent).startsWith(name));
  return { main, cards, button };
}
// says are the words of a row, but for its menu's.
const says = (row) => [row.querySelector(".list-row-title").textContent, row.querySelector(".list-row-meta").textContent, ...row.querySelector(".list-row-ends").children.slice(0, -1).map((el) => el.textContent)];
const items = () => document.body.querySelectorAll(".menu-item");
// menuOf opens button's menu and answers its rows, each its words, where it leads and why it can't be taken.
function menuOf(button) {
  closeMenu();
  button.click();
  return items().map((item) => [item.querySelector(".menu-item-words").textContent, item.getAttribute("href"), item.querySelector(".menu-item-why")?.textContent ?? null]);
}
const drawnAgain = async () => { for (let i = 0; i < 6; i++) await settled(); };

test("an agent's row says what it thinks with and its month, or what stops it, and a repository's stand apart", async () => {
  const { cards } = await agents();
  assert.deepEqual(cards(), [
    ["Agents", ["Builder", "opus · no cap · Guest in the organization · 1 secret", "12 tasks this month"], ["Critic", "No model, so it can’t take a task · Guest in the organization", "No model yet"]],
    ["Agents of repositories", ["Linker", "web · opus · may read code", "No tasks this month"]],
  ]);
});

test("a row offers its agent's page, and what the viewer may do about it", async (t) => {
  const page = (id) => ["Open its page", "/acme/agents/" + id, null], setup = (id) => ["Change it", "/acme/agents/" + id + "/setup", null], file = ["Open its lines in cobranch.yaml", "/acme/web/blob/main/cobranch.yaml#L12", null];
  const cases = [
    { name: "to whoever manages agents", want: [[page("a1"), setup("a1"), ["Delete it", null, null]], [page("a2"), setup("a2"), ["Delete it", null, "It is built in. Without a model it takes no tasks."]], [page("a3"), file]] },
    { name: "to whoever only makes agents, of their own and of others", permissions: ["agents.create"], want: [[page("a1"), setup("a1")], [page("a2")], [page("a3"), file]] },
  ];
  for (const { name, permissions, want } of cases) {
    await t.test(name, async () => {
      const { button } = await agents(permissions);
      assert.deepEqual(["Builder", "Critic", "Linker"].map((agentName) => menuOf(button("More for " + agentName))), want);
    });
  }
});

test("without an agent, the page says what one is, and only whoever may make one is offered to", async () => {
  answers["/orgs/acme/agents"] = { agents: [] };
  const { main, cards, button } = await agents(["org.principals.manage"]);
  assert.ok(main.childNodes.every((node) => node.nodeType === 1), "nothing stands in place of the card of repositories' agents");
  assert.deepEqual([cards(), main.querySelector(".status-sentence").textContent, button("New agent")], [[["Agents"]], "No agents yet. An agent takes the tasks it is given, and does no more than whoever gave them may.", undefined]);
  assert.ok((await agents()).button("New agent"));
});

test("what can't be read beside the agents is left unsaid", async () => {
  for (const path of ["/orgs/acme/models", "/orgs/acme/model-providers", "/orgs/acme/spend", "/permissions"]) statuses[path] = 500;
  const { cards } = await agents();
  assert.deepEqual(cards().map(([, first]) => first), [["Builder", "opus · no cap · Guest in the organization · 1 secret"], ["Linker", "web · opus · may repo.read"]]);
});

test("deleting an agent takes it off the page", async () => {
  const { cards, button } = await agents();
  menuOf(button("More for Builder"));
  items().at(-1).click();
  answers["/orgs/acme/agents"] = { agents: [critic] };
  document.querySelector("dialog").querySelector("form").dispatchEvent({ type: "submit" });
  await drawnAgain();
  assert.deepEqual([sent, cards().map(([title, ...rows]) => [title, ...rows.map(([name]) => name)])], [[["DELETE", "/orgs/acme/agents/a1", undefined]], [["Agents", "Critic"]]]);
});

test("a page that shows follows its agents, models and providers", async (t) => {
  for (const list of ["agents", "models", "model-providers"]) {
    await t.test(list, async () => {
      await agents();
      await settled();
      await settled();
      assert.ok(change("/orgs/acme/" + list), "a read waits for the list to change");
    });
  }
});

test("a long list has a filter, which finds an agent by its secrets too", async () => {
  answers["/orgs/acme/agents"] = { agents: [builder, ...Array.from({ length: 9 }, (_, i) => agent("b" + i, "Helper " + i))] };
  const { main } = await agents();
  const field = main.querySelector("input"), shown = () => main.querySelectorAll(".list-row").filter((row) => !row.hidden).map((row) => row.querySelector(".list-row-title").textContent);
  field.value = "npm_token";
  field.dispatchEvent(new Event("input"));
  assert.deepEqual(shown(), ["Builder"]);
});
