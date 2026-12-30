// Tests of the pages of an organization's agents, as they draw what the API answers: the agents (pages/org/agents/index.js)
// and the last 24 hours (pages/org/agents/activity.js). Where each agent stands is in agentstanding.test.js, and what the
// pages say in agentsentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, asked, settled } from "./support/shell.js";

const { h } = await import("../public/assets/lib/dom.js");
const { default: showAgents } = await import("../public/assets/pages/org/agents/index.js");
const { default: showLastDay } = await import("../public/assets/pages/org/agents/activity.js");

// It is noon, so that all of what the agents did is of today.
mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 29, 12) });
const org = { slug: "acme", name: "Acme" }, prefix = "/orgs/acme";
const uuid = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString();
const agentNamed = (n, name, more) => ({ id: uuid(n), name, username: name.toLowerCase(), description: name + " of Acme", instructions: "", model: "small", cap: "8.00", grants: [], ...more });
const builder = agentNamed(1, "Builder"), reader = agentNamed(2, "Reader", { model: undefined, cap: undefined }), links = agentNamed(3, "Links", { repositoryID: uuid(9), repositorySlug: "docs" });
const retired = agentNamed(4, "Old", { repositoryID: uuid(9), repositorySlug: "docs", retiredAt: ago(9000) });
const nameOf = ({ id, name }) => ({ id, kind: "agent", displayName: name }), noa = { id: uuid(99), kind: "user", displayName: "Noa" };
const issue = { number: 61, identifier: "KF-61", title: "Rotate `keys`" };
const task = (agent, number, state, title, started, ended, more) => ({ id: uuid(100 + number), number, agent: nameOf(agent), kind: "assigned", title, state, reason: "", summary: "", spentUSD: "0", createdAt: ago(started + 1), startedAt: ago(started), ...(ended === null ? {} : { endedAt: ago(ended) }), ...more });
const tasks = [task(builder, 3, "running", "Sort the week", 5, null, { inputTokens: 9 }), task(reader, 2, "failed", "Compare <queues>", 50, 40, { capReached: true, reason: "It reached its cap.", spentUSD: "5", assignedBy: noa }),
  task(builder, 1, "succeeded", "Plan KF-61 Rotate `keys`", 90, 60, { issue, spentUSD: "0.42", summary: "Two parts." })];
const held = { ...issue, id: uuid(61), kind: "issue", assignee: nameOf(builder), drive: { paused: false, state: "needs_you", needs: "approval" } };
const spend = { agents: [{ agent: nameOf(builder), tasks: 2, spentUSD: "0.42", cap: "8.00" }, { agent: nameOf(reader), tasks: 1, spentUSD: "5" }], models: [{ model: "small", tasks: 3, inputTokens: 5000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 90, spentUSD: "5.42" }] };
const everything = ["org.read", "issues.read", "issues.write", "agents.assign", "agents.create", "org.manage"];

beforeEach(() => {
  asked.length = 0;
  Object.assign(answers, { [prefix + "/agents"]: { agents: [builder, reader, retired, links] }, [prefix + "/tasks"]: { tasks }, [prefix + "/issues"]: { issues: [held] }, [prefix + "/spend"]: spend, [prefix + "/repos"]: { repositories: [] },
    [prefix + "/overview"]: { totals: { tasks: 3, spentUSD: "5.42", jobs: 0, jobMinutes: 0 }, days: [{ date: "2026-12-01", tasks: 1, spentUSD: "5" }, { date: "2026-12-02", tasks: 2, spentUSD: "0.42" }] } });
});

// drawn is the page as show draws it for a viewer who holds permissions at the organization, and held on the repository of its
// issues, which say so.
async function drawn(show, permissions = everything, held = permissions) {
  const main = h("main"), viewerPermissions = held.filter((p) => p.startsWith("issues."));
  org.viewerIssuePermissions = viewerPermissions;
  answers[prefix + "/issues"] = { issues: answers[prefix + "/issues"].issues.map((of) => ({ viewerPermissions, ...of })) };
  document.body.append(main);
  await show({ org, main, can: (p) => permissions.includes(p) });
  await settled();
  return main;
}
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
const textsOf = (el, selector) => el.querySelectorAll(selector).map(wordsOf);
const shown = (el, selector) => el.querySelectorAll(selector).filter((found) => !found.hidden).map(wordsOf);
const press = (el, words) => el.querySelectorAll("button").find((button) => wordsOf(button) === words).click();
const type = (el, words) => { const field = el.querySelector("input"); field.value = words; field.dispatchEvent(new Event("input", { bubbles: true })); };

