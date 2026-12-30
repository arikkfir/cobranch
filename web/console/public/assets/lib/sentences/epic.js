// What an epic's page says of how far the epic is (lib/epicstanding.js, Figma "What an epic shows"): how many of its issues are
// delivered, what of them waits for a person or is blocked, and what goes on beside that. An epic is as far as its issues are, but
// where a person set its status by hand (docs/cobranch/designs/epics.mdx, "The status follows the issues").

import { andParts, atWhen, capitalized, sinceDay } from "../format.js";
import { agentStateOf } from "../issueviews.js";
import { leads } from "./issue.js";
import { forTime, inWords } from "./words.js";

// namedIssueCount is how many issues an epic has at most while its page names each of them, and listedIssueCount while the page shows
// each: beyond that it counts them.
export const namedIssueCount = 7, listedIssueCount = 60;

const isCounted = (status) => status !== "canceled" && status !== "duplicate";
const sum = (counts) => counts.reduce((total, count) => total + count, 0);

// epicStanding is how the issues of an epic stand: issues, those that count, in the epic's order, and count, how many there are of
// each status (counts), of all that count, and of those that wait for a person (waitingCount). It is read from the epic's issues,
// all of them, or where they are too many for the page to list, from those read first and from the API's counts by status and agent.
export function epicStanding(all, groups = null) {
  const issues = all.filter(({ status }) => isCounted(status));
  const counts = {};
  if (groups) for (const { value, count } of groups) counts[value] = count;
  else for (const { status } of all) counts[status] = (counts[status] ?? 0) + 1;
  const waitingCount = groups ? sum(groups.flatMap((g) => g.groups ?? []).filter(({ value }) => value === "needs_you").map(({ count }) => count)) : issues.filter(waits).length;
  return { issues, counts, waitingCount, allCount: sum(Object.values(counts)), count: sum(Object.entries(counts).filter(([status]) => isCounted(status)).map(([, count]) => count)) };
}

const waits = (issue) => agentStateOf(issue.drive) === "needs_you";
const isAtWork = (issue) => ["planning", "working"].includes(agentStateOf(issue.drive));
const unbegunCount = ({ counts }) => (counts.backlog ?? 0) + (counts.todo ?? 0);

// statusOfIssues is the status that an epic's issues give it.
function statusOfIssues({ counts, count }) {
  if (!count) return "canceled";
  if (counts.delivered === count) return "delivered";
  if ((counts.delivered ?? 0) + (counts.merged ?? 0) === count) return "merged";
  if (counts.backlog === count) return "backlog";
  return (counts.backlog ?? 0) + (counts.todo ?? 0) === count ? "todo" : "in_progress";
}

const keyOf = (issue) => ({ words: issue.identifier, issue: issue.identifier });
const keysOf = (issues) => andParts(issues.map(keyOf));
const itsIssues = (count) => "its " + (count === 1 ? "one issue" : inWords(count) + " issues");
const isOrAre = (count) => (count === 1 ? "is" : "are");

// needs say what an issue waits for, by what its agent needs.
const needs = { approval: "a yes", answer: "an answer", resume: "a person" };

// askOf is what of the epic's issues needs somebody, in its tone: what waits for a person, for a viewer who may answer it (directs),
// else what is blocked. said are the issues that it is about; none where nothing does.
function askOf({ issues, counts, waitingCount }, directs) {
  const waiting = issues.filter(waits), blocked = issues.filter(({ status }) => status === "blocked"), blockedCount = counts.blocked ?? 0;
  if (directs && waitingCount) return { tone: "warning", said: waiting, parts: waitingCount === 1 && waiting.length ? [keyOf(waiting[0]), " waits for " + needs[waiting[0].drive.needs]] : [inWords(waitingCount) + (waitingCount === 1 ? " waits" : " wait") + " for a person"] };
  if (blockedCount) return { tone: "danger", said: blocked, parts: blockedCount === 1 && blocked.length ? blockedSays(blocked[0]) : [inWords(blockedCount) + " " + isOrAre(blockedCount) + " blocked"] };
  return null;
}
const blockedSays = (issue) => [keyOf(issue), " is blocked", ...(issue.blockedBy?.length ? [" by ", ...andParts(issue.blockedBy.map((key) => ({ words: key, issue: key })))] : [])];

// movesOf are sentences on the issues of a small epic that are on their way and that said doesn't hold, what most concerns its reader
// first: what an agent works on, what waits and is blocked, how far the others are, and which is next.
function movesOf({ issues }, said) {
  const left = issues.filter((issue) => issue.status !== "delivered" && !said.includes(issue)), working = left.filter(isAtWork), waiting = left.filter(waits), others = left.filter((issue) => !isAtWork(issue) && !waits(issue));
  const agents = [...new Set(working.map(({ assignee }) => assignee?.displayName ?? "An agent"))];
  const its = (name) => working.filter(({ assignee }) => (assignee?.displayName ?? "An agent") === name);
  const areAt = (status, words) => {
    const there = others.filter((issue) => issue.status === status);
    return there.length ? [[...keysOf(there), " " + isOrAre(there.length) + " " + words + "."]] : [];
  };
  const next = others.find(({ status }) => status === "backlog" || status === "todo");
  return [
    ...agents.map((name) => [name + " works on ", ...(its(name).length === left.length && left.length > 1 ? ["the other " + inWords(left.length)] : keysOf(its(name))), "."]),
    ...(waiting.length ? [[...keysOf(waiting), (waiting.length === 1 ? " waits" : " wait") + " for a person."]] : []),
    ...others.filter(({ status }) => status === "blocked").map((issue) => [...blockedSays(issue), "."]),
    ...areAt("in_review", "in review"), ...areAt("in_progress", "in progress"),
    ...(next ? [[keyOf(next), " is next" + (next.assignee ? "." : ", and nobody has it.")]] : []),
    ...areAt("merged", "merged"),
  ].slice(0, 2);
}

