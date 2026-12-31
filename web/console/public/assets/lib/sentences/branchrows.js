// What the rows of a branch's page say, under the stop that they belong to (lib/branch.js): an environment that has its commit
// or takes it next, a check of its head, and who reviews it. Words that aren't plain are parts, as lib/sentences/branch.js has them.

import { plainText } from "../ansi.js";
import { deliveryLeft } from "../deliveries.js";
import { waitReason } from "../deliverywaits.js";
import { capitalized, doing, fromNow, plural } from "../format.js";
import { newestRuns } from "../mergequeue.js";
import { latestReviews, reviewersOf } from "../reviewerdata.js";
import { commit, isDelivery, triesAgain } from "./branch.js";
import { environmentWords, liveSince, standingName } from "./environments.js";
import { forTime, inFigures, sentence, unstopped } from "./words.js";

// addressSaid is where environment e answers, without what every address has.
const addressSaid = (e) => (e.url ? [{ code: e.url.replace(/^https?:\/\//, "").replace(/\/$/, "") }] : ["It has no address"]);

// atWork are what a delivery does to an environment in each state of one that runs.
const atWork = { rendering: "rendering its manifests", applying: "applying its manifests", deleting: "deleting what it holds" };

// environmentRow is what the row of environment e says: title, how it stands with the branch's commit, and note, where it
// answers, or why it stands so. isLive is for one of main, whose title says since when it runs what it runs.
export function environmentRow(e, { isLive = false } = {}) {
  const name = capitalized(e.target.displayName), d = e.latestDelivery, runs = e.revision ? commit(e.revision) : null;
  const takes = d?.sha ? commit(d.sha) : "its commit", why = [sentence(environmentWords(e))], address = addressSaid(e);
  switch (standingName(e)) {
    case "deleting": return { title: [name + " is being deleted"], note: why };
    case "cantStart": return { title: [name + " can’t take ", takes, " yet"], note: why };
    case "syncing": return { title: [name + ", " + (doing(d) ? doing(d).charAt(0).toLowerCase() + doing(d).slice(1) : atWork[d.state])], note: deliveryLeft(d) ? [capitalized(deliveryLeft(d))] : address };
    case "failed": return { title: [name + " failed to take ", takes], note: [(sentence(e.failureReason || d?.reason) + triesAgain(e)).trim() || "Its delivery says no more."] };
    case "paused": return { title: [name + " is paused"], note: e.sync === "out_of_sync" || !runs ? ["A push waits until it resumes."] : ["It keeps ", runs, " until it resumes."] };
    case "waiting": return { title: [name + " waits to take ", takes], note: why };
    case "queued": return { title: [name + " takes ", takes, " next"], note: [sentence(waitReason(d)) || "It waits its turn."] };
    case "empty": return { title: [name + " holds nothing yet"], note: ["Its first delivery hasn’t started."] };
    case "drifted": return { title: [name + " has drifted"], note: why };
    case "degraded": return { title: [name + " runs ", runs, ", and is degraded"], note: address };
    case "missing": return { title: [name + " runs ", runs, ", and part of it is missing"], note: address };
    case "starting": return { title: [name + " runs ", runs, ", and is starting"], note: address };
    default: return { title: syncedTitle(e, name, runs, isLive), note: d?.state === "cancelled" || (e.dryRun && environmentWords(e)) ? why : address };
  }
}

// syncedTitle is the title of environment e, called name, which holds the commit runs.
function syncedTitle(e, name, runs, isLive) {
  const d = e.latestDelivery, isDelivered = d?.state === "succeeded" && d.kind === "deliver" && d.sha === e.revision;
  if (e.dryRun) return [name + " compares ", runs, ", and applies nothing"];
  if (isLive) return [name + " runs ", runs, liveSince(e)];
  return isDelivered ? [name + ", delivered " + fromNow(d.endedAt) + (d.startedAt ? " in " + forTime(d.startedAt, d.endedAt) : "")] : [name + " runs ", runs];
}

// liveNote is how the environments of main stand with branch b, beside the title of the part Live: mergeSHA is the commit that
// main came to with its merge, where that is known.
export function liveNote(b, environments, mergeSHA) {
  const { live } = b.stops, only = environments.length === 1 ? environments[0] : null;
  if (!environments.length) return [live.state === "skipped" ? "This stop is skipped" : b.status === "merged" ? "Delivered" : "Not delivered yet"];
  if (b.status !== "merged") return [only ? "Takes it after the merge" : "They take it after the merge"];
  if (live.state === "done") return only && mergeSHA && only.revision === mergeSHA ? ["Runs ", commit(mergeSHA), ", the merge"] : [only ? "Runs the merge" : "All of them run the merge"];
  if (live.state !== "running" && only?.revision && only.revision !== mergeSHA) return ["Still runs ", commit(only.revision)];
  return mergeSHA ? [only ? "Takes " : "They take ", commit(mergeSHA), ", the merge"] : [only ? "Takes the merge" : "They take the merge"];
}

// checksIn are the checks of a commit, in the order that its rows have them: those that requiredNames name, the failed ones
// first, then the others by name, and the jobs that manualJobs names, which start by hand. Each is { name, run, annotation,
// isRequired, isManual }: the newest of runs that is its job's, what it set, and neither for one that hasn't reported. Those of
// deliveries are left out, but withDeliveries.
export function checksIn({ runs, annotations, requiredNames = [], manualJobs = [] }, { withDeliveries = false } = {}) {
  const byName = new Map();
  const of = (name) => byName.get(name) ?? byName.set(name, { name, isRequired: requiredNames.includes(name), isManual: false }).get(name);
  for (const run of newestRuns(runs).values()) of(run.job.displayName).run = run;
  for (const annotation of annotations) of(annotation.name).annotation = annotation;
  for (const name of requiredNames) of(name);
  for (const name of manualJobs) if (!byName.has(name)) of(name).isManual = true;
  const hasFailed = ({ run, annotation }) => (run ? ["failed", "cancelled"].includes(run.state) : annotation?.status === "failed");
  const rank = (c) => (c.isManual ? 3 : !c.isRequired ? 2 : hasFailed(c) ? 0 : 1);
  return [...byName.values()].filter(({ name }) => withDeliveries || !isDelivery(name)).sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name));
}

// passedOf counts checks, one that hasn't started too, but not the jobs that start by hand, for checksNote
// (lib/sentences/branch.js), as a branch's stop Checks does, for a commit that has no stops: main's, or a candidate's.
export function passedOf(checks) {
  const own = checks.filter((c) => !c.isManual), passed = own.filter(({ run, annotation }) => (run ? run.state === "succeeded" : annotation?.status === "successful"));
  return { count: own.length, passedCount: passed.length, requiredCount: 0, requiredPassedCount: 0 };
}

// countsNoMore is how an approval or a request for changes of an older head does, with what it did; null for one that never counted.
export const countsNoMore = ({ state }) => (state === "neutral" ? null : { tone: "neutral", glyph: "history", word: "No longer counts", did: state === "approved" ? "Approved" : "Asked for changes" });

// taskIn names the review task of an agent, which the page links.
const taskIn = (t) => ({ words: "task #" + t.taskNumber, opens: "task", number: t.taskNumber });

// verdicts are the pills of each verdict: a review without one commented.
const verdicts = { approved: { tone: "success", glyph: "circle-check", word: "Approved" }, changes_requested: { tone: "warning", glyph: "circle-alert", word: "Changes requested" }, neutral: { tone: "neutral", glyph: "message-square", word: "Commented" } };
export const verdictOf = ({ state }) => verdicts[state];

// unable are how those stand who can't approve a head at all, by their check's reviewerState.
const unable = {
  cannot_approve: (c) => ({ says: [sentence(c.reason) || "Their approval wouldn’t count."], pill: { tone: "warning", glyph: "triangle-alert", word: "Can’t approve" } }),
  missing: () => ({ says: ["No one has that username."], pill: { tone: "warning", glyph: "triangle-alert", word: "Missing" } }),
  not_reviewing: () => ({ says: ["None of its reviewers takes this branch’s push."], pill: { tone: "warning", glyph: "triangle-alert", word: "Doesn’t review it" } }),
};

// standsOf is how whoever item names stands with head: what their row says, null where their review says it, the pill at its end,
// and what a member may ask of an agent: its review, or another. review is their latest of head, if any.
function standsOf({ agent, task, check }, review, head) {
  const sha = commit(head), again = agent ? "Review again" : null;
  if (unable[check?.reviewerState]) return { ...unable[check.reviewerState](check), asks: null };
  if (task?.state === "waiting") return { says: ["Its task waits for a member to start it"], pill: { tone: "neutral", glyph: "circle-pause", word: "Waiting" }, asks: "Start review" };
  if (task?.state === "queued") return { says: ["It is about to read ", sha, ", in ", taskIn(task)], pill: { tone: "neutral", glyph: "clock", word: "Queued" }, asks: null };
  if (task?.state === "running") return { says: ["It reads ", sha, ", in ", taskIn(task)], pill: { tone: "ai", glyph: "loader-circle", word: "Reading" }, asks: null };
  if (["failed", "cancelled"].includes(task?.state)) {
    const reason = unstopped(plainText(task.reason || "")), hasFailed = task.state === "failed";
    return { says: [capitalized(task.state) + (reason ? ": " + reason : "") + ", in ", taskIn(task)], pill: hasFailed ? { tone: "danger", glyph: "circle-x", word: "Failed" } : { tone: "neutral", glyph: "ban", word: "Cancelled" }, asks: again };
  }
  if (review) return { says: null, pill: verdictOf(review), asks: again };
  return { says: task ? ["It ended without a review of ", sha, ", in ", taskIn(task)] : [agent ? "It hasn’t read " : "Hasn’t reviewed ", sha], pill: { tone: "neutral", glyph: "circle-dashed", word: "Not yet" }, asks: task ? again : agent ? "Start review" : null };
}

// reviewersIn are those who review b's head, or whose review b's base asks for, by name, each { reviewer, username, agent,
// isRequired, review } with how they stand (standsOf): review is their latest of the head. A review whose author is gone has no reviewer.
export function reviewersIn(b) {
  const reviews = b.commit?.reviews ?? [], checks = (b.checks ?? []).filter((c) => c.kind === "reviewer"), items = reviewersOf(b);
  const isListed = (id, name) => items.some((item) => (id ? item.reviewer?.id === id : item.username === name));
  for (const c of checks) if (!isListed(c.principalID, c.name)) items.push({ reviewer: { id: c.principalID, displayName: c.name }, agent: c.reviewerKind === "agent", username: c.name, task: null, check: c });
  for (const r of latestReviews(reviews)) if (!r.reviewer || !isListed(r.reviewer.id)) items.push({ reviewer: r.reviewer ?? null, agent: r.reviewerKind === "agent", username: r.reviewer?.username ?? "", task: null, check: null, review: r });
  return items.map((item) => {
    // Neither someone since gone nor a username nobody has says an ID: the first has the review that listed them, the other none.
    const own = item.reviewer?.id ? reviews.filter((r) => r.reviewer?.id === item.reviewer.id) : item.review ? [item.review] : [], review = own.at(-1) ?? null;
    // A check names whom it asks for by their username alone, and their review knows their name.
    return { ...item, reviewer: review?.reviewer ?? item.reviewer, isRequired: !!item.check, review, ...standsOf(item, review, b.head) };
  }).sort((x, y) => (x.reviewer?.displayName ?? "").localeCompare(y.reviewer?.displayName ?? ""));
}

// holdingReview is the one of reviewers, those of reviewersIn, whose request for changes holds b's merge, or null: the stop
// Review shows it first.
export const holdingReview = (b, reviewers) => (b.stops.review.state !== "failed" || b.status === "merged" ? null
  : reviewers.find((r) => r.review?.state === "changes_requested" && r.reviewer?.id === b.stops.review.by?.id && !["queued", "running", "waiting"].includes(r.task?.state)) ?? null);

// openCommentsSaid are the comments left open on b, which hold its merge where its base asks for them to be resolved.
export function openCommentsSaid(b) {
  const { openThreadCount: count } = b.stops.review, holds = (b.checks ?? []).some(({ kind }) => kind === "threads");
  return plural(count, "open comment") + (holds ? (count === 1 ? " holds" : " hold") + " the merge" : "");
}

// allCommits is what leads to every commit of a branch, count of them, from the few that the part Push lists.
export const allCommits = (count) => "All " + inFigures(count, "commit");

// hasChange is whether b has a change to read, which one that merged keeps, though main has all of it.
export const hasChange = (b) => b.status !== "empty";

// wholeChange is what leads to the whole change of a branch, count files, or an unknown count of them, from the few that the
// part Push lists.
export const wholeChange = (count) => (count > 1 ? "Read all " + inFigures(count, "file") + " as one change" : "Read the change");
