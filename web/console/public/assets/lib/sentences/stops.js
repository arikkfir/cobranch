// What a branch says of its way from its push to where its merge runs (BranchStops): a few words under each of its six
// stops, and one line for a list.

import { calendarDay, capitalized, plural, when } from "../format.js";
import { ordinal } from "../mergequeue.js";

// momentOf is when something happened, as a line that also says what did: the time today, else the date.
const momentOf = (at, now) => (calendarDay(new Date(at)) === calendarDay(now) ? new Date(at).toLocaleTimeString(undefined, { timeStyle: "short" }) : when(at));

// inLine is a place in the merge queue: First in line, 12th in line.
const inLine = (position) => (["First", "Second", "Third"][position - 1] ?? ordinal(position)) + " in line";

// failedChecks names the check that failed, or counts them.
const failedChecks = ([name, ...others]) => (others.length ? plural(others.length + 1, "check") + " failed" : name + " failed");

// environmentsOf names the one environment there is, or counts them.
const environmentsOf = ([first, ...others]) => (others.length ? plural(others.length + 1, "environment") : capitalized(first.name));

const pushNote = ({ state, commitCount, issueMissing, conflicting }) => {
  if (conflicting) return "Conflicts with main";
  if (issueMissing) return "No linked issue";
  if (state === "running") return "Processing";
  if (state === "not_started") return "Nothing pushed";
  return commitCount === undefined ? "Pushed" : plural(commitCount, "commit");
};

const checksNote = ({ state, count, passedCount, requiredCount, requiredPassedCount, failedNames }) => {
  if (state === "failed") return failedChecks(failedNames);
  if (state === "skipped") return "No checks";
  if (state === "not_started") return requiredCount ? "Not reported yet" : "On every push";
  return state === "done" && requiredCount && passedCount < count ? requiredPassedCount + " required passed" : passedCount + " of " + count + " passed";
};

const previewNote = ({ state, tornDown }) =>
  tornDown ? "Torn down" : { not_started: "Not delivered yet", running: "Delivering", waiting: "Paused", failed: "Delivery failed", done: "Delivered", skipped: "No preview" }[state];

const reviewNote = ({ state, approvalCount, requiredCount, openThreadCount, by }) => {
  if (state === "failed") return "Changes requested";
  if (state === "running") return (by ? by.displayName : "An agent") + " is reading";
  if (state === "not_started") return "Not asked yet";
  if (state === "skipped") return "Not required";
  if (state === "waiting") {
    if (approvalCount < requiredCount) return approvalCount ? approvalCount + " of " + plural(requiredCount, "approval") : "Needs a review";
    return openThreadCount ? plural(openThreadCount, "open comment") : "Needs a review"; // by a reviewer whom its base names
  }
  if (approvalCount > 1) return plural(approvalCount, "approval");
  return approvalCount && by ? "Approved by " + by.displayName : "Reviewed";
};

const queueNote = (queue) => {
  if (!queue) return "After the review"; // a visitor's, who doesn't read the queue
  const { state, autoMergeOn, position, mergedBy } = queue;
  if (state === "running") return position ? inLine(position) : "Joining the queue";
  if (state === "not_started") return autoMergeOn ? "Merges by itself" : "After the review";
  if (state === "done") return mergedBy ? "Merged by " + mergedBy.displayName : "Merged";
  return { waiting: "Ready to merge", failed: "Taken out", skipped: "Not merged" }[state];
};

const liveNote = ({ state, environments, since }, isMerged, now, wasArchived) => {
  if (wasArchived) return "Not merged";
  if (state === "skipped") return isMerged ? "Not delivered anywhere" : "Nothing follows main";
  if (state === "done") return since ? environmentsOf(environments.length ? environments : [{ name: "live" }]) + ", " + momentOf(since, now) : "Delivered";
  return { not_started: "After the merge", running: "Delivering", waiting: "Paused", failed: "Delivery failed" }[state];
};

// stopNotes are the words under each of a branch's stops, by the stop's name.
export const stopNotes = ({ at, push, checks, preview, review, queue, live }, now = new Date()) => ({
  push: pushNote(push), checks: checksNote(checks), preview: previewNote(preview), review: reviewNote(review), queue: queueNote(queue), live: liveNote(live, at === "live", now, queue?.state === "skipped") });

// lines are what a branch waits for at each stop, by how the stop stands.
const lines = {
  push: ({ push }) => (push.conflicting ? "Conflicts with main" : push.issueMissing ? "Needs a linked issue" : push.state === "running" ? "Processing" : "No commits ahead of main"),
  checks: ({ checks }) => ({ failed: () => failedChecks(checks.failedNames), running: () => "Checks running, " + checks.requiredPassedCount + " of " + checks.requiredCount }[checks.state] ?? (() => "Waits for its checks"))(),
  preview: ({ preview }) => ({ running: "Its preview is on its way", waiting: "Its preview is paused", failed: "Its preview failed" }[preview.state] ?? "Waits for its preview"),
  review: ({ review }) => reviewNote(review) + (review.state === "running" ? " it" : ""),
  queue: ({ queue }) => ({ running: queueNote(queue), failed: "Taken out of the merge queue" }[queue?.state] ?? "Every requirement is met"),
  live: ({ live }, now) => ({ done: live.since ? "Live since " + momentOf(live.since, now) : "Merged and live", running: "Merged, on its way to live", waiting: "Merged, its delivery is paused", failed: "Merged, its delivery failed" }[live.state] ?? "Merged"),
};

// stopsLine is how far a branch got, in one line: what it waits for at the stop it stands at.
export const stopsLine = (stops, now = new Date()) => (stops.queue?.state === "skipped" ? "Archived without a merge" : lines[stops.at](stops, now));

// issueStopNotes are the words under the stop that an issue stands at, by what its agent needs a person for.
export const issueStopNotes = { approval: "The plan waits for you", answer: "Its question waits for you", resume: "It waits for you to go on" };
