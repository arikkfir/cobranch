// The activity of a branch on its page (lib/branch.js), or of an archived one on its own (pages/repo/archived.js): what
// lib/activity.js draws an activity from, the result of a review in it, and how it goes on from the page of one of the branch's
// stops to that of the next, which are pages of their own.

import { activity } from "./activity.js";
import { filterIn, showInAddress } from "./activityfilter.js";
import { api } from "./api.js";
import { branchPath } from "./branchdata.js";
import { eventLine } from "./branchevents.js";
import { archivedSubject, branchSubject, headAuthorOf, linkedMessage, linkedThread, messageNodes } from "./chat.js";
import { hasActivity, keepActivity } from "./conversationhost.js";
import { h } from "./dom.js";
import { ago, commitLink, plural, whenExactly } from "./format.js";
import { visiting } from "./organization.js";
import { pageActivity, pageTabs } from "./pageactivity.js";
import { authorParts, principalParts } from "./principal.js";
import { shownPrincipal } from "./principaldata.js";
import { countsNoMore, verdictOf } from "./sentences/branchrows.js";
import { base, follows, me, shownAddress } from "./state.js";
import { secondaryButton } from "./ui/actions.js";
import { activityComment, activityReview } from "./ui/activity.js";

const entryTypes = ["message", "review_comment", "review", "action", "change"];
const gone = "Someone since gone";

// shown is the activity drawn last: { marks, subject, box, stop, isOver, tabs } and what activity answers.
let shown = null;

// branchActivity is the activity of b, a branch as its page has it, for the page of ctx, the one drawn last while it is of the
// same branch and its viewer may do the same there: box, which stands beside the page, tabs, the tabs that show it in a window
// with no room for both, and show(filter), which shows what filter keeps of it.
export function branchActivity(ctx, b) {
  const isVisitor = visiting(ctx.org), may = (p) => !isVisitor && ctx.can(p), asks = !isVisitor && ctx.orgCan("agents.assign");
  const marks = JSON.stringify([ctx.path, b.archivedAt ? b.id : b.name, me?.id, ["messages.post", "messages.moderate"].map(may), asks, ctx.repo.visibility, Boolean(ctx.at.commit)]);
  if (shown?.marks !== marks || shown.isOver) shown = begun(ctx, b, marks, subjectOf(ctx, b, may, asks));
  else goOn(ctx, b);
  const { box, tabs, open } = shown, own = shown;
  // What the page before followed ends with it, but the activity goes on if the next page takes it.
  follows({ abort: () => (own.el.isConnected ? keepActivity(own.el) : own.stop()) }, "activity");
  hasActivity({ el: own.el, open, stop: own.stop });
  return { box, tabs: tabs.el, show: (filter) => { tabs.show("activity"); return own.show(filter); } };
}

// begun is a new activity, of subject, on the page of ctx.
function begun(ctx, b, marks, subject) {
  const stop = new AbortController(), own = { marks, subject, isOver: false, entryCount: undefined, tabs: pageTabs(ctx.main) };
  own.stop = () => { own.isOver = true; stop.abort(); };
  Object.assign(own, activity(subject, stop.signal, { onCount: (count) => { own.entryCount = count; own.tabs.count(count); } }));
  own.box = pageActivity(own.el);
  own.open = () => { own.tabs.show("activity"); return own.reveal(); };
  if (linkedMessage() || linkedThread()) own.open();
  return own;
}

// goOn has shown go on on the page of ctx, as b is now: on that of another stop at the same filter, unless its address asks for
// one, and as far down as it was read.
function goOn(ctx, b) {
  const { subject, box } = shown, isMoved = !ctx.main.contains(box);
  if (subject.head !== b.head) {
    Object.assign(subject, { head: b.head, headAuthorID: headAuthorOf(b) });
    shown.redraw();
  }
  if (!isMoved) return;
  shown.tabs = pageTabs(ctx.main);
  shown.tabs.count(shown.entryCount);
  const list = shown.el.lastElementChild, { scrollTop } = list, asked = filterIn(location.search);
  requestAnimationFrame(() => { list.scrollTop = scrollTop; });
  if ((asked.types || asked.authors.length || asked.open) && JSON.stringify(asked) !== JSON.stringify(shown.shownFilter())) shown.show(asked);
  else showInAddress(shown.shownFilter());
  if (linkedMessage() || linkedThread()) shown.open();
}

