// The rows of commits, as the history of a ref (pages/repo/commits.js) and a branch's page (lib/branch.js) list them.

import { annotationIcons } from "./annotations.js";
import { broughtByLink } from "./branches.js";
import { copyBranchName, copyIcon } from "./code.js";
import { h } from "./dom.js";
import { shortSHA, whenExactly } from "./format.js";
import { authorParts } from "./principal.js";
import { branchOf } from "./sentences/commit.js";
import { rowOf } from "./sentences/history.js";
import { commitRow } from "./ui/code.js";

// shaLink is the short SHA of a commit, a link to its page.
export const shaLink = (at, sha) => h("a", { href: at.commit(sha), "data-nav": "" }, shortSHA(sha));

// commitRowOf is commit c's row: its author's avatar, what it does, or what the branch it merged was for, who committed it,
// and when, the branch that brought it, whose name a press copies, its annotations' icons and its SHA.
export function commitRowOf(at, c, shownBranch, graph) {
  const { title, words } = rowOf(c), { avatar, name } = authorParts(c.author, { size: 24 }), b = branchOf(c);
  const branch = b && b.id !== shownBranch?.id ? [broughtByLink(at, b, "#" + b.number), copyBranchName(b.name)] : null;
  return commitRow({ graph, face: avatar, title: title.words, isCode: title.isCode, whole: title.whole, href: at.commit(c.sha), by: [name, " ", h("span", { title: whenExactly(c.committer.at) }, words)], branch,
    marks: annotationIcons(c.annotations), sha: shaLink(at, c.sha), copy: copyIcon(c.sha, "Copy the commit’s SHA") });
}
