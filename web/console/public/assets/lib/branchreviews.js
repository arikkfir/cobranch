// The part Review of a branch's page (lib/branch.js): everyone who reviews its head, a row each, how each stands and what of it
// holds the merge, and the viewer's own review. What the reviews say is in the branch's activity (lib/branchactivity.js).

import { api } from "./api.js";
import { branchPart, partNote, said } from "./branchparts.js";
import { h } from "./dom.js";
import { commitLink, whenExactly } from "./format.js";
import { authorParts, principalParts } from "./principal.js";
import { notPersonTitles, reviewDrafting } from "./reviews.js";
import { render } from "./router.js";
import { reviewNote } from "./sentences/branch.js";
import { hasChange, holdingReview, openCommentsSaid, reviewersIn } from "./sentences/branchrows.js";
import { me } from "./state.js";
import { ghostButton, link, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card } from "./ui/containers.js";
import { pill } from "./ui/status.js";
import { viewerStanding, yourReview } from "./yourreview.js";

// openComments are the comments on a branch's lines that nobody resolved, as its activity shows them.
const openComments = { types: ["review_comment"], authors: [], open: true };

// reviewPart is the part Review of b, whose activity ctx.activity shows. The review that holds the merge comes first, and leads to
// the comments left open, which else have a button under the rows.
export async function reviewPart(ctx, b, reads) {
  const { path, at, can } = ctx, reviewers = reviewersIn(b), holding = holdingReview(b, reviewers);
  const isOpen = !b.archivedAt && !["merged", "empty"].includes(b.status), openCount = b.stops.review.openThreadCount;
  const pusher = me && b.commit ? await reads.commit().then((c) => c.push?.pusher, () => undefined) : undefined;
  const standing = viewerStanding(b, can, pusher), show = () => ctx.activity.show(openComments);
  const rows = [holding, ...reviewers.filter((r) => r !== holding)].filter(Boolean).map((r) => h("li", {}, reviewerRow(ctx, b, r, openCount && r === holding ? { says: openCommentsSaid(b), act: openCount === 1 ? "Show it" : "Show them", onclick: show } : null)));
  return branchPart("Review", { note: said(ctx, b, reviewNote(b)), tool: hasChange(b) ? secondaryButton("Read the change", { size: "s", href: at.changes(b.name), "data-nav": "" }) : null },
    rows.length ? card({}, h("ul", { class: "branch-reviewers" }, rows)) : partNote("Nobody has reviewed it."),
    openCount && !holding ? h("div", {}, ghostButton("Show " + (openCount === 1 ? "the open comment" : "the " + openCount + " open comments"), { glyph: "message-square", onclick: show })) : null,
    isOpen && standing.mayReview ? yourReview(ctx, b, { drafting: reviewDrafting(path, b, can), standing, pusher, isOnBranch: true }) : null);
}

// reviewerRow is one of reviewersIn: who they are, whether a merge waits for them, their verdict, the commit it is on, or what
// they do, and Start review or Review again, which asks an agent, for a viewer who may push. comments, on the row of the review
// that holds the merge, are what says of those left open, and act, the words of the link that shows them with onclick.
function reviewerRow(ctx, b, { reviewer, username, agent, isRequired, review, says, pill: { tone, glyph, word }, asks }, comments) {
  const { avatar, name } = reviewer ? principalParts({ ...reviewer, username: reviewer.username ?? username, kind: review?.reviewerKind }, { agent, org: ctx.org, size: 28 }) : authorParts({ name: "Someone since gone" }, { size: 28 });
  const isMachine = review && !review.byPerson && !agent, isUncounted = isMachine && review.reviewerKind === "job";
  const on = review && !says ? [h("span", { title: whenExactly(review.submittedAt) }, "on ", h("code", {}, commitLink(ctx.at, review.sha ?? b.head, { inSentence: false }))), comments ? " · " + comments.says : null,
    isMachine ? [" · ", h("span", { title: notPersonTitles[review.reviewerKind] ?? notPersonTitles.job }, "Not a person" + (isUncounted ? ", so its approval doesn’t count towards those main asks for" : ""))] : null] : said(ctx, b, says);
  return h("article", { class: "branch-reviewer" }, avatar, h("div", { class: "branch-reviewer-words" }, h("span", { class: "branch-reviewer-name" }, name), isRequired ? pill("Required") : null, pill(word, { tone, glyph }), h("span", { class: "branch-reviewer-says" }, on)),
    comments ? link(comments.act, "#", { onclick: (e) => { e.preventDefault(); comments.onclick(); } }) : null, asks && username && ctx.can("repo.push") ? askButton(ctx, b, username, asks) : null);
}

// askButton asks the agent called username for a review of b's head, in the words of asks.
function askButton({ path, fail }, b, username, asks) {
  const button = (asks === "Start review" ? secondaryButton : ghostButton)(asks, { size: "s", onclick: () => {
    showBusy(button);
    api("POST", path + "/branches/" + encodeURIComponent(b.name) + "/review", { agent: username }).then(render, (err) => { showReady(button); fail(err); });
  } });
  return button;
}
