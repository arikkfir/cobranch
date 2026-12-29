import { branchPage, branchTabs, liveBranch, noLiveBranch, tabShown } from "../../lib/branch.js";
import { listBranches, repositoryBranches } from "../../lib/branchlist.js";
import { changePage } from "../../lib/change.js";
import { branchSubject } from "../../lib/chat.js";
import { copyBranchName } from "../../lib/code.js";

// branches/ shows the repository's branches, and under a name that branch's page.
export const nav = { label: "Branches", order: 5 };
export const view = (rest) => rest.length ? branchTabs[tabShown()].view : "repository.branches";
// count is how many branches the repository has besides main, each a request to merge into it.
export const count = ({ path }) => listBranches(path).then(({ branches }) => branches.filter((b) => b.status).length);
// A branch's page has a heading of its own, and its conversation beside it.
export const heading = (rest) => !rest.length;
// A branch's page names the branch last in the breadcrumbs, with Copy branch name after it.
export const crumbs = ({ root, rest }) => rest.length ? [{ label: "Branches", href: root + "/branches" }, { label: rest.join("/"), code: true, copyButton: copyBranchName(rest.join("/")) }]
  : [{ label: "Branches" }];
// visitorsSeeSubject says that a visitor reads a branch's chat on its page, as anyone who reads the repository does.
export const visitorsSeeSubject = true;
export const placement = "beside";
export const subject = ({ org, repo, path, at, rest, can }) => rest.length ? branchSubject(org, repo, path, at, rest.join("/"), can) : null;
// A name no live branch has opens the page of the branch archived last under it, or says there is none; a branch with no
// base, the default one, has no changes to open.
export default async (ctx) => {
  if (!ctx.rest.length) return repositoryBranches(ctx);
  const name = ctx.rest.join("/");
  const b = await liveBranch(ctx, name);
  if (!b) return noLiveBranch(ctx, name);
  return tabShown() === "changes" && b.base ? changePage(ctx, b) : branchPage(ctx, b);
};
