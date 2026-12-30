import { api } from "./api.js";
import { h } from "./dom.js";
import { fromNow, shortSHA, subject, whenExactly } from "./format.js";
import { renderedFrame } from "./markdown.js";
import { authorParts } from "./principal.js";
import { show } from "./router.js";
import { link, secondaryButton } from "./ui/actions.js";
import { fileCard, fileDocument, fileEditor, fileText, treeRow } from "./ui/code.js";
import { emptyState } from "./ui/containers.js";

// A directory of a repository at a ref, as its Files (lib/code.js) and its home (pages/repo/index.js and
// lib/writtenoverview.js) both show it: its entries, each beside the commit that last changed it, and its README.

// readDirectory reads the directory at dir of ref in the repository at path: directory, as the API answers it, with its
// entries and its README; last, which commit last changed each entry and how many changed the directory, null when
// that couldn't be read; and commits, those that last names, by SHA.
export async function readDirectory(path, ref, dir) {
  const query = new URLSearchParams({ ref, path: dir });
  const [directory, last] = await Promise.all([api("GET", path + "/tree?" + query), api("GET", path + "/tree/commits?" + query).catch(() => null)]);
  return { directory, last, commits: new Map((last ? last.commits : []).map((c) => [c.sha, c])) };
}

// commitOf is the commit that last changed the entry of a name in what readDirectory read, undefined when it isn't known.
const commitOf = ({ last, commits }, name) => last ? commits.get(last.entries[name]) : undefined;

// inOrder are a directory's entries as people look for them: directories first, each kind by name, whatever its case.
export function inOrder(entries) {
  const place = (e) => (e.kind === "tree" || e.kind === "submodule" ? 0 : 1);
  return entries.toSorted((a, b) => place(a) - place(b) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

// entryRows are the Tree rows of what readDirectory read at ref, in that order.
export const entryRows = (at, ref, read) => inOrder(read.directory.entries).map((e) => entryRow(at, ref, e, commitOf(read, e.name)));

// entryRow is one of a directory's entries: a directory, which links to its listing, a file or a symlink, which
// links to its page, or a submodule, which pins a commit of another repository; beside it the commit that last
// changed it, and when.
function entryRow(at, ref, e, c) {
  const changed = c ? { message: { href: at.commit(c.sha), words: subject(c.message) }, when: { words: fromNow(c.author.at), exactly: whenExactly(c.author.at) } } : {};
  if (e.kind === "tree") return treeRow("folder", { href: at.tree(ref, e.path), name: e.name, ...changed });
  if (e.kind === "submodule") return treeRow("submodule", { name: e.name + " @ " + shortSHA(e.sha), title: e.name + ", a submodule at " + e.sha, ...changed });
  return treeRow("file", { href: at.blob(ref, e.path), name: e.name, ...changed });
}

// readmeCard is the README of what readDirectory read at ref: who edited it last and when, a link to the file, and the
// document it renders to, or its text when it isn't Markdown. leading says that it is what its page is about.
export function readmeCard(at, ref, read, { leading = false } = {}) {
  const { name, path, html, text, truncated } = read.directory.readme;
  const c = commitOf(read, name);
  const edited = c ? fileEditor(whenExactly(c.author.at), authorParts(c.author).name, " edited it " + fromNow(c.author.at), truncated ? " · " : null) : null;
  return fileCard("book-open", h("a", { href: at.blob(ref, path), "data-nav": "" }, name), [edited, truncated ? "Its first 1 MiB" : null],
    link("Open the file", at.blob(ref, path), { "data-nav": "" }), html !== undefined ? fileDocument(renderedFrame(html), { leading }) : fileText(text));
}

// unreadable is the Empty state a page shows when the API couldn't read a directory or a file, and what to do about it:
// what a ref or a path found nothing at, an installation without a Git server, or, for any other failure, the Unreadable
// screens' "Can't read", which tries again; repo names the repository its text shows the path in. A file's stands for its
// whole page.
export function unreadable(err, repo, at, ref, path, isFile) {
  const opening = (words, options) => secondaryButton(words, { "data-nav": "", ...options }), titleTag = isFile ? "h1" : "h2";
  const what = {
    "ref.not_found": ["git-branch", "No such branch, tag or commit", ["This repository has nothing named ", h("code", {}, ref), ". It may have been archived when it merged."], opening("Open main", { href: at.tree("main", "") })],
    "path.not_found": ["file", "Nothing here", ["There is nothing at ", h("code", {}, path), " in ", h("code", {}, ref), ". It may have moved, or it is on another branch."],
      opening("See what changed there", { glyph: "history", href: at.history(ref, false, path) })],
    "path.submodule": ["folder-git-2", "A submodule", [h("code", {}, path), " is a submodule, whose files are another repository’s."]],
    "git.unavailable": ["server", "No Git server", "This installation runs no Git server, so its files can’t be shown."],
  }[err.code];
  if (what) return emptyState(what[0], what[1], what[2], what[3], { titleTag });
  const again = secondaryButton("Try again", { glyph: "refresh-cw", onclick: () => show("route") });
  const [title, words] = isFile ? ["Can’t read this file", path.split("/").pop() + " couldn’t be read from the repository just now. Try again, or clone the repository and open it there."]
    : ["Can’t read this directory", [repo.slug, path].filter(Boolean).join("/") + " couldn’t be read from the repository just now. Try again, or clone the repository and read it there."];
  return emptyState("triangle-alert", title, words, again, { tone: "danger", titleTag });
}
