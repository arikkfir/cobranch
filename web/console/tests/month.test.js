// Tests of an organization's month in numbers (pages/org/activity/month.js), under Activity's address, and of what its
// agents spent this month (pages/org/agents/quotas.js). What their sentences say is in monthsentences.test.js. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, settled } from "./support/shell.js";

const { tabPages } = await import("../public/assets/lib/assets.js");
const { calendarDay } = await import("../public/assets/lib/format.js");
const { h } = await import("../public/assets/lib/dom.js");
const { periodAt } = await import("../public/assets/lib/periods.js");
const month = await import("../public/assets/pages/org/activity/month.js");
const activity = await import("../public/assets/pages/org/activity.js");
const agents = await import("../public/assets/pages/org/agents.js");
const { default: showSpend, ...spend } = await import("../public/assets/pages/org/agents/quotas.js");

const org = { slug: "acme", name: "Acme" }, prefix = "/orgs/acme";
const figures = (tasks, spentUSD, jobMinutes, jobs) => ({ tasks, spentUSD, jobMinutes, jobs });
const today = calendarDay(new Date());
const builder = { id: "a1", name: "Builder", displayName: "Builder" };
const spent = (repository, commits, merged, ...rest) => ({ repository, commits, merged, ...figures(...rest) });
const overview = { repositories: 3, agents: 2, members: 4, issues: { openCount: 9, openedCount: 4 }, readyBranches: 1, blockedBranches: 0, workingAgents: 1, queuedTasks: 0, totals: figures(6, "10", 30, 3),
  days: [{ date: "2026-01-01", ...figures(2, "4", 10, 1) }, { date: today, ...figures(4, "6", 20, 2) }], outcomes: { succeededCount: 5, failedCount: 1, cappedCount: 0, cancelledCount: 0, activeCount: 0 },
  byAgent: [{ agent: builder, tasks: 6, spentUSD: "10" }], byJob: [{ repository: "web", name: "test", jobMinutes: 30, jobs: 3 }],
  byRepository: [spent("web", 2, 1, 1, "7", 30, 3), spent("api", 40, 3, 5, "3", 0, 0), spent("docs", 7, 0, 0, "0", 0, 0)] };
const nothing = { ...overview, issues: undefined, totals: figures(0, "0", 0, 0), outcomes: {}, days: [{ date: today, ...figures(0, "0", 0, 0) }], byAgent: [], byJob: [], byRepository: [] };
const report = { since: "2026-12-01T00:00:00Z", zone: "UTC", models: [{ provider: "anthropic", model: "small", tasks: 1, inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5, spentUSD: "1" },
  { provider: "anthropic", model: "large", tasks: 5, inputTokens: 5000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5, spentUSD: "9" }],
agents: [{ agent: { id: "a2", name: "Critic", displayName: "Critic" }, tasks: 2, failedOnCap: 0, active: 0, spentUSD: "0" }, { agent: { id: "a3", name: "Reader", displayName: "Reader" }, tasks: 0, failedOnCap: 0, active: 0, spentUSD: "0" },
  { agent: builder, model: "large", cap: "8.00", tasks: 4, failedOnCap: 0, active: 0, spentUSD: "10", costliestTask: { number: 7, title: "Sign in from the CLI", spentUSD: "6.40" } }] };

// asked are the queries of the reads of each path, and overviews what the reads of the overview answer, in turn.
let asked = [], overviews = [];
const answer = globalThis.fetch;
globalThis.fetch = (url, options) => {
  const { pathname, searchParams } = new URL(url, location.href);
  if (options?.headers?.["If-None-Match"] === undefined) asked.push([pathname.split("/").at(-1), Object.fromEntries(searchParams)]);
  return answer(url, options);
};
Object.defineProperty(answers, prefix + "/overview", { enumerable: true, get: () => overviews.shift() });
history.replaceState = (state, title, address) => { location.href = new URL(address, location.href).href; };

beforeEach(() => {
  location.href = "https://cobranch.test/acme/activity/month";
  asked = [];
  overviews = [overview, { ...overview, totals: figures(1, "20", 1, 1) }];
  answers[prefix + "/spend"] = report;
});

