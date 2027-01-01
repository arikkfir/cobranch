import { api } from "./api.js";
import { firstPush } from "./clone.js";
import { entryRows, readDirectory, readmeCard, unreadable } from "./directory.js";
import { h } from "./dom.js";
import { repositoryFile } from "./file.js";
import { fileCrumbs, filePageCrumbs } from "./filecrumbs.js";
import { fromNow, shortSHA, subject, whenExactly } from "./format.js";
import { goToFile } from "./gotofile.js";
import { followingBranch } from "./listchange.js";
import { readTagged } from "./live.js";
import { authorFace } from "./principal.js";
import { redirect, unlessLeft } from "./router.js";
import { base } from "./state.js";
import { branchStatusIcon, branchStatusOf } from "./statusicons.js";
import { ghostButton, iconButton, secondaryButton, setIcon } from "./ui/actions.js";
import { tree, treeRow } from "./ui/code.js";
import { card, cardNote } from "./ui/containers.js";
import { menuButton, menuDivider, menuItem } from "./ui/overlay.js";
import { crumbTrail } from "./ui/shell.js";

// repositoryFiles is the page of a directory or, with isFile, of a file (lib/file.js). Its URL's parts after tree/ or blob/
// are a ref, then a path: the longest branch or tag name they start with, or else their first part, a commit's full name. A
// repository nothing was pushed to says how to make its first push (lib/clone.js). On a branch, it follows the branches
// with follow(path, tag, same), so that a push to it shows; a push to another branch only brings the ref picker's branches
// up to date, and draws nothing again. A page drawn again keeps its reader's place.
export async function repositoryFiles(ctx, isFile) {
  const { org, repo, path, at, rest, can, follow, recrumb } = ctx;
  const { branches, tags, tag } = await unlessLeft(refs(path));
  if (!branches.length) {
    if (isFile) return redirect(at.tree("main", "").slice(base.length - 1)), [];
    follow(path + "/branches", tag);
    return firstPush(org, repo, can("repo.push"));
  }
  const [ref, shownPath] = splitRef(rest, [...branches.map((b) => b.name), ...tags.map((t) => t.name)]);
  const onBranch = branches.some((b) => b.name === ref) ? ref : null;
  if (onBranch) follow(path + "/branches", tag, followingBranch(branches, ref));
  const dir = isFile ? shownPath.split("/").slice(0, -1).join("/") : shownPath;
  const picker = refPicker(branches, tags, ref, (r) => (isFile ? at.blob(r, shownPath) : at.tree(r, shownPath)), { align: isFile ? "end" : "start" }), finder = goToFile(path, at, ref, dir);
  if (!isFile) return repositoryTree(ctx, ref, dir, { picker, finder, crumbs: fileCrumbs(ctx, ref, shownPath) });
  const crumbs = filePageCrumbs(ctx, ref, shownPath);
  recrumb([...crumbs.slice(0, -1), { ...crumbs.at(-1), tools: [finder, picker] }]);
  return repositoryFile(ctx, ref, shownPath, onBranch);
}

// refs reads the repository's branches, with their ETag, and its tags.
const refs = (path) => Promise.all([readTagged(path + "/branches"), api("GET", path + "/tags")])
  .then(([b, t]) => ({ branches: b.data.branches, tag: b.tag, tags: t.tags }));

// splitRef splits the parts of a directory's or a file's URL into its ref and its path: by the longest branch or
// tag name of names that its first parts make, or else its first part, main when there is none.
function splitRef(parts, names) {
  for (let n = parts.length; n > 0; n--) {
    const ref = parts.slice(0, n).join("/");
    if (names.includes(ref)) return [ref, parts.slice(n).join("/")];
  }
  return [parts[0] || "main", parts.slice(1).join("/")];
}

