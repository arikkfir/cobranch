// What an issue's page says of how far the issue is (lib/issuepage.js): the six stops of its way from the backlog to where
// main runs, each with when it was there or what takes it there, and the sentence over them. An issue that its branches move is
// as far as the slowest of them (docs/cobranch/designs/issue-management.mdx, "An issue follows its branches").

import { atWhen, capitalized, sinceWhen } from "../format.js";
import { issueStatuses } from "../statusicons.js";
import { forTime, inWords } from "./words.js";

// way are the statuses that an issue goes through, in their order. Blocked is no stop of its own: it stands where In progress
// does. placeOf is a status's place on the way, -1 for Canceled and Duplicate, which leave it.
const way = ["backlog", "todo", "in_progress", "in_review", "merged", "delivered"];
const placeOf = (status) => way.indexOf(status === "blocked" ? "in_progress" : status);
// isBack is whether a move from a status to another goes back on the way.
export const isBack = (from, to) => placeOf(to) >= 0 && placeOf(to) < placeOf(from);

// sinceDay is a moment as "since" takes it: the time today, yesterday, then Nov 4. onDay is the day that something was on.
const sinceDay = (at, now) => sinceWhen(at, now).replace(/^yesterday .*/, "yesterday");
const onDay = (at, now) => (new Date(at).toDateString() === now.toDateString() ? "today" : sinceDay(at, now));

// statusHistory is each status that issue took, oldest first, from its events: when it took it (at), what it had before (from)
// and the event that moved it (move), but for the one it was opened with.
export function statusHistory(issue, events) {
  const moves = events.flatMap((move) => (move.changes ?? []).filter((c) => c.field === "status").map(({ from, to }) => ({ status: to, from, at: move.at, move })));
  return [{ status: moves[0]?.from ?? issue.status, at: issue.createdAt }, ...moves];
}

// atWork are the branches of an issue that count, those that weren't dropped: archived without a merge.
export const atWork = (branches) => branches.filter((b) => b.stage !== "abandoned");

// agentBranches are those of an issue's branches that its agent pushed in drive, its work on the issue: a task's branch has the
// task's number at its name's end.
export const agentBranches = (branches, drive) => atWork(branches).filter((b) => /-task-\d+$/.test(b.name) && new Date(b.linkedAt) >= new Date(drive.createdAt));

// nextNotes say what takes an issue to each stop ahead of it, given its branches.
const nextNotes = {
  todo: () => "When someone plans it",
  in_progress: () => "When a branch works on it",
  in_review: (branches) => (branches.length > 1 ? "When its branches get a review" : "When its branch gets a review"),
  merged: (branches) => (branches.length && !branches.some((b) => b.verb === "fixes") ? "When a branch that fixes it merges" : branches.length > 1 ? "When its branches merge" : "When its branch merges"),
  delivered: () => "When main is delivered",
};

// issueStops are the stops of issue's way as a Line of stops takes them, from its history (statusHistory) and its branches: each
// it passed says when it was there, unless it skipped it, the one it stands at since when, and each ahead what takes it there,
// or when it was there before it went back. One that is Canceled or a Duplicate reached none of the rest.
export function issueStops(issue, history, branches, now = new Date()) {
  const isClosed = placeOf(issue.status) < 0, place = isClosed ? Math.max(...history.map((h) => placeOf(h.status))) : placeOf(issue.status);
  const current = history.at(-1), before = history.slice(0, isClosed ? undefined : -1);
  return way.map((status, n) => {
    const { word, icon: glyph } = issueStatuses[status], visit = before.findLast((h) => h.status === status);
    if (n < place || (isClosed && n === place)) return { word, state: "done", note: visit && capitalized((status === "todo" ? "planned " : "") + onDay(visit.at, now)) };
    if (isClosed) return { word, state: "next", glyph: "minus", says: "Never reached" };
    if (n > place) return { word, state: "next", glyph, note: visit ? "Was here " + onDay(visit.at, now) : nextNotes[status](atWork(branches)) };
    if (status === "delivered") return { word, state: "live", says: "Done", note: capitalized(onDay(current.at, now)) };
    const note = (before.some((h) => h.status === issue.status) ? "Again since " : "Since ") + sinceDay(current.at, now);
    return issue.status === "blocked" ? { word: issueStatuses.blocked.word, state: "failed", glyph: issueStatuses.blocked.icon, says: "Blocked", note } : { word, state: "now", glyph, note };
  });
}

// stageStatus is the status that branches give an issue: that of the least advanced of those at work, and no further than In
// progress once they merged and none of them fixes it.
function stageStatus(branches) {
  const status = ["active", "reviewed", "merged", "delivered"].find((stage) => branches.some((b) => b.stage === stage));
  if (status === "active") return "in_progress";
  if (status === "reviewed") return "in_review";
  return branches.some((b) => b.verb === "fixes") ? status : "in_progress";
}

