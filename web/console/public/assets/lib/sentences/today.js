// What Today says (pages/org/index.js): the sentence it opens with, why each branch and each issue waits for the viewer, how
// what moves and what landed stands, what each agent is on, and what the viewer answered.

import { hiddenTask } from "../agent.js";
import { branchStatuses } from "../branchdata.js";
import { andList, capitalized, clock, money, plural } from "../format.js";
import { isTakenOut, shownStatus } from "../mergequeue.js";
import { latestReviews } from "../reviewerdata.js";
import { plainSubject } from "../subjectline.js";
import { firstLine, needWords, planTask, workTitle } from "./agents.js";
import { stopsLine } from "./stops.js";
import { countOf, inFigures, opening, sentence, sentences, unstopped } from "./words.js";

const firstNameOf = (displayName) => displayName.trim().split(/\s+/)[0];

// greeting greets whoever goes by displayName, by their first name, as the hour of now has it.
export function greeting(displayName, now = new Date()) {
  const hour = now.getHours(), part = hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "afternoon" : "evening";
  return "Good " + part + ", " + firstNameOf(displayName);
}

// mainWords say how main stands somewhere, the worst first.
const mainWords = { failed: "main\u2019s delivery failed", unhealthy: "main is unwell", delivering: "main is on its way live", live: "main is live" };

// mainStanding says how main stands across mains, those of the repositories that the viewer reads: state is the worst of
// them, words what to say of it, with where, unless it is so everywhere, and repositories the slugs of those it is so in. It
// is null where nothing follows main anywhere.
export function mainStanding(mains) {
  const followed = mains.filter(({ main }) => mainWords[main.state]);
  const state = Object.keys(mainWords).find((one) => followed.some(({ main }) => main.state === one));
  if (!state) return null;
  const repositories = followed.filter(({ main }) => main.state === state).map(({ repository }) => repository);
  const where = repositories.length === followed.length ? "" : " in " + (repositories.length > 2 ? countOf(repositories.length, "repository", "repositories") : andList(repositories));
  return { state, words: mainWords[state] + where, repositories };
}

// todayNow is what Today opens with: how many things need the viewer, then what goes on without them, in parts: the agents at
// work, or else the branches that move, before how main stands, in words of its own (standing), such as a link.
export function todayNow({ needCount, workingCount, movingCount }, standing) {
  const now = needCount ? opening(needCount, "thing") + (needCount === 1 ? " needs you." : " need you.") : "Nothing needs you.";
  const agents = workingCount ? countOf(workingCount, "agent") + (workingCount === 1 ? " is" : " are") + " at work" : "";
  const branches = movingCount ? countOf(movingCount, "branch", "branches") + (movingCount === 1 ? " moves" : " move") + " without you" : "";
  const works = capitalized((needCount ? agents || branches : branches || agents) || "nothing " + (needCount ? "else moves" : "moves"));
  return [now, standing ? [works + ", and ", standing, "."] : [works + "."]];
}

// approvers are the names of those who approve a branch's head, by the latest review of each.
const approvers = ({ commit }) => latestReviews(commit?.reviews).filter((review) => review.state === "approved" && review.reviewer).map((review) => review.reviewer.displayName);

// readyWords say why a branch that is ready may merge: its checks, then who approves it.
function readyWords(b) {
  const { checks, review } = b.stops, names = approvers(b);
  const passed = checks.state !== "done" ? "" : checks.passedCount < checks.count ? "every required check passed" : checks.count === 1 ? "its check passed" : "every check passed";
  const approved = names.length ? andList(names) + (names.length === 1 ? " approves" : " approve") : review.approvalCount ? countOf(review.approvalCount, "approval") + (review.approvalCount === 1 ? " is" : " are") + " in" : "";
  const clauses = [passed, approved].filter(Boolean);
  return clauses.length ? capitalized(andList(clauses, ", and ")) + "." : "";
}

// broughtWords are what a branch brings, by its stops and, once they are read, the counts of its diff.
export function broughtWords({ push }, counts) {
  const lineCount = counts ? counts.additions + counts.deletions : 0;
  const changed = lineCount ? inFigures(lineCount, "line") + " changed in " + inFigures(counts.fileCount, "file") : counts?.fileCount ? inFigures(counts.fileCount, "file") + " changed" : "";
  const brought = [push.commitCount ? plural(push.commitCount, "commit") : "", changed].filter(Boolean).join(", ");
  return brought && brought + ".";
}

