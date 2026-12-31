import { api } from "../../lib/api.js";
import { restoreButton } from "../../lib/archived.js";
import { branchActivity } from "../../lib/branchactivity.js";
import { branchTop, partsOfStops, stopInAddress, wayOver } from "../../lib/branch.js";
import { branchReads } from "../../lib/branchparts.js";
import { changePage } from "../../lib/change.js";
import { archivedSubject } from "../../lib/chat.js";
import { confirmByName } from "../../lib/danger.js";
import { h } from "../../lib/dom.js";
import { shortSHA } from "../../lib/format.js";
import { readTagged } from "../../lib/live.js";
import { go } from "../../lib/router.js";
import { endedOf, stopNamed } from "../../lib/sentences/branch.js";
import { base } from "../../lib/state.js";
import { secondaryButton } from "../../lib/ui/actions.js";
import { emptyCard } from "../../lib/ui/containers.js";
import { menuItem, moreButton } from "../../lib/ui/overlay.js";
import { pill } from "../../lib/ui/status.js";

// archived/<id> shows an archived branch's page, a live branch's (lib/branch.js) with how it ended in place of how it stands,
// or, as a live branch's address does, the page of its change (lib/change.js). Its ID names it, since its name is free for
// another branch; the page lights the repository's Branches.
export const under = "branches";
const tabNamed = () => new URLSearchParams(location.search).get("tab") ?? "";
const showsChange = () => tabNamed() === "changes";
// stopShown is the stop of the archived branch that the address names, if any.
const stopShown = () => stopNamed({ base: "main" }, tabNamed());
export const view = () => showsChange() ? "repository.changes" : { checks: "repository.runs", preview: "repository.environments", live: "repository.environments" }[stopShown()] ?? "repository.branch";
export const heading = false;
export const accepts = (rest) => rest.length === 1;
// The page is titled with the branch's name, so its breadcrumbs end at the repository, as a live branch's do.
export const crumbs = () => [{ label: "Archived branch", isTitled: true }];
// list is the archived branches, and the branch for its change.
export const list = ({ root, at, rest }) => showsChange() ? at.archived(rest[0]) : root + "/branches?state=archived";
// The page has the branch's activity beside it, and its change, which takes the whole width, the branch's conversation over it, or
// the repository's when the branch can't be read. A visitor reads it, as a live branch's.
export const hasActivity = () => !showsChange();
export const placement = "over";
export const visitorsSeeSubject = true;
export const subject = ({ org, repo, path, at, rest, can }) => readArchived(path, rest[0])
  .then(({ data }) => archivedSubject(org, repo, path, linksOf(at, data), data, can), () => null);
export default (ctx) => archivedBranch(ctx, ctx.rest[0]);

// readArchived reads the archived branch of id of the repository at path, and its ETag, once for the page of its change and
// its conversation: the one that reads second within two seconds takes what the first read, and leaves nothing to take after
// it, so that a page drawn again reads it afresh.
let cachedBranch = null;
function readArchived(path, id) {
  const url = path + "/archived-branches/" + encodeURIComponent(id);
  if (!showsChange()) return readTagged(url);
  const cachedRead = cachedBranch && cachedBranch.url === url && Date.now() - cachedBranch.at <= 2000 ? cachedBranch.read : null;
  cachedBranch = cachedRead ? null : { url, at: Date.now(), read: readTagged(url) };
  return cachedRead || cachedBranch.read;
}

// isReadable is whether the viewer may read the code of b, an archived branch: the API leaves both its commit and its stops out for
// a visitor while no live branch or tag reaches its head. It leaves out the stops alone while one does and main lacks the head.
const isReadable = (b) => !!(b.commit || b.stops);

// linksOf are the links at of what the page of b, an archived branch, shows: its stops and its change are at its own address, its
// history starts at its head, and a viewer who can't read its code isn't linked to its commits, which the API answers 404 for.
const linksOf = (at, b) => ({ ...at, commit: isReadable(b) ? at.commit : null, branchPage: (_, tab) => at.archived(b.id, tab), changes: () => at.archived(b.id, "changes"), history: () => at.history(b.head) });