// countsSay says how many issues of a large epic are on their way, in one sentence.
function countsSay(standing) {
  const { counts } = standing, unbegun = unbegunCount(standing);
  const said = [[counts.in_progress, "is being built", "are being built"], [counts.in_review, "waits for a review", "wait for a review"], [unbegun, "hasn\u2019t started", "haven\u2019t started"]]
    .filter(([count]) => count).map(([count, one, several]) => inWords(count) + " " + (count === 1 ? one : several));
  return said.length ? [[capitalized(said.length > 1 ? said.slice(0, -1).join(", ") + (said.length > 2 ? "," : "") + " and " + said.at(-1) : said[0]) + "."]] : [];
}

// notBegun is what is said of an epic none of whose issues has started: who leads it, and which of them are planned.
function notBegun({ assignee }, { issues, counts, count }) {
  const lead = capitalized(count === 1 ? itsIssues(1) + " hasn\u2019t started" : "none of " + itsIssues(count) + " has started") + (assignee ? "." : ", and nobody leads it.");
  if (assignee?.isAgent) return { lead, rest: [[assignee.displayName + " is its lead by name."]] };
  const planned = counts.todo ?? 0, others = count - planned;
  if (!planned || !others) return { lead, rest: [[(count === 1 ? "It is " : "All are ") + (planned ? "planned." : "in the backlog.")]] };
  return { lead, rest: [[...(planned === 1 && issues.some(({ status }) => status === "todo") ? [keyOf(issues.find(({ status }) => status === "todo"))] : [capitalized(inWords(planned))]), " " + isOrAre(planned) + " planned, and the "
    + (others === 1 ? "other is" : "others are") + " in the backlog."]] };
}

// staySays says what became of the issues of an epic that a person canceled: nothing.
function staySays({ counts, count }) {
  const deliveredCount = counts.delivered ?? 0, others = count - deliveredCount;
  if (!count) return [];
  if (!deliveredCount) return [[capitalized(itsIssues(count)) + (count === 1 ? " stays as it is." : " stay as they are.")]];
  return [[capitalized(inWords(deliveredCount)) + " of its issues " + isOrAre(deliveredCount) + " delivered." + (others ? " The other " + (others === 1 ? "one stays as it is." : inWords(others) + " stay as they are.") : "")]];
}

// epicSentence is what an epic's page says of how far the epic is, from its issues (epicStanding) and its history (statusHistory):
// tone and lead, what is true first, ask, what needs somebody (askOf), rest, a sentence each, as parts, and foot, what the epic waits
// for. A part is words, or { words } with the key of the issue that they open. directs says that the viewer answers agents, and
// isWriter that they may change the epic. A duplicate says what any issue does (lib/sentences/issue.js issueSentence).
export function epicSentence(epic, standing, history, { directs = false, isWriter = false } = {}, now = new Date()) {
  const { status, assignee } = epic, { counts, count, allCount } = standing, current = history.at(-1), by = (current.move ? current.move.actor : epic.createdBy)?.displayName ?? "Someone since gone";
  const says = (lead, rest = [], { tone = "neutral", ask = null, foot = null } = {}) => ({ tone, lead, ask, rest, foot });
  if (status === "canceled") return current.move?.cause ? says("Canceled " + atWhen(current.at, now) + ",", [["as every issue in it was."]])
    : says("Canceled " + atWhen(current.at, now) + " by " + by + ".", staySays(standing), { foot: "It stays Canceled until a person changes it." });
  if (!allCount) return says("No issue yet.", [["An epic is as far as its issues are."]]);
  if (epic.statusOrigin === "hand" && status !== statusOfIssues(standing)) return says(({ ...leads, blocked: "Blocked", delivered: "Delivered" })[status] + " since " + sinceDay(current.at, now) + ".",
    [[by + (current.move ? " set it by hand." : " opened it so.") + " It holds until one of its issues moves."]]);
  if (status === "delivered") return says("Delivered " + atWhen(current.at, now) + ",", [[forTime(epic.createdAt, current.at) + " after it was opened. A new issue opens it again."]],
    { tone: "success", foot: count === 1 ? "Its one issue is live." : "All " + inWords(count) + " issues are live." });
  if (counts.delivered === count) return says(count === 1 ? "The one issue that you may see is delivered." : "All " + inWords(count) + " issues that you may see are delivered.", [["One that you may not see keeps the epic open."]]);
  const foot = !isWriter ? null : assignee?.isAgent ? "An agent starts nothing on an epic yet. Give its issues to agents, one by one." : "It is delivered once every issue is.";
  if (!count) return says("None of its issues is left to do.", [["Each is canceled, or a duplicate."]]);
  if (unbegunCount(standing) === count && !standing.issues.some((issue) => agentStateOf(issue.drive))) {
    const { lead, rest } = notBegun(epic, standing);
    return says(lead, rest, { foot });
  }
  const deliveredCount = counts.delivered ?? 0, ask = askOf(standing, directs);
  const lead = deliveredCount ? capitalized(inWords(deliveredCount)) + " of " + inWords(count) + " issues " + isOrAre(deliveredCount) + " delivered" : count === 1 ? "Its one issue isn\u2019t delivered" : "None of " + itsIssues(count) + " is delivered";
  return says(lead + (ask ? "," : "."), count > namedIssueCount ? countsSay(standing) : movesOf(standing, ask?.said ?? []), { ask, foot });
}