// failedWords name the check that failed, or count them.
const failedWords = (names) => (names.length === 1 ? "Its check " + names[0] : opening(names.length, "check"));

// blockedWords say what holds back a branch that the viewer wrote, by the stop it stands at, and what to do about it.
function blockedWords(b) {
  const { at, push, checks, review } = b.stops, comments = b.checks.find((check) => check.kind === "threads" && !check.met), conflict = b.checks.find((check) => check.kind === "conflict");
  const missingCount = review.requiredCount - review.approvalCount;
  if (at === "push" && push.conflicting) return ["It conflicts with main.", "Merge main into it, resolve " + (conflict?.paths.length === 1 ? conflict.paths[0] : countOf(conflict?.paths.length ?? 2, "file")) + ", and push."];
  if (at === "push" && push.issueMissing) return ["It has no linked issue.", "Main takes no branch without one."];
  if (at === "checks" && checks.state === "failed") return [failedWords(checks.failedNames) + " failed.", "The fix is yours."];
  if (at === "checks") return ["A check that main asks for has not reported."];
  if (at === "review" && review.state === "failed") return [(review.by ? review.by.displayName : "A reviewer") + " asked for changes.", comments ? opening(comments.count, "comment") + (comments.count === 1 ? " is" : " are") + " open." : ""];
  if (at === "review" && missingCount > 0) return ["It needs " + (missingCount === 1 ? "an approval" : countOf(missingCount, "approval")) + (review.approvalCount ? " more." : "."), "Yours doesn\u2019t count on what you wrote."];
  if (at === "review" && comments) return [opening(comments.count, "comment") + (comments.count === 1 ? " waits" : " wait") + " for an answer."];
  return [stopsLine(b.stops) + "."];
}

// takenOutWords say why the merge queue took branch b out. A message that starts with b's name keeps the name as it is.
function takenOutWords({ name, autoMergeEnded, stops }) {
  const message = stops.queue.message ?? "";
  if (autoMergeEnded?.annotation) return "Its check " + autoMergeEnded.annotation + " failed with main merged in.";
  return name && message.startsWith(name) ? unstopped(message) + "." : sentence(message);
}

// branchNeed says why branch b waits for the viewer, whose need is fix, review or merge: what it needs, in a tone, more on
// that, and the word of the button that leads to it, or does it. counts are its diff's, once they are read.
export function branchNeed(b, need, counts = null) {
  if (need !== "review" && isTakenOut(b.stops)) return { needs: "Taken out of the merge queue.", tone: "danger", more: takenOutWords(b), act: "See why" };
  if (need === "merge") return { needs: "Ready, and yours to merge.", tone: "success", more: readyWords(b), act: "Merge" };
  if (need === "review") return { needs: "It waits for your review.", tone: "warning", more: broughtWords(b.stops, counts), act: "Review" };
  const [needs, more = ""] = blockedWords(b);
  return { needs, tone: "danger", more, act: { checks: "See the check", review: "See the review" }[b.stops.at] ?? "Open" };
}

// issueNeed says why an issue waits for the viewer, as branchNeed does of a branch: what its agent needs. question is what
// the agent asked, in Markdown, where it did.
export function issueNeed({ issue, question }) {
  const name = issue.assignee?.displayName ?? "Its agent", asked = plainSubject(firstLine(question));
  switch (issue.drive.needs) {
    case "approval": return { needs: name + "\u2019s plan waits for your yes.", tone: "ai", more: "Nothing starts before it.", act: "Read the plan" };
    case "answer": return { needs: name + (asked ? " asks you:" : " asked you a question."), tone: "ai", more: asked ? "\u201c" + asked + "\u201d" : "It waits for the answer.", act: "Answer it" };
  }
  return { needs: name + " stopped before the work was done.", tone: "warning", more: "It goes on once you say so.", act: "See why" };
}

// mentionWords say where a mention of the viewer is: on, what its message is on, whether that is in code type (isCode), such as
// an issue's key, and about, a few more words on which one it is; and says, the message's line that mentions them.
export function mentionWords({ issue, branch, delivery, text }) {
  const [on, about, isCode] = issue ? [issue.identifier, plainSubject(issue.title), true] : delivery ? ["delivery " + delivery.number, "to " + delivery.target, false] : ["#" + branch.number, branch.name, true];
  return { on, about, isCode, says: plainSubject(text) };
}

