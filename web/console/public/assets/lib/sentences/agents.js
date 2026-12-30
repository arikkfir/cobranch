// What the pages of an organization's agents say (pages/org/agents/), and of a repository's (pages/repo/agents.js): the
// sentence each opens with, where each agent stands (lib/agentstanding.js) and what it did. A title that an issue gave is a
// line of Markdown, for lib/subjectline.js to draw.

import { hiddenTask, lasted, taskTitle, tokens } from "../agent.js";
import { andList, capitalized, money, separated } from "../format.js";
import { countOf, inWords, opening } from "./words.js";

// verbFor is a verb for a count of things: "waits" for one, "wait" for more.
const verbFor = (count, one, many) => inWords(count) + " " + (count === 1 ? one : many);

// waits are the clauses of what waits for somebody, by what each needs (lib/agentstanding.js needCounts).
const waits = ({ planCount, questionCount, stoppedCount }) => [planCount && countOf(planCount, "plan") + (planCount === 1 ? " waits" : " wait") + " for a yes",
  questionCount && verbFor(questionCount, "asks a question", "ask a question"), stoppedCount && verbFor(stoppedCount, "stopped and waits to go on", "stopped and wait to go on")].filter(Boolean);

// agentsNow is what the Agents page opens with: how many there are, but for the retiredCount that take no task any more, and
// how many of them work, then what waits for the viewer, by needs, null for one who may not answer it. It answers what is
// true, the rest, and whether that waits.
export function agentsNow({ agentCount, workingCount, retiredCount }, needs) {
  if (!agentCount) return [retiredCount ? "No agent works here now." : "No agents yet.", "An agent is a member that works. It gets a role like anyone, and its work is reviewed like anyone\u2019s.", false];
  const clauses = needs ? waits(needs) : [], one = agentCount === 1;
  const at = one ? (workingCount ? "It is working" : "It isn\u2019t working right now") : workingCount ? verbFor(workingCount, "is working", "are working") : "none is working right now";
  const now = opening(agentCount, "agent") + ". " + capitalized(at);
  if (!clauses.length) return [now + ".", "", false];
  return [now + ",", (clauses.length === 1 ? "and " : "") + andList(clauses, ", and ") + ".", true];
}

// lastDay is what the last 24 hours open with: how many tasks ended and what they spent, then what waits for the viewer,
// as agentsNow has it, or how many failed.
export function lastDay({ eventCount, endedCount, failedCount, spentUSD }, needs) {
  if (!eventCount) return ["Nothing in the last 24 hours.", "A task shows here when it is given, starts or ends.", false];
  const clauses = needs ? waits(needs) : [];
  const now = opening(endedCount, "task") + " ended in 24 hours" + (Number(spentUSD) ? ", for " + money(spentUSD) : "") + ".";
  if (clauses.length) return [now, capitalized(andList(clauses, ", and ")) + ".", true];
  return [now, failedCount ? capitalized(inWords(failedCount)) + " of them failed." : "", false];
}

// declaredNow is what a repository's own agents open with: how many there are, how many of them work and what waits for the
// viewer, by needs, null for one who may not answer it, then that their file alone changes them. It answers what is true
// and the rest in parts, as a Lead sentence takes them (lib/ui/containers.js), whose part file is the file's.
export function declaredNow({ agentCount, workingCount }, needs, file) {
  const one = agentCount === 1, clauses = needs ? waits(needs) : [];
  const at = one ? (workingCount ? "It is working now" : "It isn\u2019t working right now") : workingCount ? capitalized(verbFor(workingCount, "is working", "are working")) + " now" : "None is working right now";
  return [opening(agentCount, "agent") + (one ? " works" : " work") + " for this repository alone.",
    [at, ...(clauses.length ? [", ", { words: (clauses.length === 1 ? "and " : "") + andList(clauses, ", and "), waits: true }] : []), ". ", (one ? "It changes" : "They change") + " only when main\u2019s ", file, " does."]];
}
// declaredLimit says what the repository allows a count of its own agents at most.
export const declaredLimit = (count) => (count === 1 ? "It" : "Each") + " may do no more than the jobs of this repository may.";
// declaredRetired says that a count of a repository's own agents are retired, and why.
export const declaredRetired = (count) => [capitalized(verbFor(count, "is retired", "are retired")), "The file no longer declares " + (count === 1 ? "it" : "them") + ", so only " + (count === 1 ? "its" : "their") + " history is left."];

// ofRepositories says that a count of agents belong each to a repository, beside others where there are any.
export const ofRepositories = (count, beside) => capitalized(count === 1 ? (beside ? "one more belongs" : "it belongs") + " to one repository" : (beside ? inWords(count) + " more" : "they") + " belong to one repository each");
// retiredOnes says that a count of agents are retired.
export const retiredOnes = (count) => opening(count, "agent") + (count === 1 ? " is retired" : " are retired");

// planTask says whether t is one in which an agent plans an issue, by the title that Cobranch gives such a task.
export const planTask = (t) => Boolean(t.issue) && t.title.startsWith("Plan " + t.issue.identifier + " ");

// workTitle is what a task is about, without the key of the issue it works on, which its page says beside it.
export const workTitle = (t) => (t.issue && !hiddenTask(t) ? taskTitle(t).replace(t.issue.identifier + " ", "") : taskTitle(t));
// keyedTitle is what a task is about with that key, for a list that says it nowhere else.
export const keyedTitle = (t) => (t.issue && !hiddenTask(t) && !taskTitle(t).includes(t.issue.identifier) ? t.issue.identifier + " " + taskTitle(t) : taskTitle(t));

// needWords say what an agent that stands still on an issue waits for.
export const needWords = { approval: "Its plan waits for a yes", answer: "It asked a question, and waits for the answer", resume: "It stopped before it was done" };

