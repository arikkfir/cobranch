// What a branch's page says (lib/branch.js): how the branch stands, in one sentence over its stops, which of them the page
// opens, who wants what of it, and what stands beside the title of each part. Words that aren't plain are parts: { code } for
// what reads as code, and { words, opens } for a link or a button, where opens names what it leads to.

import { plainText } from "../ansi.js";
import { autoMergeOffParts, autoMergedFor, autoMergedHow } from "../automerge.js";
import { tries } from "../deliveries.js";
import { andList, atWhen, capitalized, plural, shortSHA, sinceWhen } from "../format.js";
import { candidateWords, ordinal, timeoutWords } from "../mergequeue.js";
import { isReviewable, reviewerState } from "../reviewerdata.js";
import { checksOf, missingApprovals, reviewerName } from "./review.js";
import { inFigures, inWords, opening, sentence, unstopped } from "./words.js";

const main = { code: "main" };
// commit is the commit of sha, as every part of the page names one.
export const commit = (sha) => ({ code: shortSHA(sha) });

// dayWhen is when something happened, as a line that names nothing else of that day says it: today 14:22, yesterday at 14:20,
// then on Dec 26.
export const dayWhen = (at, now = new Date()) => atWhen(at, now).replace(/^at /, "today ");

// coded are names in code, as a sentence lists them, three at most, and otherwise their count, of what one names.
const coded = (names, one) => (names.length > 3 ? [opening(names.length, one)] : listed(names));
const listed = (names) => names.flatMap((name, i) => [i === 0 ? "" : i === names.length - 1 ? " and " : ", ", { code: name }]).filter(Boolean);

// isDelivery is whether a check called name is of a delivery to an environment, which the stop Preview tells of.
export const isDelivery = (name) => name.startsWith("delivery/");

// stopNames are a branch's stops, in their order, and mainStops those that main's own page has.
const stopNames = ["push", "checks", "preview", "review", "queue", "live"];
const mainStops = ["checks", "live"];

// tabStops are the stops by what the address of a branch's page calls them: their own names, and those of the tabs that the
// page had, which hold the same things. mainTabStops are main's.
const tabStops = { jobs: "checks", environment: "preview", ...Object.fromEntries(stopNames.map((name) => [name, name])) };
const mainTabStops = { jobs: "checks", environment: "live", ...Object.fromEntries(mainStops.map((name) => [name, name])) };

// stopNamed is the stop that tab, of the address of b's page, names, or undefined.
export function stopNamed(b, tab) {
  const names = b.base ? tabStops : mainTabStops;
  return Object.hasOwn(names, tab) ? names[tab] : undefined;
}

// byItself says for whom b merges by itself once nothing holds it, where that is so.
const byItself = (b) => (b.autoMerge && !b.autoMerge.queue ? ["It merges by itself after that, for " + b.autoMerge.holder.displayName + "."] : []);

// spaced are sentences, each parts, one after another.
const spaced = (...sentences) => sentences.filter((parts) => parts.length).flatMap((parts, i) => (i ? [" ", ...parts] : parts));

// inFiles names the files of paths, or the first four of six or more and how many more there are.
const inFiles = (paths) => (paths.length > 5 ? [...paths.slice(0, 4).flatMap((path) => [{ code: path }, ", "]).slice(0, -1), " and " + (paths.length - 4) + " more"] : listed(paths));

function pushWay(b, { mayLink }) {
  const { push } = b.stops, paths = checksOf(b, "conflict")[0]?.paths ?? [];
  if (push.conflicting) return { tone: "danger", lead: "It conflicts with main.", rest: spaced(["The two change ", ...inFiles(paths), ". Merge main into it, resolve " + (paths.length === 1 ? "it" : "them") + ", and push."], byItself(b)) };
  if (push.issueMissing) return { tone: "danger", lead: "Blocked at its push.", rest: spaced(mayLink ? ["main asks for a linked issue. Name one in the description, or ", { words: "link one", opens: "issue" }, "."] : ["main asks for a linked issue, and it has none."], byItself(b)) };
  if (push.state === "running" || b.status !== "empty") return { tone: "info", lead: "Processing.", rest: spaced(["Cobranch is working out what the push of ", commit(b.head), " brings."], byItself(b)) };
  return { tone: null, lead: "Nothing to merge.", rest: ["main has every commit of it already."] };
}

