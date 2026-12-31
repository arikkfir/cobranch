// Where an organization's agents stand, worked out from what its pages read: what each one is on now, what waits for
// somebody because of it, what it did today and what its month came to, and what to say of each task in a list of what
// they did. It reads nothing and draws nothing: the words are lib/sentences/agents.js's, the cards lib/agentcards.js's and
// the events lib/agentfeed.js's.

import { activeTask, events, workingTask } from "./agent.js";
import { holdsIssues } from "./issues.js";
import { agentStateOf, answerPermission } from "./issueviews.js";

// startOfDay is when the day of now began, on the browser's clock.
export const startOfDay = (now = Date.now()) => new Date(now).setHours(0, 0, 0, 0);

// waitingIssues are the issues, of those that agents hold, whose agent waits for a person: for a yes to its plan, for an
// answer, or to go on. A paused one waits for nobody.
export const waitingIssues = (issues) => issues.filter((issue) => agentStateOf(issue.drive) === "needs_you");

// directing is whether the viewer, who may do what can answers at org, directs the agent of an issue, as directs(issue): they may
// give agents work, and do on that issue what its agent waits for (answerPermission), which a role on its repository alone may
// let them do. Of no issue, or of one as a task names it, it is whether they write on any.
export const directing = (org, can) => (issue) => can("agents.assign") && (issue?.viewerPermissions ? issue.viewerPermissions.includes(answerPermission(issue.drive)) : holdsIssues(org, "issues.write"));

// standingOf is where agent stands, among the tasks and the issues with an agent that a page read, and spend, the month's
// report (lib/agent.js spendReport), or null where that wasn't read. Its state is working, needs_you, queued, paused, asleep,
// free or retired. task is what it is on, or what it takes next while it is queued; issue is what it stands still on while
// it is on nothing; waiting is the first of its issues that waits for the viewer, who directs agents as directs says, or else
// for somebody, whatever it is on; isDirected is whether the viewer may answer what it waits for.
export function standingOf(agent, { tasks, issues, spend }, dayStart, directs) {
  const own = tasks.filter((t) => t.agent.id === agent.id).sort((a, b) => b.number - a.number), held = issues.filter((issue) => issue.assignee?.id === agent.id);
  const working = own.filter(workingTask), queued = own.filter((t) => t.state === "queued"), waits = waitingIssues(held), waiting = waits.find(directs) ?? waits[0] ?? null;
  const heldIn = (state) => held.find((issue) => agentStateOf(issue.drive) === state);
  const paused = heldIn("paused"), asleep = heldIn("asleep");
  const [state, task, issue] = agent.retiredAt ? ["retired"] : working.length ? [working[0].state === "waiting" ? "needs_you" : "working", working[0]] : waiting ? ["needs_you", null, waiting]
    : queued.length ? ["queued", queued.at(-1)] : paused ? ["paused", null, paused] : asleep ? ["asleep", null, asleep] : ["free"];
  return {
    agent, state, task: task ?? null, issue: issue ?? null, waiting, isDirected: directs(waiting ?? task?.issue), heldCount: held.length, queuedCount: queued.length, alsoWorkingCount: Math.max(0, working.length - 1),
    doneCount: own.filter((t) => t.state === "succeeded" && new Date(t.endedAt) >= dayStart).length, last: own.find((t) => !activeTask(t)) ?? null,
    month: spend && (spend.agents.find((s) => s.agent.id === agent.id) ?? { tasks: 0, spentUSD: "0" }),
  };
}

// needCounts are how many of issues wait for each thing that an agent needs a person for: a yes to its plan, an answer, or
// to go on.
export function needCounts(issues) {
  const countOf = (needs) => waitingIssues(issues).filter((issue) => issue.drive.needs === needs).length;
  return { planCount: countOf("approval"), questionCount: countOf("answer"), stoppedCount: countOf("resume") };
}

// eventsSince is what happened to tasks since then (lib/agent.js events), newest first, each with waiting: the one of
// issues that waits for somebody since the event, the end of the newest task its agent worked on it in, if there is one. What was asked
// in an issue's conversation isn't work on it.
export function eventsSince(tasks, issues, since) {
  const waiting = new Map(waitingIssues(issues).map((issue) => [tasks.filter((t) => t.kind !== "issue_chat" && t.issue?.number === issue.number && t.agent.id === issue.assignee?.id)
    .sort((a, b) => b.number - a.number)[0], issue]));
  return events(tasks).filter((e) => new Date(e.at) >= since).map((e) => ({ ...e, waiting: (e.at === e.task.endedAt && waiting.get(e.task)) || null }));
}

// latestOfEach are the newest of events, newest first, of each task.
export function latestOfEach(all) {
  const seen = new Set();
  return all.filter(({ task }) => !seen.has(task) && seen.add(task));
}