// drawn is the page as show draws it.
async function drawn(show = month.default) {
  const main = h("main");
  document.body.append(main);
  await show({ org, main });
  await settled();
  return main;
}
const textsOf = (el, selector) => el.querySelectorAll(selector).map((found) => found.textContent);
const rowsOf = (el) => el.querySelectorAll("tbody tr").map((row) => row.querySelectorAll("td").map((cell) => cell.textContent.trim()));
const sentence = (el) => el.querySelector("h1").textContent;

test("the month: its sentence, what stands now, its figures and where they went", async () => {
  const main = await drawn(), { days, daysBefore, month: name } = periodAt("");
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  assert.deepEqual(asked, [["overview", { ...days, zone }], ["overview", { ...daysBefore, zone }], ["spend", { month: name, zone }]]);
  assert.ok(sentence(main).endsWith("so far: six tasks, $10.00 and 30 job minutes. Spend is 50% under " + periodAt("").nameBefore + ", and web takes most of it."), sentence(main));
  assert.deepEqual(main.querySelectorAll(".count").map((count) => [count.textContent, count.getAttribute("href")]), [["3 repositories", "/acme/repos"], ["1 branch ready", "/acme/activity"],
    ["9 issues open, 4 opened this month", "/acme/issues"], ["4 people", "/acme/settings/members"], ["2 agents, 1 at work", "/acme/agents"]]);
  assert.deepEqual(textsOf(main, ".figure"), ["Tasks agents took 6 tasks, 5 succeeded", "What agents spent $10.00 over 6 tasks", "Minutes jobs ran 30 over 3 jobs"]);
  assert.deepEqual(textsOf(main, ".card-footnote"), ["Builder took all of them. One failed.", "A task costs $1.67 on average. The dearest was Sign in from the CLI, at $6.40. By agent and by model", "In web, test takes all of them."]);
  assert.deepEqual(main.querySelectorAll(".card-footnote a").map((a) => a.getAttribute("href")), ["/acme/agents/a1/tasks/7", "/acme/agents/quotas"]);
  assert.deepEqual(rowsOf(main), [["web", "2", "1", "1", "$7.00", "30"], ["api", "40", "3", "5", "$3.00", "0"], ["docs", "7", "0", "0", "$0.00", "0"]]);
  assert.deepEqual(main.querySelector("tbody tr").querySelectorAll(".meter-track").map((meter) => meter.getAttribute("aria-valuenow")), ["20", "100", "100"]);
});

test("a press on a column's name sorts the repositories by it, and another one turns the order", async () => {
  const main = await drawn();
  const press = (name) => {
    main.querySelectorAll(".table-sort").find((button) => button.textContent.startsWith(name)).click();
    return [main.querySelector("th[aria-sort]").textContent, main.querySelector("th[aria-sort]").getAttribute("aria-sort"), document.activeElement.textContent, rowsOf(main).map(([repository]) => repository).join(" ")];
  };
  assert.deepEqual(press("Commits"), ["Commits↓", "descending", "Commits↓", "api docs web"]);
  assert.deepEqual(press("Commits"), ["Commits↑", "ascending", "Commits↑", "web docs api"]);
  assert.deepEqual(press("Repository"), ["Repository↑", "ascending", "Repository↑", "api docs web"]);
  assert.deepEqual(press("Job minutes"), ["Job minutes↓", "descending", "Job minutes↓", "web api docs"], "what is level goes by name");
});

test("another period is read and drawn in place, and keeps how its repositories are sorted", async () => {
  const main = await drawn();
  main.querySelectorAll(".table-sort").find((button) => button.textContent === "Commits").click();
  overviews = [overview, overview];
  asked = [];
  main.querySelectorAll(".segment").find((segment) => segment.textContent === "Last month").click();
  await settled();
  await settled();
  const { name, nameBefore, days } = periodAt("last-month");
  assert.equal(location.search, "?period=last-month");
  assert.deepEqual([asked[0][1].from, asked[0][1].to, asked[2][0]], [days.from, days.to, "spend"]);
  assert.equal(sentence(main), name + ": six tasks, $10.00 and 30 job minutes. Spend was level with " + nameBefore + ", and web took most of it.");
  assert.deepEqual(textsOf(main, '.segment[aria-pressed="true"]'), ["Last month"]);
  assert.ok(textsOf(main, ".card-footnote")[1].endsWith("at $6.40."), "what the agents spent this month is of another period");
  assert.deepEqual(rowsOf(main).map(([repository]) => repository), ["api", "docs", "web"]);
});

