// A document's change, as its Diff card shows it in place of its lines (Preview): a Markdown file rendered, with what
// changed marked on it, or an MDX page's, whose two sides the browser renders and the API compares, or without marks where
// they can't be compared (lib/filechange.js).

import { api } from "./api.js";
import { h } from "./dom.js";
import { renderedFrame } from "./markdown.js";
import { changeOf, sentence } from "./mdx.js";
import { mdxFrame, mdxPage, untextual } from "./mdxpage.js";
import { commentsNote, draftsOn, hasFolds, isMDX, previewURL, sidesOf, splitSides } from "./mdview.js";
import { chooseSegment, ghostButton, segmentedControl } from "./ui/actions.js";
import { diffNote, diffSides, fileDocument, wholeFileButton } from "./ui/code.js";
import { documentTitles } from "./ui/document.js";

// documentChanges answers what reads the rendered change of a document, file f of diff d, once it first shows, for the
// repository at repo (the API's path), whose links at has: a function of the layout, unified or split, that answers what
// renderedChange does, or for an MDX page mdxDocuments. The pages of one diff are rendered one after another.
export function documentChanges(repo, at, d) {
  const inTurn = oneAtATime();
  return (f) => {
    if (isMDX(f.path)) {
      const mdx = mdxPages(repo, at, d, f, inTurn);
      return (layout) => mdxDocuments(mdx, layout, f.status);
    }
    let rendered = null;
    const read = () => rendered ??= api("GET", previewURL(repo, d, f)).catch((err) => { rendered = null; throw err; });
    return (layout) => read().then((change) => renderedChange(change, layout, f.status));
  };
}

// mdxPages are MDX page f's pages in diff d, read from the repository at repo (the API's path) and rendered once each
// first shows: page(side) answers the page before the change ("old", at d's base) or after it ("new", at its head) as
// mdxPage renders it. A side that can't be read is read again when next asked. inTurn (oneAtATime) renders the diff's
// pages one after another, so that a diff of many pages, opened on Preview, starts one renderer at a time, in the
// cards' order. change() answers what changed between the two (mdxChange), compared once.
function mdxPages(repo, at, d, f, inTurn) {
  const pages = new Map();
  const page = (side) => {
    if (pages.has(side)) return pages.get(side);
    const [sha, path] = side === "old" ? [d.base, f.oldPath || f.path] : [d.head, f.path];
    const rendered = inTurn(() => api("GET", repo + "/blob?" + new URLSearchParams({ ref: sha, path })).then((b) => {
      const why = untextual(b);
      if (why) throw new Error(path + " can't be read: " + why);
      return mdxPage(repo, at, sha, b);
    })).catch((err) => { pages.delete(side); throw err; });
    pages.set(side, rendered);
    return rendered;
  };
  let compared = null;
  const change = () => compared ??= mdxChange(repo, page).then((answer) => { if (answer.unmarked) compared = null; return answer; });
  return { page, change };
}

// mdxChange is what changed between an MDX page's two sides, page("old") and page("new"), as one document with its
// marks (changeOf), which the API compares, or { unmarked }, why it has none: a side can't be read or shown, the two
// can't be compared, or they differ in their stylesheets alone.
async function mdxChange(repo, page) {
  try {
    const [before, after] = await Promise.all([page("old"), page("new")]);
    if (after.error !== undefined) return { unmarked: "the page can't be shown." };
    if (before.error !== undefined) return { unmarked: "the page before it can't be shown. " + sentence(before.error) };
    const change = await changeOf(before, after, (oldHTML, newHTML) => api("POST", repo + "/html-diff", { oldHTML, newHTML }));
    return change.restyled && !change.changed ? { unmarked: "only the page's styles changed." } : change;
  } catch (err) {
    return { unmarked: sentence(err.message) };
  }
}

// oneAtATime answers a function that runs each work it is given, a function that answers a promise, once the work given
// before it has ended, whether it succeeded or not, and answers the work's own promise.
function oneAtATime() {
  let last = Promise.resolve();
  return (work) => {
    const turn = last.then(work);
    last = turn.catch(() => {});
    return turn;
  };
}

// documentView is the switch between file f's lines (Source) and its document (Preview), of diff d. Source shows lines, the
// elements that hold them. Preview hides those and shows, in panes, the document as read answers it (documentChanges),
// laid out as layout says, under a line that counts the threads and drafted comments its lines carry (comments: the
// diff's threads and drafting), which only Source shows. A change that leaves the document as it was says so, and one
// that couldn't be rendered says why and goes back to Source. While the document folds blocks, whole opens every fold, or
// closes them again. view keeps its viewer's choice for every document (lib/mdview.js chosenView), and showLines shows
// Source, leaving that choice as it is.
export function documentView(f, d, { view, read }, lines, comments, layout) {
  const pane = h("div", { class: "diff-preview", hidden: true });
  // Why the preview didn't show, once it didn't.
  const failed = diffNote();
  const switcher = segmentedControl("View of " + f.path, [{ value: "source", words: "Source" }, { value: "preview", words: "Preview" }], null, (value) => choose(value), { size: "s" });
  // folds are the document's folds as the pane shows them, set once it shows a document that has any.
  let folds = null;
  const whole = wholeFileButton(f.path, () => folds.toggle());
  const paint = (value) => {
    chooseSegment(switcher, value);
    for (const el of lines) if (el) el.hidden = value === "preview";
    pane.hidden = value !== "preview";
    whole.el.hidden = !folds;
  };
  // choose keeps the view its viewer asked for, from the header or from Preview's own way to Source, and shows it.
  const choose = (value) => { view.set(value); show(value); };
  // shown is the view the card shows now: a rendered change that arrives after its viewer left Preview draws nothing.
  let shown = "source";
  const show = async (value) => {
    shown = value;
    folds = null;
    paint(value);
    if (value !== "preview") return;
    failed.hidden = true;
    pane.replaceChildren(diffNote("Rendering…"));
    try {
      const documents = await read(layout);
      if (shown !== "preview") return;
      if (documents && documents.folds) folds = foldsOf(documents.frames, whole.show);
      pane.replaceChildren(...previewContent(f, d, documents, comments, () => choose("source")));
      paint(value);
    } catch (err) {
      if (shown !== "preview") return;
      failed.textContent = "The preview couldn’t be made: " + err.message;
      show("source");
      failed.hidden = false;
    }
  };
  show(view.get());
  return { switcher, whole: whole.el, panes: [failed, pane], showLines: () => show("source") };
}

