import { annotationLink, annotationPages, annotationStatuses, annotationTook, askToDeleteAnnotation, mayDeleteAnnotation } from "../../lib/annotations.js";
import { plainText } from "../../lib/ansi.js";
import { api } from "../../lib/api.js";
import { copyBranchName } from "../../lib/code.js";
import { commitChanges } from "../../lib/commitchanges.js";
import { h } from "../../lib/dom.js";
import { plural, shortSHA, whenExactly } from "../../lib/format.js";
import { icon } from "../../lib/icons.js";
import { readTagged } from "../../lib/live.js";
import { visiting } from "../../lib/organization.js";
import { authorParts, principalParts } from "../../lib/principal.js";
import { commitReviews } from "../../lib/reviews.js";
import { branchOf, cameWith, commitOpening, commitStops, messageOf, peopleOf } from "../../lib/sentences/commit.js";
import { base, me, shownAddress } from "../../lib/state.js";
import { issueIcon } from "../../lib/statusicons.js";
import { plainSubject } from "../../lib/subjectline.js";
import { copyingButton, link, secondaryButton } from "../../lib/ui/actions.js";
import { card, emptyCard, hero, listOf, listRow, rowAside, sideLine, sideLines, sideSection } from "../../lib/ui/containers.js";
import { lineOfStops } from "../../lib/ui/data.js";
import { menuItem, moreButton } from "../../lib/ui/overlay.js";
import { statusIcon } from "../../lib/ui/status.js";

// A commit's page, as the screens A commit draw it: what it does, who wrote it and whether main holds it, over its stops,
// from who wrote it to main; then what it changes and its reviews, beside its message, who is behind it, its checks and
// what stands around it.
export const under = "branches";
// Its own sentence opens it, in place of the repository's heading.
export const heading = false;
export const accepts = (rest) => rest.length === 1;
export const crumbs = ({ rest }) => [{ label: shortSHA(rest[0]), code: true }];
export const list = ({ root }) => root + "/commits";

// The page follows its annotations and its reviews. A visitor reads only the commits that a live branch or a tag reaches,
// so one that the API answers 404 for is not public to them, as far as they can tell.
export default async function (ctx) {
  const { repo, path, at, rest, can, fail, follow, recrumb } = ctx, commitPath = path + "/commits/" + encodeURIComponent(rest[0]);
  const way = [{ label: repo.slug, href: ctx.root, code: true }];
  let c;
  try {
    const [commit, annotations, reviews] = await Promise.all([api("GET", commitPath), readTagged(commitPath + "/annotations"), readTagged(commitPath + "/reviews")]);
    c = commit;
    follow(commitPath + "/annotations", annotations.tag);
    follow(commitPath + "/reviews", reviews.tag);
  } catch (err) {
    if (err.status !== 404 && err.status !== 400) throw err;
    recrumb([...way, { label: shortSHA(rest[0]), code: true }]);
    return [noCommit(ctx, shortSHA(rest[0]))];
  }
  const b = branchOf(c);
  recrumb([...way, ...(b ? [{ label: "#" + b.number + " " + b.name, href: branchHref(at, b), code: true }] : []), { label: shortSHA(c.sha), code: true }]);
  const [changes, around] = await Promise.all([commitChanges(ctx, c.sha), readAround(ctx, c)]);
  const reviews = c.reviews.length ? commitReviews(path, c, (permission) => permission !== "reviews.submit" && can(permission), fail,
    { action: b && !b.archived ? secondaryButton("Review it on #" + b.number, { size: "xs", href: at.changes(b.name), "data-nav": "" }) : null }) : null;
  return [commitHero(at, c), stopsCard(c, around.isBranchMerged),
    h("div", { class: "commit-columns" }, h("div", { class: "commit-column" }, changes, reviews),
      h("aside", { class: "commit-aside", "aria-label": "About this commit" }, itsMessage(c), who(c), itsChecks(ctx, c, around), aroundIt(ctx, c, around.parents)))];
}

