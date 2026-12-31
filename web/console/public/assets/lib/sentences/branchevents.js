// What happened to a branch, in sentences, as its activity says it (lib/branchevents.js). A sentence is its parts in their order:
// words, { code } for what reads as code, { commit } for a commit's SHA, { run, words } for a job's run by its number,
// { delivery, words } for a delivery, { issue } for an issue's key, and { principal } for whoever else it names.

import { autoMergeOffParts } from "../automerge.js";
import { plural } from "../format.js";

const main = { code: "main" };
// at names the commit of an event after words, for one that has it.
const at = (words, sha) => (sha ? [words, { commit: sha }] : []);

// eventParts are what e, an event of a branch, did, after the name of who did it (whoDid), or, where nobody is named, all of
// it. isMain is for the default branch, which nobody opened.
export function eventParts(e, { isMain = false } = {}) {
  const says = eventWords[e.kind];
  return says ? [says(e, isMain)].flat() : [e.kind];
}

// namesNobody are the kinds of events that tell what happened with no word of who did it: Cobranch did, or what the sentence
// starts with, a job or a delivery.
const namesNobody = ["branch.delivered", "branch.conflicted", "run.ended", "check.ended", "delivery.started", "delivery.ended"];
const isOwnDeed = ({ kind, actor, archiveCause, autoMerge }) => namesNobody.includes(kind) || (kind === "branch.description_changed" && !actor) || ["merged", "inactive"].includes(archiveCause)
  || (kind === "auto_merge.changed" && !["on", "taken_over"].includes(autoMerge.action) && autoMerge.reason !== "turned_off");
// whoDid is whom e names first: { principal }, who did it, { name }, someone since gone, or nobody.
export const whoDid = (e) => (isOwnDeed(e) ? null : e.actor ? { principal: e.actor } : { name: "Someone since gone" });

// eventMark is what stands for e at the head of its line: the icon, glyph, and tone, of what went well or didn't.
export function eventMark({ kind, push, run, check, delivery, autoMerge }, { isMain = false } = {}) {
  const ended = run?.state ?? check?.status ?? (kind === "delivery.ended" ? delivery.state : null);
  if (["failed", "cancelled"].includes(ended)) return ended === "failed" ? { glyph: "circle-x", tone: "danger" } : { glyph: "ban", tone: null };
  if (delivery) return { glyph: "rocket", tone: ended === "succeeded" ? "success" : null };
  if (["succeeded", "successful"].includes(ended)) return { glyph: "check", tone: "success" };
  if (["refused", "ejected"].includes(autoMerge?.reason) || autoMerge?.action === "unqueued") return { glyph: "circle-x", tone: "danger" };
  if (kind === "branch.pushed" && opens(push, isMain)) return { glyph: "git-branch", tone: null };
  return { glyph: eventGlyphs[kind] ?? "pencil", tone: { "branch.merged": "success", "branch.delivered": "success", "branch.conflicted": "danger" }[kind] ?? null };
}
const eventGlyphs = { "branch.pushed": "git-commit-horizontal", "branch.merged": "git-merge", "branch.delivered": "rocket", "branch.archived": "archive", "branch.restored": "archive-restore", "branch.bypassed": "triangle-alert",
  "branch.conflicted": "triangle-alert", "auto_merge.changed": "git-merge", "run.ended": "play", "check.ended": "check", "issue.branch_linked": "link", "issue.branch_unlinked": "unlink" };

