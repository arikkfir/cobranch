// The way to a directory or a file, from its repository: the steps of the Crumbs over a file's page (lib/file.js), its
// commits' (pages/repo/commits.js) and a directory's entries (lib/code.js), each of which leads to its directory and opens what lies beside it.

import { api } from "./api.js";
import { inOrder } from "./directory.js";
import { base } from "./state.js";
import { menuItem, menuNote } from "./ui/overlay.js";

// fileCrumbs are the steps to what lies at shownPath of ref, for crumbTrail (lib/ui/shell.js): the repository, each directory
// on the way, and the file or the directory itself. A step's menu holds the files and directories of the one around it, and
// the repository's the organization's repositories, the one on the way current. It is read as it opens, once.
export function fileCrumbs({ org, repo, path, at }, ref, shownPath) {
  const names = shownPath ? shownPath.split("/") : [];
  const steps = names.map((name, i) => {
    const pathTo = (count) => names.slice(0, count).join("/"), ownPath = pathTo(i + 1);
    return { label: name, code: true, href: at.tree(ref, ownPath), beside: { name: "Files beside " + name, rows: readOnce(async () => {
      const { entries } = await api("GET", path + "/tree?" + new URLSearchParams({ ref, path: pathTo(i) }));
      return inOrder(entries).map((e) => entryItem(at, ref, e, e.path === ownPath));
    }) } };
  });
  const repositories = readOnce(async () => {
    const { repositories: all } = await api("GET", "/orgs/" + org.slug + "/repos");
    return all.map((r) => besideItem("folder-git-2", r.slug, base + org.slug + "/" + r.slug, r.slug === repo.slug));
  });
  return [{ label: repo.slug, code: true, href: at.tree(ref, ""), beside: { name: "Repositories beside " + repo.slug, rows: repositories } }, ...steps];
}

// filePageCrumbs are the breadcrumbs of a page about what lies at shownPath of ref, a file's or its commits': the repository,
// its Files, and then the steps of fileCrumbs.
export function filePageCrumbs(ctx, ref, shownPath) {
  const [repository, ...steps] = fileCrumbs(ctx, ref, shownPath);
  return [{ ...repository, href: ctx.root }, { label: "Files", href: ctx.at.tree(ref, "") }, ...steps];
}

// entryItem is one of a directory's entries in a step's menu. A submodule's files are another repository's, so it leads
// nowhere, and says so.
const entryItem = (at, ref, e, isCurrent) => e.kind === "submodule"
  ? menuItem(e.name, { glyph: "folder-git-2", code: true, why: "A submodule, whose files are another repository’s" })
  : besideItem(e.kind === "tree" ? "folder" : "file", e.name, e.kind === "tree" ? at.tree(ref, e.path) : at.blob(ref, e.path), isCurrent);

const besideItem = (glyph, name, href, isCurrent) => menuItem(name, { glyph, code: true, href, "data-nav": "", "aria-current": isCurrent ? "true" : null });

// readOnce answers the rows that read reads, once, or says why they can't be read, and then reads them again next time.
function readOnce(read) {
  let rows = null;
  return () => (rows ??= read()).catch((err) => {
    rows = null;
    return [menuNote("What lies here can’t be read: " + err.message)];
  });
}
