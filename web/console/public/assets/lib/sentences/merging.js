// What becomes of a branch by the rules that main holds, as a repository's settings say it (pages/repo/settings.js): what
// a merge into main needs, and when Cobranch archives a branch. Both come from the API, which reads them from the
// /cobranch.yaml on main.

import { h } from "../dom.js";
import { andList, andParts, plural } from "../format.js";
import { countOf } from "./words.js";

// approvalsSaid is whose approvals a merge needs: how many, then those of the people and the agents that main names.
const approvalsSaid = ({ approvals, reviewers }) => [approvals ? countOf(approvals, "approval") : null, reviewers.length ? "the approval of " + andList(reviewers) : null].filter(Boolean);

// mainAsks is what main asks of a branch before it merges, as a clause: "main asks for green checks and one approval". Its
// merge queue and its resolved review comments, which main asks for in every repository until its file says otherwise, go
// without saying where there is more to say.
export function mainAsks({ annotations, reviews, linkedIssue }) {
  const approvalCount = reviews ? Math.max(reviews.approvals, reviews.reviewers.length) : 0;
  const asks = [annotations.length ? "green checks" : null, approvalCount ? countOf(approvalCount, "approval") : null, linkedIssue ? "an issue" : null].filter(Boolean);
  return "main asks for " + (asks.length ? andList(asks) : "nothing but its merge queue");
}

// shownCheckCount is how many of the checks that a merge needs are named before the rest is counted.
const shownCheckCount = 3;

// checksSaid is the checks that must pass: each by its name, or the first few of more than one more than that.
function checksSaid(names) {
  const isAll = names.length <= shownCheckCount + 1, named = (isAll ? names : names.slice(0, shownCheckCount)).map((name) => h("code", {}, name));
  return [...andParts(isAll ? named : [...named, names.length - shownCheckCount + " more checks"]), " to pass"];
}

// isSet is whether main's file is known to set something of these rules, so that it is there to link: the API answers the
// same for a repository without one as for one whose file leaves them all as they are.
const isSet = ({ annotations, reviews, linkedIssue, resolvedThreads }, policy) => annotations.length > 0 || !!reviews || linkedIssue || !resolvedThreads
  || !!policy && (policy.mergedAfterSeconds !== 0 || policy.inactiveAfterSeconds !== undefined);

// mergeWords says what a merge into main needs, by main's requirements, in parts of a sentence.
export function mergeWords(requirements, policy) {
  const { annotations, reviews, linkedIssue, resolvedThreads } = requirements;
  const needs = [annotations.length ? checksSaid(annotations) : null, ...(reviews ? approvalsSaid(reviews) : []), linkedIssue ? "an issue" : null, resolvedThreads ? "its review comments resolved" : null].filter(Boolean);
  const said = ["A merge into ", h("code", {}, "main"), ...(needs.length ? [" needs ", ...andParts(needs).flat(), ", and goes through the merge queue."] : [" goes through the merge queue, and needs nothing else."])];
  return isSet(requirements, policy) ? said : [...said, " A ", h("code", {}, "cobranch.yaml"), " on main can ask for checks, approvals and an issue too."];
}

// waitSaid is how long a policy waits, as the file has it: in days, or in hours where they aren't whole days.
export const waitSaid = (seconds) => (seconds % 86400 ? plural(seconds / 3600, "hour") : plural(seconds / 86400, "day"));

// archiveWords says what becomes of a branch by the repository's archive policy, none where the API answered none, then who
// decides that and what a merge needs: file, a link to main's file, where that is known to say so.
export function archiveWords(requirements, policy, file) {
  if (!policy) return null;
  const { mergedAfterSeconds: merged, inactiveAfterSeconds: inactive } = policy;
  const isKept = merged === undefined, idle = inactive === undefined ? "" : ", and one that nothing happened on for " + waitSaid(inactive) + " is " + (isKept ? "archived" : "too");
  const said = "A branch that merged " + (isKept ? "stays" : "is archived " + (merged ? waitSaid(merged) + " later" : "at once")) + idle + ".";
  return isSet(requirements, policy) ? [said, " ", file, " on main decides both."] : [said];
}