function checksWay(b) {
  const { checks } = b.stops, sha = commit(b.head), asked = checksOf(b, "annotation").filter((c) => !isDelivery(c.name));
  const named = (...statuses) => asked.filter((c) => statuses.includes(c.status)).map((c) => c.name);
  const failed = named("failed"), running = named("in_progress"), pending = named("pending"), missing = asked.filter((c) => !c.status).map((c) => c.name);
  if (failed.length) return { tone: "danger", lead: "Blocked at its checks.", rest: spaced([...coded(failed, "check"), " failed on ", sha, ". Every push is checked again."], byItself(b)) };
  const open = running.length ? running : pending, isOne = open.length === 1;
  if (open.length) {
    const goesOn = running.length ? (isOne ? " is still running" : " are still running") : isOne ? " hasn’t started" : " haven’t started";
    return { tone: "info", lead: "Its checks are running.", rest: spaced(checks.requiredCount === 1 ? [...coded(open, "check"), goesOn + " on ", sha, "."] : [checks.requiredPassedCount + " of " + checks.requiredCount + " passed on ", sha, ", and ", ...lowered(coded(open, "check")), goesOn + "."], byItself(b)) };
  }
  return { tone: "danger", lead: "Blocked at its checks.", rest: spaced([...coded(missing, "check"), (missing.length === 1 ? " hasn’t" : " haven’t") + " reported on ", sha, ", and main asks for " + (missing.length === 1 ? "it." : "them.")], byItself(b)) };
}

// lowered are parts that start a sentence, within one.
const lowered = ([first, ...rest]) => [typeof first === "string" ? first.toLowerCase() : first, ...rest];

// triesAgain says when the controller takes up again what failed to deliver to e, or that it gave up.
export function triesAgain(e) {
  const minuteCount = tries(e);
  if (e.state === "error") return " Nothing tries it again until someone delivers it, or pushes a fix.";
  return minuteCount === null ? "" : " It tries again " + (minuteCount < 1 ? "now." : "in " + plural(minuteCount, "minute") + ".");
}

// failedTo says why the one of environments whose delivery failed did, and undefined without one.
function failedTo(environments) {
  const e = environments.find((one) => ["drift", "error"].includes(one.state) && one.latestDelivery?.state === "failed");
  if (!e) return undefined;
  const reason = unstopped(plainText(e.failureReason || e.latestDelivery.reason || ""));
  return [capitalized(e.target.displayName) + " failed to take ", e.latestDelivery.sha ? commit(e.latestDelivery.sha) : "it", (reason ? ": " + reason : "") + "." + triesAgain(e)];
}

function previewWay(b, { environments = [] }) {
  const { preview } = b.stops, sha = commit(b.head);
  if (preview.state === "failed") return { tone: "danger", lead: "Blocked at its preview.", rest: spaced(failedTo(environments) ?? ["main asks that ", sha, " be delivered first, and its delivery failed."], byItself(b)) };
  if (preview.state === "running") return { tone: "info", lead: "Its preview is on its way.", rest: spaced(["main asks that ", sha, " be delivered first."], byItself(b)) };
  if (preview.state === "waiting") return { tone: "warning", lead: "Its preview is paused.", rest: spaced(["main asks that ", sha, " be delivered first, and it waits until the preview resumes."], byItself(b)) };
  return { tone: "danger", lead: "Blocked at its preview.", rest: spaced(["main asks that ", sha, " be delivered first, and nothing delivers it yet."], byItself(b)) };
}

// openComments says that the comments of b's reviews that hold its merge are open; also, for one of the things that hold it.
const openComments = (count, also) => [opening(count, "comment") + (count === 1 ? " is open" : " are open") + (also ? " too." : count === 1 ? ". Once it is resolved, it goes on." : ". Once the last is resolved, it goes on.")];

// asksApproval says how many approvals b's base asks for, where it lacks some, and whose, awaited, the names of those who
// haven't given theirs.
function asksApproval(b, awaited) {
  const approvals = checksOf(b, "approvals").find((c) => !c.met), whose = andList(awaited.map((name) => (name === "you" ? "your" : name + "’s"))) + " approval";
  if (!approvals) return awaited.length ? ["main asks for " + whose + "."] : [];
  return ["main asks for " + inFigures(approvals.required, "approval") + ", and it has " + (approvals.count || "none") + "." + (awaited.length ? " It asks for " + whose + " too." : "")];
}