// branchHref is the address of b, a branch that a commit names, live or archived.
const branchHref = (at, b) => (b.archived ? at.archived(b.id) : at.branchPage(b.name));

// noCommit stands in the place of a commit that the repository doesn't hold, or doesn't show to a visitor.
function noCommit({ org, at }, sha) {
  if (!visiting(org)) return emptyCard("git-commit-horizontal", "No commit " + sha, "This repository holds none by that name. It may have been on a branch that was deleted, or be in another repository.",
    secondaryButton("See the commits of main", { href: at.history("main"), "data-nav": "" }), { titleTag: "h1" });
  return emptyCard("lock", "No public commit " + sha, "Visitors read the commits that a branch or a tag leads to. None of this repository’s leads to " + sha + ", or it holds no such commit.",
    me ? null : secondaryButton("Sign in", { href: base + "sign-in?" + new URLSearchParams({ return: shownAddress() }), "data-nav": "" }), { titleTag: "h1" });
}

// readAround reads what the page says of commit c beside itself: its parents, each its SHA, with its message where it can
// be read; the runs on it, and how many there are, undefined where that can't be read; the environments of the branch that
// it is on, where an annotation may be one of theirs; and whether its branch, archived without it, merged. What fails to
// arrive leaves the page without it.
async function readAround({ path }, c) {
  const read = (rest, then, otherwise) => api("GET", path + rest).then(then, () => otherwise), b = branchOf(c), isLost = !c.landing && b?.archived;
  const onBranch = c.landing ? "main" : b && !b.archived ? b.name : null;
  const [parents, { runs, total }, environments, isBranchMerged] = await Promise.all([
    Promise.all(c.parents.map((sha) => read("/commits/" + sha, ({ message }) => ({ sha, message }), { sha }))),
    read("/runs?" + new URLSearchParams({ sha: c.sha, limit: "100" }), (page) => ({ runs: page.runs, total: page.total ?? page.runs.length }), { runs: [] }),
    onBranch && c.annotations.length ? read("/environments?" + new URLSearchParams({ branch: onBranch }), (list) => list.environments, []) : [],
    isLost ? read("/archived-branches/" + b.id, (archived) => archived.merged) : undefined]);
  return { parents, runs, total, environments, isBranchMerged };
}

// commitHero is what the page opens with, beside what leads to the code as commit c left it, and its SHA.
function commitHero(at, c) {
  const { lead, rest, end } = commitOpening(c);
  return hero(lead, [rest, h("code", {}, "main"), end], { size: "m", end: h("div", { class: "commit-actions" }, secondaryButton("Browse the code here", { size: "m", glyph: "folder", href: at.tree(c.sha, ""), "data-nav": "" }), shaButton(c.sha)) });
}

// shaButton shows a commit's short SHA and copies the whole.
const shaButton = (sha) => copyingButton(h("code", {}, shortSHA(sha)), () => navigator.clipboard.writeText(sha),
  { buttonOf: secondaryButton, size: "m", title: "Copy " + sha, "aria-label": "Copy the commit’s SHA, " + sha });

// stopsCard is how far commit c got. Its stop Reviewed leads down to its reviews.
const stopsCard = (c, isBranchMerged) => card({ class: "commit-way" }, lineOfStops("What happened to this commit",
  commitStops(c, { isBranchMerged }).map((stop) => (stop.word === "Reviewed" && c.reviews.length ? { ...stop, href: "#reviews" } : stop))));

// itsMessage is the message of commit c, whole.
function itsMessage(c) {
  const { title, body } = messageOf(c);
  return sideSection("Its message", h("p", { class: "commit-message-title" }, title || "(no message)"), body ? h("p", { class: "commit-message-body" }, body) : null);
}