// numberOf names branch b of issue by its number, after its repository where that is another, as a part that opens it.
export const numberOf = (issue, b) => ({ words: (b.repository.id === issue.repository?.id ? "" : b.repository.slug) + "#" + b.number, branch: b });

// branchesNamed names those, some of an issue's branches at work, as a sentence does: "its two branches", "one of its two
// branches", "two of its branches" once it dropped others, and the only one still at work by its number.
function branchesNamed(issue, branches, those) {
  const working = atWork(branches), isAll = those.length === working.length;
  if (isAll && working.length === branches.length) return ["its " + inWords(those.length) + (those.length === 1 ? " branch" : " branches")];
  if (working.length === 1) return [numberOf(issue, those[0])];
  return [inWords(those.length) + " of its " + (isAll ? "" : inWords(working.length) + " ") + "branches"];
}

// slowestSays is why a branch that is further on doesn't move the issue.
const slowestSays = " An issue is as far as its slowest branch.";

// droppedSays is how many of its branches an issue dropped, after what several others did.
function droppedSays(branches) {
  const workingCount = atWork(branches).length, count = branches.length - workingCount;
  return !count || workingCount === 1 ? "" : count === 1 ? ", and another was archived" : ", and " + inWords(count) + " others were archived";
}

// whileBuilt says what the branches of an issue In progress still lack.
function whileBuilt(issue, branches) {
  const working = atWork(branches), unreviewed = working.filter((b) => b.stage === "active");
  if (!unreviewed.length) return [...branchesNamed(issue, branches, working), working.length === 1 ? " merged, and is only a part of it. More work is still to come." : " merged, and are only a part of it. More work is still to come."];
  return [...branchesNamed(issue, branches, unreviewed), (unreviewed.length === 1 ? " has" : " have") + " no review yet" + droppedSays(branches) + ".", unreviewed.length < working.length ? slowestSays : ""];
}

// whileReviewed says how the review of an issue's one branch stands, or how many of several are in review and merged.
function whileReviewed(issue, branches) {
  const working = atWork(branches), inReview = working.filter((b) => b.stage === "reviewed"), mergedCount = working.length - inReview.length;
  if (working.length === 1) {
    const [b] = working, its = branchesNamed(issue, branches, working), review = b.stops?.review;
    switch (review?.state) {
      case "failed": return ["the review of ", ...its, " asks for changes."];
      case "running": return ["an agent reviews ", ...its, " now."];
      case "done": return [...its, " is approved" + (b.stops.queue?.state === "running" ? ", and in the merge queue." : ".")];
      case "waiting": return [...its, review.approvalCount < review.requiredCount ? " got a review, and needs an approval." : " is approved, and has open comments."];
    }
    return [...its, " got a review."];
  }
  if (mergedCount) return [inWords(mergedCount) + " of its " + inWords(working.length) + " branches merged, and " + inWords(inReview.length) + (inReview.length === 1 ? " is" : " are") + " in review" + droppedSays(branches) + ".", slowestSays];
  return [...branchesNamed(issue, branches, working), " got a review" + droppedSays(branches) + ".", slowestSays];
}

// nextStepOf says what an issue's branches at work do about a status that a person gave it.
const nextStepOf = ({ length: count }) => capitalized("its " + inWords(count)) + (count === 1 ? " branch takes it on with its next step." : " branches take it on with their next step.");

// whoHas says whom an issue that no branch works on is assigned to.
const whoHas = ({ assignee }) => [(assignee?.displayName ?? "nobody") + " has it, and no branch works on it yet."];

// putThere says who gave an issue a status that its branches don't, and what they do about it.
function putThere(issue, branches, { move }) {
  const working = atWork(branches), name = move ? move.actor?.displayName ?? "someone since gone" : issue.createdBy?.displayName ?? "someone since gone";
  return [name + (move ? " put it there. " : " opened it there. ") + (working.length ? nextStepOf(working) : "No branch works on it.")];
}

// causes say what a branch did that moved its issue back, after its number, and followUps what follows from that, where the
// branches don't say it themselves.
const causes = { linked: " was linked to it", unlinked: " was unlinked from it", verb_changed: " does something else for it now", pushed: " got new commits", reviewed: " got a review",
  merged: " merged", delivered: " was delivered", archived: " was archived", restored: " was restored" };
const followUps = { pushed: ["they need a review of their own."] };

// movedBack says which branch moved an issue back and how, none where a person did.
function movedBack(issue, branches, { from, move: { cause } }) {
  if (!cause) return null;
  const b = branches.find((one) => one.name === cause.branch && one.repository.slug === cause.repository);
  return [b ? numberOf(issue, b) : cause.branch ? cause.repository + "/" + cause.branch : "a branch of a repository you don’t read", (causes[cause.event] ?? " changed") + (cause.event === "pushed" && ["merged", "delivered"].includes(from) ? " after its merge" : "")];
}