function reviewWay(b, { viewerID }) {
  const { review } = b.stops, sha = commit(b.head), holding = checksOf(b, "reviewer").filter((c) => !c.met), threads = checksOf(b, "threads").find((c) => !c.met);
  const nameOf = (c) => (c.principalID === viewerID ? "you" : reviewerName(b, c));
  const agent = review.by?.displayName ?? "An agent", merges = byItself(b), comments = (also) => (threads ? openComments(threads.count, also) : []);
  if (review.state === "running") {
    const task = (b.reviewTasks ?? []).find((t) => t.agent.id === review.by?.id), isLast = holding.length + missingApprovals(b) === 1 && !threads;
    const reads = task ? [["queued", "waiting"].includes(task.state) ? "It is about to read " : "It reads ", sha, " in ", { words: "task #" + task.taskNumber, opens: "task", number: task.taskNumber }, "."] : ["It reads ", sha, "."];
    return { tone: "ai", lead: agent + " is reading it.", rest: spaced(reads, isLast ? ["Its approval is the last thing main asks for."] : [], comments(true), merges) };
  }
  if (review.state === "failed") {
    const by = holding.find((c) => c.principalID === review.by?.id), others = holding.filter((c) => c !== by && isReviewable(c.reviewerState)).map(nameOf);
    return { tone: "danger", lead: "Blocked at review.", rest: spaced([(review.by?.id === viewerID && viewerID ? "You" : agent) + " asked for changes to ", sha, "."], asksApproval(b, [...(by ? [nameOf(by)] : []), ...others]), comments(true), merges) };
  }
  const stuck = holding.find((c) => !isReviewable(c.reviewerState) || ["failed", "cancelled"].includes(c.reviewerState));
  if (stuck) return { tone: "danger", lead: "Blocked at review.", rest: spaced(reviewerState(stuck.reviewerState).why(reviewerName(b, stuck), sha, stuck.reason), comments(true)) };
  const awaited = holding.map(nameOf), asks = asksApproval(b, awaited);
  if (asks.length) return { tone: "warning", lead: awaited.includes("you") ? "It waits for your review." : "It needs a review.", rest: spaced(asks, comments(true), merges) };
  return { tone: "danger", lead: "Blocked at review.", rest: spaced(comments(false), merges) };
}

// ejected says why the merge queue took b out, with the run that failed there, where that is known.
function ejected(b, failedRun) {
  const ended = b.autoMergeEnded, then = "Fix it, or merge it again.";
  if (ended?.annotation) return [{ code: ended.annotation }, " failed with main merged in", ...(failedRun ? [", ", { words: "run #" + failedRun.number, opens: "run", number: failedRun.number }] : []), ". " + then];
  const why = sentence(ended?.message || b.stops.queue.message);
  return [(why ? why + " " : "") + then];
}

function queueWay(b, { failedRun }) {
  const { queue, review } = b.stops, sha = commit(b.head), holder = b.autoMerge ? ", for " + b.autoMerge.holder.displayName + "." : ".";
  if (!queue) return { tone: null, lead: "Open.", rest: review.requiredCount ? ["It has " + review.approvalCount + " of the " + inFigures(review.requiredCount, "approval") + " that main asks for, at ", sha, "."] : ["It has everything that main asks for, at ", sha, "."] };
  if (queue.state === "failed") return { tone: "danger", lead: "Taken out of the merge queue.", rest: ejected(b, failedRun) };
  if (queue.state !== "running") return { tone: "success", lead: "Ready to merge.", rest: ["It has everything that main asks for, at ", sha, "."] };
  const candidate = b.autoMerge?.queue?.candidate;
  if (candidate) return { tone: "info", lead: "Being tested with main.", rest: ["The merge queue runs its checks once more, with main at ", commit(candidate.base), holder] };
  if (queue.position) return { tone: "info", lead: placeInLine(queue.position) + ".", rest: ["The merge queue tests it with main when its turn comes" + holder] };
  return { tone: "info", lead: "Joining the merge queue.", rest: ["It has everything that main asks for, at ", sha, "."] };
}

