import { branchSubject } from "../../lib/chat.js";
import { filesBranch, repositoryFiles } from "../../lib/code.js";
import { codeCaption } from "../../lib/sentences/repository.js";

export const nav = { label: "Files", order: 10 };
export const told = (standing) => ({ note: codeCaption(standing) });
export const view = "repository.code";
export const crumbs = () => [{ label: "Files" }];
// subject is the branch's conversation, on its files, which opens over them.
export const placement = "over";
export const subject = async ({ org, repo, path, at, rest, can }) => {
  const branch = await filesBranch(path, rest);
  return branch ? branchSubject(org, repo, path, at, branch, can) : null;
};

// A directory at a ref: tree/ then the ref and the directory's path, main's root without them.
export default (ctx) => repositoryFiles(ctx, false);
