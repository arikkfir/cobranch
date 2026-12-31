import { repositoryFiles } from "../../lib/code.js";

export const under = "tree";
export const accepts = (rest) => rest.length >= 2;
export const view = "repository.file";
// Its own sentence opens it, in place of the repository's heading.
export const heading = false;
// crumbs name Files and the file shown until its page knows the ref, and draws the way to it (lib/filecrumbs.js).
export const crumbs = ({ root, rest }) => [{ label: "Files", href: root + "/tree" }, { label: rest.at(-1), code: true }];
// A file at a ref: blob/ then the ref and the file's path.
export default (ctx) => repositoryFiles(ctx, true);
