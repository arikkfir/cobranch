// What a repository's Branches say (pages/repo/branches.js): how main stands and what waits on the way to it, what each branch
// brings and waits for, and what became of the archived ones.

import { autoMergedFor, autoMergedHow } from "../automerge.js";
import { andList, capitalized, fromNow, monthDay, plural } from "../format.js";
import { candidateWords, ejectedWhy, timeoutWords } from "../mergequeue.js";
import { waitSaid } from "./merging.js";
import { mainStanding } from "./repository.js";
import { landedWords, movingWords } from "./today.js";
import { inWords, opening } from "./words.js";

// onItsWay says how many branches the merge queue holds, and how many wait for the viewer; it is empty where neither does.
function onItsWay({ queuedCount = 0, needsViewerCount = 0 }) {
  const queued = queuedCount ? opening(queuedCount, "branch", "branches") + (queuedCount === 1 ? " is next in the queue" : " are in the queue") : "";
  const needs = needsViewerCount ? inWords(needsViewerCount) + (queued ? "" : needsViewerCount === 1 ? " branch" : " branches") + (needsViewerCount === 1 ? " waits" : " wait") + " for you" : "";
  return queued || needs ? capitalized([queued, needs].filter(Boolean).join(", and ")) + "." : "";
}

// branchesNow is what Branches open with, as a Lead sentence takes it, for how the repository stands: how main does, then where
// it runs and what is on its way to it.
export function branchesNow({ main, branches }) {
  const rest = (...words) => [words.filter(Boolean).join(" ")];
  if (!main.commit) return ["main has no commits yet.", rest("The first merge starts it.", onItsWay(branches))];
  const { title, note, tone } = mainStanding(main), state = title.match(/^main is (.+)$/)?.[1];
  return [state ? ["main is ", { words: state, tone }, "."] : title + ".", rest(note + ".", onItsWay(branches))];
}

// branchWords say how branch b stands, in its status, its tone and its icon, and what it waits for, or where its merge runs.
// need is why it waits for the viewer, if it does.
export function branchWords(b, need) {
  if (b.status === "merged") return landedWords(b.stops);
  const words = movingWords(b), says = saysOf(b, need, words.says), isWaiting = b.autoMerge && !b.autoMerge.queue && b.status !== "ready";
  return { ...words, says: says + (isWaiting ? ". Merges by itself" : "") };
}
function saysOf({ autoMerge, autoMergeEnded, stops }, need, says) {
  if (autoMerge?.queue?.candidate) return "First in line, at test as " + candidateWords(autoMerge.queue.candidate);
  if (stops.at === "queue" && stops.queue?.state === "failed" && autoMergeEnded) return "Taken out: " + ejectedWhy(autoMergeEnded);
  return need === "review" ? "Needs your review" : says;
}

// branchBrings is what branch b brings and when it moved, or who merged it.
export function branchBrings(b) {
  const { push, queue } = b.stops, at = fromNow(push.pushedAt ?? b.updatedAt);
  if (b.status === "merged") return (queue?.mergedBy ? queue.mergedBy.displayName + " merged it " : "Merged ") + fromNow(queue?.mergedAt ?? b.updatedAt);
  if (push.commitCount === undefined) return "Pushed " + at;
  return (push.commitCount ? plural(push.commitCount, "commit") : "No commits yet") + " · " + at;
}

// quietBranches says how many branches the list leaves out, for nobody pushed to them for a week, and hideQuiet that it shows
// them.
export const quietBranches = (count) => count.toLocaleString() + (count === 1 ? " more branch" : " more branches") + ", quiet for a week or longer";
export const hideQuiet = "Hide the quiet ones";

// kept are what the first filter of the list says of the branches that it keeps, by its value.
const kept = { needs: "waits for you", agents: "is an agent\u2019s", yours: "is yours" };

// noBranchMatches says what the filters of the list look for, when they leave none: which branches, those in a status, and a part
// of their names.
export function noBranchMatches({ show, status, words }) {
  const clauses = [kept[show], status && "is " + status, words && "has \u201c" + words + "\u201d in its name"].filter(Boolean);
  return "No branch " + andList(clauses) + ".";
}

// queueLimit says how long the merge queue tests one branch before it takes it out, and is empty for a main without a queue.
export const queueLimit = ({ mergeQueue }) => (mergeQueue ? "The queue takes out a branch that it can\u2019t merge within " + timeoutWords(mergeQueue.timeoutSeconds) + "." : "");

// archivesWhen says when a branch is archived, by the repository's archive policy, or that it has one, for who can't read it.
export function archivesWhen(policy) {
  if (!policy) return "A branch is archived when its repository\u2019s rules say so, or when someone archives it.";
  const { mergedAfterSeconds: merged, inactiveAfterSeconds: inactive } = policy;
  const cobranch = [merged === undefined ? "" : merged ? waitSaid(merged) + " after it merges" : "as soon as it merges", inactive === undefined ? "" : "after " + waitSaid(inactive) + " with nothing new"].filter(Boolean);
  return "A branch is archived " + [...cobranch, "when someone archives it"].join(", or ") + ".";
}
export const archiveKeeps = "It keeps its description, conversation, reviews and runs, and its number still finds it.";

// archivedWords say what became of archived branch b: whether it merged, and for whom, and who archived it.
export function archivedWords(b) {
  const holder = autoMergedFor(b), by = b.archivedBy ? "archived by " + b.archivedBy.displayName : "archived";
  if (b.merged) return "Merged into main" + (holder ? " " + autoMergedHow(b) + ", for " + holder.displayName : b.merge?.by ? " by " + b.merge.by.displayName : "") + " · " + by;
  return ["Never merged", b.aheadCount ? plural(b.aheadCount, "commit") : "", by].filter(Boolean).join(" · ");
}

// archivedCaption is how many branches are archived, for the choice that shows them, and olderOnes how many the list has yet to
// show, where that is known.
export const archivedCaption = (count) => (count ? count.toLocaleString() + " archived" : "Archived");
export const olderOnes = (count) => (count > 0 ? count.toLocaleString() + (count === 1 ? " older one" : " older ones") : "Older ones");

// daysChosen says which days the archive's filter keeps, each as a date input has it, such as 2026-12-01.
export function daysChosen(from, to) {
  const said = (day) => monthDay(day + "T00:00:00");
  if (from && to) return from === to ? said(from) : said(from) + " to " + said(to);
  return from ? "Since " + said(from) : to ? "Until " + said(to) : "Any time";
}

// noArchivedMatch says how many archived branches the filters leave out.
export const noArchivedMatch = (count) => (count ? "Clear the filters to see " + (count === 1 ? "the one there is" : "all " + count.toLocaleString()) + "." : "Clear the filters to see them all.");
