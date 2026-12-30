// Tests of what an organization's month in numbers says of its figures, and what the spend of its agents opens with
// (lib/sentences/month.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { periodAt } from "../public/assets/lib/periods.js";
import { agentSpend, jobsOf, monthInNumbers, perTask, standing, tasksOf } from "../public/assets/lib/sentences/month.js";

const now = new Date(2026, 11, 22);
const [thisMonth, lastMonth, last30Days] = ["", "last-month", "last-30-days"].map((key) => periodAt(key, now));
// overview is an organization's over a period, of so many tasks, what they spent, and the jobs and their minutes; spent
// is what each repository did.
const overview = (tasks, spentUSD, jobs, jobMinutes, spent = {}) => ({ totals: { tasks, spentUSD, jobs, jobMinutes }, byRepository: Object.entries(spent).map(([repository, amount]) => ({ repository, spentUSD: amount })) });

test("monthInNumbers", async (t) => {
  const full = overview(42, "41.20", 96, 1220, { cobranch: "29.40", docs: "5.10" });
  const cases = [
    { name: "this month, under last month at this day", period: thisMonth, overview: full, before: overview(40, "46.80", 9, 90), want: ["December so far: 42 tasks, $41.20 and 1,220 job minutes.", "Spend is 12% under November at this day, and cobranch takes most of it."] },
    { name: "last month, over the one before", period: lastMonth, overview: full, before: overview(40, "38.10", 9, 90), want: ["November: 42 tasks, $41.20 and 1,220 job minutes.", "Spend was 8% over October, and cobranch took most of it."] },
    { name: "30 days, level with those before, no repository of which took most", period: last30Days, overview: overview(12, "10", 1, 1, { cobranch: "5", docs: "5" }), before: overview(1, "10.01", 0, 0),
      want: ["The last 30 days: 12 tasks, $10.00 and one job minute.", "Spend is level with the 30 days before."] },
    { name: "nothing to hold it against", period: thisMonth, overview: full, before: overview(0, "0", 0, 0), want: ["December so far: 42 tasks, $41.20 and 1,220 job minutes.", "Most of the spend is cobranch’s."] },
    { name: "what came before couldn't be read, over last month", period: lastMonth, overview: full, before: null, want: ["November: 42 tasks, $41.20 and 1,220 job minutes.", "Most of the spend was cobranch’s."] },
    { name: "no repository took most, and nothing to hold it against", period: thisMonth, overview: overview(2, "3", 0, 0, { api: "1.5", web: "1.5" }), before: null, want: ["December so far: two tasks, $3.00 and no job minutes.", ""] },
    { name: "jobs alone", period: thisMonth, overview: overview(0, "0", 3, 5), before: full, want: ["December so far: no tasks and five job minutes.", ""] },
    { name: "tasks that spent nothing yet", period: thisMonth, overview: overview(1, "0", 0, 0), before: full, want: ["December so far: one task, $0.00 and no job minutes.", ""] },
    { name: "nothing yet", period: thisMonth, overview: overview(0, "0", 0, 0), before: full, want: ["December so far: no tasks and no job minutes.", "They show here, with what they cost, once an agent or a job has worked."] },
    { name: "nothing, in a month that is over", period: lastMonth, overview: overview(0, "0", 0, 0), before: null, want: ["November: no tasks and no job minutes.", "Neither an agent nor a job worked then."] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(monthInNumbers(c.period, c.overview, c.before), c.want));
});

test("standing", async (t) => {
  const some = { repositories: 6, readyBranches: 5, blockedBranches: 2, issues: { openCount: 9, openedCount: 4 }, members: 6, agents: 6, workingAgents: 2, queuedTasks: 3 };
  const cases = [
    { name: "some of each", period: thisMonth, now: some, want: { repositories: [6, "repositories"], branches: [5, "branches ready, 2 blocked"], issues: [9, "issues open, 4 opened this month"], people: [6, "people"], agents: [6, "agents, 2 at work and 3 tasks queued"] } },
    { name: "one of each", period: last30Days, now: { repositories: 1, readyBranches: 1, blockedBranches: 1, issues: { openCount: 1, openedCount: 1 }, members: 1, agents: 1, workingAgents: 0, queuedTasks: 1 },
      want: { repositories: [1, "repository"], branches: [1, "branch ready, 1 blocked"], issues: [1, "issue open, 1 opened in 30 days"], people: [1, "person"], agents: [1, "agent, 1 task queued"] } },
    { name: "none, for a viewer who reads no issue", period: lastMonth, now: { repositories: 0, readyBranches: 0, blockedBranches: 0, members: 1, agents: 0, workingAgents: 0, queuedTasks: 0 },
      want: { repositories: [0, "repositories"], branches: [0, "branches ready"], issues: undefined, people: [1, "person"], agents: [0, "agents"] } },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(standing(c.period, c.now), c.want));
});

test("tasksOf", async (t) => {
  const took = (tasks, byAgent, outcomes) => ({ totals: { tasks }, byAgent: Object.entries(byAgent).map(([displayName, n]) => ({ agent: { displayName }, tasks: n })),
    outcomes: { succeededCount: 0, failedCount: 0, cappedCount: 0, cancelledCount: 0, activeCount: 0, ...outcomes } });
  const cases = [
    { name: "three agents, and how the rest ended", overview: took(42, { Builder: 24, Reviewer: 15, Researcher: 3 }, { succeededCount: 38, failedCount: 2, cappedCount: 1, cancelledCount: 2 }), want: "Builder took 24 of them, Reviewer 15 and Researcher 3. Two failed, one of them at its cap, and two were cancelled." },
    { name: "more agents than it names", overview: took(20, { A: 9, B: 5, C: 3, D: 2, E: 1 }, { succeededCount: 19, activeCount: 1 }), want: "A took 9 of them, B 5, C 3 and others 3. One has yet to end." },
    { name: "thousands", overview: took(2500, { Builder: 1240 }, { succeededCount: 2500 }), want: "Builder took 1,240 of them and others 1,260." },
    { name: "one agent took all", overview: took(5, { Builder: 5 }, { failedCount: 1, cappedCount: 1, cancelledCount: 1, activeCount: 3 }), want: "Builder took all of them. One failed at its cap, one was cancelled, and three have yet to end." },
    { name: "one task", overview: took(1, { Builder: 1 }, { succeededCount: 1 }), want: "Builder took it." },
    { name: "every failure at a cap", overview: took(3, { Builder: 2, Reviewer: 1 }, { failedCount: 3, cappedCount: 3 }), want: "Builder took 2 of them and Reviewer 1. Three failed, all at their cap." },
    { name: "both failures at a cap", overview: took(3, { Builder: 2, Reviewer: 1 }, { succeededCount: 1, failedCount: 2, cappedCount: 2 }), want: "Builder took 2 of them and Reviewer 1. Two failed, both at their cap." },
    { name: "several of the failures at a cap", overview: took(5, { Builder: 5 }, { failedCount: 5, cappedCount: 2 }), want: "Builder took all of them. Five failed, two of them at their cap." },
    { name: "agents that spent on an earlier task alone", overview: took(0, { Builder: 0 }), want: "" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(tasksOf(c.overview), c.want));
});

test("perTask", async (t) => {
  const cases = [
    { name: "a month that goes on", period: thisMonth, overview: overview(42, "41.20", 0, 0), want: "A task costs $0.98 on average." },
    { name: "a month that is over", period: lastMonth, overview: overview(1, "2", 0, 0), want: "A task cost $2.00 on average." },
    { name: "tasks that spent nothing", period: thisMonth, overview: overview(3, "0", 0, 0), want: "" },
    { name: "spend without a task", period: thisMonth, overview: overview(0, "0.10", 0, 0), want: "" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(perTask(c.period, c.overview), c.want));
});

test("jobsOf", async (t) => {
  const ran = (jobMinutes, ...jobs) => ({ totals: { jobMinutes }, byJob: jobs.map(([repository, name, minutes]) => ({ repository, name, jobMinutes: minutes })) });
  const cases = [
    { name: "two jobs of a repository", period: thisMonth, overview: ran(1220, ["cobranch", "test", 708], ["cobranch", "build", 256], ["docs", "links", 90]), want: "In cobranch, test takes 58% of them, and build 21%." },
    { name: "two repositories' jobs", period: lastMonth, overview: ran(100, ["cobranch", "test", 58], ["website", "build", 21]), want: "In cobranch, test took 58% of them, and in website, build took 21%." },
    { name: "one job that took all", period: thisMonth, overview: ran(5, ["api", "test", 5]), want: "In api, test takes all of them." },
    { name: "one that the viewer reads", period: thisMonth, overview: ran(100, ["api", "test", 30], ["api", "lint", 0]), want: "In api, test takes 30% of them." },
    { name: "none that the viewer reads", period: thisMonth, overview: ran(100), want: "" },
    { name: "jobs of no minute", period: thisMonth, overview: ran(0, ["api", "test", 0]), want: "" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(jobsOf(c.period, c.overview), c.want));
});

test("agentSpend", async (t) => {
  const agent = (tasks, more = {}) => ({ tasks, failedOnCap: 0, active: 0, spentUSD: "0", ...more });
  const cases = [
    { name: "the dearest under its cap", report: { agents: [agent(24, { failedOnCap: 1, cap: "8.00", costliestTask: { spentUSD: "6.40" } }), agent(18, { cap: "2", costliestTask: { spentUSD: "1.10" } })], models: [{ spentUSD: "35.60" }, { spentUSD: "5.60" }] },
      want: ["December so far: $41.20 over 42 tasks.", "One task ended at its cap, and the dearest took $6.40 of its $8.00."] },
    { name: "without a cap, some still at work", report: { agents: [agent(3, { failedOnCap: 2, active: 1, costliestTask: { spentUSD: "0.5" } })], models: [{ spentUSD: "1" }] },
      want: ["December so far: $1.00 over three tasks.", "Two tasks ended at their cap, one has yet to end, and the dearest took $0.50."] },
    { name: "tasks that the viewer doesn't see", report: { agents: [agent(1)], models: [{ spentUSD: "1" }] }, want: ["December so far: $1.00 over one task.", ""] },
    { name: "nothing yet", report: { agents: [agent(0)], models: [{ spentUSD: "0" }] }, want: ["December so far: nothing spent.", "What each agent and each model costs shows here once a task has run."] },
    { name: "no agents, with spend on the repositories' icons", report: { agents: [], models: [{ spentUSD: "0.02" }] }, want: ["No agents yet.", "December\u2019s spend so far went on picking the repositories\u2019 icons."] },
    { name: "no agents", report: { agents: [], models: [{ spentUSD: "0" }] }, want: ["No agents yet, so nothing is spent.", "What each one costs shows here once it has worked."] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(agentSpend("December", c.report), c.want));
});