// sentenceOf is parts, each words or { words } with what they open, as a sentence of its own: it starts with a capital.
const sentenceOf = (parts) => (typeof parts[0] === "string" ? [capitalized(parts[0]), ...parts.slice(1)] : parts);

// leads are what the sentence starts with at each status, and backLeads where the issue went back to it.
export const leads = { backlog: "In the backlog", todo: "Planned", in_progress: "In progress", in_review: "In review", merged: "Merged" };
const backLeads = { backlog: "Back in the backlog", in_progress: "Back in progress", in_review: "Back in review" };
// statusTones are the tones of what it starts with.
const statusTones = { in_progress: "info", in_review: "info", merged: "success", delivered: "success", blocked: "danger" };

// standsAs is how another issue stands, in a sentence.
const standsAs = { backlog: "in the backlog", todo: "planned", in_progress: "in progress", blocked: "blocked", in_review: "in review", merged: "merged", delivered: "delivered", canceled: "canceled", duplicate: "a duplicate itself" };

// blockersOf names the open issues that block an issue, the first two of them, as parts that open them.
function blockersOf({ blockedBy = [] }) {
  const named = blockedBy.slice(0, blockedBy.length > 2 ? 1 : 2).map((key) => ({ words: key, issue: key, isBlocking: true })), more = blockedBy.length - named.length;
  return named.length === 2 ? [named[0], " and ", named[1]] : more ? [named[0], " and " + inWords(more) + " others"] : named;
}

// issueSentence is what issue's page says of how far it is: tone, lead, what is true first, and rest, the parts after it. A part
// is words, or { words } with the key of the issue or the branch that they open, and isBlocking for an issue that blocks this one.
// It is read from its history (statusHistory), its branches and its relations.
export function issueSentence(issue, { history, branches, relations }, now = new Date()) {
  const { status } = issue, current = history.at(-1), tone = statusTones[status] ?? "neutral", by = (current.move ? current.move.actor : issue.createdBy)?.displayName;
  switch (status) {
    case "duplicate": {
      const other = relations.find((r) => r.kind === "duplicates")?.issue;
      return { tone, lead: other ? ["A duplicate of ", { words: other.identifier, issue: other.identifier }, ","] : ["A duplicate of another issue."],
        rest: [other ? "which is " + standsAs[other.status] + ". " : "", "Without that relation, it goes back to the backlog."] };
    }
    case "canceled": {
      const furthest = Math.max(...history.map((h) => placeOf(h.status))), cause = current.move && movedBack(issue, branches, current);
      return { tone, lead: ["Canceled " + atWhen(current.at, now) + (cause ? "," : current.move && by ? "" : ".")], rest: [...(cause ? ["because ", ...cause, ". "] : current.move && by ? ["by " + by + ". "] : []),
        furthest > 0 ? "It got as far as " + issueStatuses[way[furthest]].word + "." : furthest === 0 ? "It never left the backlog." : ""] };
    }
    case "delivered": return { tone, lead: ["Delivered " + atWhen(current.at, now) + ","], rest: [forTime(issue.createdAt, current.at) + " after it was opened."] };
    case "blocked": {
      const blockers = blockersOf(issue), working = atWork(branches);
      return { tone, lead: ["Blocked since " + sinceDay(current.at, now) + "."], rest: [(by ?? "Someone since gone") + (current.move ? " marked it so" : " opened it blocked") + (blockers.length ? ", and " : ""), ...blockers, (blockers.length ? issue.blockedBy.length > 1 ? " block it." : " blocks it." : ".")
        + (working.length ? " " + nextStepOf(working) : "")] };
    }
  }
  const isBack = placeOf(current.from) > placeOf(status) && status in backLeads, back = isBack && movedBack(issue, branches, current);
  const blockers = status === "merged" ? [] : blockersOf(issue), working = atWork(branches);
  const lead = isBack ? backLeads[status] + " since " + sinceDay(current.at, now) : leads[status];
  const isByHand = issue.statusOrigin === "hand" && (working.length ? stageStatus(working) !== status : ["in_review", "merged"].includes(status));
  const says = isByHand ? putThere(issue, branches, current) : back && followUps[current.move.cause.event] ? followUps[current.move.cause.event]
    : status === "merged" ? ["it is delivered once every environment of main runs the merge."] : !working.length ? whoHas(issue) : status === "in_review" ? whileReviewed(issue, branches) : whileBuilt(issue, branches);
  const why = back ? [...(blockers.length ? sentenceOf(back) : ["because ", ...back]), ". "] : [];
  return { tone, lead: [lead + (blockers.length || back ? "," : ".")], rest: [...(blockers.length ? ["and ", { words: "blocked by ", isBlocking: true }, ...blockers, ". "] : []), ...why, ...sentenceOf(says)] };
}
