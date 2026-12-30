// What the page of a change's review says (lib/change.js): what the page opens with, what the change's base still asks of
// it, what goes with the viewer's review and what that review did. A name that reads as code, a check's or a branch's, is
// { code } among the words.

import { andList, capitalized, plural, shortSHA } from "../format.js";
import { adviceFrom, isReviewable, latestReviews, requiredReviewers, reviewerState } from "../reviewerdata.js";
import { countOf, inFiles, inWords, opening } from "./words.js";

// checksOf are the checks of branch b, of kind.
export const checksOf = (b, kind) => (b.checks || []).filter((c) => c.kind === kind);
const hasEnded = (c) => c.status === "successful" || c.status === "failed";

// missingApprovals is how many more approvals the base of branch b asks of its head.
export const missingApprovals = (b) => checksOf(b, "approvals").reduce((n, c) => n + Math.max(0, c.required - c.count), 0);

// joined is parts, each the words of one thing, as a sentence lists them: "one, two and three".
const joined = (parts) => parts.flatMap((part, i) => [i === 0 ? "" : i === parts.length - 1 ? (parts.length > 2 ? ", and " : " and ") : ", ", ...part]).filter(Boolean);

// changeOpening is what the page opens with: how many commits branch b brings, and how many files they change, unless that
// isn't known.
export function changeOpening({ ahead, archivedAt }, fileCount) {
  if (fileCount === undefined) return ahead ? opening(ahead, "commit") + (archivedAt ? "." : " to review.") : archivedAt ? "Its change." : "A change to review.";
  if (!fileCount) return "This branch changes no file.";
  return (ahead ? opening(ahead, "commit") + (ahead === 1 ? " changes " : " change ") : archivedAt ? "It changed " : "This branch changes ") + plural(fileCount, "file") + ".";
}

// changeStanding is what follows it: where the review of b's head stands, and the tone that says whom it waits for. verdict
// is the state of the viewer's review of the head, if any, and mayApprove whether an approval of theirs would count.
export function changeStanding(b, { verdict, viewerID, mayApprove = false } = {}) {
  if (b.status === "merged") return ["It’s merged."];
  if (b.archivedAt) return ["It was archived without merging."];
  if (verdict === "approved") return ["You approved it.", "success"];
  if (verdict === "changes_requested") return ["You asked for changes.", "warning"];
  const missing = missingApprovals(b), reviewers = checksOf(b, "reviewer").filter((c) => !c.met), awaited = reviewers.filter((c) => isReviewable(c.reviewerState)), stuck = reviewers.find((c) => !isReviewable(c.reviewerState));
  if (awaited.some((c) => c.principalID === viewerID)) return ["It waits for your review.", "warning"];
  if (awaited.length) return ["It waits for " + andList(awaited.map((c) => reviewerName(b, c))) + "."];
  if (missing === 1 && mayApprove && !verdict && !stuck) return ["Yours is the last review.", "warning"];
  if (missing) return ["It waits for " + countOf(missing, "more approval") + ".", mayApprove ? "warning" : undefined];
  if (stuck) return [capitalized(reviewerState(stuck.reviewerState).short(stuck.principalID === viewerID ? "you" : reviewerName(b, stuck))) + "."];
  return checksOf(b, "approvals").some((c) => c.required) || checksOf(b, "reviewer").length ? ["It has the approvals it needs."] : [];
}

// reviewerName is what the page calls the reviewer whose approval check c asks for: their name, where b's reviews or its
// review tasks say it, or their username.
export function reviewerName(b, c) {
  const known = [...(b.reviewTasks || []).map((t) => t.agent), ...((b.commit && b.commit.reviews) || []).map((r) => r.reviewer)];
  return known.find((p) => p && p.id === c.principalID)?.displayName ?? c.name;
}