// movingWords say how a branch that moves stands: its status as the design system draws it (lib/branchdata.js), and what it
// waits for.
export function movingWords(b) {
  const { word, tone, icon: glyph } = branchStatuses[shownStatus(b)];
  return { word, tone, glyph, says: stopsLine(b.stops) };
}

// landedWords say where a branch that merged runs, by its stops, as movingWords say how one stands that didn't yet.
export function landedWords({ live }) {
  const where = live.environments?.length ? andList(live.environments.map(({ name }) => name)) : "";
  const merged = (says) => ({ word: "Merged", tone: "merged", glyph: "git-merge", says });
  switch (live.state) {
    case "done": return merged("Live" + (where ? " in " + where : "") + (live.since ? " since " + clock(live.since) : ""));
    case "running": return merged("On its way" + (where ? " to " + where : " live"));
    case "waiting": return merged("Its delivery is paused");
    case "failed": return { ...merged("Its delivery failed"), tone: "danger", glyph: "circle-x" };
  }
  return merged("Nothing follows main here");
}

// keyOf is what a task or an issue is about in a word: an issue's key, or a branch's number.
const keyOf = ({ task, issue }) => (issue ?? task?.issue)?.identifier ?? (task?.branchNumber ? "#" + task.branchNumber : "");

// taskWords say what an agent does as it works on task, which is about about: a task at a commit that somebody assigned is a
// review of it, and one that talks in a chat an answer.
function taskWords(task, about) {
  if (task.private) return hiddenTask(task) ? "on a private task" : "answers you";
  if (/chat$/.test(task.kind)) return "answers on " + about;
  if (task.kind === "job") return "runs a job";
  if (task.sha && about) return "reads " + about;
  return planTask(task) ? "plans " + about : about ? "on " + about : workTitle(task);
}

// chipWords say what an agent is on, in a few words after its name, from where it stands (lib/agentstanding.js standingOf).
// reviews is whether it reads pushes by itself.
export function chipWords({ state, task, issue }, reviews = false) {
  const about = keyOf({ task, issue });
  switch (state) {
    case "working": return taskWords(task, about);
    case "needs_you": return "waits on " + (about || "an answer");
    case "queued": return about ? "starts " + about + " next" : "starts soon";
    case "paused": return "paused on " + about;
    case "asleep": return issue.kind === "epic" ? "asleep, leads " + about : "asleep on " + about;
  }
  return reviews ? "reads new pushes" : "free";
}

// spentWords say what the task that an agent is on spent, of its cap where it has one.
export const spentWords = ({ spentUSD, cap }) => money(spentUSD) + (cap ? " of the " + money(cap) + " it may spend" : " spent, with no cap");

// besidesWords say what else an agent has, beside what it is on: the issues it holds, and what one of them waits for.
export function besidesWords({ state, heldCount, queuedCount, waiting, issue }) {
  const laterCount = state === "queued" ? queuedCount - 1 : queuedCount;
  const holds = heldCount ? "It holds " + countOf(heldCount, "issue") + "." : "", queued = laterCount ? opening(laterCount, "task") + (laterCount === 1 ? " waits" : " wait") + " for it." : "";
  return sentences(holds, queued, waiting && waiting !== issue && needWords[waiting.drive.needs] + ", on " + waiting.identifier + ".");
}

// moreAgents says how many agents Today leaves out.
export const moreAgents = (count) => count.toLocaleString() + " more";

// answeredToday says what the viewer answered since the day began, once nothing waits for them, or nothing where they
// answered nothing.
export function answeredToday({ reviewCount, planCount, questionCount, mergedBranchCount }) {
  const done = [[reviewCount, "review"], [planCount, "plan"], [questionCount, "question"], [mergedBranchCount, "merge"]].filter(([count]) => count).map(([count, one]) => countOf(count, one));
  return done.length ? "You answered everything since this morning: " + andList(done) + "." : "";
}

// welcome is what a new organization opens with, for whoever goes by displayName; brings is whether they may make its first
// repository.
export const welcome = (orgName, displayName, brings) => ["Welcome to " + orgName + ", " + firstNameOf(displayName) + ".",
  brings ? "Nothing moves yet. Bring some code, and its first push draws the line everything here follows." : "Nothing moves here yet. What you may read shows once somebody gives you a role in a repository."];

// firstStops are the notes under the six stops of a branch, before there is one.
export const firstStops = { push: "The first one makes main", checks: "Jobs cobranch.yaml names", preview: "The branch, running", review: "People and agents", queue: "One at a time", live: "Where main runs" };