// refPicker is the Ref picker: a button that names the branch, tag or commit a page shows, and opens a menu of the
// repository's branches, each with how it stands, and then its tags, each a link to where link(name) says, the one shown
// checked, over what copies the name of that one. align is end for one at the end of its line.
export function refPicker(branches, tags, ref, link, { align } = {}) {
  const shown = branches.find((b) => b.name === ref), isTag = !shown && tags.some((t) => t.name === ref);
  const isCommit = !shown && !isTag && /^[0-9a-f]{40,64}$/.test(ref), name = isCommit ? shortSHA(ref) : ref;
  const button = secondaryButton(h("span", { class: "ref-picker-name" }, name), { glyph: isTag ? "tag" : isCommit ? "git-commit-horizontal" : "git-branch", menu: true, class: "ref-picker", title: ref });
  const item = (named, options) => menuItem(named, { code: true, checked: named === ref, href: link(named), "data-nav": "", ...options });
  return menuButton(button, () => [
    branches.map((b) => item(b.name, { lead: branchStatusIcon(branchStatusOf(b)), tail: b.status ? branchStatusOf(b).word : shortSHA(b.head) })),
    tags.length ? [menuDivider(), tags.map((t) => item(t.name, { glyph: "tag" }))] : null,
    menuDivider(), menuItem("Copy “" + name + "”", { glyph: "copy", onclick: () => navigator.clipboard.writeText(ref).catch(() => {}) }),
  ], { name: "Branches and tags", maxHeight: 480, align });
}

// copyIcon copies text from a ghost icon button, as a Commit row's, and shows a check for two seconds once it has. glyph is
// its icon where it copies something else than what stands beside it.
export function copyIcon(text, label, glyph = "copy") {
  const button = iconButton(glyph, label);
  button.onclick = () => navigator.clipboard.writeText(text).then(() => {
    setIcon(button, "check", label);
    setTimeout(() => setIcon(button, glyph, label), 2000);
  }, () => {});
  return button;
}

// copyBranchName is Copy branch name: a ghost icon button beside a branch's name that copies the name.
export const copyBranchName = (name) => copyIcon(name, "Copy branch name " + name);

// copyBranchReference is Copy branch reference: the same button beside the number of a branch of org's repo, which copies the
// reference that names the branch anywhere, such as acme/website#412.
export function copyBranchReference(org, repo, number) {
  const reference = org.slug + "/" + repo.slug + "#" + number;
  return copyIcon(reference, "Copy branch reference " + reference);
}

// copyIssueKey is Copy issue key: the same button beside an issue's identifier.
export const copyIssueKey = (identifier) => copyIcon(identifier, "Copy issue key " + identifier);

// copyTagName is Copy tag name: the same button beside a tag's name.
export const copyTagName = (name) => copyIcon(name, "Copy tag name " + name);

// repositoryTree is the page of the directory at dir of ref: a bar with its way, the latest commit that changed it and how
// many did, which leads to their history; then its entries, directories first, each with the commit that last changed it,
// beside its README. A file's path goes to its file's page; a directory that can't be read says why.
async function repositoryTree({ repo, path, at }, ref, dir, { picker, finder, crumbs }) {
  const bar = (...latest) => h("div", { class: "files-bar" }, picker, crumbTrail(crumbs, { name: "Path" }), latest, finder);
  let read;
  try {
    read = await unlessLeft(readDirectory(path, ref, dir));
  } catch (err) {
    if (err.code === "path.file") return redirect(at.blob(ref, dir).slice(base.length - 1)), [];
    return [bar(), card({}, unreadable(err, repo, at, ref, dir, false))];
  }
  const { directory } = read, up = dir ? treeRow("up", { href: at.tree(ref, dir.split("/").slice(0, -1).join("/")), name: ".." }) : null;
  return [bar(latestCommit(at, ref, dir, read)), h("div", { class: "files-columns" },
    directory.entries.length || up ? h("div", { class: "files-entries" }, tree([up, entryRows(at, ref, read)])) : cardNote("This directory is empty."), directory.readme ? readmeCard(at, ref, read) : null)];
}

// latestCommit is, in a directory's bar, the latest commit that changed it, by whom and when, and how many commits did,
// which leads to their history. Until a push records it, or when the walk couldn't say, it names the commit the directory
// is at.
function latestCommit(at, ref, dir, { directory, last, commits }) {
  const c = last && last.latestSHA ? commits.get(last.latestSHA) : undefined;
  const sha = (name) => h("a", { class: "files-latest-sha", href: at.commit(name), "data-nav": "" }, shortSHA(name));
  return [h("p", { class: "files-latest" }, c ? [authorFace(c.author, { size: 20 }), h("a", { href: at.commit(c.sha), "data-nav": "" }, subject(c.message)), sha(c.sha),
    h("span", { class: "files-latest-when", title: whenExactly(c.author.at) }, fromNow(c.author.at))] : ["At commit ", sha(directory.commitSHA)]),
  ghostButton(last ? last.count.toLocaleString("en-US") + (last.count === 1 ? " commit" : " commits") : "History", { glyph: "history", href: at.history(ref, false, dir), "data-nav": "" })];
}