// eventWords say what an event of each kind did.
const eventWords = {
  "branch.pushed": pushed,
  "branch.merged": () => ["merged it into ", main],
  "branch.delivered": ({ sha }) => ["It was delivered", ...at(", up to ", sha)],
  "branch.conflicted": ({ sha }) => ["It conflicts with ", main, ...at(" at ", sha)],
  "branch.description_changed": ({ actor }) => (actor ? "changed its description" : "Its description changed"),
  "branch.archived": ({ archiveCause }) => ({ push: "deleted it with a push, which archived it", merged: "It was archived, some time after its merge", inactive: "It was archived, since nobody worked on it for long" }[archiveCause] ?? "archived it"),
  "branch.restored": ({ archivedName }) => ["restored it", ...(archivedName ? [", archived as ", { code: archivedName }] : [])],
  "branch.bypassed": ({ brokenRequirements }) => ["pushed past what ", main, " requires", ...(brokenRequirements?.length ? [": " + brokenRequirements.join("; ")] : [])],
  "auto_merge.changed": autoMerged,
  "run.ended": ({ actor, run, sha }) => [{ run: run.number, words: actor?.displayName ?? "A job" }, " " + (endedWords[run.state] ?? run.state), ...at(" on ", sha)],
  "check.ended": ({ check, sha }) => [check.name ? { code: check.name } : "A check", " " + (endedWords[check.status] ?? check.status), ...at(" on ", sha)],
  "delivery.started": delivered,
  "delivery.ended": delivered,
  "issue.branch_linked": ({ issueLink: { issue, verb, previousVerb } }) => [previousVerb ? "now says it " : verb ? "said it " : "linked it to ", ...(verb ? [verbWords[verb]] : []), { issue: issue.identifier }],
  "issue.branch_unlinked": ({ issueLink: { issue } }) => ["unlinked it from ", { issue: issue.identifier }],
};
const verbWords = { fixes: "fixes ", "part-of": "is part of " };
const endedWords = { succeeded: "passed", successful: "passed", failed: "failed", cancelled: "was cancelled" };

// opens is whether push was the branch's first, which nobody says of the default branch.
const opens = (push, isMain) => !push?.previousSHA && !isMain;
// pushed says what a push brought the branch: its first one opened it, and one that brings no commit moved it back.
function pushed({ sha, push }, isMain) {
  if (opens(push, isMain)) return ["opened it from ", main];
  return push?.commitCount ? ["pushed " + plural(push.commitCount, "commit") + ", up to ", { commit: sha }] : ["moved it to ", { commit: sha }];
}

// autoMerged says what happened to the branch's auto-merge.
function autoMerged({ actor, autoMerge: { action, reason, message } }) {
  if (action === "on") return "asked for its merge once it is ready";
  if (action === "taken_over") return "took over its merge";
  if (action === "queued") return "It joined the merge queue";
  if (action === "unqueued") return "It left the merge queue" + (message ? ": " + message : "");
  if (reason === "turned_off") return "took back the ask to merge it";
  const why = autoMergeOffParts({ reason, message, by: actor }, (principal) => ({ principal }));
  return ["Its auto-merge went off", ...(why ? [": ", ...why] : [])];
}

// deliveryWords are what a delivery of each kind did, in each way it ended, or null as it started, around its commit and before
// the name of its target.
const deliveryWords = {
  deliver: { null: ["started to bring ", " to "], succeeded: ["brought ", " to "], failed: ["failed to bring ", " to "], cancelled: ["was cancelled before it brought ", " to "] },
  resync: { null: ["started to bring back ", " to "], succeeded: ["brought back ", " to "], failed: ["failed to bring back ", " to "], cancelled: ["was cancelled before it brought back ", " to "] },
  dryRun: { null: ["started to compare ", " with "], succeeded: ["compared ", " with "], failed: ["failed to compare ", " with "], cancelled: ["was cancelled before it compared ", " with "] },
};
const teardownWords = { null: "started to take down ", succeeded: "took down ", failed: "failed to take down ", cancelled: "was cancelled before it took down " };

// delivered says what a delivery did with the environment of its target, the event's actor.
function delivered({ kind, actor, sha, delivery }) {
  const ended = kind === "delivery.ended" ? delivery.state : null, target = actor?.displayName ?? "its environment", named = { delivery, words: "Delivery " + delivery.number };
  if (delivery.kind === "teardown") return [named, " " + (teardownWords[ended] ?? "ended with ") + target];
  const [before, after] = (deliveryWords[delivery.dryRun ? "dryRun" : delivery.kind] ?? deliveryWords.deliver)[ended] ?? ["ended with ", " for "];
  return [named, " " + before, sha ? { commit: sha } : "the branch", after + target];
}
