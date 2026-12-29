// What the Console says on an environment's own page (lib/environmentpage.js), beside the sentence that is its title: how each
// environment stands at the end of its row, what brings a delivery here, what is wrong or waits, and how each delivery went.

import { plainText } from "../ansi.js";
import { deliveryLeft, ended, isTornDown, running, tries, wouldChange } from "../deliveries.js";
import { waitReason } from "../deliverywaits.js";
import { cantStart, capitalized, doingOrState, fromNow, plural, shortSHA, sinceWhen } from "../format.js";
import { candidateFor, candidateWords } from "../mergequeue.js";
import { environmentName, environmentStanding, liveSince, standingName, unstopped } from "./environments.js";

// standingWords is how e stands, as its row ends: what its delivery does while one runs, since when it is live, for one of
// main or of tags, or that it published its tag, when it holds nothing whose health is known, else its standing.
export function standingWords(e) {
  const standing = standingName(e), d = e.latestDelivery;
  if (standing === "syncing") return capitalized(doingOrState(d));
  if (standing !== "synced" || e.dryRun) return environmentStanding(e).word;
  if (e.tag && e.health === "unknown") return "Published " + e.tag;
  if ((e.branch === "main" || e.tag) && liveSince(e)) return "Live" + liveSince(e);
  return e.health === "healthy" ? "Healthy" : environmentStanding(e).word;
}

// sentence is what the server says of something, as a sentence of its own; empty for nothing.
const sentence = (text) => (text ? capitalized(unstopped(plainText(text))) + "." : "");
const sentences = (...parts) => parts.filter(Boolean).join(" ");

// why is why e is torn down: its branch is gone, or, while live says that the branch is not, main's targets no longer give it
// one. An environment of tags is torn down when main drops it or its tags.
const why = (e, live) => (!e.branch ? "main dropped it or its tags" : live ? "main stopped matching its branch" : "its branch was archived");

// environmentNotices are what e's page has to say first, a Notice each: what is wrong with it or what it waits for, then
// that its deliveries are dry runs. list are its deliveries, newest first, and live is whether its branch still is. Each has
// a tone, a title and a text, with the delivery that it opens, or the one that a member may start.
export function environmentNotices(e, list, live) {
  const d = e.latestDelivery, named = d ? "Delivery #" + d.number : "", waiting = list.find(({ state }) => state === "waiting");
  const lastDry = list.find((o) => o.dryRun && o.state === "succeeded");
  const minuteCount = tries(e);
  const said = {
    deleting: () => ({ tone: "info", title: named + " deletes everything it holds", text: capitalized(why(e, live)) + " " + fromNow(d.queuedAt) + ".", opened: d }),
    cantStart: () => ({ tone: "warning", title: named + " can\u2019t start", text: sentences(sentence(d.startProblem.reason), "Cobranch keeps trying."), opened: d }),
    failed: () => ({ tone: "danger", title: named + (e.state === "error" ? " failed, and nothing tries it again" : " failed"), opened: d,
      text: sentences(sentence(e.failureReason || d.reason), e.state === "error" ? "Deliver again, or push a fix." : minuteCount === null ? null : "It tries again " + (minuteCount < 1 ? "now." : "in " + plural(minuteCount, "minute") + ".")) }),
    paused: () => (e.sync === "out_of_sync" ? { tone: "warning", title: "A push waits until it resumes", text: environmentName(e) + " takes no delivery until then." } : null),
    queued: () => (waitReason(d) ? { tone: "info", title: named + " waits", text: sentence(waitReason(d)), opened: d } : null),
    drifted: () => ({ tone: "warning", title: "It differs from what " + (candidateFor(e.candidate, e.branch) ? "its commit" : e.branch || e.tag) + " renders", text: "Cobranch puts back by itself what changed." }),
  }[standingName(e)];
  return [said ? said() : null,
    waiting && !isTornDown(d) ? { tone: "warning", title: (waiting.sha ? shortSHA(waiting.sha) : "A push") + " waits for a member to start it", text: "It was pushed from outside the organization, so a member looks at it first.", started: waiting } : null,
    e.dryRun ? { tone: "info", title: "Its deliveries are dry runs", text: sentences("They compare, and apply nothing.", lastDry ? sentence(wouldChange(lastDry)) : null) } : null].filter(Boolean);
}

// environmentAbout says what brings a delivery to e, and how long after it a delivery is done, performance being how its
// target's went, over one time after another; or, for a branch's, when it goes.
export function environmentAbout(e, performance) {
  const candidate = candidateFor(e.candidate, e.branch);
  if (candidate) return "The merge queue tests " + candidateWords(candidate) + " here, and tears it down after that.";
  if (e.branch && e.branch !== "main") return "It is torn down once its branch is archived.";
  const what = e.branch ? "Every push to main" : "Every tag that its target matches";
  if (e.dryRun) return what + " is compared here, and nothing is applied.";
  const went = (performance || []).find(({ successCount }) => successCount);
  const seconds = went ? Math.round(went.waitSeconds + went.runSeconds) : 0;
  return what + " is delivered here" + (seconds ? ", " + (seconds < 60 ? plural(seconds, "second") : plural(Math.round(seconds / 60), "minute")) + " after it on average" : "") + ".";
}

// tornDownWhen says when e is torn down.
export const tornDownWhen = (e) => (!e.branch ? "When main drops it or its tags" : e.branch === "main" ? "When main stops matching it" : "When its branch is archived, or main stops matching it");

// deliveryStep is how delivery d went, as a History step says it: its state, its title and its words. next is the delivery that
// brought another commit after it, if one did, which ended what d held; d is what its environment holds now without one.
export function deliveryStep(d, next) {
  const step = (state, ...parts) => ({ state, title: d.kind === "teardown" ? "Teardown" : d.subject || "Delivery #" + d.number, words: [...parts, "#" + d.number].filter(Boolean).join(" \u00b7 ") });
  const reason = d.reason ? unstopped(plainText(d.reason)) : null;
  if (d.state === "failed") return step("failed", "failed " + fromNow(d.endedAt || d.queuedAt), reason);
  if (d.state === "cancelled") return step("never", "cancelled " + fromNow(d.endedAt || d.queuedAt), reason);
  if (d.state === "waiting") return step("never", "waits for a member to start it");
  if (d.state === "queued") return step("never", "queued " + fromNow(d.queuedAt), cantStart(d) ? "can\u2019t start" : reason);
  if (running(d)) return step("now", d.kind === "teardown" ? "deletes everything" : doingOrState(d), deliveryLeft(d));
  if (d.kind === "teardown") return step("past", "torn down " + fromNow(d.endedAt));
  if (d.dryRun) return step("past", "dry run " + fromNow(d.endedAt), wouldChange(d));
  return next ? step("past", sinceWhen(d.endedAt) + " to " + sinceWhen(next.endedAt)) : step("holds", "live since " + sinceWhen(d.endedAt));
}

// replaces is whether delivery d ended what those before it held: it brought a commit, or deleted everything.
export const replaces = (d) => ended(d) && d.state === "succeeded" && !d.dryRun;
