// What an organization's Activity says (pages/org/activity.js), of its events as the API's activity answers them, newest first: the
// sentence it opens with, and what each event did.

import { andList, atWhen, calendarDay, capitalized, clock, plural } from "../format.js";
import { countOf, inFigures, inWords, sentence } from "./words.js";

const isFailed = ({ kind, delivery }) => kind === "delivered" && delivery.state !== "succeeded";
const isWentOut = ({ kind, delivery }) => kind === "delivered" && delivery.kind === "deliver" && delivery.state === "succeeded";
const countWhere = (events, holds) => events.filter(holds).length;

// activityNow is what Activity opens with: how many branches merged since the day began and how many deliveries went out, then
// what went wrong, or else how much was pushed and reviewed while nothing merged. hasMore says that events are only the newest,
// and where those begin during the day it says since when. It answers what is true, the rest, and whether that is trouble.
export function activityNow(events, hasMore) {
  if (!events.length) return ["Nothing has happened yet.", "Pushes, reviews, merges and deliveries show here, day by day.", false];
  const today = calendarDay(new Date()), own = events.filter(({ at }) => calendarDay(new Date(at)) === today);
  if (!own.length) return ["Nothing happened today.", "The last thing was " + atWhen(events[0].at) + ".", false];
  const since = hasMore && own.length === events.length ? "since " + clock(own.at(-1).at) : "today";
  const mergedCount = own.reduce((count, { kind, mergedHeads }) => count + (kind === "merged" ? mergedHeads?.length || 1 : 0), 0);
  const [wentOutCount, failedCount, stoppedCount] = [isWentOut, isFailed, ({ kind }) => kind === "mirror_failed"].map((holds) => countWhere(own, holds));
  const wentOut = wentOutCount ? countOf(wentOutCount, "delivery", "deliveries") + " went out" : "";
  const now = mergedCount ? countOf(mergedCount, "branch", "branches") + " merged " + since + (wentOut && ", and " + wentOut) : wentOut ? wentOut + " " + since : "nothing merged " + since;
  const troubles = [failedCount && (wentOutCount ? inWords(failedCount) + " more failed" : countOf(failedCount, "delivery", "deliveries") + " failed"), stoppedCount && countOf(stoppedCount, "mirror") + " stopped"].filter(Boolean);
  const rest = troubles.length ? troubles : mergedCount || wentOut ? [] : [[countWhere(own, ({ kind }) => kind === "pushed"), "push", "pushes"], [countWhere(own, ({ kind }) => kind === "reviewed"), "review"]].filter(([count]) => count).map((counted) => countOf(...counted));
  return [capitalized(now) + ".", rest.length ? capitalized(andList(rest)) + (troubles.length ? "." : " so far.") : "", troubles.length > 0];
}

// refOf is a ref as an event's words name it, under the kind of thing it is: { branch } or { tag } by its name, or any other
// { ref }.
function refOf({ name }) {
  const [, kind, short] = /^refs\/(heads|tags)\/(.+)$/.exec(name) ?? [];
  return kind ? { [kind === "heads" ? "branch" : "tag"]: short } : { ref: name };
}

// pushed says what a push did to its refs. One that removes a branch's ref archives the branch, and one that brought an
// archived branch back restored it; a tag that it removes is gone.
function pushed({ refs, commits, restoredBranchID }) {
  const moved = refs ?? [], named = moved.map(refOf), kind = ["branch", "tag"].find((one) => named.length && named.every((ref) => ref[one]));
  const what = named.length === 1 ? named[0] : inFigures(named.length, ...(kind === "branch" ? ["branch", "branches"] : [kind ?? "ref"])), the = kind === "tag" && named.length === 1 ? "the tag " : "";
  if (restoredBranchID) return ["restored ", what];
  if (moved.length && moved.every(({ newSHA }) => /^0+$/.test(newSHA))) return [(kind === "branch" ? "archived " : "deleted ") + the, what];
  if (kind === "tag") return ["pushed " + the, what];
  return ["pushed " + (commits ? plural(commits, "commit") + " to " : "to "), what];
}

// merged names each branch that a merge brought into main.
function merged({ mergedHeads }) {
  const branches = (mergedHeads ?? []).map(({ branch }) => ({ branch }));
  return ["merged ", ...(branches.length ? branches.flatMap((branch, i) => (i ? [i === branches.length - 1 ? " and " : ", ", branch] : [branch])) : ["a branch"])];
}

// reviewed says what a review said of a branch, or of a commit that no branch is at; an approval is of the commit alone.
const verdicts = { approved: "approved ", changes_requested: "asked for changes on ", neutral: "commented on " };
function reviewed({ reviewState, branch, sha }) {
  const did = verdicts[reviewState];
  if (!branch) return [did, { commit: sha }];
  return reviewState === "approved" ? [did, { branch }, " at ", { commit: sha }] : [did, { branch }];
}

// delivered says what a delivery did to its environment, which it names by its branch, or by the tag it delivered; a teardown
// of an environment that no tag reached names neither.
function delivered({ delivery: { kind, state, environmentBranch, tag }, sha }) {
  const isDone = state === "succeeded", what = environmentBranch ? [{ branch: environmentBranch }] : tag ? ["the tag ", { tag }] : null;
  if (kind === "teardown") return [isDone ? "took down " : "couldn\u2019t take down ", ...(what ? ["the environment of ", ...what] : ["an environment of tags"])];
  return [isDone ? "delivered " : "couldn\u2019t deliver ", ...(what ?? []), ...(sha ? [" at ", { commit: sha }] : [])];
}

// drifted says that a mirror found what somebody else wrote to its remote, and what became of it.
const repairs = { synced: (them) => "and put " + them + " back", waiting: (them) => "and waits for a yes before it puts " + them + " back", failed: (them) => "and couldn\u2019t put " + them + " back" };
function drifted({ mirror: { driftedRefCount, syncResult } }) {
  return ["found " + plural(driftedRefCount, "ref") + " that someone else wrote, " + (repairs[syncResult] ?? repairs.failed)(driftedRefCount === 1 ? "it" : "them")];
}

const deeds = { pushed, merged, reviewed, delivered, mirror_drifted: drifted, mirror_failed: () => ["stopped mirroring"], branch_deleted: ({ branch }) => ["deleted ", { deleted: branch }, " for good"], created: () => ["created the repository"] };

// deedOf is what an event did, after whoever did it, in parts: words, and what they name, each under the kind of thing it is:
// { branch }, { tag }, { commit }, by its SHA, { deleted }, a branch that is gone, or { ref }. A kind that a newer server sends
// is told without what it was. reasonOf is why it did, under
// that, for a mirror that stopped.
export const deedOf = (event) => (deeds[event.kind] ?? (() => ["did something new"]))(event);
export const reasonOf = ({ kind, mirror }) => (kind === "mirror_failed" ? sentence(mirror.reason) : null);