// subjectOf is b's conversation (lib/chat.js) as its activity takes it, for a viewer who may do what may answers, and ask agents
// if asks. head is the commit that b is at, which a review of another says that it no longer counts for.
function subjectOf(ctx, b, may, asks) {
  const { org, repo, path, at } = ctx, isMain = !b.base;
  const subject = b.archivedAt ? archivedSubject(org, repo, path, at, b, may) : branchSubject(org, repo, path, at, b.name, may, headAuthorOf(b));
  Object.assign(subject, { types: entryTypes, timeline: branchPath(path, b) + "/timeline", ask: asks, placeholder: "Write a message", head: b.head, linesAt: linesReader(path),
    note: visiting(org) ? "Members of " + org.name + " write here." : "You read this. Writing here takes the permission to post messages in " + repo.slug + ".",
    noteAction: () => (me ? null : secondaryButton("Sign in", { size: "s", href: base + "sign-in?" + new URLSearchParams({ return: shownAddress() }), "data-nav": "" })),
    eventLine: (entry) => eventLine({ org, at, isMain }, entry),
    reviewCard: (review, comments, isOpenOnly) => reviewCard({ org, at, head: isMain ? null : subject.head }, review, comments, isOpenOnly) });
  subject.readers.name = isMain ? b.name : "#" + b.number;
  if (repo.visibility === "public") Object.assign(subject.readers, { words: "everyone, visitors too", firstWords: undefined });
  return subject;
}

// linesReader reads the lines from first to last of the file that a review comment is on, at its commit, each file once; null for
// a file without lines to show.
function linesReader(path) {
  const reads = new Map();
  return async (anchor, first, last) => {
    const file = path + "/blob?" + new URLSearchParams({ ref: anchor.sha, path: anchor.path });
    if (!reads.has(file)) reads.set(file, api("GET", file));
    const { text, binary } = await reads.get(file);
    return text && !binary ? text.split("\n").slice(first - 1, last) : null;
  };
}

// reviewCard is the result of review, with a row for each of its comments (lib/activity.js), of which isOpenOnly says that only
// the open ones are here. An approval or a request for changes of another commit than head, the branch's, holds nothing any more,
// and says so.
function reviewCard({ org, at, head }, review, comments, isOpenOnly) {
  const { reviewer, reviewerKind, sha, submittedAt, html } = review, isAgent = reviewerKind === "agent", options = { agent: isAgent, org, size: 28 };
  const who = reviewer ? { ...principalParts({ ...reviewer, kind: reviewerKind }, options), label: shownPrincipal(reviewer).name } : { ...authorParts({ name: gone }, options), label: gone };
  const code = (commit) => h("code", {}, commitLink(at, commit, { inSentence: false })), past = head && sha !== head ? countsNoMore(review) : null, openCount = comments.filter(({ isResolved }) => !isResolved).length;
  return activityReview({ ...who, agent: isAgent, when: h("time", { datetime: submittedAt, title: whenExactly(submittedAt) }, ago(submittedAt)), on: code(sha), verdict: past ?? verdictOf(review) }, {
    note: past ? [past.did + ", before ", code(head), " was pushed."] : null, content: html?.trim() ? messageNodes(html) : null,
    commentsNote: isOpenOnly ? plural(openCount, "open comment") : plural(comments.length, "comment") + ", " + openCount + " open",
    comments: comments.map(({ isResolved, replyCount, ...comment }) => activityComment({ ...comment, isResolved, note: isResolved ? "Resolved" : replyCount ? replyCount + (replyCount === 1 ? " reply" : " replies") : "No reply yet" })) });
}
