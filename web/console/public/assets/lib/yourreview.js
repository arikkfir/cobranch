// Your review, beside the change it is of (lib/change.js), as the screens Reviewing a change draw it: what the change's base
// still asks of a merge, what goes with the review, what it says, and its verdict; then what that verdict did. Whoever may
// not review the change finds what it still needs there, and why that isn't theirs to give.

import { api } from "./api.js";
import { markCode } from "./codemarks.js";
import { linesOf } from "./diffthreads.js";
import { h } from "./dom.js";
import { draftCard, earlierDrafts, finished } from "./drafts.js";
import { mentionMenu } from "./mentionmenu.js";
import { visiting } from "./organization.js";
import { latestReviews } from "./reviewerdata.js";
import { render } from "./router.js";
import { awaySaid, goesWith, mergeNeeds, pushedMeanwhile, verdictSaid } from "./sentences/review.js";
import { base, me, shownAddress } from "./state.js";
import { ghostButton, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, failure, noticeWith } from "./ui/containers.js";
import { formField, showError, textArea } from "./ui/forms.js";
import { statusDisc, statusIcon } from "./ui/status.js";

// changing is the head that the viewer changes their review of, after its verdict: the page drawn again leaves them at it.
let changing = null;

// worded are parts, those of lib/sentences/review.js, as a page shows them: { code } in code.
export const worded = (parts) => [parts].flat().map((part) => (part.code === undefined ? part : h("code", {}, part.code)));

// viewerStanding is what the viewer is to b's change, whose head pusher pushed: whether they may review it (mayReview), whether
// they wrote or pushed its head (isOwn), whether an approval of theirs would count, which one of theirs then doesn't, nor one
// that b's checks say can't (mayApprove), and the state of their review of that head, the latest, if any (verdict).
export function viewerStanding(b, can, pusher) {
  const mayReview = !!me && !!b.commit && can("reviews.submit"), isOwn = !!me && [b.commit?.author?.principal?.id, pusher?.id].includes(me.id);
  const isRefused = !!me && (b.checks ?? []).some((c) => c.kind === "reviewer" && c.principalID === me.id && c.reviewerState === "cannot_approve");
  return { mayReview, isOwn, mayApprove: mayReview && !isOwn && !isRefused, viewerID: me?.id, verdict: me ? latestReviews(b.commit?.reviews).find((r) => r.reviewer?.id === me.id)?.state : undefined };
}

// yourReview is the aside, of b's head, which pusher pushed, for the viewer that standing tells of (viewerStanding), with the
// comments, the replies and the words that drafting holds (lib/drafts.js), null for a viewer who can't draft any. shows(path)
// tells whether the page shows the change of the file at path, and threadPath(id) the file that a thread is on, if known: what
// they drafted on any other file shows here. isOnBranch says that the branch's own page shows it, beside no change: what they
// drafted goes with it all the same, and nothing leads back to the branch.
export function yourReview(ctx, b, { drafting, standing, pusher, shows, threadPath, isOnBranch = false }) {
  const el = card({ tag: "aside", class: "change-review", "aria-label": standing.mayReview ? "Your review" : "Reviews" });
  if (!standing.mayReview) {
    el.append(reviewTitle("Reviews"), needsList(b, standing), ...withoutReview(ctx));
    return el;
  }
  const draftCount = () => (drafting ? finished(drafting.comments).length + finished(drafting.replies).length : 0);
  const isGiven = () => !!standing.verdict && changing !== b.head && !draftCount();
  const form = reviewForm(ctx, b, { drafting, standing, away: drafting && !isOnBranch ? awayDrafts(drafting, shows, threadPath) : null });
  let wasGiven = null;
  // paint shows the form, or what the verdict did, once either takes the other's place.
  const paint = () => {
    form.count();
    if (wasGiven === isGiven()) return;
    wasGiven = isGiven();
    el.replaceChildren(...(wasGiven ? verdictGiven(ctx, b, standing, isOnBranch, () => { changing = b.head; paint(); form.focus(); })
      : [earlierNotice(ctx, b, drafting, pusher), reviewTitle("Your review"), needsList(b, standing), form.el].filter(Boolean)));
  };
  drafting?.listen("review", paint);
  paint();
  return el;
}

const reviewTitle = (words) => h("h2", { class: "change-review-title" }, words);

// needsList is what b's base asks of a merge of it, a line each.
const needsList = (b, standing) => h("ul", { class: "change-needs" }, mergeNeeds(b, { mayApprove: standing.mayApprove && !standing.verdict })
  .map(({ tone, glyph, words }) => h("li", {}, statusIcon(tone, glyph), h("span", {}, worded(words)))));

// withoutReview says why the viewer can't review the change, and what they can do.
function withoutReview({ org, can }) {
  if (!me) return [reviewNote("Sign in to comment on a line, to keep what you read, and to review this change if you may."),
    secondaryButton("Sign in", { size: "m", href: base + "sign-in?" + new URLSearchParams({ return: shownAddress() }), "data-nav": "" })];
  if (can("reviews.submit")) return [reviewNote("Cobranch hasn’t recorded the push of its last commit yet, so nobody can review it.")];
  return [reviewNote("Reviewing takes the permission ", h("code", {}, "reviews.submit"), visiting(org) ? ", which you don’t have in " + org.name + "." : ", which your roles in " + org.name + " don’t have.",
    can("messages.post") ? " You can still comment in the conversation." : "")];
}
const reviewNote = (...words) => h("p", { class: "change-review-note" }, words);