// placeInLine is a place in the merge queue: First in line, 12th in line.
const placeInLine = (position) => placeOf(position) + " in line";
const placeOf = (position) => ["First", "Second", "Third"][position - 1] ?? ordinal(position);

// mergedHow says how b merged and for whom, or who merged it, and when.
function mergedHow(b, now) {
  const holder = autoMergedFor(b), at = b.merge ? " " + atWhen(b.merge.at, now) : "";
  if (holder) return "It merged " + (b.autoMergeEnded.candidate ? "through the queue" : "by itself") + at + ", for " + holder.displayName + ".";
  return b.merge?.by ? b.merge.by.displayName + " merged it" + at + "." : "It merged" + at + ".";
}

function liveWay(b, { mergeSHA, environments = [], mayArchive, now }) {
  const { live, preview } = b.stops, names = live.environments.map(({ name }) => capitalized(name)), isOne = names.length < 2;
  const who = names.length ? andList(names) : "It", merge = mergeSHA ? commit(mergeSHA) : "it";
  const tidy = mayArchive && preview.environments.length ? " Archive it to tear down its " + (preview.environments.length === 1 ? "preview." : "previews.") : "";
  if (live.state === "done") return { tone: "success", lead: live.since ? "Live since " + sinceWhen(live.since, now) + "." : "Merged and live.", rest: [mergedHow(b, now) + tidy] };
  if (live.state === "skipped") return { tone: null, lead: "Merged.", rest: ["Nothing is delivered from main, so its way ends here." + tidy] };
  if (live.state === "failed") return { tone: "danger", lead: "Merged, but not live.", rest: failedTo(environments) ?? [who + " failed to take ", merge, "."] };
  if (live.state === "waiting") return { tone: "warning", lead: "Merged, but not live.", rest: [who + (isOne ? " is" : " are") + " paused, so ", mergeSHA ? merge : "the merge", " waits until " + (isOne ? "it resumes." : "they resume.")] };
  return { tone: "info", lead: "Merged, on its way to live.", rest: [who + (isOne ? " takes " : " take "), merge, b.merge ? " since " + sinceWhen(b.merge.at, now) + "." : "."] };
}

const ways = { push: pushWay, checks: checksWay, preview: previewWay, review: reviewWay, queue: queueWay, live: liveWay };

// wayOf is how b, a branch other than main, stands, over its stops: { tone, lead, rest }, of which rest is parts and tone null
// for one that nobody waits for. viewerID is who looks; mayLink and mayArchive whether they may link an issue to it, and
// archive it; mergeSHA the commit that main came to with its merge; environments those that the stop it stands at has read, of
// which one says why its delivery failed; and failedRun the run that had the merge queue take it out.
export const wayOf = (b, viewer = {}) => ways[b.stops.at](b, { now: new Date(), ...viewer });

// endedOf is how b, an archived branch, ended, as wayOf has it: whether it merged, by whom and when, then who archived it, and
// what became of the commits that main lacks.
export function endedOf(b, now = new Date()) {
  const by = b.archivedBy, when = " archived it " + atWhen(b.archivedAt, now);
  if (b.status === "merged") {
    const isOne = by && !autoMergedFor(b) && b.merge?.by?.id === by.id;
    return { tone: null, lead: "Merged, then archived.", rest: [unstopped(mergedHow(b, now)) + (isOne ? ", and" + when : by ? ", and " + by.displayName + when : ", and it was archived " + atWhen(b.archivedAt, now)) + "."] };
  }
  const lost = b.ahead === undefined ? "The commits that main lacks are on no branch." : !b.ahead ? "main has every commit of it." : b.ahead === 1 ? "Its commit is on no branch." : "Its " + b.ahead + " commits are on no branch.";
  return { tone: null, lead: "Never merged.", rest: [(by ? by.displayName + when : "It was archived " + atWhen(b.archivedAt, now)) + ". " + lost] };
}

