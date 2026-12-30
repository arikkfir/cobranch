// A Markdown file's change in a diff, read as its lines (Source) or as the document rendered with what changed marked
// on it (Preview), and an MDX page's, whose Preview is its page rendered, marked the same way: which files have a Preview,
// where the API answers one, and the view this browser's viewer last chose.

// markdownExtensions are the extensions of the files the API renders as Markdown.
const markdownExtensions = [".md", ".markdown", ".mdown", ".mkd", ".mkdn"];

// isMarkdown tells whether the file at path renders as Markdown, by its extension, whatever its case.
export function isMarkdown(path) {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase(), dot = name.lastIndexOf(".");
  return dot >= 0 && markdownExtensions.includes(name.slice(dot));
}

// isMDX tells whether the file at path is an MDX page, by its extension, whatever its case.
export const isMDX = (path) => /\.mdx$/i.test(path.slice(path.lastIndexOf("/") + 1));

// previewable tells whether a diff's file f has a Preview: a Markdown file, or an MDX page, before and after a rename,
// whose lines the diff shows, so not a binary file, one too large, or one whose text didn't change.
export function previewable(f) {
  const same = (is) => is(f.path) && is(f.oldPath || f.path);
  return (same(isMarkdown) || same(isMDX)) && !f.binary && !f.truncated && f.hunks.length > 0;
}

// previewURL is where the API answers the rendered change of file f of diff d, in repository repo (the API's path): from
// d's base, when it has one, to its head, at the file's path and the one it had before a rename.
export function previewURL(repo, d, f) {
  const query = new URLSearchParams();
  if (d.base) query.set("base", d.base);
  query.set("head", d.head);
  query.set("path", f.path);
  if (f.oldPath) query.set("oldPath", f.oldPath);
  return repo + "/markdown-diff?" + query;
}

// viewKey is where this browser keeps how its viewer last read a Markdown file's change, on every page.
const viewKey = "cobranch.diff.markdown";

// chosenView reads the view kept in storage and answers what keeps it: get() is "preview" once its viewer chose it,
// and "source" otherwise, and set(view) keeps their choice. Storage that can't be read shows Source, and storage that
// can't be written keeps the choice only while the page is open. Without storage, it keeps it in this browser's local
// storage.
export function chosenView(storage = localStorageOrNone()) {
  let view = "source";
  try {
    if (storage.getItem(viewKey) === "preview") view = "preview";
  } catch {
    // No storage, or none that can be read: Source.
  }
  return {
    get: () => view,
    set(to) {
      view = to === "preview" ? "preview" : "source";
      try {
        storage.setItem(viewKey, view);
      } catch {
        // The page still shows the choice; only the next visit won't.
      }
    },
  };
}

// localStorageOrNone is this browser's local storage, or null where reading it throws.
function localStorageOrNone() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

// sidesOf are the sides of file f's change in diff d that comments sit on, each a commit and the file's path there: the
// head, and the base when the diff has one, where the file has the path it had before a rename.
export function sidesOf(d, f) {
  return [[d.head, f.path], ...(d.base ? [[d.base, f.oldPath || f.path]] : [])];
}

// draftsOn counts the drafted comments among drafts whose anchor is on one of sides.
export function draftsOn(drafts, sides) {
  return drafts.filter((c) => sides.some(([sha, path]) => c.anchor.sha === sha && c.anchor.path === path)).length;
}

// commentsNote says how many threads, drafted comments and drafted replies to the threads a file's lines carry, which
// only Source shows; empty when they carry none.
export function commentsNote(threadCount, draftCount, replyCount = 0) {
  const parts = [];
  if (threadCount) parts.push(threadCount === 1 ? "1 thread" : threadCount + " threads");
  if (draftCount) parts.push(draftCount === 1 ? "1 drafted comment" : draftCount + " drafted comments");
  if (replyCount) parts.push(replyCount === 1 ? "1 drafted reply" : replyCount + " drafted replies");
  return parts.length ? parts.slice(0, -1).join(", ") + (parts.length > 1 ? " and " : "") + parts.at(-1) + " on this file's lines." : "";
}

// splitSides are the sides a rendered change laid out Split shows, left then right, for a file of this status: "old"
// and "new", with null where the file has no document: the left of one the change added, the right of one it deleted.
export function splitSides(status) {
  return [status === "added" ? null : "old", status === "deleted" ? null : "new"];
}

// hasFolds tells whether a rendered change's HTML folds any of its blocks. No document's own HTML keeps the fold's
// class, so only the API's folds count.
export const hasFolds = (html) => html.includes('<details class="md-fold">');
