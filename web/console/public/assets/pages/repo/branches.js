import { branchPage, liveBranch, noLiveBranch } from "../../lib/branch.js";
import { repositoryBranches } from "../../lib/branchlist.js";
import { changePage } from "../../lib/change.js";
import { branchSubject } from "../../lib/chat.js";
import { redirect, unlessLeft } from "../../lib/router.js";
import { stopNamed } from "../../lib/sentences/branch.js";
import { branchesCaption } from "../../lib/sentences/repository.js";
import { base } from "../../lib/state.js";

// tabNamed is the part of a branch's page that the address names, if any, and reviews tells whether it names the page that
// reviews the branch's change.
const tabNamed = () => new URLSearchParams(location.search).get("tab");
const reviews = () => tabNamed() === "changes";
// stopInAddress is the stop of a branch that the address names, if any.
const stopInAddress = () => stopNamed({ base: "main" }, tabNamed() ?? "");
// branches/ shows the repository's branches, and under a name that branch's page.
export const nav = { label: "Branches", order: 5 };
export const view = (rest) => !rest.length ? "repository.branches" : reviews() ? "repository.changes" : { checks: "repository.runs", preview: "repository.environments", live: "repository.environments" }[stopInAddress()] ?? "repository.branch";
// told is what the tab says of the branches besides main, each a request to merge into it.
export const told = (standing) => ({ note: branchesCaption(standing), count: standing.branches.movingCount || null });
// A branch's page has a heading of its own, and its activity beside it (lib/branchactivity.js).
export const heading = (rest) => !rest.length;
// A branch's page is titled with the branch's name, so its breadcrumbs end at the repository, and the page that reviews its
// change, which is one of its own, names itself after the branch (lib/change.js).
export const crumbs = ({ at, rest }) => !rest.length ? [{ label: "Branches" }] : reviews() ? [{ label: rest.join("/"), href: at.branchPage(rest.join("/")), code: true }, { label: "Review" }]
  : [{ label: rest.join("/"), code: true, isTitled: true }];
// list is the branches, for a branch's page, and the branch, for the page that reviews its change.
export const list = ({ root, at, rest }) => !rest.length ? null : reviews() ? at.branchPage(rest.join("/")) : root + "/branches";
export const hasActivity = ({ rest }) => rest.length > 0 && !reviews();
// The change under review takes the page's whole width, so the branch's conversation shows over it, which a visitor reads too, as
// anyone who reads the repository does.
export const visitorsSeeSubject = true;
export const placement = "over";
export const subject = ({ org, repo, path, at, rest, can }) => rest.length ? branchSubject(org, repo, path, at, rest.join("/"), can) : null;
// A name no live branch has opens the page of the branch archived last under it, or says there is none; a branch with no
// base, the default one, has no changes to open: its page shows instead.
export default async (ctx) => {
  if (!ctx.rest.length) return repositoryBranches(ctx);
  const name = ctx.rest.join("/");
  const b = await unlessLeft(liveBranch(ctx, name));
  if (!b) return noLiveBranch(ctx, name);
  if (!reviews()) return branchPage(ctx, b);
  if (b.base) return changePage(ctx, b);
  redirect(ctx.at.branchPage(name).slice(base.length - 1), "tab");
  return [];
};