// purposeOf is what whoever is behind b wants of it, or did, after their name: of a branch other than main, what it would
// merge or merged. principal is who merged it, or whom it merged for, in place of its author; null for one since gone. One
// that merged by itself has lead, what comes before the name.
export function purposeOf(b, now = new Date()) {
  if (b.status === "merged") {
    const holder = autoMergedFor(b), count = b.stops?.push.commitCount, when = b.merge ? ", " + dayWhen(b.merge.at, now) : "";
    if (holder) return { lead: [(count ? inFigures(count, "commit") + " merged" : "Merged") + " into ", main, " " + autoMergedHow(b) + ", for "], principal: holder, words: [when] };
    return { principal: b.merge?.by ?? null, words: ["merged " + (count ? inFigures(count, "commit") : "it") + " into ", main, when] };
  }
  if (b.ahead === undefined) return { words: ["pushed ", commit(b.head), ", to merge into ", main] };
  return b.ahead ? { words: [(b.archivedAt ? "wanted" : "wants") + " to merge " + inFigures(b.ahead, "commit") + " into ", main] } : { words: [(b.archivedAt ? "had" : "has") + " nothing to merge into ", main] };
}

// aheadWords is how far b is from its base: "37 commits ahead of main, 5 behind", or what it brought once it merged.
export function aheadWords(b) {
  if (b.status === "merged") return b.stops?.push.commitCount ? inFigures(b.stops.push.commitCount, "commit") + " merged into main" : "Merged into main";
  if (b.ahead === undefined) return b.archivedAt ? "Its commits were never counted" : "Cobranch is counting what it brings";
  if (!b.ahead) return "Nothing ahead of main";
  return inFigures(b.ahead, "commit") + " ahead of main" + (b.behind ? ", " + b.behind + " behind" : "");
}

// pushSays is what the part Push says of a branch whose commits it can't list: that main has them, that nobody counted them yet,
// or that there are none to merge, which mayArchive may archive.
export const pushSays = (b, mayArchive) => (b.status === "merged" ? "main has every commit of it." : b.ahead === undefined ? (b.archivedAt ? "It was archived before Cobranch worked out what it brought." : "Its commits and files show here once Cobranch has worked out the push.")
  : "main has every commit of it already." + (b.archivedAt ? "" : " Push one more" + (mayArchive ? ", or archive it." : ".")));

// checksNote is how the checks on commit sha stand, those that b's base asks for or, of a branch that nothing is asked of, all.
export function checksNote({ requiredCount, requiredPassedCount, count, passedCount }, sha) {
  if (!count) return [];
  return [requiredCount ? requiredPassedCount + " of " + requiredCount + " required passed on " : passedCount + " of " + count + " passed on ", commit(sha)];
}

// previewNote is how the environments of a branch hold its head: "2 environments run 9f3c2e1, and one is on its way".
export function previewNote(environments, head) {
  const there = environments.filter((e) => e.revision === head), others = environments.filter((e) => e.revision !== head), sha = commit(head);
  if (!others.length) return [there.length === 1 ? "Runs " : inFigures(there.length, "environment") + " run ", sha];
  if (environments.length === 1) return others[0].revision ? ["Still runs ", commit(others[0].revision)] : ["Takes ", sha, " for the first time"];
  if (!there.length) return ["None of its " + environments.length + " environments runs ", sha, " yet"];
  return [inFigures(there.length, "environment") + (there.length === 1 ? " runs " : " run "), sha, ", and " + inWords(others.length) + (others.length === 1 ? " doesn’t yet" : " don’t yet")];
}

// reviewNote is what the reviews of b's head come to: the approvals that count, of those that main asks for, and the open
// comments that hold its merge.
export function reviewNote(b) {
  const { approvalCount, requiredCount, openThreadCount } = b.stops.review;
  const approvals = requiredCount ? [approvalCount + " of " + plural(requiredCount, "approval") + " on ", commit(b.head)] : approvalCount ? [plural(approvalCount, "approval")] : ["main asks for " + (checksOf(b, "reviewer").length ? "a review" : "no approval")];
  return [...approvals, openThreadCount ? " · " + plural(openThreadCount, "comment") + (openThreadCount === 1 ? " is open" : " are open") : ""].filter(Boolean);
}