test("30 days are no month, so nothing says which task was the dearest", async () => {
  location.href += "?period=last-30-days";
  const main = await drawn();
  assert.deepEqual(asked.map(([path]) => path), ["overview", "overview"]);
  assert.equal(textsOf(main, ".card-footnote")[1], "A task costs $1.67 on average.");
});

test("a month with nothing yet has no figures", async () => {
  overviews = [nothing, nothing];
  const main = await drawn();
  assert.ok(sentence(main).endsWith("They show here, with what they cost, once an agent or a job has worked."), sentence(main));
  assert.deepEqual([main.querySelectorAll(".count").length, main.querySelectorAll(".card").length], [4, 0]);
});

test("what it can't hold the month against is left out", async () => {
  overviews = [overview];
  delete answers[prefix + "/spend"];
  const main = await drawn();
  assert.ok(sentence(main).endsWith("Most of the spend is web’s."), sentence(main));
  assert.equal(textsOf(main, ".card-footnote")[1], "A task costs $1.67 on average. By agent and by model");
});

test("figures of repositories that the viewer doesn't read went nowhere they can see", async () => {
  overviews = [{ ...overview, byRepository: [] }, null];
  const main = await drawn();
  assert.equal(main.querySelector(".card-note").textContent, "None of it was in a repository that you read.");
});

test("Activity's address holds it, under a name of its own", () => {
  const at = (sub) => ({ crumbs: activity.crumbs({ sub }), view: activity.view([sub]), headed: Boolean(activity.heading({ sub })), hint: activity.hint({ sub }) });
  tabPages.set("org/activity", new Map([["month", month]]));
  assert.deepEqual(at("month"), { crumbs: [{ label: "The month" }], view: "organization.month", headed: false, hint: "Ask about the month: “which task cost the most?”" });
  for (const sub of [undefined, "", "week"]) assert.deepEqual(at(sub), { crumbs: [{ label: "Activity" }], view: "organization.activity", headed: true, hint: undefined });
});

test("what the agents spent this month: each agent and each model, the dearest first", async () => {
  const main = await drawn(showSpend);
  assert.equal(sentence(main), "December so far: $10.00 over six tasks. The dearest took $6.40 of its $8.00.");
  const [byAgent, byModel] = main.querySelectorAll(".card");
  assert.deepEqual(rowsOf(byAgent), [["Builder large", "4", "$10.00", "$2.50", "$8.00", "#7 Sign in from the CLI $6.40 · 80%"], ["Critic No model", "2", "$0.00", "$0.00", "None", "None you see"], ["Reader No model", "0", "$0.00", "–", "None", "–"]]);
  assert.equal(byAgent.querySelector(".meter").getAttribute("href"), "/acme/agents/a1/tasks/7");
  assert.deepEqual(rowsOf(byModel).map(([model, , , , , , , cost]) => [model, cost]), [["large", "$9.00"], ["small", "$1.00"]]);
});

test("an organization without agents spends nothing, on nobody", async () => {
  answers[prefix + "/spend"] = { ...report, agents: [], models: [] };
  const main = await drawn(showSpend);
  assert.equal(sentence(main), "No agents yet, so nothing is spent. What each one costs shows here once it has worked.");
  assert.equal(main.querySelectorAll(".card").length, 0);
});

test("the spend is one of the Agents pages, by its breadcrumbs", () => {
  tabPages.set("org/agents", new Map([["quotas", spend]]));
  const at = { org, can: () => false, root: "/acme", sub: "quotas" };
  assert.deepEqual(agents.crumbs(at), [{ label: "Agents", href: "/acme/agents" }, { label: "Spend this month" }]);
});
