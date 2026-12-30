// What happened to an issue, in sentences, as its page and the side panel say it (lib/issueevents.js). A sentence is its parts
// in their order: words, { code } for a branch's name, and { subject } for a subject line, which shows as it renders.

import { issueStatuses } from "../statusicons.js";
import { issueEstimates, issuePriorities } from "../issueviews.js";
import { andList } from "../format.js";
import { isBack } from "./issue.js";

// verbWords are the words for what a branch does for an issue that it links to, by the link's verb, and originWords what made
// the link: the branch's name, its description or a person.
const verbWords = { fixes: "fixes", "part-of": "part of" };
const originWords = { name: "by its name", description: "by its description", hand: "by hand" };

// relationKinds are the ways an issue relates to another, as the issue names each: its word, and what was done (added) and
// undone (removed) to relate them, given the other issue's key.
export const relationKinds = {
  blocked_by: { word: "Blocked by", added: (o) => "marked it blocked by " + o, removed: (o) => "unmarked it blocked by " + o },
  blocks: { word: "Blocks", added: (o) => "marked it blocking " + o, removed: (o) => "unmarked it blocking " + o },
  duplicates: { word: "Duplicates", added: (o) => "marked it a duplicate of " + o, removed: (o) => "unmarked it a duplicate of " + o },
  duplicated_by: { word: "Duplicated by", added: (o) => "marked " + o + " a duplicate of it", removed: (o) => "unmarked " + o + " a duplicate of it" },
  related: { word: "Related to", added: (o) => "related it to " + o, removed: (o) => "unrelated it from " + o },
};

// eventParts are what e, an event of issue, did, after the name of who did it (whoDid), or, where a branch or one of an epic's
// issues moved it, all of it.
export function eventParts(issue, e) {
  const says = eventWords[e.kind];
  return says ? [says(e, issue)].flat() : [e.kind];
}

// whoDid is whom an event names first: { principal }, who did it, { name }, an agent whose work stopped by itself or someone
// since gone, or nobody where the event says itself what moved the issue.
export function whoDid(e) {
  if (e.cause) return null;
  return e.actor ? { principal: e.actor } : { name: e.kind === "issue.drive_needs_you" ? e.drive.agentName : "Someone since gone" };
}

// eventTone is the tone of an event among the others: that of the status it moved the issue to, and danger's for what blocks it.
export function eventTone(e) {
  const move = e.changes?.find((c) => c.field === "status");
  return move ? issueStatuses[move.to]?.tone ?? null : e.kind === "issue.relation_added" && e.relation?.kind === "blocked_by" ? "danger" : null;
}

const itself = (issue) => (issue.kind === "epic" ? "the epic" : "the issue");
const artifactName = ({ artifact }) => (artifact?.title ? "\u201c" + artifact.title + "\u201d" : "an artifact");
const related = (did) => ({ relation: r }) => (r ? relationKinds[r.kind][did](r.identifier + (r.deleted ? ", since deleted" : "")) : "changed its relations");

// eventWords say what an event of each kind did. What waits for a person came from the agent, or, where its task stopped,
// perhaps from the person who cancelled it.
const eventWords = {
  "issue.created": (e, issue) => "opened " + itself(issue),
  "issue.imported": (e, issue) => "imported " + itself(issue),
  "issue.changed": (e, issue) => (e.cause ? movedBy(issue, e) : inOrder(changePhrases(e.changes))),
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
const branchPart = (b) => (b?.name ? { code: b.repository + "/" + b.name } : "a branch of a repository you don\u2019t read");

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
const movedTo = ({ from, to }) => "moved " + (isBack(from, to) ? "back " : "") + "to " + (issueStatuses[to]?.word ?? to);

// movedBy says which branch moved issue, or which of an epic's issues moved the epic, what happened to it, and where that took it.
function movedBy(issue, { cause, changes }) {
  const { from, to } = changes.find((c) => c.field === "status"), isIssue = cause.event in issueDeeds;
  const wasMerged = ["merged", "delivered"].includes(from) && cause.event === "pushed";
  const did = isIssue ? issueDeeds[cause.event] : wasMerged ? "got new commits after its merge" : branchDeeds[cause.event] ?? cause.event;
  const named = isIssue ? cause.issue || "An issue you don\u2019t read" : cause.branch ? branchPart({ repository: cause.repository, name: cause.branch }) : "A branch of a repository you don\u2019t read";
  return [named, " " + did + ", so " + itself(issue) + " " + movedTo({ from, to })];
}

// setNames are the properties that a change sets, or takes off, each with its name and the words of its values.
const setNames = { priority: ["the priority", issuePriorities], estimate: ["the size", issueEstimates] };

// changePhrases say what changes did, a phrase each, the parts of a sentence, but for what was set and what was taken off,
// which a phrase says together: set the priority to Urgent and the size to L.
function changePhrases(changes) {
  const isSet = (c) => c.field in setNames && c.to !== "none", isTakenOff = (c) => c.field in setNames && c.to === "none";
  const [set, off] = [changes.filter(isSet), changes.filter(isTakenOff)];
  return changes.flatMap((c) => {
    if (isSet(c)) return c === set[0] ? [["set " + andList(set.map(({ field, to }) => setNames[field][0] + " to " + (setNames[field][1][to]?.word ?? to)))]] : [];
    if (isTakenOff(c)) return c === off[0] ? [["took off " + andList(off.map(({ field }) => setNames[field][0]))]] : [];
    return [[changePhrase(c)].flat()];
  });
}

function changePhrase({ field, from, to }) {
  switch (field) {
    case "title": return ["renamed it to \u201c", { subject: to }, "\u201d"];
    case "description": return "edited the description";
    case "status": return movedTo({ from, to }).replace("moved", "moved it");
    case "assignee": return to ? "assigned " + to : "unassigned " + (from || "it");
    case "repository": return !to ? (from ? "moved it out of " + from : "moved it to another repository") : from ? "moved it from " + from + " to " + to : "moved it to " + to;
    case "epic": return !to ? "took it out of epic " + from : from ? "moved it from epic " + from + " to " + to : "put it in epic " + to;
    case "labels": return to ? "labeled it " + to : "took off its labels";
  }
  return "changed its " + field;
}

// inOrder are the parts of phrases, one after another, as a sentence lists clauses.
const inOrder = (phrases) => phrases.flatMap((parts, n) => (n ? [n === phrases.length - 1 ? ", and " : ", ", ...parts] : parts));
