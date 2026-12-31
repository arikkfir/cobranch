// The page that reviews a branch's change, one file at a time, as the screens Reviewing a change draw it: the files at the
// left (lib/changedfiles.js), the change of the one that shows (lib/filechange.js), with the threads of the branch's
// conversation and what the viewer drafts under its lines, and their review at the right (lib/yourreview.js). The address
// names the file that its viewer picked, path=, a file of the change by its number, #file-2, or a message in a thread on its
// lines, #message-…, and so shows the file there. An archived branch's change shows so too, with nothing to review.

import { api } from "./api.js";
import { branchPath } from "./branchdata.js";
import { archivedSubject, branchSubject, headAuthorOf } from "./chat.js";
import { changedFilesList } from "./changedfiles.js";
import { copyBranchName, copyBranchReference } from "./code.js";
import { leftOut, onlyWhitespace, revealLinked, unreadChanges } from "./diff.js";
import { lineThreads } from "./diffthreads.js";
import { h } from "./dom.js";
import { fileChanges, layoutSwitch, pathsOf } from "./filechange.js";
import { icon } from "./icons.js";
import { arrival } from "./place.js";
import { author, principal } from "./principal.js";
import { latestReviews } from "./reviewerdata.js";
import { reviewDrafting } from "./reviews.js";
import { render } from "./router.js";
import { reveal } from "./scroll.js";
import { hasChange } from "./sentences/branchrows.js";
import { changeOpening, changeStanding, checksLine, previewSaid } from "./sentences/review.js";
import { base, me } from "./state.js";
import { issueIcon } from "./statusicons.js";
import { plainSubject } from "./subjectline.js";
import { inverseButton, link, secondaryButton } from "./ui/actions.js";
import { diffStat } from "./ui/code.js";
import { emptyCard, failure, hero, notice } from "./ui/containers.js";
import { checkbox, option } from "./ui/forms.js";
import { statusIcon } from "./ui/status.js";
import { viewedMarks } from "./viewed.js";
import { chosenWhitespace, whitespaceURL } from "./whitespace.js";
import { viewerStanding, worded, yourReview } from "./yourreview.js";

// shownFile is the file that the page showed last, by its path, null once its viewer read every one, and the arrival
// (lib/place.js) it showed at: the page drawn again shows the same.
let shownFile = { arrival: null, path: null };

// changePage is the page of the change of the branch b, which has a base.
export async function changePage(ctx, b) {
  const { org, repo, path, at, can } = ctx, isLive = !b.archivedAt, title = isLive ? "Review" : "Its change";
  ctx.recrumb([{ label: repo.slug, href: ctx.root, code: true }, { label: "Branches", href: ctx.root + "/branches" + (isLive ? "" : "?state=archived") }, branchCrumb(org, repo, at, b),
    { label: title, windowTitle: title + " · " + b.name, tools: issueLinks(org, b.issues) }]);
  const drafting = isLive ? reviewDrafting(path, b, can) : null, whitespace = chosenWhitespace();
  const isRead = isLive ? b.ahead !== 0 : hasChange(b), marksChange = me && isLive && isRead; // only a signed-in viewer keeps marks
  const subject = isLive ? branchSubject(org, repo, path, at, b.name, can, headAuthorOf(b)) : archivedSubject(org, repo, path, at, b, can);
  // What can't be read of the rest leaves the change without it, and the threads and the marks say so.
  const [change, threads, marks, environments, pusher] = await Promise.all([
    isRead ? api("GET", whitespaceURL(branchPath(path, b) + "/diff", whitespace.ignored())).catch((err) => ({ err })) : { files: [], filesLeftOut: 0 },
    isRead ? lineThreads(subject, drafting).catch((err) => ({ err })) : null,
    marksChange ? viewedMarks(branchPath(path, b) + "/viewed").catch((err) => ({ err })) : null,
    !isLive ? [] : api("GET", path + "/environments?" + new URLSearchParams({ branch: b.name })).then((r) => r.environments, () => []),
    me && isLive && b.commit ? api("GET", path + "/commits/" + b.head).then((c) => c.push?.pusher, () => undefined) : undefined]);
  const standing = viewerStanding(b, can, pusher), d = change.err ? null : change;
  const top = [h("div", { class: "change-top" }, changeHero(b, d, standing), changeFacts(ctx, b, d, environments))];
  if (!isRead) return [...top, nothingToReview(at, b)];
  const paths = new Set((d?.files ?? []).flatMap(pathsOf)), review = !isLive ? null : yourReview(ctx, b, { drafting, standing, pusher, shows: (path) => paths.has(path), threadPath: (id) => (threads?.err ? null : threads.pathOf(id)) });
  if (!d || !d.files.length) return [...top, columns(d ? noFiles(b, whitespace) : unreadChanges(change.err, () => render()), review)];
  const unreadParts = [[threads, "The conversation’s comments on these lines couldn’t be read: "], [marks, "Which of the files you read couldn’t be told: "]].filter(([part]) => part?.err)
    .map(([{ err }, words]) => notice("warning", null, words + err.message));
  const files = reviewedFiles(ctx, b, d, { threads: threads?.err ? null : threads, marks: marks?.err ? null : marks, drafting,
    whitespace: { ignored: whitespace.ignored(), set: async (on) => { whitespace.set(on); await render(); } } });
  return [...top, ...unreadParts, columns(files.el, review, files.list)];
}