// checksLine says how the checks that b's base asks for stand, all of them in one line; null where it asks for none.
export function checksLine(b) {
  const checks = checksOf(b, "annotation");
  if (!checks.length) return null;
  const count = (is) => checks.filter(is).length, passed = count((c) => c.status === "successful") + " of " + plural(checks.length, "check") + " passed";
  const failedCount = count((c) => c.status === "failed"), openCount = count((c) => !hasEnded(c));
  if (failedCount) return { tone: "danger", glyph: "circle-x", words: [passed + ", " + failedCount + " failed"] };
  if (openCount) return { tone: "info", glyph: "loader-circle", words: [passed + ", " + openCount + (openCount === 1 ? " is running" : " are running")] };
  return { tone: "success", glyph: "circle-check", words: [passed] };
}

// previewSaid is what the change's own environments, those that environments lists with an address, say of where it runs: the
// words, and whether it is up; null while it has none.
export function previewSaid(environments) {
  const open = environments.filter((e) => e.url), isUp = open.length > 0 && open.every((e) => e.health === "healthy");
  if (!open.length) return null;
  return { isUp, words: open.length > 1 ? opening(open.length, "preview") + (isUp ? " are up" : "") : isUp ? "Preview is up" : "Preview" };
}

// reviewerLine says how the reviewer whose approval check c of b asks for stands.
function reviewerLine(b, c, sha) {
  const name = reviewerName(b, c), s = reviewerState(c.reviewerState);
  if (c.reviewerState === "approved") return { tone: "success", glyph: "circle-check", words: [name + " approves ", sha] };
  if (c.reviewerState === "changes_requested") return { tone: "danger", glyph: "circle-x", words: [name + " asked for changes to ", sha] };
  return { tone: s.tone, glyph: s.icon, words: [capitalized(s.short(name))] };
}

// approversLine names those whose approval b's base doesn't ask for by name, or answers null.
function approversLine(b, reviews, sha) {
  const required = requiredReviewers(b);
  const names = reviews.filter((r) => r.state === "approved" && r.reviewer && !required.has(r.reviewer.id)).map((r) => r.reviewer.displayName);
  return names.length ? { tone: "success", glyph: "circle-check", words: [andList(names) + (names.length === 1 ? " approves " : " approve "), sha] } : null;
}

// mergeNeeds are what b's base asks of a merge of its head, a line each, { tone, glyph, words }: its conflict with it, its checks,
// its reviewers, its approvals, those who asked for changes though it doesn't ask for them, and the open comments and the missing issue
// that hold the merge. mayApprove says whether an approval of the viewer's, who hasn't reviewed it, would be one of them.
export function mergeNeeds(b, { mayApprove = false } = {}) {
  const sha = { code: shortSHA(b.head) }, reviews = latestReviews(b.commit && b.commit.reviews), missing = missingApprovals(b);
  const reviewers = checksOf(b, "reviewer"), base = { code: b.base };
  const threads = checksOf(b, "threads").find((c) => !c.met);
  const yours = !mayApprove ? "" : missing === 1 ? ", which yours would be" : ", one of which yours would be";
  return [...checksOf(b, "conflict").map((c) => ({ tone: "danger", glyph: "circle-x", words: ["It conflicts with ", base, " in ", ...inFiles(c.paths)] })),
    checksLine(b), ...reviewers.map((c) => reviewerLine(b, c, sha)), approversLine(b, reviews, sha),
    missing ? { tone: "warning", glyph: "circle-dashed", words: [opening(missing, "more approval") + yours] } : null,
    ...adviceFrom(b, reviews).map((p) => ({ tone: "warning", glyph: "circle-alert", words: [p.displayName + " asked for changes to ", sha] })),
    threads ? { tone: "danger", glyph: "circle-x", words: [opening(threads.count, "comment") + (threads.count === 1 ? " is" : " are") + " open, which holds the merge"] } : null,
    checksOf(b, "issue").some((c) => !c.met) ? { tone: "danger", glyph: "circle-x", words: ["No issue is linked, and ", base, " asks for one"] } : null,
    b.status !== "merged" && !reviewers.length && !checksOf(b, "approvals").some((c) => c.required) ? { tone: "success", glyph: "circle-check", words: [base, " asks for no approval"] } : null].filter(Boolean);
}

