// The part Review of a branch's page (lib/branch.js): the review that holds its merge, whole, with the comments it left open;
// then everyone who reviews its head, and how each stands; and the viewer's own review.

import { api } from "./api.js";
import { branchPath } from "./branchdata.js";
import { branchPart, foldOf, foldedText, partNote, said } from "./branchparts.js";
import { messageNodes } from "./chat.js";
import { openThread } from "./conversationhost.js";
import { h } from "./dom.js";
import { commitLink, fromNow, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { authorParts, principalParts } from "./principal.js";
import { notPersonTitles, reviewDrafting } from "./reviews.js";
import { render } from "./router.js";
import { reviewNote } from "./sentences/branch.js";
import { hasChange, holdingReview, linesSaid, reviewersIn, verdictOf } from "./sentences/branchrows.js";
import { inFigures } from "./sentences/words.js";
import { me } from "./state.js";
import { ghostButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { codeLines } from "./ui/code.js";
import { card, well } from "./ui/containers.js";
import { message, messageBody } from "./ui/conversation.js";
import { agentPill } from "./ui/people.js";
import { pill } from "./ui/status.js";
import { viewerStanding, yourReview } from "./yourreview.js";

// shownThreadCount is how many of the comments that a review left open its card shows, before the link to all of them.
const shownThreadCount = 3;

// reviewPart is the part Review of b.
export async function reviewPart(ctx, b, reads) {
  const { path, at, can } = ctx, reviewers = reviewersIn(b), holding = holdingReview(b, reviewers), others = reviewers.filter((r) => r !== holding);
  const isOpen = !b.archivedAt && !["merged", "empty"].includes(b.status), { openThreadCount } = b.stops.review;
  const [threads, pusher] = await Promise.all([holding ? threadsOf(ctx, b, holding.review) : [], me && b.commit ? reads.commit().then((c) => c.push?.pusher, () => undefined) : undefined]);
  const standing = viewerStanding(b, can, pusher), earlier = reviewers.flatMap((r) => r.earlier.map((review) => ({ ...r, review, says: null, pill: verdictOf(review), asks: null })))
    .sort((x, y) => y.review.submittedAt.localeCompare(x.review.submittedAt));
  const list = (items) => card({}, h("ul", { class: "branch-reviewers" }, items.map((r) => h("li", {}, reviewerRow(ctx, b, r)))));
  return branchPart("Review", { note: said(ctx, b, reviewNote(b)), tool: hasChange(b) ? secondaryButton("Read the change", { size: "s", href: at.changes(b.name), "data-nav": "" }) : null },
    holding ? card({ class: "branch-holding" }, reviewerRow(ctx, b, holding), threads) : null,
    others.length ? list(others) : holding ? null : partNote("Nobody has reviewed it."),
    openThreadCount > threads.length ? h("div", {}, ghostButton(inFigures(openThreadCount, "open comment"), { glyph: "message-square", href: at.changes(b.name), "data-nav": "" })) : null,
    earlier.length ? foldOf(inFigures(earlier.length, "earlier review"), async () => [list(earlier)], ctx.fail) : null,
    isOpen && standing.mayReview ? yourReview(ctx, b, { drafting: reviewDrafting(path, b, can), standing, pusher, isOnBranch: true }) : null);
}

// reviewerRow is one of reviewersIn, or an earlier review of theirs: who they are, whether a merge waits for them, what they
// said, or what they do, their verdict, and Start review or Review again, which asks an agent, for a viewer who may push.
function reviewerRow(ctx, b, { reviewer, username, agent, isRequired, review, says, pill: { tone, glyph, word }, asks }) {
  const { avatar, name } = reviewer ? principalParts({ ...reviewer, username: reviewer.username ?? username, kind: review?.reviewerKind }, { agent, org: ctx.org, size: 32 }) : authorParts({ name: "Someone since gone" }, { size: 32 });
  const isMachine = review && !review.byPerson && !agent, isUncounted = isMachine && review.reviewerKind === "job";
  const when = review && !says ? h("span", { class: "branch-reviewer-when", title: whenExactly(review.submittedAt) }, isMachine ? h("span", { title: notPersonTitles[review.reviewerKind] ?? notPersonTitles.job }, "Not a person · ") : null, "on ", h("code", {}, commitLink(ctx.at, review.sha ?? b.head)), " · ", fromNow(review.submittedAt)) : null;
  return h("article", { class: "branch-reviewer" }, avatar, h("div", { class: "branch-reviewer-words" },
    h("div", { class: "branch-reviewer-name" }, name, agent ? agentPill() : null, isRequired ? pill("Required") : null, when),
    says ? h("p", { class: "branch-reviewer-says" }, said(ctx, b, says)) : review?.html ? foldedText("review:" + review.id, review.html) : null,
    isUncounted ? h("p", { class: "branch-reviewer-says" }, "Its approval doesn’t count towards those main asks for.") : null),
  h("div", { class: "branch-reviewer-ends" }, pill(word, { tone, glyph }), asks && username && ctx.can("repo.push") ? askButton(ctx, b, username, asks) : null));
}

// askButton asks the agent called username for a review of b's head, in the words of asks.
function askButton({ path, fail }, b, username, asks) {
  const button = (asks === "Start review" ? secondaryButton : ghostButton)(asks, { size: "s", onclick: () => {
    showBusy(button);
    api("POST", path + "/branches/" + encodeURIComponent(b.name) + "/review", { agent: username }).then(render, (err) => { showReady(button); fail(err); });
  } });
  return button;
}

// threadsOf draw the first of the comments that review left open on b, each with the lines it is on. What can't be read of
// them leaves the review to its own words.
async function threadsOf(ctx, b, review) {
  const chat = await api("GET", branchPath(ctx.path, b) + "/chat?limit=100").catch(() => ({ threads: [] }));
  return Promise.all(chat.threads.filter((t) => t.reviewID === review.id && !t.resolvedAt).slice(0, shownThreadCount).map((t) => openComment(ctx, t)));
}

// openComment is thread t, which a review opened: its comment, the lines that it is on, with one around them, and its answers.
async function openComment({ path, org }, t) {
  const [first, ...answers] = t.messages.filter((m) => !m.deletedAt), { anchor } = t;
  const file = anchor ? await api("GET", path + "/blob?" + new URLSearchParams({ ref: anchor.sha, path: anchor.path })).catch(() => null) : null;
  const says = (m) => messageBody(messageNodes(m.html));
  const answer = (m) => {
    const parts = m.author ? principalParts(m.author, { org, size: 28 }) : authorParts({ name: "Someone since gone" }, { size: 28 });
    return message({ ...parts, label: m.author?.displayName ?? "Someone since gone", when: h("time", { datetime: m.createdAt, title: whenExactly(m.createdAt) }, fromNow(m.createdAt)), agent: m.taskNumber ? {} : null }, says(m));
  };
  return h("div", { class: "branch-comment" }, first ? says(first) : null,
    anchor ? well([h("div", { class: "branch-comment-on" }, icon("file"), h("code", {}, anchor.path), h("span", {}, linesSaid(anchor)), ghostButton("Thread open", { size: "xs", onclick: () => openThread(t.id) })), quoted(file, anchor)]) : ghostButton("Thread open", { size: "xs", onclick: () => openThread(t.id) }),
    answers.map(answer));
}

// quoted are the lines of file that anchor is on, with the one before and the one after; null for a file without lines to show.
function quoted(file, { startLine, endLine }) {
  if (!file?.text || file.binary) return null;
  const lines = file.text.split("\n"), from = Math.max(1, startLine - 1);
  return codeLines(lines.slice(from - 1, endLine + 1), null, { firstNumber: from, commented: [startLine, endLine] }).el;
}