// queueNote is how b stands with the merge queue, and queueSays what the queue does with it next, or did, in parts. length is
// how many branches the queue holds, and checks how many checks of its candidate passed and how many there are, both where they
// are known; timeoutSeconds is how long the queue waits for a candidate. A visitor, who doesn't read the queue, learns that
// alone.
export function queueNote(b, { length, checks, now = new Date() } = {}) {
  const { queue } = b.stops, ended = b.autoMergeEnded, candidate = b.autoMerge?.queue?.candidate;
  if (b.status === "merged") return b.merge ? "Merged " + dayWhen(b.merge.at, now) : "Merged";
  if (b.archivedAt) return "Not merged";
  if (!queue) return null;
  if (candidate) return capitalized(candidateWords(candidate)) + (checks?.count ? " · " + checks.passedCount + " of " + checks.count + " checks passed" : "");
  if (queue?.position) return length > 1 ? placeOf(queue.position) + " of " + length : placeInLine(queue.position);
  if (!b.autoMerge && ended && !["merged", "merged_by_hand", "archived"].includes(ended.reason)) return (ended.reason === "ejected" ? "Taken out " : "Left ") + dayWhen(ended.at, now);
  return "Not in the queue yet";
}

export function queueSays(b, { timeoutSeconds, now = new Date() } = {}) {
  const a = b.autoMerge, ended = b.autoMergeEnded, holder = a?.holder.displayName, candidate = a?.queue?.candidate;
  if (b.status === "merged") return mergedSays(b);
  if (b.archivedAt) return ["It was archived before anyone " + (ended?.reason === "ejected" ? "queued it again." : "merged it.")];
  if (!b.stops.queue) return ["Only members see whether it is in the merge queue. The queue merges main in, runs the checks again, and then moves main."];
  if (candidate) return ["Built " + dayWhen(candidate.since, now) + " with main at ", commit(candidate.base), ", for " + holder + ". main moves to it once every check has ended well."];
  if (a?.queue) return [holder + " added it " + dayWhen(a.since, now) + ". The queue tests one branch at a time, each with main as it then is" + (timeoutSeconds ? ", and takes out one that doesn’t finish within " + timeoutWords(timeoutSeconds) + "." : ".")];
  if (a) return ["It joins the merge queue once it is ready, for " + holder + ", who asked " + dayWhen(a.since, now) + ". The queue merges main in, runs the checks again, and then moves main."];
  const why = ended?.reason === "turned_off" ? [(ended.by?.displayName ?? "Someone since gone") + " took it out"] : ended && ended.reason !== "ejected" ? autoMergeOffParts(ended, undefined, commit) : null;
  if (why) return [...capitalizedParts(why), ". Nothing else changed."];
  if (ended?.reason === "ejected") return ["The branch keeps its checks and its reviews. Merge it again once this is fixed, or if it wasn’t the branch’s fault."];
  return ["Once someone merges it, the queue merges main in, runs the checks again, and then moves main."];
}

// mergeAsks says what the requirements of main ask of every merge into it: checks, in parts, reviews, issue, null where it asks
// for none, and queue.
export function mergeAsks({ annotations, reviews, resolvedThreads, linkedIssue, mergeQueue }) {
  const approvalCount = reviews?.approvals ?? 0, names = reviews?.reviewers ?? [], whose = andList(names.map((name) => name + "’s"));
  const approvals = approvalCount ? opening(approvalCount, "approval") + (names.length ? ", " + whose + (approvalCount > names.length ? " among them" : "") : "") : names.length ? capitalized(whose) + " approval" : "";
  const comments = resolvedThreads ? (approvals ? ", and every comment resolved" : "Every comment resolved") : "";
  return { checks: annotations.length ? listed(annotations) : ["None"], reviews: approvals + comments || "None", issue: linkedIssue ? "One that the branch works on" : null,
    queue: "Every merge goes through it, and has " + timeoutWords(mergeQueue.timeoutSeconds) + " to pass" };
}

// capitalizedParts are parts that go on from other words, as the start of a sentence.
const capitalizedParts = ([first, ...rest]) => [typeof first === "string" ? capitalized(first) : first, ...rest].filter((part) => part !== "");

// mergedSays is how a merged branch came to its base, and as which commit, where that is known.
function mergedSays(b) {
  const holder = autoMergedFor(b), sha = b.autoMergeEnded?.candidate?.commit;
  if (holder) return [(sha ? "The queue" : "Auto-merge") + " merged it into main for " + holder.displayName, ...(sha ? [", as ", commit(sha)] : []), "."];
  return [b.merge?.by ? b.merge.by.displayName + " merged it into main." : "Somebody since gone merged it into main."];
}