// nowOf says what an agent is on now, from where it stands: a title, and a line on it, which names the repository but for a
// repository's agent, whose own is the only one it works in.
export function nowOf({ agent, state, task, issue, last, queuedCount, alsoWorkingCount }, now = Date.now()) {
  if (task) {
    const waitingCount = state === "queued" ? queuedCount - 1 : queuedCount;
    const doing = state === "working" ? "for " + lasted(task.startedAt, now) : state === "queued" ? "waits to start" : "waits for an answer";
    const at = [task.issue?.identifier, agent.repositoryID ? "" : task.repositorySlug].filter(Boolean);
    return { title: workTitle(task), line: separated([...at, at.length ? doing : capitalized(doing), alsoWorkingCount ? inWords(alsoWorkingCount) + " more at work" : "",
      waitingCount ? verbFor(waitingCount, "more waits", "more wait") : ""]).join("") };
  }
  if (state === "asleep" && issue.kind === "epic") {
    const { issueCount, deliveredCount } = issue.progress ?? {};
    return { title: "Leads " + issue.identifier, line: separated([issue.title, issueCount ? deliveredCount + " of " + issueCount + (issueCount === 1 ? " issue" : " issues") + " done" : ""]).join("") };
  }
  if (issue) return { title: issue.identifier + " " + issue.title, line: state === "needs_you" ? needWords[issue.drive.needs] : state === "paused" ? "Paused until somebody resumes it" : "Nothing left to do on it now" };
  return { title: "Nothing right now", line: last ? "Last: " + taskTitle(last) : "No task of late" };
}

// askWords is the link to what waits for the viewer because of an agent: about an issue, or a task that asked something.
export const askWords = (issue) => (!issue ? "Answer it" : issue.drive?.needs === "approval" ? "Read its plan for " + issue.identifier : issue.drive?.needs === "resume" ? "See why " + issue.identifier + " stopped" : "Answer it on " + issue.identifier);

// holdsWords is what an agent holds, or what waits for it, and doneWords what it finished today.
export const holdsWords = ({ heldCount, queuedCount }) => (heldCount ? "Holds " + heldCount.toLocaleString("en") + (heldCount === 1 ? " issue" : " issues")
  : queuedCount ? opening(queuedCount, "task") + (queuedCount === 1 ? " waits" : " wait") : "Nothing waits");
export const doneWords = ({ doneCount }) => (doneCount ? doneCount.toLocaleString("en") : "None") + " done today";
// monthWords is what an agent's tasks of the month came to.
export const monthWords = ({ tasks, spentUSD }) => (tasks || Number(spentUSD) ? money(spentUSD) + " over " + tasks.toLocaleString("en") + (tasks === 1 ? " task" : " tasks") : "Nothing yet");

// waitingWords say what the agent of an issue that waits for somebody did, and the icon that says so.
const waitingDeeds = { approval: { verb: "wrote its plan for", glyph: "file-text" }, answer: { verb: "asked a question on", glyph: "message-square" }, resume: { verb: "stopped on", glyph: "circle-x" } };
export const waitingWords = (issue) => waitingDeeds[issue.drive.needs];

// didWords say what happened in an event (lib/agentstanding.js eventsSince), around the names in it: who did it, the task's
// agent or the one who gave it the task; verb is what they did, and whom the agent that the task was given to; after ends
// the line, and more is what else there is to say of it, in place of after where a page has room for it.
export function didWords({ kind, task, waiting }) {
  const { agent, assignedBy, cancelledBy, reason } = task, summary = firstLine(task.summary);
  const did = (verb, after = "", more = "") => ({ who: agent, verb, whom: null, after, more });
  switch (kind) {
    case "queued": return assignedBy ? { who: assignedBy, verb: "gave", whom: agent, after: "", more: "" } : did("was given");
    case "started": return did("started");
    case "succeeded":
      if (waiting?.drive.needs === "answer") return did(waitingWords(waiting).verb, "", summary);
      return did(planTask(task) ? "wrote its plan for" : "finished", "", summary);
    case "failed": return did("failed on", task.capReached ? ", at its cap" : "", reason);
  }
  const cancelled = cancelledBy ? cancelledBy.displayName + " cancelled it" : "";
  return did("stopped", cancelled && ": " + cancelled, [cancelled && cancelled + ".", reason].filter(Boolean).join(" "));
}

// firstLine is the first line of words in Markdown, without the marks that lead a heading, a quote or an item of a list.
export const firstLine = (markdown = "") => markdown.split("\n").map((line) => line.replace(/^[\s>]*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)?/, "").trim()).find((line) => /[\p{L}\p{N}]/u.test(line)) ?? "";

// agentShare and modelShare say under the spend of an agent, or of a model, what it went to.
export const agentShare = ({ tasks, cap }) => tasks.toLocaleString("en") + (tasks === 1 ? " task" : " tasks") + (!cap ? ", with no cap" : tasks === 1 ? ", up to " + money(cap) : ", each up to " + money(cap));
export const modelShare = ({ inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens }) => separated([
  tokens(inputTokens) + " tokens read" + (cacheReadTokens ? ", " + tokens(cacheReadTokens) + " of them from the cache" : ""),
  tokens(outputTokens) + " written" + (cacheWriteTokens ? ", " + tokens(cacheWriteTokens) + " into the cache" : "")]).join("");

// beforeTask says, as someone gives an agent a task, how many of its tasks wait to start before it, and what it may spend.
export const beforeTask = (queuedCount, cap) => (queuedCount ? opening(queuedCount, "task") + (queuedCount === 1 ? " waits" : " wait") : "Nothing waits") + " before it. "
  + (cap ? "It may spend up to " + money(cap) + "." : "Nothing limits what it spends.");