// heldBy are what holds b's merge, the words of one thing each.
function heldBy(b) {
  const of = (is) => checksOf(b, "annotation").filter((c) => !c.met && is(c)), failed = of((c) => c.status === "failed"), open = of((c) => c.status !== "failed");
  const checks = (list, one, many) => (list.length > 2 ? [[inWords(list.length) + " checks " + many]] : list.map((c) => [{ code: c.name }, " " + one]));
  const missing = missingApprovals(b), threads = checksOf(b, "threads").find((c) => !c.met);
  return [...checksOf(b, "conflict").map((c) => ["it conflicts with ", { code: b.base }, " in ", ...inFiles(c.paths)]), ...checks(failed, "failed", "failed"), ...checks(open, "hasn’t passed yet", "haven’t passed yet"),
    ...checksOf(b, "reviewer").filter((c) => !c.met).map((c) => [reviewerName(b, c) + (c.reviewerState === "changes_requested" ? " asked for changes" : " hasn’t approved it")]),
    ...(missing ? [["it waits for " + countOf(missing, "more approval")]] : []), ...(threads ? [[countOf(threads.count, "comment") + (threads.count === 1 ? " is open" : " are open")]] : []),
    ...(checksOf(b, "issue").some((c) => !c.met) ? [["no issue is linked"]] : [])];
}

// standsNow says whether b can merge, or what still holds it.
function standsNow(b) {
  const base = { code: b.base }, held = heldBy(b);
  if (b.status === "merged") return ["It’s in ", base, "."];
  if (held.length) return [opening(held.length, "thing") + " still " + (held.length === 1 ? "holds" : "hold") + " it: ", ...joined(held), "."];
  return ["It has all that ", base, " asks for", b.autoMerge && b.autoMerge.queue ? ", and is in the merge queue." : ", and waits to be merged."];
}

// verdictSaid is what the viewer's review of b's head, of state, did: { tone, glyph, title, text }. mayApprove says whether an
// approval of theirs would count.
export function verdictSaid(b, state, { viewerID, mayApprove }) {
  const sha = { code: shortSHA(b.head) };
  if (state === "approved") return { tone: "success", glyph: "check", title: ["You approved ", sha], text: standsNow(b) };
  const theirs = checksOf(b, "reviewer").find((c) => c.principalID === viewerID);
  if (state === "changes_requested") return { tone: "warning", glyph: "circle-alert", title: ["You asked for changes to ", sha],
    text: theirs ? (isReviewable(theirs.reviewerState) ? ["It can’t merge until you approve it."] : standsNow(b)) : [{ code: b.base }, " doesn’t ask for your approval by name, so your review holds nothing back."] };
  return { tone: "info", glyph: "message-square", title: ["You commented on ", sha],
    text: missingApprovals(b) ? ["It still waits for " + countOf(missingApprovals(b), "more approval") + (mayApprove ? ", and yours counts." : ".")] : standsNow(b) };
}

// draftedWords is how many comments and how many replies there are, those there are none of left out: "2 comments and 1
// reply".
const draftedWords = (commentCount, replyCount, say) => [commentCount ? say(commentCount, "comment") : "", replyCount ? say(replyCount, "reply", "replies") : ""].filter(Boolean);

// goesWith says what the viewer's review takes with it, or nothing.
export function goesWith(commentCount, replyCount) {
  const parts = draftedWords(commentCount, replyCount, (n, one, many = one + "s") => n + " " + (n === 1 ? one : many));
  return parts.length ? parts.join(" and ") + (commentCount + replyCount === 1 ? " goes with it" : " go with it") : "";
}

// awaySaid says that count drafts are on files that the change doesn't show, over those drafts.
export const awaySaid = (count) => opening(count, "draft") + (count === 1 ? " is on a file" : " are on files") + " that this change doesn’t show.";

// pushedMeanwhile says that name's push came while the viewer drafted a review of the commit before it, and what of that
// hasn't been sent: its comments, its replies, or what the review itself said.
export function pushedMeanwhile(name, { head, commentCount, replyCount }) {
  const parts = draftedWords(commentCount, replyCount, countOf), isOne = commentCount + replyCount === 1;
  return [name + " pushed while you were reading.", [parts.length ? capitalized(parts.join(" and ")) + " you wrote on " : "What you wrote on ", { code: shortSHA(head) }, parts.length && !isOne ? " haven’t been sent." : " hasn’t been sent."]];
}