// who is everybody behind commit c, a line each with what they did and when, and whether it is signed.
function who(c) {
  const partsOf = (person) => (person.principal && !person.email ? principalParts : authorParts)(person.principal && !person.email ? person.principal : person, { size: 24 }, "commit-person-name");
  const row = ({ person, did, when, whole }) => {
    const { avatar, name } = partsOf(person);
    return h("li", { class: "commit-person" }, avatar, h("span", { class: "commit-person-did" }, name, " " + did), when ? h("span", { class: "commit-person-when", title: whole }, when) : null);
  };
  return sideSection("Who", h("ul", { class: "commit-people" }, peopleOf(c).map(row),
    c.signature ? h("li", { class: "commit-person commit-signed" }, icon("key-round"), h("span", { class: "commit-person-did" }, "It is signed, which Cobranch doesn’t check yet")) : null));
}

// itsChecks are the annotations on commit c, each to its page, with how long its run took, and a menu for a viewer who may
// delete it; and how many jobs ran on it, which leads to them.
function itsChecks({ path, at, can }, c, { runs, total, environments }) {
  const pageOf = annotationPages(at, runs, environments);
  const row = (a) => {
    const s = annotationStatuses[a.status], page = annotationLink(a, pageOf), by = a.principal ? a.principal.displayName : "a principal since gone";
    const open = page.href ? menuItem("Open " + a.name, { glyph: "external-link", href: page.href, ...(page.external ? { target: "_blank", rel: "noopener noreferrer" } : { "data-nav": "" }) }) : null;
    const menu = mayDeleteAnnotation(a, can) ? moreButton("More for " + a.name, () => [open, menuItem("Delete annotation", { glyph: "trash-2", danger: true, onclick: () => askToDeleteAnnotation(path, c, a) })], { size: 24 }) : null;
    return listRow({ lead: statusIcon(s.tone, s.icon, s.word), title: a.name, code: true, ...page, meta: plainText(a.summary) || "Set by " + by, line: true, menu },
      rowAside(annotationTook(a), { title: "Set by " + by + " · started " + whenExactly(a.startedAt) }));
  };
  return sideSection({ title: "Its checks", action: total ? link(plural(total, "job"), at.runs(c.sha), { "data-nav": "" }) : null }, c.annotations.length ? listOf(c.annotations.map(row), { flush: true })
    : h("p", { class: "commit-note" }, total === 0 ? "No job ran on it, and nobody set an annotation." : "Nobody set an annotation on it."));
}

// aroundIt is what stands around commit c, a line each: the commits before it, of which parents are what can be read, the
// branch that held it first and the one that it came to main with, and the issues that it was for.
function aroundIt({ org, at }, c, parents) {
  const line = (lead, said, name, words, end) => sideLine(lead, [h("span", { class: "commit-around-said" }, said + " "), name, words ? h("span", { class: "commit-around-words" }, " " + words) : null], { end });
  const before = parents.map(({ sha, message }, i) => line("git-commit-horizontal", i ? "And" : "Before it", link(h("code", {}, shortSHA(sha)), at.commit(sha), { "data-nav": "", title: sha }), message === undefined ? null : message.split("\n")[0]));
  const last = branchOf(c), first = c.branch && c.branch.name !== "main" ? c.branch : null, isLanded = !!c.landing?.branch;
  const branchLine = (said, b) => line(isLanded && b === last ? statusIcon("merged", "git-merge", "Merged") : at.branchIcon(b), said, link(h("code", {}, "#" + b.number), branchHref(at, b), { "data-nav": "", title: b.name }), cameWith(c, b), copyBranchName(b.name));
  const branches = [first && first.id !== last?.id ? branchLine("First on", first) : null, last ? branchLine("Came with", last) : null];
  const issues = ((last ?? first)?.issues ?? []).map((i) => line(issueIcon(org.slug, i), "For", link(h("code", {}, i.identifier), base + org.slug + "/issues/" + i.identifier, { "data-nav": "" }), plainSubject(i.title)));
  return sideSection("Around it", sideLines([...before.length ? before : [sideLine("git-commit-horizontal", h("span", { class: "commit-around-said" }, "Nothing came before it"))], ...branches, ...issues].filter(Boolean)));
}
