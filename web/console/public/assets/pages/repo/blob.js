import { branchSubject } from "../../lib/chat.js";
import { filesBranch, repositoryFiles } from "../../lib/code.js";

export const under = "tree";
export const accepts = (rest) => rest.length >= 2;
export const view = "repository.file";
// Its own sentence opens it, in place of the repository's heading.
export const heading = false;
// crumbs name the file shown until its page knows the ref, and draws the way to it (lib/filecrumbs.js).
export const crumbs = ({ rest }) => [{ label: rest.at(-1), code: true }];
// subject is the branch's conversation, on its files, which opens over them.
export const placement = "over";
export const subject = async ({ org, repo, path, at, rest, can }) => {
  const branch = await filesBranch(path, rest);
  return branch ? branchSubject(org, repo, path, at, branch, can) : null;
};

// A file at a ref: blob/ then the ref and the file's path.
export default (ctx) => repositoryFiles(ctx, true);
