// What an organization's month in numbers says of its figures, as the API's overview has them
// (pages/org/activity/month.js), over a period (lib/periods.js), and what the spend of its agents opens with
// (pages/org/agents/quotas.js).

import { andList, capitalized, money } from "../format.js";
import { countOf, inWords } from "./words.js";

// compared says how the period's spend stands against that of the days before it: "12% under November at this day".
function compared(spent, spentBefore, nameBefore) {
  const percent = Math.round(100 * (spent / spentBefore - 1));
  return percent ? Math.abs(percent).toLocaleString("en") + "% " + (percent < 0 ? "under " : "over ") + nameBefore : "level with " + nameBefore;
}

// monthInNumbers is what the month opens with: what the period came to, then its spend against that of the days before,
// where before, their overview, was read and has any, and the repository that took more than half of it, if one did.
export function monthInNumbers(period, { totals, byRepository }, before) {
  const spent = Number(totals.spentUSD), spentBefore = Number(before?.totals.spentUSD ?? 0), was = period.over ? "was" : "is";
  const opening = period.name + ": " + andList([countOf(totals.tasks, "task"), totals.tasks || spent ? money(spent) : "", countOf(totals.jobMinutes, "job minute")].filter(Boolean)) + ".";
  if (!totals.tasks && !totals.jobs && !spent) return [opening, period.over ? "Neither an agent nor a job worked then." : "They show here, with what they cost, once an agent or a job has worked."];
  if (!spent) return [opening, ""];
  const most = byRepository.find((r) => Number(r.spentUSD) > spent / 2)?.repository;
  if (!spentBefore) return [opening, most ? "Most of the spend " + was + " " + most + "\u2019s." : ""];
  return [opening, "Spend " + was + " " + compared(spent, spentBefore, period.nameBefore) + (most ? ", and " + most + (period.over ? " took" : " takes") + " most of it" : "") + "."];
}

// standing is how the organization stands now, whatever the period but for the issues opened in it: how many there are of
// each thing, and the words after that number. issues is absent for a viewer who reads none.
export function standing(period, { repositories, readyBranches, blockedBranches, issues, members, agents, workingAgents, queuedTasks }) {
  const more = [workingAgents && workingAgents.toLocaleString("en") + " at work", queuedTasks && queuedTasks.toLocaleString("en") + (queuedTasks === 1 ? " task" : " tasks") + " queued"].filter(Boolean);
  return { repositories: [repositories, repositories === 1 ? "repository" : "repositories"],
    branches: [readyBranches, (readyBranches === 1 ? "branch" : "branches") + " ready" + (blockedBranches ? ", " + blockedBranches.toLocaleString("en") + " blocked" : "")],
    issues: issues && [issues.openCount, (issues.openCount === 1 ? "issue" : "issues") + " open" + (issues.openedCount ? ", " + issues.openedCount.toLocaleString("en") + " opened " + period.within : "")],
    people: [members, members === 1 ? "person" : "people"], agents: [agents, [agents === 1 ? "agent" : "agents", andList(more)].filter(Boolean).join(", ")] };
}

// The agents that a card names, the rest of the tasks being others'.
const namedAgentCount = 3;

// whoTook says which agents took the period's tasks: "Builder took 24 of them, Reviewer 15 and Researcher 3."
function whoTook({ totals, byAgent }) {
  const named = byAgent.filter((a) => a.tasks).slice(0, namedAgentCount);
  if (!named.length) return "";
  if (named[0].tasks === totals.tasks) return named[0].agent.displayName + " took " + (totals.tasks === 1 ? "it." : "all of them.");
  const left = totals.tasks - named.reduce((sum, a) => sum + a.tasks, 0);
  const [first, ...others] = [...named.map((a) => [a.agent.displayName, a.tasks.toLocaleString("en")]), ...(left > 0 ? [["others", left.toLocaleString("en")]] : [])];
  return andList([first[0] + " took " + first[1] + " of them", ...others.map((part) => part.join(" "))]) + ".";
}