// branchCrumb is the step of the breadcrumbs that leads to the page of b, a branch of org's repo: its number and its name, each
// before the button that copies the reference the number stands for, or the name.
const branchCrumb = (org, repo, at, b) => ({ label: "#" + b.number + " " + b.name, href: at.branchPage(b.name), code: true,
  parts: [{ label: "#" + b.number, copyButton: copyBranchReference(org, repo, b.number) }, { label: b.name, copyButton: copyBranchName(b.name) }] });

// columns stand beside each other where the page has room: the list of the files, if any, file, the one that shows, and the
// review, which an archived branch's change has none of.
const columns = (file, review, files = null) => h("div", { class: "change" }, h("div", { class: "change-columns" + (files ? "" : " change-columns-without-files") + (review ? "" : " change-columns-without-review") }, files, file, review));

// issueLinks are the issues that a branch works on, each a link to its page after its live status icon: the only one with its
// title, and several by their keys alone.
const issueLinks = (org, issues) => (issues?.length ? issues.map((i) => link([issueIcon(org.slug, i, { size: 14 }), h("span", { class: "change-issue-key" }, i.identifier), issues.length === 1 ? h("span", { class: "change-issue-title" }, plainSubject(i.title)) : null],
  base + org.slug + "/issues/" + i.identifier, { class: "change-issue", "data-nav": "", title: plainSubject(i.title) })) : null);

// changeHero is what the page opens with: how much b's change d is, unless it couldn't be read, and where its review stands.
function changeHero(b, d, standing) {
  const [rest, tone] = changeStanding(b, standing);
  return hero(changeOpening(b, d ? d.files.length + d.filesLeftOut : undefined), rest, { size: "m", waits: tone === "warning", tone: tone === "success" ? tone : null });
}

// changeFacts is the line under it: who wrote b's head, how its checks stand, where it runs, who approves it, and how many
// lines it adds and removes.
function changeFacts({ org, at }, b, d, environments) {
  const checks = checksLine(b), preview = previewSaid(environments), open = environments.filter((e) => e.url);
  const approvers = latestReviews(b.commit?.reviews).filter((r) => r.state === "approved" && r.reviewer).map((r) => r.reviewer);
  const fact = (...content) => h("li", {}, content);
  return h("ul", { class: "change-facts" }, b.commit ? fact(author(b.commit.author, { org }), " wrote it") : null, checks ? fact(statusIcon(checks.tone, checks.glyph), worded(checks.words)) : null,
    preview ? fact(statusIcon(preview.isUp ? "success" : "neutral", "globe"), open.length > 1 ? link(preview.words, at.branchPage(b.name, "environment"), { "data-nav": "" })
      : link(preview.words, open[0].url, { target: "_blank", rel: "noopener" })) : null,
    approvers.map((p) => fact(principal(p, { org }), " approves")), d && d.additions + d.deletions ? fact(diffStat(d.additions, d.deletions)) : null);
}

