import { branchPage, branchTabs, liveBranch, noLiveBranch, tabShown } from "../../lib/branch.js";
import { repositoryBranches } from "../../lib/branchlist.js";
import { changePage } from "../../lib/change.js";
import { branchSubject } from "../../lib/chat.js";
import { copyBranchName } from "../../lib/code.js";
import { redirect, unlessLeft } from "../../lib/router.js";
import { branchesCaption } from "../../lib/sentences/repository.js";
import { base } from "../../lib/state.js";

// reviews tells whether the address names the page that reviews a branch's change.
const reviews = () => tabShown() === "changes";
// branches/ shows the repository's branches, and under a name that branch's page.
export const nav = { label: "Branches", order: 5 };
export const view = (rest) => rest.length ? branchTabs[tabShown()].view : "repository.branches";
// told is what the tab says of the branches besides main, each a request to merge into it.
export const told = (standing) => ({ note: branchesCaption(standing), count: standing.branches.movingCount || null });
// A branch's page has a heading of its own, and its conversation beside it.
export const heading = (rest) => !rest.length;
// A branch's page names the branch last in the breadcrumbs, with Copy branch name after it, and the page that reviews its
// change, which is one of its own, names itself after the branch (lib/change.js).
export const crumbs = ({ root, at, rest }) => !rest.length ? [{ label: "Branches" }] : reviews() ? [{ label: rest.join("/"), href: at.branchPage(rest.join("/")), code: true }, { label: "Review" }]
  : [{ label: "Branches", href: root + "/branches" }, { label: rest.join("/"), code: true, copyButton: copyBranchName(rest.join("/")) }];
// visitorsSeeSubject says that a visitor reads a branch's chat on its page, as anyone who reads the repository does.
export const visitorsSeeSubject = true;
// The change under review takes the page's whole width, so the conversation shows over it.
export const placement = () => reviews() ? "over" : "beside";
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