// renderedChange is change, a rendered change ({ html, changed }, and the document's own style when it has one), in the
// frames that draw its marks, laid out as layout says: one document with everything the change added and removed, or,
// split, the old document beside the new. A file the change added has no old document, and one it deleted no new one:
// status (the file's) leaves that side empty, as a split's lines do. It answers the element that holds them, the frames,
// and whether the document has folds, or null for a change that leaves the document as it was.
function renderedChange({ html, changed, style }, layout, status) {
  if (!changed) return null;
  const folds = hasFolds(html);
  if (layout !== "split") {
    const frame = renderedFrame(html, { style, change: true });
    return { element: frame, frames: [frame], folds };
  }
  const sides = splitSides(status).map((side) => side && renderedFrame(html, { style, change: true, side }));
  return { element: diffSides(sides), frames: sides.filter(Boolean), folds };
}

// mdxDocuments are what an MDX page's Preview shows of its change (mdx, mdxPages), laid out as layout says: a page the
// change left on both sides with its marks and folds, as renderedChange draws them, or null when it renders the same;
// and one it added or deleted, or whose change has no marks, as its pages (renderedPages), with a note that says why
// it has none.
async function mdxDocuments(mdx, layout, status) {
  if (splitSides(status).includes(null)) return renderedPages(mdx.page, layout, status);
  const change = await mdx.change();
  if (change.unmarked) return { ...await renderedPages(mdx.page, layout, status), note: "The change isn't marked: " + change.unmarked };
  return renderedChange(change, layout, status);
}

// renderedPages are an MDX page's pages (page, mdxPages) as its file's page shows them, in its own padding, laid out as
// layout says: the page after the change, or before it for a file the change deleted, or, split, the old page beside
// the new, with the side the file lacks left empty, as renderedChange does.
async function renderedPages(page, layout, status) {
  const shown = async (side) => fileDocument(await mdxFrame(await page(side), documentTitles[side]));
  if (layout !== "split") return { element: await shown(status === "deleted" ? "old" : "new"), frames: [] };
  const sides = await Promise.all(splitSides(status).map((side) => (side ? shown(side) : null)));
  return { element: diffSides(sides), frames: [] };
}

// foldsOf are the folds of a rendered change that frames show, each frame the same document: toggle() opens them all,
// or closes them once all are open, and a fold its viewer opens or closes in one frame does the same in the others, so
// the sides of a split stay in step. painted(on) hears whether all are open, at first and after each change.
function foldsOf(frames, painted) {
  const all = () => frames.map((frame) => [...(frame.contentDocument ? frame.contentDocument.querySelectorAll("details.md-fold") : [])]);
  const allOpen = () => all().every((folds) => folds.every((fold) => fold.open));
  for (const frame of frames) frame.addEventListener("load", () => {
    // A toggle doesn't bubble, so the document hears it on its way down.
    frame.contentDocument.addEventListener("toggle", (e) => {
      const mine = [...frame.contentDocument.querySelectorAll("details.md-fold")], n = mine.indexOf(e.target);
      if (n < 0) return;
      for (const folds of all()) if (folds[n]) folds[n].open = e.target.open;
      painted(allOpen());
    }, true);
  });
  painted(false);
  return {
    toggle() {
      const open = !allOpen();
      for (const folds of all()) for (const fold of folds) fold.open = open;
      painted(open);
    },
  };
}

// previewContent is what a Markdown file's Preview shows of file f of diff d's change: how many threads, drafted
// comments and drafted replies its lines carry, with a way to Source (toSource), which shows them; then documents, the change as the API
// rendered it, in its frames, under the note it comes with, if any, or, for a change that leaves the document as it was
// (none), a line that says so.
function previewContent(f, d, documents, comments, toSource) {
  const sides = sidesOf(d, f);
  const threadCount = comments.threads ? sides.reduce((n, [sha, path]) => n + comments.threads.countAt(sha, path), 0) : 0;
  const draftCount = comments.drafting ? draftsOn(comments.drafting.comments, sides) : 0;
  const replyCount = comments.threads ? sides.reduce((n, [sha, path]) => n + comments.threads.draftsAt(sha, path), 0) : 0;
  const sourceLink = () => ghostButton("Show Source", { size: "xs", onclick: toSource });
  const note = commentsNote(threadCount, draftCount, replyCount);
  return [...(note ? [diffNote(note, sourceLink())] : []), ...(documents && documents.note ? [diffNote(documents.note)] : []),
    documents ? documents.element : diffNote("No visible changes. See Source.")];
}
