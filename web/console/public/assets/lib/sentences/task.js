// What a task's page says (lib/task.js): how the task stands, the sentences on where it came from and how long it worked, and
// what its Notice tells of what it waits for or how it ended. who, key, branch, run, job and commit draw what a sentence
// names, and are their names by default.

import { plainText } from "../ansi.js";
import { cantStart, capitalized, shortSHA, startProblemText } from "../format.js";
import { nth } from "./agent.js";
import { forTime } from "./words.js";

const names = { who: (principal) => principal.displayName, key: (issue) => issue.identifier, branch: (t) => (t.branchNumber ? "#" + t.branchNumber : t.branch), run: (t) => "#" + t.run,
  job: (principal) => principal.displayName, commit: (t) => shortSHA(t.sha) };

// sentence is words as one: with a capital, and an end.
const sentence = (words) => capitalized(words.trim()).replace(/([^.!?\u2026])$/, "$1.");
// inside is words that go on within a sentence: without a capital, but for a name's.
const inside = (words) => words.replace(/^(?:The|Its?|An?|No)\b/, (first) => first.toLowerCase());

// startsItself says whether Cobranch started t by itself, as it does a review: such a task names its own agent as who
// assigned it.
export const startsItself = (t) => t.assignedBy?.id === t.agent.id;
// mayPush says whether t may have pushed: it started, in a repository, and not at a commit, as a review and a job's run do.
export const mayPush = (t) => Boolean(t.startedAt && t.repositorySlug && !t.sha && t.kind !== "plan");
const pushed = "What it pushed stays on its branch.";

// taskStands is how t stands, in a word and its tone. directs is whether the viewer may answer an agent, so that a task
// that asked something needs them.
export function taskStands(t, directs) {
  if (cantStart(t)) return { word: "Can\u2019t start", tone: "warning" };
  if (t.state === "failed" && t.capReached) return { word: "Ended at its cap", tone: "danger" };
  if (t.state === "waiting") return { word: directs ? "Needs you" : "Waits", tone: "warning" };
  const [word, tone] = { queued: ["Queued", "neutral"], running: ["Working", "ai"], succeeded: ["Finished", "success"], failed: ["Failed", "danger"], cancelled: ["Cancelled", "neutral"] }[t.state] ?? [capitalized(t.state), "neutral"];
  return { word, tone };
}

// taskOrigin says, in parts, where t came from: the issue it works on, and who assigned that; the run whose task it is; the
// branch it reviews; the conversation it was asked for in; or who gave it.
export function taskOrigin(t, draw = {}) {
  const { who, key, branch, run, job } = { ...names, ...draw }, giver = t.assignedBy ? who(t.assignedBy) : "Someone since gone";
  if (t.private) return ["You asked for it in private, so only you read it."];
  if (t.kind === "job") return ["The task of ", ...(t.run ? ["run ", run(t)] : ["a run that is gone"]), ...(t.assignedBy ? [", which the job ", job(t.assignedBy), " started."] : ["."])];
  if (t.kind === "review") return ["A review of ", ...(t.branch ? [branch(t)] : ["a branch that is gone"]), "."];
  if (t.kind === "issue_chat") return [giver, " asked for it in the chat of ", t.issue ? key(t.issue) : "an issue that is gone", "."];
  if (t.kind === "chat") return [giver, " asked for it in ", ...(t.branch ? ["the chat of ", branch(t)] : ["a conversation"]), "."];
  if (t.issue) return ["Its " + nth(t.issue.taskIndex) + " task on ", key(t.issue), ...(t.assignedBy && !startsItself(t) ? [", which ", giver, " assigned"] : []), "."];
  return [giver, " gave it this task", ...(t.branch ? [" on ", branch(t)] : t.repositorySlug ? [" in " + t.repositorySlug] : []), "."];
}

// taskTime says, in parts, how long t has waited; how long it worked, and at which commit; or when it started, for one that
// waits for an answer, since nothing says how long it did. Then what its pod waits for, until its Notice says that: also
// that of a task that started, whose pod may wait again.
export function taskTime(t, { commit = names.commit } = {}, now = Date.now()) {
  const reason = t.startProblem && !cantStart(t) ? plainText(t.startProblem.reason) : "", ending = reason ? ". " + sentence(reason) : ".";
  if (t.state === "queued") return ["It has waited for " + forTime(t.createdAt, now) + (reason ? ": " + inside(reason) : "") + "."];
  if (!t.startedAt) return ["It never started."];
  if (t.state === "waiting") return ["It started " + forTime(t.startedAt, now) + " ago" + ending];
  return ["It " + (t.state === "running" ? "has worked" : "worked") + " for " + forTime(t.startedAt, t.endedAt ?? now), ...(t.sha ? [" at ", commit(t)] : []), ending];
}

// taskNotice is what the Notice of t's page says, its tone, its title and its text in parts: that its pod can't start, that it
// asked a question, what it did, why it failed, or who ended it and why. It is null where there is nothing to say. asked is
// true for a question, whose text goes with the way to answer it. What a task that finished says is its summary, which its
// page draws.
export function taskNotice(t, draw = {}, now = Date.now()) {
  const { who, key, branch } = { ...names, ...draw }, stays = mayPush(t) ? [pushed] : [];
  const text = (...sentences) => sentences.filter(Boolean).join(" ");
  if (cantStart(t)) return { tone: "warning", title: "It can\u2019t start yet", text: startProblemText(t.startProblem, now) };
  if (t.state === "waiting") return { tone: "warning", title: "It waits for an answer", asked: true, text: t.private ? "It asked in your private conversation, and goes on once you answer."
    : ["It asked in ", ...(t.issue ? ["the chat of ", key(t.issue)] : t.branch ? ["the chat of ", branch(t)] : ["its conversation"]), ", and goes on once somebody answers."] };
  if (t.state === "succeeded") return t.summary ? { tone: "success", title: "Finished", text: t.summary } : null;
  if (t.state === "failed") return { tone: "danger", title: t.capReached ? "It ended at its cap" : "It failed", text: text(t.reason && sentence(t.reason), ...stays) };
  // Whoever ends a task gives no reason, which the API records as "Cancelled".
  const why = t.reason && t.reason.toLowerCase() !== "cancelled" ? sentence(t.reason) : "";
  if (t.state === "cancelled") return { tone: "neutral", title: t.cancelledBy ? [who(t.cancelledBy), " ended it"] : "It was cancelled", text: text(why, ...stays) };
  return null;
}

// endingWords are what ending t, once asked, does.
export const endingWords = (t) => t.agent.displayName + " stops where it is. " + (mayPush(t) ? "What it pushed stays on its branch, and its transcript stays here." : "Its transcript stays here.");