// howEnded says how the period's tasks went that didn't succeed: "Two failed, one of them at its cap, and two were
// cancelled."
function howEnded({ failedCount, cappedCount, cancelledCount, activeCount }) {
  const capped = !cappedCount ? "" : cappedCount === failedCount ? (failedCount === 1 ? " at its cap" : (failedCount === 2 ? ", both" : ", all") + " at their cap") : ", " + inWords(cappedCount) + " of them at " + (cappedCount === 1 ? "its" : "their") + " cap";
  const clauses = [failedCount && inWords(failedCount) + " failed" + capped, cancelledCount && inWords(cancelledCount) + (cancelledCount === 1 ? " was" : " were") + " cancelled",
    activeCount && inWords(activeCount) + (activeCount === 1 ? " has" : " have") + " yet to end"].filter(Boolean);
  return clauses.length ? capitalized(andList(clauses, ", and ")) + "." : "";
}

// tasksOf says what became of the period's tasks: who took them, and how those went that didn't succeed.
export const tasksOf = (overview) => [whoTook(overview), howEnded(overview.outcomes)].filter(Boolean).join(" ");

// perTask says what one of the period's tasks cost on average.
export const perTask = (period, { totals }) => (totals.tasks && Number(totals.spentUSD) ? "A task " + (period.over ? "cost " : "costs ") + money(totals.spentUSD / totals.tasks) + " on average." : "");

// jobsOf says which two jobs took the most of the period's minutes: "In cobranch, test takes 58% of them, and build 21%."
export function jobsOf(period, { totals, byJob }) {
  const [first, second] = byJob.map((job) => ({ ...job, percent: Math.round(100 * job.jobMinutes / totals.jobMinutes) })).filter((job) => job.percent);
  if (!first) return "";
  const took = period.over ? " took " : " takes ", share = (job) => (job.percent === 100 ? "all of them" : job.percent + "%");
  const opening = "In " + first.repository + ", " + first.name + took + (first.percent === 100 ? "all" : first.percent + "%") + " of them";
  if (!second) return opening + ".";
  return opening + (second.repository === first.repository ? ", and " + second.name + " " : ", and in " + second.repository + ", " + second.name + took) + share(second) + ".";
}

// agentSpend is what the spend of the organization's agents opens with, for a month's report of it (GET
// /v1/orgs/<org>/spend) named monthName: what they spent, how many tasks ended at their cap or still run, and what the
// dearest one took, where the viewer sees it.
export function agentSpend(monthName, { agents, models }) {
  const sum = (list, figure) => list.reduce((total, one) => total + Number(figure(one)), 0);
  // The month's spend is its models': their calls for the agents' tasks and for the picks of the repositories' icons.
  const spent = sum(models, (m) => m.spentUSD), taskCount = sum(agents, (a) => a.tasks), cappedCount = sum(agents, (a) => a.failedOnCap), activeCount = sum(agents, (a) => a.active);
  if (!agents.length) return spent ? ["No agents yet.", monthName + "\u2019s spend so far went on picking the repositories\u2019 icons."] : ["No agents yet, so nothing is spent.", "What each one costs shows here once it has worked."];
  if (!spent && !taskCount) return [monthName + " so far: nothing spent.", "What each agent and each model costs shows here once a task has run."];
  const dearest = agents.filter((a) => a.costliestTask).sort((a, b) => b.costliestTask.spentUSD - a.costliestTask.spentUSD)[0];
  const clauses = [cappedCount && countOf(cappedCount, "task") + " ended at " + (cappedCount === 1 ? "its" : "their") + " cap", activeCount && inWords(activeCount) + (activeCount === 1 ? " has" : " have") + " yet to end",
    dearest && "the dearest took " + money(dearest.costliestTask.spentUSD) + (dearest.cap ? " of its " + money(dearest.cap) : "")].filter(Boolean);
  return [monthName + " so far: " + money(spent) + " over " + countOf(taskCount, "task") + ".", clauses.length ? capitalized(andList(clauses, ", and ")) + "." : ""];
}
