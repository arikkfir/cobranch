// What happened to an issue, in sentences, as its activity says it (lib/issueevents.js). A sentence is its parts in their
// order: words, { strong } for what something was set to, { branch } for a branch, its repository's slug and its name, { code }
// for the branch of a task, { issue } for another issue's key, and { subject } for a subject line, which shows as it renders.

import { issueStatuses } from "../statusicons.js";
import { issueEstimates, issuePriorities } from "../issueviews.js";
import { andList } from "../format.js";
import { isBack } from "./issue.js";

// verbWords are the words for what a branch does for an issue that it links to, by the link's verb, and originWords what made
// the link: the branch's name, its description or a person.
const verbWords = { fixes: "fixes", "part-of": "part of" };
const originWords = { name: "by its name", description: "by its description", hand: "by hand" };

// relationKinds are the ways an issue relates to another, as the issue names each: its word, and what was done (added) and
// undone (removed) to relate them, before the other issue's key and after it.
export const relationKinds = {
  blocked_by: { word: "Blocked by", added: ["marked it blocked by "], removed: ["unmarked it blocked by "] },
  blocks: { word: "Blocks", added: ["marked it blocking "], removed: ["unmarked it blocking "] },
  duplicates: { word: "Duplicates", added: ["marked it a duplicate of "], removed: ["unmarked it a duplicate of "] },
  duplicated_by: { word: "Duplicated by", added: ["marked ", " a duplicate of it"], removed: ["unmarked ", " a duplicate of it"] },
  related: { word: "Related to", added: ["related it to "], removed: ["unrelated it from "] },
};

// eventParts are what e, an event of issue, did, after the name of who did it (whoDid), or, where a branch or one of an epic's
// issues moved it, all of it.
export function eventParts(e) {
  const says = eventWords[e.kind];
  return says ? [says(e)].flat() : [e.kind];
}

// whoDid is whom an event names first: { principal }, who did it, { name }, an agent whose work stopped by itself or someone
// since gone, or nobody where the event says itself what moved the issue.
export function whoDid(e) {
  if (e.cause) return null;
  return e.actor ? { principal: e.actor } : { name: e.kind === "issue.drive_needs_you" ? e.drive.agentName : "Someone since gone" };
}

// eventMark is what stands for e at the head of its line: the icon, glyph, of what it did, or of the status that a branch or
// one of an epic's issues moved the issue to, and tone, of what went well or didn't, or of an agent at work.
export function eventMark(e) {
  const move = e.changes?.find((c) => c.field === "status");
  if (move) return { glyph: e.cause ? (move.to === "in_progress" ? "git-branch" : issueStatuses[move.to]?.icon ?? "circle") : "pencil", tone: ["merged", "delivered"].includes(move.to) ? "success" : null };
  if (e.kind === "issue.drive_needs_you" && e.drive.needs === "resume") return { glyph: "circle-pause", tone: "danger" };
  return { glyph: eventGlyphs[e.kind] ?? "pencil", tone: e.kind === "issue.task_started" ? "ai" : e.kind === "issue.drive_approved" ? "success" : null };
}
const eventGlyphs = { "issue.created": "plus", "issue.imported": "plus", "issue.task_started": "sparkles", "issue.branch_linked": "git-branch", "issue.branch_unlinked": "git-branch", "issue.relation_added": "link", "issue.relation_removed": "link",
  "issue.artifact_added": "file", "issue.artifact_opened": "file", "issue.artifact_closed": "file", "issue.artifact_removed": "file", "issue.drive_needs_you": "hand", "issue.drive_approved": "check", "issue.drive_paused": "circle-pause", "issue.drive_resumed": "play" };

const artifactName = ({ artifact }) => (artifact?.title ? "\u201c" + artifact.title + "\u201d" : "an artifact");
const related = (did) => ({ relation: r }) => {
  if (!r) return "changed its relations";
  const [before, after = ""] = relationKinds[r.kind][did];
  return r.deleted ? before + r.identifier + ", since deleted" + after : [before, { issue: r.identifier }, after].filter(Boolean);
};

// eventWords say what an event of each kind did. What waits for a person came from the agent, or, where its task stopped,
// perhaps from the person who cancelled it.
const eventWords = {
  "issue.created": () => "opened it",
  "issue.imported": () => "imported it",
  "issue.changed": (e) => (e.cause ? movedBy(e) : inOrder(changePhrases(e.changes))),
  "issue.task_started": ({ task }) => ["started task #" + task.number, ...(task.branch ? [" on ", { code: task.branch }] : [])],
  "issue.branch_linked": linkedParts,
  "issue.branch_unlinked": ({ branch }) => ["unlinked ", branchPart(branch), ["name", "description"].includes(branch?.origin) ? ", whose " + branch.origin + " no longer names it" : ""].filter(Boolean),
  "issue.relation_added": related("added"),
  "issue.relation_removed": related("removed"),
  "issue.artifact_added": (e) => "added " + artifactName(e),
  "issue.artifact_opened": (e) => "opened " + artifactName(e) + " to everyone who reads this",
  "issue.artifact_closed": (e) => "closed " + artifactName(e) + " to those it isn\u2019t shared with",
  "issue.artifact_removed": (e) => "removed " + artifactName(e),
  "issue.drive_needs_you": ({ actor, drive }) => (drive.needs === "approval" ? "posted plan " + drive.plan : drive.needs === "answer" ? "asked a question"
    : actor && actor.displayName !== drive.agentName ? "stopped " + drive.agentName + "\u2019s task" : "stopped before the work was done"),
  "issue.drive_approved": ({ drive }) => "approved plan " + drive.plan,
  "issue.drive_changes_asked": ({ drive }) => "asked for changes to plan " + drive.plan,
  "issue.drive_paused": ({ drive }) => "paused " + drive.agentName,
  "issue.drive_resumed": ({ drive }) => "resumed " + drive.agentName,
};

