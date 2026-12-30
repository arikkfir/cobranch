// Tests of a repository's Agents tab (pages/repo/agents.js), as it draws what the API answers: a card for each agent that
// main's /cobranch.yaml declares, those it no longer does, how to declare one, and what the tab follows. Where an agent stands
// is in agentstanding.test.js, and what the tab says in agentsentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { answers, settled } from "./support/shell.js";

const { h } = await import("../public/assets/lib/dom.js");
const { default: showAgents } = await import("../public/assets/pages/repo/agents.js");

mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 29, 12) });
const org = { slug: "acme", name: "Acme" }, repo = { id: "r1", slug: "web", name: "Web" }, prefix = "/orgs/acme";
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const agentNamed = (id, name, line, more) => ({ id, name, username: name, description: name + " of Web", instructions: "", secrets: {}, grants: [], repositoryID: "r1", repositorySlug: "web", permissions: ["repo.read", "messages.post"], line, ...more });
const checker = agentNamed("a1", "site-checker", 14, { model: "small", image: "ghcr.io/acme/site-tools:1.4", secrets: { SITE_TOKEN: "s1" } }), notes = agentNamed("a2", "notes", 27, { permissions: [] });
const old = agentNamed("a3", "changelog", undefined, { retiredAt: ago(21 * 24 * 60) });
const others = [{ ...agentNamed("a4", "Builder"), repositoryID: undefined, repositorySlug: undefined }, agentNamed("a5", "links", 3, { repositoryID: "r2", repositorySlug: "docs" })];
const task = ({ id, name }, number, state, title, more) => ({ id: "t" + number, number, agent: { id, kind: "agent", displayName: name }, kind: "job", title, state, reason: "", summary: "", spentUSD: "0", createdAt: ago(9), startedAt: ago(9), repositorySlug: "web", ...more });
const running = task(checker, 31, "running", "Run 31 of ai/site at 4be1c2a", { inputTokens: 9 }), ended = task(notes, 30, "succeeded", "Notes of #421", { endedAt: ago(4) }), elsewhere = task(others[0], 32, "running", "Sort the week", { inputTokens: 9 });
// A member who develops this repository, as most do: they hold the issues' permissions on it alone.
const everything = ["org.read", "agents.assign"], developer = ["repo.read", "issues.read", "issues.write"];

// drawn is the tab of a repository whose organization has agents and issues, for a viewer who holds permissions at the
// organization and held on the repository, and what it follows, by path.
async function drawn(agents, permissions = everything, { issues = [], held = developer } = {}) {
  org.viewerIssuePermissions = held.filter((p) => p.startsWith("issues."));
  Object.assign(answers, { [prefix + "/agents"]: { agents: [...others, ...agents] }, [prefix + "/tasks"]: { tasks: [elsewhere, running, ended] }, [prefix + "/issues"]: { issues: issues.map((issue) => ({ ...issue, viewerPermissions: org.viewerIssuePermissions })) },
    [prefix + "/spend"]: { agents: [{ agent: { id: "a1" }, tasks: 18, spentUSD: "3.10" }] } });
  const main = h("main"), follows = {};
  document.body.append(main);
  main.replaceChildren(...await showAgents({ org, repo, orgCan: (p) => permissions.includes(p), again: true, follow: (path, tag, same) => { follows[path] = same; } }));
  await settled();
  return { main, follows };
}
const wordsOf = (el) => el?.textContent.replace(/\s+/g, " ").trim() ?? null;
const textsOf = (el, selector) => el.querySelectorAll(selector).map(wordsOf);
const factsOf = (card) => Object.fromEntries(card.querySelectorAll(".agent-card-facts > div").map((fact) => [wordsOf(fact.querySelector("dt")), wordsOf(fact.querySelector("dd"))]));

test("each agent of the repository says what it is on and what its file gives it, in the file's order", async () => {
  const { main } = await drawn([notes, old, checker]);
  assert.equal(wordsOf(main.querySelector("h2")), "Two agents work for this repository alone. One is working now. They change only when main\u2019s /cobranch.yaml does.");
  const cards = main.querySelectorAll(".agent-card");
  assert.deepEqual(cards.map((card) => ["name", "stands", "title", "more"].map((part) => wordsOf(card.querySelector(".agent-card-" + part)))),
    [["site-checker", "Working", "Run 31 of ai/site at 4be1c2a", "For 9 min"], ["notes", "Free", "Nothing right now", "Last: Notes of #421"]]);
  assert.deepEqual(cards.map(factsOf), [
    { "This month": "$3.10 over 18 tasks", "Runs on": "small", Image: "site-tools:1.4", Receives: "SITE_TOKEN", May: "repo.read, messages.post", "Declared at": "line 14 of /cobranch.yaml" },
    { "This month": "Nothing yet", "Runs on": "No model yet", Image: "The installation\u2019s", Receives: "No secrets", May: "Nothing", "Declared at": "line 27 of /cobranch.yaml" }]);
  assert.deepEqual(main.querySelectorAll(".agent-card-facts a, .repo-agents-head a").map((a) => a.getAttribute("href")), ["/acme/web/blob/main/cobranch.yaml", "/acme/web/blob/main/cobranch.yaml#L14", "/acme/web/blob/main/cobranch.yaml#L27"]);
  assert.equal(wordsOf(main.querySelector(".repo-agents-limit")), "Each may do no more than the jobs of this repository may.");
  assert.deepEqual([textsOf(main, ".agents-declared-head"), textsOf(main, ".agent-card-small-name"), textsOf(main, ".agent-card-small-about"), main.querySelector(".agent-card-small").getAttribute("href")],
    [["One is retired The file no longer declares it, so only its history is left."], ["changelog"], ["Retired 3 weeks ago"], "/acme/agents/a3"]);
});