test("the agents: each on its card, the repositories' in a line, what they did and what it came to", async () => {
  const main = await drawn(showAgents);
  assert.equal(wordsOf(main.querySelector("h1")), "Two agents. One is working, and one plan waits for a yes.");
  assert.deepEqual(textsOf(main, ".agent-card-name"), ["Builder", "Reader"]);
  assert.deepEqual(textsOf(main, ".agent-card-stands"), ["Working", "Free"]);
  assert.deepEqual(textsOf(main, ".agent-card-title"), ["Sort the week", "Nothing right now"]);
  assert.deepEqual(textsOf(main, ".agent-card-more"), ["For 5 min", "Last: Compare <queues>"]);
  assert.deepEqual(main.querySelectorAll(".agent-card-ask").map((ask) => [wordsOf(ask), ask.getAttribute("href")]), [["Read its plan for KF-61", "/acme/issues/KF-61"]]);
  assert.deepEqual(main.querySelectorAll(".agent-card-actions button").map((button) => [wordsOf(button), button.disabled]), [["Give it work", false], ["Give it work", true]]);
  assert.deepEqual(main.querySelectorAll(".agents-declared").map((section) => [wordsOf(section.querySelector(".agents-declared-head")), ...textsOf(section, ".agent-card-small-name")]),
    [["One more belongs to one repository Its /cobranch.yaml on main declares it, so it changes through a branch.", "Links docs"], ["One agent is retired It takes no new task.", "Old docs"]]);
  assert.deepEqual(textsOf(main, ".event-words"), ["Builder started Sort the week", "Reader failed on Compare <queues>, at its cap", "Builder wrote its plan for KF-61 Rotate keys"]);
  assert.deepEqual(main.querySelectorAll(".event-subject").map((subject) => subject.getAttribute("href")), ["/acme/agents/" + uuid(1) + "/tasks/3", "/acme/agents/" + uuid(2) + "/tasks/2", "/acme/issues/KF-61"]);
  assert.deepEqual([textsOf(main, ".event-aside"), textsOf(main, ".event-amount")], [["waits for you"], ["$5.00", "$0.42"]]);
  assert.deepEqual(textsOf(main, ".figure"), ["$5.42 this month, over 3 tasks"]);
});

test("whose of it shows, and what the spend is shown by, are the viewer's to pick", async () => {
  const main = await drawn(showAgents);
  press(main, "Need you");
  assert.deepEqual(textsOf(main, ".event-words"), ["Builder wrote its plan for KF-61 Rotate keys"]);
  press(main, "Reader");
  assert.deepEqual(textsOf(main, ".event-name"), ["Reader"]);
  press(main, "By agent");
  assert.deepEqual(textsOf(main, ".agents-shares p"), ["1 task, with no cap", "2 tasks, each up to $8.00"]);
  press(main, "By model");
  assert.deepEqual(textsOf(main, ".agents-shares p"), ["5 K tokens read \u00b7 90 written"]);
});

test("a spend that was picked by agent shows by day once the agents' own can't be read", async () => {
  delete answers[prefix + "/spend"];
  const main = h("main");
  document.body.append(main);
  await showAgents({ org, main, can: (p) => everything.includes(p) }, { did: "", spent: "agent" });
  assert.deepEqual([textsOf(main, ".figure"), main.querySelectorAll(".agents-shares, .agents .card .segmented-control").length, main.querySelectorAll(".bars").length], [["$5.42 this month, over 3 tasks"], 0, 1]);
});

test("the spend is the month's as it is now, on each draw", async () => {
  await drawn(showAgents);
  answers[prefix + "/overview"] = { ...answers[prefix + "/overview"], totals: { tasks: 4, spentUSD: "6.00", jobs: 0, jobMinutes: 0 } };
  assert.deepEqual(textsOf(await drawn(showAgents), ".figure"), ["$6.00 this month, over 4 tasks"]);
});

test("an issue that waits since a task that the page didn't read shows among what needs the viewer", async () => {
  answers[prefix + "/tasks"] = { tasks: tasks.slice(0, 1) };
  const main = await drawn(showAgents);
  press(main, "Need you");
  assert.deepEqual([textsOf(main, ".event-words"), textsOf(main, ".event-time")], [["Builder wrote its plan for KF-61 Rotate keys"], []]);
});