// branchPart names a branch after its repository; one that the viewer can't read goes unnamed.
const branchPart = (b) => (b?.name ? { branch: { repository: b.repository, name: b.name } } : "a branch of a repository you don\u2019t read");

// linkedParts say what a link event did with a branch, and what did it: linked it, with what it does for the issue unless the
// event is older than verbs, or changed that.
function linkedParts({ branch }) {
  const b = branch ?? {}, named = branchPart(b);
  if (b.previousVerb) return ["changed ", named, " from " + verbWords[b.previousVerb] + " to " + verbWords[b.verb] + ", " + originWords[b.origin]];
  if (!b.verb) return ["linked ", named, ...(b.origin === "name" ? [" by its name"] : [])];
  return ["linked ", named, ", which " + (b.verb === "fixes" ? "fixes it" : "is part of it") + ", " + originWords[b.origin]];
}

// branchDeeds say what happened to a branch that moved an issue, and issueDeeds to an issue that moved the epic it is in.
const branchDeeds = { linked: "was linked", unlinked: "was unlinked", verb_changed: "changed what it does for it", pushed: "was pushed", reviewed: "got a review", merged: "merged", delivered: "was delivered",
  archived: "was archived", restored: "was restored" };
const issueDeeds = { joined: "joined", left: "left", deleted: "was deleted", status_changed: "changed status" };

// movedTo says which status a change moved the issue to, and whether that is back from one further on its way.
const movedTo = (moved, { from, to }) => [moved + (isBack(from, to) ? " back" : "") + " to ", { strong: issueStatuses[to]?.word ?? to }];

// movedBy says which branch moved the issue, or which of an epic's issues moved the epic, what happened to it, and where that
// took it.
function movedBy({ cause, changes }) {
  const { from, to } = changes.find((c) => c.field === "status"), isIssue = cause.event in issueDeeds;
  const wasMerged = ["merged", "delivered"].includes(from) && cause.event === "pushed";
  const did = isIssue ? issueDeeds[cause.event] : wasMerged ? "got new commits after its merge" : branchDeeds[cause.event] ?? cause.event;
  const named = isIssue ? (cause.issue ? { issue: cause.issue } : "An issue you don\u2019t read") : cause.branch ? branchPart({ repository: cause.repository, name: cause.branch }) : "A branch of a repository you don\u2019t read";
  return [named, ...movedTo(" " + did + ", so it moved", { from, to })];
}

// setNames are the properties that a change sets, or takes off, each with its name and the words of its values.
const setNames = { priority: ["the priority", issuePriorities], estimate: ["the size", issueEstimates] };

// changePhrases say what changes did, a phrase each, the parts of a sentence, but for what was set and what was taken off,
// which a phrase says together: set the priority to Urgent and the size to L.
function changePhrases(changes) {
  const isSet = (c) => c.field in setNames && c.to !== "none", isTakenOff = (c) => c.field in setNames && c.to === "none";
  const [set, off] = [changes.filter(isSet), changes.filter(isTakenOff)];
  return changes.flatMap((c) => {
    if (isSet(c)) return c === set[0] ? [inOrder(set.map(({ field, to }, n) => [(n ? "" : "set ") + setNames[field][0] + " to ", { strong: setNames[field][1][to]?.word ?? to }]), " and ")] : [];
    if (isTakenOff(c)) return c === off[0] ? [["took off " + andList(off.map(({ field }) => setNames[field][0]))]] : [];
    return [[changePhrase(c)].flat()];
  });
}

function changePhrase({ field, from, to }) {
  switch (field) {
    case "title": return ["renamed it to \u201c", { subject: to }, "\u201d"];
    case "description": return "edited the description";
    case "status": return movedTo("moved it", { from, to });
    case "assignee": return to ? ["assigned ", { strong: to }] : "unassigned " + (from || "it");
    case "repository": return !to ? (from ? "moved it out of " + from : "moved it to another repository") : from ? "moved it from " + from + " to " + to : "moved it to " + to;
    case "epic": return !to ? ["took it out of epic ", { issue: from }] : from ? ["moved it from epic ", { issue: from }, " to ", { issue: to }] : ["put it in epic ", { issue: to }];
    case "labels": return to ? ["labeled it ", { strong: to }] : "took off its labels";
  }
  return "changed its " + field;
}

// inOrder are the parts of phrases, one after another, as a sentence lists clauses, last before the last of them.
const inOrder = (phrases, last = ", and ") => phrases.flatMap((parts, n) => (n ? [n === phrases.length - 1 ? last : ", ", ...parts] : parts));