// asBranch is b, an archived branch, as the parts of a live branch's page take one: main is what it would have merged into,
// though the API names the commit that main was at, and how it stood is told by whether it merged and what main lacked of it.
const asBranch = (b) => ({ ...b, base: "main", ahead: b.merged ? 0 : b.aheadCount, status: b.merged ? "merged" : !b.base || b.aheadCount === 0 ? "empty" : "blocked" });

// archivedBranch is the page of the archived branch of id: a live branch's, as it was when it was archived, where nothing moves it
// on any more, with Restore for a viewer who may push to the repository and Delete for good for one who manages it. It follows
// the branch and what its parts show; an ID that no archived branch has says so.
async function archivedBranch(ctx, id) {
  let read;
  try {
    const answer = await readArchived(ctx.path, id);
    read = answer.data;
    ctx.follow(ctx.path + "/archived-branches/" + encodeURIComponent(id), answer.tag);
  } catch (err) {
    if (err.status !== 404 && err.status !== 400) throw err;
    return [emptyCard("archive", "No such archived branch", "This repository has no archived branch at this address.",
      secondaryButton("Archived branches", { size: "m", href: ctx.root + "/branches?state=archived", "data-nav": "" }), { titleTag: "h1", large: true })];
  }
  const b = asBranch(read), at = linksOf(ctx.at, b);
  ctx.nameCrumb({ label: b.name, code: true, isTitled: true });
  // A branch archived unmerged while the repository had no main has no change to show.
  if (showsChange() && isReadable(b) && b.status !== "empty") return changePage({ ...ctx, at }, b);
  const past = { ...ctx, at, can: () => false, activity: { show: (filter) => activity.show(filter) } }, stop = stopInAddress(b) ?? b.stops?.at;
  const partsOf = (names) => Promise.all(names.map((name) => partsOfStops[name](past, b, branchReads(ctx, b))));
  const parts = b.stops ? await partsOf([stop]) : isReadable(b) ? await partsOf(["push", "checks", "preview"]) : [codeNotPublic(), ...await partsOf(["checks", "preview"])];
  // The page of its change that has none to show keeps the conversation over it, as the address says.
  const activity = showsChange() ? null : branchActivity({ ...ctx, at }, b);
  return [h("div", { class: "branch-page" }, branchTop(past, b, pill("Archived", { glyph: "archive" }), archivedTools(ctx, b), activity?.tabs), wayOver(past, b, endedOf(b), stop), parts), activity?.box];
}

// codeNotPublic stands for the change of an archived branch that a visitor can't read.
const codeNotPublic = () => emptyCard("lock", "Its changes aren’t public", "Visitors read the code that a live branch reaches, and none reaches this one’s any more.");

// archivedTools are Restore and the menu that holds Delete for good, each for a viewer who may.
const archivedTools = (ctx, b) => [ctx.can("repo.push") ? restoreButton(ctx.path, ctx.at, b) : null,
  ctx.can("repo.manage") ? moreButton("More", () => [menuItem("Delete for good", { glyph: "trash-2", danger: true, onclick: () => deleteDialog(ctx, b) })], { type: "outlined", size: 40 }) : null];

// deleteDialog deletes b for good, once the viewer typed its name, at the head they saw, and then opens the repository's archived
// branches. A head that moved meanwhile, or agent tasks that still work on b, show in the dialog's notice and keep it open.
const deleteDialog = ({ path, root }, b) => confirmByName({ title: "Delete " + b.name + " for good?", action: "Delete for good", name: b.name,
  text: "Its conversation, its issue links and the Viewed marks on it go. Its commits are still served by their SHAs, " + shortSHA(b.head) +
    " among them, with their reviews, annotations and runs; its deliveries and its agents’ tasks stay, naming no branch. The audit log keeps a record " +
    "of what was deleted. This can’t be undone.",
  submit: async () => {
    await api("DELETE", path + "/archived-branches/" + encodeURIComponent(b.id), undefined, { "If-Match": `"${b.head}"` });
    go((root + "/branches?state=archived").slice(base.length - 1), true);
  } });
