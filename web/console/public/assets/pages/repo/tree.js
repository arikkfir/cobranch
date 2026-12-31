import { repositoryFiles } from "../../lib/code.js";
import { codeCaption } from "../../lib/sentences/repository.js";

export const nav = { label: "Files", order: 10 };
export const told = (standing) => ({ note: codeCaption(standing) });
export const view = "repository.code";
export const crumbs = () => [{ label: "Files" }];
// A directory at a ref: tree/ then the ref and the directory's path, main's root without them.
export default (ctx) => repositoryFiles(ctx, false);