for (const { name, permissions, held: heldThere, h1, asks, picks, actions, issuesAsked } of [
  { name: "one who reads the issues, but directs no agent", permissions: ["org.read", "issues.read"], h1: "Two agents. One is working.", asks: 0, picks: ["All", "Builder", "Reader"], actions: ["Open", "Open"], issuesAsked: true },
  { name: "one who gives agents work, but reads no issue", permissions: ["org.read", "agents.assign"], h1: "Two agents. One is working.", asks: 0, picks: ["All", "Builder", "Reader"], actions: ["Give it workOpen", "Give it workOpen"], issuesAsked: false },
  { name: "one who writes on the issues of one repository alone", permissions: ["org.read", "agents.assign"], held: ["issues.read", "issues.write"], h1: "Two agents. One is working, and one plan waits for a yes.", asks: 2, picks: ["All", "Need you", "Builder", "Reader"],
    actions: ["Give it workOpen", "Give it workOpen"], issuesAsked: true },
  { name: "one who reads the issues of one repository alone", permissions: ["org.read", "agents.assign"], held: ["issues.read"], h1: "Two agents. One is working.", asks: 0, picks: ["All", "Builder", "Reader"], actions: ["Give it workOpen", "Give it workOpen"], issuesAsked: true },
]) {
  test("the agents for " + name, async () => {
    const main = await drawn(showAgents, permissions, heldThere);
    assert.equal(wordsOf(main.querySelector("h1")), h1);
    assert.equal(main.querySelectorAll(".agent-card-ask, .event-aside").length, asks);
    assert.deepEqual(textsOf(main.querySelector(".agents-did"), "button"), picks);
    assert.deepEqual(textsOf(main, ".agent-card-actions"), actions);
    assert.equal(textsOf(main, "button").includes("New agent"), false);
    assert.equal(asked.includes(prefix + "/issues"), issuesAsked);
  });
}

test("an agent's state, for one who may not answer it, is that it waits", async () => {
  answers[prefix + "/tasks"] = { tasks: [] };
  assert.deepEqual(textsOf(await drawn(showAgents, ["org.read", "issues.read"]), ".agent-card-stands"), ["Waits", "Free"]);
});

test("what waits where the viewer may not write doesn't wait for them, on either page", async () => {
  const theirs = { ...held, id: uuid(62), number: 62, identifier: "KF-62", title: "Say why", drive: { paused: false, state: "needs_you", needs: "answer" }, viewerPermissions: ["issues.read"] };
  for (const [show, h1] of [[showAgents, "Two agents. One is working, and one plan waits for a yes."], [showLastDay, "Two tasks ended in 24 hours, for $5.42. One plan waits for a yes."]]) {
    answers[prefix + "/issues"] = { issues: [theirs, held] };
    const main = await drawn(show, ["org.read", "agents.assign"], ["issues.read", "issues.write"]);
    assert.equal(wordsOf(main.querySelector("h1")), h1);
    press(main, "Need you");
    assert.deepEqual(shown(main, ".event").map((words) => /KF-\d+/.exec(words)[0]), ["KF-61"]);
  }
  answers[prefix + "/issues"] = { issues: [theirs, held] };
  assert.deepEqual(textsOf(await drawn(showAgents), ".agent-card-ask"), ["Read its plan for KF-61"]);
});

test("nine agents and more are filtered, by what they are for and where they belong too", async () => {
  const many = Array.from({ length: 7 }, (_, n) => agentNamed(20 + n, "Helper" + n));
  answers[prefix + "/agents"] = { agents: [builder, links, ...many] };
  const main = await drawn(showAgents), cards = () => shown(main, ".agent-card").length + shown(main, ".agent-card-small").length;
  assert.equal(cards(), 9);
  type(main, "DOCS");
  assert.deepEqual([shown(main, ".agent-card").length, shown(main, ".agent-card-small").length, main.querySelector(".agents-cards").hidden], [0, 1, true]);
  type(main, "zzz");
  assert.equal(cards(), 0);
  assert.deepEqual(textsOf(main, ".empty-state h2, .empty-state h3"), ["No agent matches \u201czzz\u201d"]);
  press(main, "Clear the filter");
  assert.equal(cards(), 9);
});

test("eight agents aren't filtered", async () => {
  answers[prefix + "/agents"] = { agents: Array.from({ length: 8 }, (_, n) => agentNamed(20 + n, "Helper" + n)) };
  assert.equal((await drawn(showAgents)).querySelectorAll("input").length, 0);
});

test("an organization without an agent is offered three to start from, for one who may make them", async () => {
  Object.assign(answers, { [prefix + "/agents"]: { agents: [] }, [prefix + "/tasks"]: { tasks: [] }, [prefix + "/issues"]: { issues: [] } });
  const main = await drawn(showAgents), reading = await drawn(showAgents, ["org.read"]);
  assert.ok(wordsOf(main.querySelector("h1")).startsWith("No agents yet."));
  assert.deepEqual(textsOf(main, "button"), ["Make Builder", "Make Reviewer", "Make Researcher"]);
  assert.equal(main.querySelector(".notice a").getAttribute("href"), "/acme/settings/models");
  assert.deepEqual([textsOf(reading, "button"), reading.querySelectorAll(".notice a").length], [[], 0]);
});