// nothingToReview stands for the change of b where b has none that its base lacks.
const nothingToReview = (at, b) => emptyCard("git-branch", b.status === "merged" ? "Nothing left to review" : "Nothing to review yet", [h("code", {}, b.name), b.status === "merged" ? " is merged: " : " has no change that ", h("code", {}, b.base), b.status === "merged" ? " holds all of its changes." : " lacks."],
  secondaryButton("Back to the branch", { href: at.branchPage(b.name), "data-nav": "" }));

// noFiles stands for a change that shows no file: its commits change none, or whitespace alone while its viewer hides that.
const noFiles = (b, whitespace) => (whitespace.ignored() ? onlyWhitespace("this branch", () => { whitespace.set(false); render(); })
  : emptyCard("git-branch", "No file changed", ["The commits of ", h("code", {}, b.name), " change no file."]));

// reviewedFiles are the list of the files of d, the change of b, and el, which holds the one that shows, over what goes on to
// the next. threads, marks and drafting are as changedFilesList takes them, each null where there is none, and whitespace, {
// ignored, set(on) }, is whether the change hides changes of whitespace alone, which set draws the page again for.
function reviewedFiles({ path, at }, b, d, { threads, marks, drafting, whitespace }) {
  const { files } = d, changes = fileChanges({ repo: path, at, d, threads, drafting }), problem = failure();
  const holder = h("div", { class: "change-file-holder" }), foot = h("div", { class: "change-foot" });
  const el = h("div", { class: "change-file" }, problem.el, holder, foot, leftOut(d));
  const hrefOf = (i) => at.changes(b.name) + "&path=" + encodeURIComponent(files[i].path);
  let shown = -1, fileCard = null;

  const layout = layoutSwitch(() => {
    drawFile();
    layout.el.querySelector("[aria-pressed=true]")?.focus({ preventScroll: true });
  });
  // The page drawn again has a box of its own, which the keyboard goes on from.
  const whitespaceBox = checkbox({ class: "change-whitespace", checked: whitespace.ignored, onchange: async () => {
    await whitespace.set(whitespaceBox.checked);
    document.querySelector(".change-whitespace")?.focus({ preventScroll: true });
  } });
  const whitespaceOption = option(whitespaceBox, "Hide whitespace");
  const list = changedFilesList({ path, b, d, threads, marks, drafting, hrefOf, open: (i) => pick(i) });
  const isRead = (i) => !!marks && marks.has(files[i]);

  // inOrder are the places of all files, those that the list shows first, in its order, and then those that it leaves out.
  const inOrder = () => [...new Set([...list.places(), ...files.keys()])];
  // nextOf is the file that its viewer goes on to from the i-th, -1 for none: the next they haven't read, in the list's order,
  // from its start again after its end, then any that the list leaves out; and with none left unread, once they read the i-th
  // too, or with no marks, the one after it.
  const nextOf = (i) => {
    const places = list.places(), all = inOrder();
    const unread = marks ? [...places.slice(places.indexOf(i) + 1), ...all].find((n) => n !== i && !isRead(n)) : undefined;
    return unread ?? (marks && !isRead(i) ? -1 : all[all.indexOf(i) + 1] ?? -1);
  };
  // mark marks the files at places as read, or as not, and answers whether the API kept it.
  const mark = async (places, on) => {
    problem.el.hidden = true;
    try {
      await marks.set(places.map((i) => files[i]), on);
      return true;
    } catch (err) {
      problem.fail({ message: "What you read couldn’t be kept: " + err.message });
      return false;
    }
  };
  // readButton is Mark read of the file that shows, or Read once it is, which takes the mark off again. A file that leaves the
  // list as it is read, one of those not read, leaves the page too: the next takes its place.
  const readButton = () => (isRead(shown) ? inverseButton : secondaryButton)(isRead(shown) ? "Read" : "Mark read", { size: "xs", glyph: "check", "aria-pressed": String(isRead(shown)),
    onclick: async () => {
      const next = nextOf(shown), isListed = () => list.places().includes(shown), wasListed = isListed();
      if (!await mark([shown], !isRead(shown))) return;
      if (wasListed && !isListed()) return pick(next, true);
      markSlot.firstChild.focus({ preventScroll: true });
    } });
  const markSlot = h("span", {});
  const paintRead = () => {
    if (shown < 0) return;
    if (marks) markSlot.replaceChildren(readButton());
    const next = nextOf(shown), goesOn = marks && !isRead(shown);
    const words = drafting && files[shown].hunks.length ? "Hover a line, or pick a few, to comment." : "";
    foot.replaceChildren(h("p", { class: "change-foot-words" }, words), goesOn || next >= 0 ? secondaryButton([goesOn ? "Mark read and go on" : "Next file", icon("arrow-right")], { class: "change-go-on", onclick: async (e) => {
      // Marked, the file may leave a list of those not read: what comes after it is asked first.
      e.currentTarget.disabled = true;
      if (goesOn && !await mark([shown], true)) return paintRead();
      pick(next, true);
    } }) : "");
  };

  const drawFile = () => {
    fileCard = changes.card(shown, { layout: layout.shown(), layoutTools: [layout.el, whitespaceOption], actions: marks ? [markSlot] : [], inTwoLines: true });
    holder.replaceChildren(fileCard.el);
  };
  // show shows the file at place i, or, where i is none, that its viewer read every one.
  const show = (i) => {
    shown = i;
    shownFile = { arrival, path: files[i]?.path ?? null };
    list.choose(i);
    foot.hidden = i < 0;
    if (i < 0) return holder.replaceChildren(everyFileRead());
    drawFile();
    paintRead();
  };
  // pick shows the file its viewer chose, whose address it is from now on; ahead has the keyboard go on from it.
  const pick = (i, ahead = false) => {
    problem.el.hidden = true;
    show(i);
    history.replaceState(history.state, "", i < 0 ? at.changes(b.name) : hrefOf(i));
    if (holder.getBoundingClientRect().top < 0 || ahead) reveal(holder, "start");
    if (ahead) {
      holder.tabIndex = -1;
      holder.focus({ preventScroll: true });
    }
  };
  const everyFileRead = () => emptyCard("check", "You read every file", (files.length === 1 ? "The one there is, as it is now." : "All " + files.length + " of them, as they are now.") + " A file that changes after this shows as not read again.",
    secondaryButton("Read them again", { onclick: async () => { if (await mark([...files.keys()], false)) pick(inOrder()[0], true); } }), { tone: "success" });

  // opened is the file that the page opens at: the one it showed, drawn again, or none while its viewer has still read every
  // one; or the one that its address names, or else the first that its viewer hasn't read, in the list's order.
  const opened = () => {
    const placeOf = (named) => (named ? files.findIndex((f) => pathsOf(f).includes(named)) : -1), all = inOrder(), isAllRead = all.every(isRead);
    if (shownFile.arrival === arrival && (shownFile.path === null ? isAllRead : placeOf(shownFile.path) >= 0)) return placeOf(shownFile.path);
    const numbered = Number(/^#file-(\d+)$/.exec(location.hash)?.[1]) - 1;
    const named = [placeOf(threads?.linkedPath()), files[numbered] ? numbered : -1, placeOf(new URLSearchParams(location.search).get("path"))].find((i) => i >= 0);
    return named ?? (marks ? all.find((i) => !isRead(i)) ?? -1 : all[0]);
  };
  marks?.listen(paintRead);
  threads?.follow(el);
  show(opened());
  if (threads && shown >= 0) revealLinked(threads, () => fileCard.showLines());
  return { list: list.el, el };
}