test("only a viewer who may give an agent work can give it some", async (t) => {
  const cases = [["who may, but for one without a model", everything, [["Give it work", false], ["Open", false], ["Give it work", true], ["Open", false]]], ["who may not", ["org.read"], [["Open", false], ["Open", false]]]];
  for (const [name, permissions, want] of cases) {
    await t.test(name, async () => {
      const { main } = await drawn([checker, notes], permissions);
      assert.deepEqual(main.querySelectorAll(".agent-card-actions .button").map((button) => [wordsOf(button), button.disabled === true]), want);
    });
  }
});

test("what an agent waits for is read as the viewer's permissions on the repository say", async (t) => {
  const asks = { id: "i9", number: 421, identifier: "KF-421", kind: "issue", title: "Write the notes", status: "in_progress", assignee: { id: "a2", kind: "agent", displayName: "notes" }, repository: { id: "r1", slug: "web" },
    updatedAt: ago(4), drive: { paused: false, state: "needs_you", needs: "answer" } };
  const cases = [{ name: "who writes on its issues", held: developer, now: "It isn\u2019t working right now, and one asks a question. ", stands: "Needs you", title: "KF-421 Write the notes", answers: ["Answer it on KF-421"] },
    { name: "who only reads them", held: ["repo.read", "issues.read"], now: "It isn\u2019t working right now. ", stands: "Waits", title: "KF-421 Write the notes", answers: [] },
    { name: "who doesn't read them", held: ["repo.read"], now: "It isn\u2019t working right now. ", stands: "Free", title: "Nothing right now", answers: [] }];
  for (const { name, held, now, stands, title, answers: replies } of cases) {
    await t.test(name, async () => {
      const { main } = await drawn([notes], everything, { issues: [asks], held }), card = main.querySelector(".agent-card");
      assert.equal(wordsOf(main.querySelector("h2")), "One agent works for this repository alone. " + now + "It changes only when main\u2019s /cobranch.yaml does.");
      assert.deepEqual(["stands", "title"].map((part) => wordsOf(card.querySelector(".agent-card-" + part))), [stands, title]);
      assert.deepEqual(textsOf(card, "a").filter((words) => words.startsWith("Answer")), replies);
    });
  }
});

test("a repository without an agent of its own says how to declare one", async (t) => {
  const how = "Declare one under agents in /cobranch.yaml on main, and it shows here once main has it. It works for this repository alone.";
  for (const { name, agents, title, retiredCount } of [{ name: "before its first", agents: [], title: "No agents of its own yet", retiredCount: 0 }, { name: "once its only one is retired", agents: [old], title: "No agents of its own now", retiredCount: 1 }]) {
    await t.test(name, async () => {
      const { main } = await drawn(agents), state = main.querySelector(".empty-state");
      assert.deepEqual(["title", "description", "action"].map((part) => wordsOf(state.querySelector(".empty-state-" + part))), [title, how, "Open /cobranch.yaml"]);
      assert.deepEqual([main.querySelectorAll(".agent-card").length, main.querySelectorAll(".agent-card-small").length], [0, retiredCount]);
    });
  }
});

test("the tab follows the agents, and the tasks for as long as one of its own agents' changes", async () => {
  const { follows } = await drawn([checker, notes]), same = follows[prefix + "/tasks?limit=100"];
  assert.deepEqual(Object.keys(follows), [prefix + "/agents", prefix + "/tasks?limit=100"]);
  const cases = [["another agent's ends", [{ ...elsewhere, state: "succeeded" }, running, ended], true], ["one of its own is still at work", [elsewhere, { ...running, inputTokens: 90, spentUSD: "0.4" }, ended], true],
    ["one of its own ends", [elsewhere, { ...running, state: "succeeded" }, ended], false],
    ["one of its own is given", [task(notes, 33, "queued", "More"), elsewhere, running, ended], false]];
  assert.deepEqual(cases.map(([name, tasks]) => [name, same({ tasks })]), cases.map(([name, , want]) => [name, want]));
  assert.deepEqual(Object.keys((await drawn([])).follows), [prefix + "/agents"]);
});