test("an organization whose only agent is retired is offered three to start from too, over that one", async () => {
  Object.assign(answers, { [prefix + "/agents"]: { agents: [retired] }, [prefix + "/tasks"]: { tasks: [] }, [prefix + "/issues"]: { issues: [] } });
  const main = await drawn(showAgents);
  assert.ok(wordsOf(main.querySelector("h1")).startsWith("No agent works here now."));
  assert.deepEqual(textsOf(main, "button").slice(0, 3), ["Make Builder", "Make Reviewer", "Make Researcher"]);
  assert.deepEqual([textsOf(main, ".agents-declared-head"), textsOf(main, ".agent-card-small-name")], [["One agent is retired It takes no new task."], ["Old docs"]]);
});

test("what a task that somebody asked in private spent shows nowhere", async () => {
  answers[prefix + "/tasks"] = { tasks: [task(reader, 4, "succeeded", undefined, 30, 20, { private: true, spentUSD: "0.00" }), ...tasks] };
  for (const show of [showAgents, showLastDay]) {
    const rows = (await drawn(show)).querySelectorAll(".event").filter((row) => wordsOf(row).includes("Asked for in private"));
    assert.ok(rows.length);
    assert.deepEqual(rows.flatMap((row) => textsOf(row, ".event-amount")).filter(Boolean), []);
  }
});

test("the last 24 hours: each thing that happened, with what the agent said of it, kept by words and by whose it is", async () => {
  const main = await drawn(showLastDay);
  assert.equal(wordsOf(main.querySelector("h1")), "Two tasks ended in 24 hours, for $5.42. One plan waits for a yes.");
  assert.deepEqual(textsOf(main, "h2"), ["Today", "Yesterday"]);
  assert.equal(main.querySelectorAll("section")[1].hidden, true);
  assert.equal(wordsOf(main.querySelector(".filters-count")), "8 events");
  const shownNow = () => main.querySelectorAll(".event").filter((row) => !row.hidden).map((row) => wordsOf(row.querySelector(".event-words")));
  type(main, "KF-61");
  assert.deepEqual(shownNow(), ["Builder wrote its plan for KF-61 Rotate keysTwo parts.", "Builder started KF-61 Rotate keys", "Builder was given KF-61 Rotate keys"]);
  assert.equal(wordsOf(main.querySelector(".filters-count")), "3 of 8 events");
  type(main, "");
  press(main, "Need you");
  assert.deepEqual(shownNow(), ["Builder wrote its plan for KF-61 Rotate keysTwo parts."]);
  press(main, "Reader");
  assert.deepEqual(shownNow(), ["Reader failed on Compare <queues>It reached its cap.", "Reader started Compare <queues>", "Noa gave Reader Compare <queues>"]);
  type(main, "KF-61");
  assert.deepEqual([shownNow(), main.querySelector(".agents-nothing").hidden], [[], false]);
});

test("the last 24 hours: what needs the viewer holds each issue that waits, its question still asked or its plan written before", async () => {
  const asks = { ...held, number: 62, identifier: "KF-62", title: "Say why", drive: { paused: false, state: "needs_you", needs: "answer" } }, since = { ...held, number: 63, identifier: "KF-63", title: "Cut the cost" };
  answers[prefix + "/tasks"] = { tasks: [task(builder, 4, "waiting", "KF-62 Say why", 30, null, { issue: { number: 62, identifier: "KF-62", title: "Say why" } }), ...tasks] };
  answers[prefix + "/issues"] = { issues: [asks, since, held] };
  const main = await drawn(showLastDay), count = () => wordsOf(main.querySelector(".filters-count"));
  const shownNow = () => main.querySelectorAll("section").filter((section) => !section.hidden).flatMap((section) => section.querySelectorAll(".event").filter((row) => !row.hidden).map((row) => wordsOf(row.querySelector(".event-words"))));
  assert.deepEqual([shownNow().length, count()], [10, "10 events"]);
  press(main, "Need you");
  assert.deepEqual([shownNow(), count()], [["Builder asked a question on KF-62 Say why", "Builder wrote its plan for KF-63 Cut the cost", "Builder wrote its plan for KF-61 Rotate keysTwo parts."], "3 issues waiting"]);
  type(main, "kf-62");
  assert.deepEqual([shownNow(), count()], [["Builder asked a question on KF-62 Say why"], "1 issue waiting"]);
  press(main, "Builder");
  assert.deepEqual([shownNow(), count()], [["Builder started KF-62 Say why", "Builder was given KF-62 Say why"], "2 of 10 events"]);
});

test("the last 24 hours, with nothing in them", async () => {
  Object.assign(answers, { [prefix + "/tasks"]: { tasks: [] } });
  const main = await drawn(showLastDay);
  assert.equal(wordsOf(main.querySelector("h1")), "Nothing in the last 24 hours. A task shows here when it is given, starts or ends.");
  assert.equal(main.querySelectorAll("input").length, 0);
});