// verdictGiven is what stands in the form's place once the viewer gave their verdict: what it did, the way back to the branch,
// unless its page shows it (isOnBranch), and Change your review, which change follows.
function verdictGiven({ at }, b, standing, isOnBranch, change) {
  const { tone, glyph, title, text } = verdictSaid(b, standing.verdict, standing);
  return [statusDisc(tone, glyph, { size: 40 }), h("div", { class: "change-review-said" }, reviewTitle(worded(title)), reviewNote(worded(text))),
    h("div", { class: "change-review-verdicts" }, isOnBranch ? null : primaryButton("Back to the branch", { size: "l", href: at.branchPage(b.name), "data-nav": "" }), (isOnBranch ? secondaryButton : ghostButton)("Change your review", { size: "l", onclick: change }))];
}

// earlierNotice says that a push came while the viewer reviewed the head before it, with what they drafted there and didn't
// send: Keep them brings it into this review, and Drop them forgets it. It is null while there is nothing of the kind.
function earlierNotice({ path }, b, drafting, pusher) {
  const earlier = drafting ? earlierDrafts(path, b.name, b.head) : null;
  if (!earlier) return null;
  const [title, text] = pushedMeanwhile(pusher?.displayName ?? b.commit.author.principal?.displayName ?? b.commit.author.name, earlier);
  const isOne = earlier.commentCount + earlier.replyCount === 1, them = isOne || !earlier.commentCount && !earlier.replyCount ? "it" : "them";
  const settle = (act) => () => { act(); render(); };
  return noticeWith({ tone: "warning", lead: null, title, text: worded(text), beneath: [secondaryButton("Keep " + them, { onclick: settle(earlier.keep) }), ghostButton("Drop " + them, { onclick: settle(earlier.drop) })] });
}

// awayDrafts are the comments and the replies of drafting whose file the page doesn't show, by shows and threadPath as
// yourReview has them, such as one that a push took out of the change: the review still takes them, so each shows, under what
// it is on, to be written again or taken out.
function awayDrafts(drafting, shows, threadPath) {
  const on = (path, words) => [path ? [h("code", {}, path), " · "] : null, words];
  const said = h("p", { class: "change-review-note" }), el = h("div", { class: "change-review-away" }, said);
  const paint = () => {
    el.hidden = el.children.length < 2;
    said.textContent = awaySaid(el.children.length - 1);
  };
  const show = (list, d, where) => {
    const draft = h("div", { class: "change-review-away-draft" }, h("p", { class: "change-review-on" }, where));
    draft.append(draftCard(list, d, () => drafting.changed(), () => { draft.remove(); paint(); }));
    el.append(draft);
  };
  for (const c of drafting.comments) if (!shows(c.anchor.path)) show(drafting.comments, c, on(c.anchor.path, linesOf(c.anchor)));
  for (const r of drafting.replies) {
    const path = threadPath(r.threadID);
    if (!path || !shows(path)) show(drafting.replies, r, on(path, "Reply to a comment"));
  }
  paint();
  return el;
}

// verdicts are the buttons that send the review, each its state, its words and what draws it; whoever wrote or pushed the
// head can only comment on it.
const verdicts = [["approved", "Approve", (words, attrs) => primaryButton(words, { glyph: "check", ...attrs })], ["changes_requested", "Ask for changes", secondaryButton], ["neutral", "Only comment", ghostButton]];
const ownVerdicts = [["neutral", "Comment", secondaryButton]];

// reviewForm writes the viewer's review of b's head: what goes with it of what drafting holds, what it says, which drafting
// keeps until it is sent, and the verdicts, each of which sends it all. away are the drafts that show nowhere else, where the
// change shows beside it for its reader to comment on. It answers the element, count(), which counts again what goes with it, and focus().
function reviewForm({ path, at }, b, { drafting, standing, away }) {
  const goes = h("p", { class: "change-review-goes", "aria-live": "polite" }), problem = failure();
  const text = textArea({ value: drafting?.body, size: "l", maxlength: 65536, "aria-label": "What you say about the whole change", placeholder: "Say something about the whole change, if you like", oninput: () => {
    if (!drafting) return;
    drafting.body = text.value;
    drafting.changed();
  } });
  const field = formField(null, markCode(mentionMenu(text)));
  const comments = () => finished(drafting?.comments ?? []), replies = () => finished(drafting?.replies ?? []);
  const count = () => {
    goes.textContent = goesWith(comments().length, replies().length);
    goes.hidden = !goes.textContent;
  };
  const send = (state) => async (e) => {
    const button = e.currentTarget, isBare = !text.value.trim() && !comments().length && !replies().length;
    if (isBare && state !== "approved") {
      showError(field, state === "neutral" ? "Say something, or comment on a line." : "Say what to change, or comment on a line.");
      return text.focus();
    }
    problem.el.hidden = true;
    showBusy(button);
    const review = { state, body: text.value, ...(comments().length + replies().length ? { branch: b.name, comments: comments(), replies: replies() } : {}) };
    try {
      await api("POST", path + "/commits/" + b.head + "/reviews", review);
    } catch (err) {
      showReady(button);
      return problem.fail(err);
    }
    changing = null;
    drafting?.sent();
    render();
  };
  const buttons = (standing.isOwn ? ownVerdicts : verdicts).map(([state, words, draw]) => draw(words, { size: "l", onclick: send(state) }));
  const el = h("div", { class: "change-review-form" }, standing.isOwn ? reviewNote("You wrote or pushed its last commit, so your approval wouldn’t count. You can comment on it.") : null,
    goes, away, field, problem.el, h("div", { class: "change-review-verdicts" }, buttons), away ? h("p", { class: "change-review-foot" }, "Each comment opens a thread in the branch’s conversation.") : null);
  return { el, count, focus: () => text.focus() };
}
