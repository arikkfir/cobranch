// One file's change, as a Diff card draws it on every page that shows a change (lib/diff.js, lib/change.js): its hunks' lines
// in one column, or the old beside the new, with more of the unchanged lines around them, or the whole file, on its
// viewer's request; the threads of a branch's chat, and the comments its viewer drafts, under the lines they are on; and
// why it shows no lines. A document's card shows its lines (Source) or the document rendered (Preview,
// lib/documentchange.js).

import { api } from "./api.js";
import { copyIcon } from "./code.js";
import { fileGaps, fileLines, gapControls, hiddenLines, rowShows, showLines, shownLines, sizeEnd, step } from "./context.js";
import { lineKey, linesOf } from "./diffthreads.js";
import { documentChanges, documentView } from "./documentchange.js";
import { h } from "./dom.js";
import { draftCard } from "./drafts.js";
import { commitLink, plural } from "./format.js";
import { lineChanges } from "./inlinechanges.js";
import { chosenView, isMarkdown, isMDX, previewable } from "./mdview.js";
import { secondaryButton, segmentedControl, showBusy, showReady } from "./ui/actions.js";
import { diffCard, diffDraft, diffGap, diffGapButton, diffLine, diffLines, diffNote, diffSplitLine, diffStat, diffThreads, threadCount, wholeFileButton } from "./ui/code.js";
import { menuItem, moreButton } from "./ui/overlay.js";

// longFile is how many lines of a file's change show at once: a longer one waits for its viewer to ask.
const longFile = 500;

// layoutKey is where this browser keeps how its viewer last read a diff, split or unified, on every page.
const layoutKey = "cobranch.diff.layout";
const savedLayout = () => {
  try {
    return localStorage.getItem(layoutKey) === "split" ? "split" : "unified";
  } catch {
    return "unified";
  }
};

// layoutSwitch is the switch between a diff's two layouts, Unified and Split. It answers the element, and shown(), the
// layout its viewer last chose, which this browser keeps; changed() hears of another choice.
export function layoutSwitch(changed) {
  let layout = savedLayout();
  const el = segmentedControl("Layout", [{ value: "unified", words: "Unified" }, { value: "split", words: "Split" }], layout, (to) => {
    layout = to;
    try {
      localStorage.setItem(layoutKey, to);
    } catch {
      // Without this browser's storage, the choice lasts until the page is loaded again.
    }
    changed();
  }, { size: "s" });
  return { el, shown: () => layout };
}

// pathsOf are the paths file f's threads name: its own, and for a renamed file its old one.
export const pathsOf = (f) => f.oldPath ? [f.path, f.oldPath] : [f.path];

// countOf counts the review threads on file f (threadCount), again as threads resolve or reopen. A renamed file counts
// the threads on its old path too. place names where the count sits, a list of files or the file's own card, so a count
// drawn again in its place takes over from the one before it.
export function countOf(f, threads, place) {
  const paths = pathsOf(f), { el, count } = threadCount();
  const paint = () => {
    const { open, resolved } = threads.tally(paths);
    count(open, resolved);
  };
  paint();
  threads.listen(place + "\n" + f.path, paint);
  return el;
}

// glyphOf is the icon of what file f is: a document, a picture, a script or, like most, code.
const glyphOf = ({ path, binary }) => (/\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i.test(path) ? "image" : binary ? "file" : isMarkdown(path) || isMDX(path) || /\.txt$/i.test(path) ? "file-text"
  : /\.(sh|bash|zsh)$/i.test(path) ? "square-terminal" : "file-code");

// fileChanges draws the files that diff d changes, d as the API answers it for the repository at repo (the API's path),
// whose links at has: card(i, options) is the i-th's (changedFileCard). With threads (lib/diffthreads.js), the chat's
// threads show under their lines, or at the top of their files, and with drafting (lib/drafts.js) its viewer drafts
// comments on the lines. It keeps how far each file's gaps show, and the view its viewer last chose for documents,
// however often the page draws a card again.
export function fileChanges({ repo, at, d, threads, drafting }) {
  const expansions = new Map(), previews = new Map(), view = chosenView(), readDocument = documentChanges(repo, at, d);
  const kept = (made, i, make) => {
    if (!made.has(i)) made.set(i, make(d.files[i]));
    return made.get(i);
  };
  return { card: (i, options) => changedFileCard({ at, d, threads, drafting }, i, options, {
    ex: d.files[i].hunks.length ? kept(expansions, i, (f) => expansion(f, repo, d.head)) : null,
    preview: previewable(d.files[i]) ? kept(previews, i, (f) => ({ view, read: readDocument(f) })) : null }) };
}

// changedFileCard is the i-th file of a change, { at, d, threads, drafting } as fileChanges has them (Diff card): its
// path, a link to the file, Copy path, its threads, what it adds and removes, its tools and a menu, over its hunks, laid
// out as layout says, or why it shows none. Its tools are Source and Preview for a document, which preview reads
// (lib/documentchange.js); then layoutTools, the page's own; then Whole file, while some of the file doesn't show, or for
// a document while it folds blocks. lead goes before the path, and actions after the menu, and with inTwoLines the tools
// have a line of their own. ex is the file's expansion. It answers the card's element, its header, and showLines, which
// shows a document's lines in place of its Preview.
function changedFileCard({ at, d, threads, drafting }, i, { layout, lead, layoutTools = [], actions = [], inTwoLines = false }, { ex, preview }) {
  const f = d.files[i], file = f.status === "deleted" ? (d.base ? at.blob(d.base, f.path) : null) : at.blob(d.head, f.path);
  const drafter = drafting ? lineDrafter(f, d, drafting, at) : null;
  // What shows under a line: the threads on it, then the comments drafted on it.
  const below = (l, row) => [...(threads ? threads.under(anchorOf(f, d, l), row) : []), ...(drafter ? drafter.under(l, row) : [])];
  // The file's threads and drafts head its card, and each line drawn takes its own from there.
  const top = () => [threads?.top(pathsOf(f)), drafter?.top()].filter(Boolean);
  const loose = top();
  const { body, problem, whole } = f.hunks.length ? hunksView(f, ex, layout, (lines) => (layout === "split" ? splitRows : unifiedRows)(lines, drafter, below), top) : {};
  // A file with a Preview keeps its lines apart, so that Preview hides them whole.
  const lines = preview ? h("div", { class: "diff-source" }, problem, body) : null;
  const views = preview ? documentView(f, d, preview, [lines, whole], { threads, drafting }, layout) : null;
  const tools = [views?.switcher, ...(f.hunks.length ? layoutTools : []), whole, views?.whole].filter(Boolean);
  const { el, header } = diffCard({ id: "file-" + (i + 1), path: f.path, glyph: glyphOf(f), href: file, lead, copy: copyIcon(f.path, "Copy path " + f.path), threads: threads ? countOf(f, threads, "card") : null,
    stat: f.binary || !(f.additions + f.deletions) ? null : diffStat(f.additions, f.deletions), tools, actions: [moreButton("More for " + f.path, () => fileItems(f, file)), ...actions], inTwoLines: inTwoLines && tools.length > 0 });
  el.append(...changeNotes(f, file).map(([words, action]) => diffNote(words, action)), ...[loose, lines || [problem, body], views?.panes].flat(2).filter(Boolean));
  return { el, header, showLines: () => views?.showLines() };
}

// changeNotes say what file f's lines don't: that it moved, or that its mode changed, and why no lines show, each with the
// action that helps, if any. file is the address of the file's own page, if it has one.
function changeNotes(f, file) {
  const view = file ? secondaryButton("View the file", { size: "xs", href: file, "data-nav": "" }) : null, code = (words) => h("code", {}, words);
  const isUnchanged = !f.hunks.length && !f.binary && !f.truncated, isMoved = !!f.oldPath && f.oldPath !== f.path, hasOtherMode = !!f.oldMode && !!f.mode && f.oldMode !== f.mode;
  const becameRunnable = hasOtherMode && f.mode === "100755";
  return [isMoved ? [["Renamed from ", code(f.oldPath), isUnchanged && !hasOtherMode ? ", without changes." : "."]] : null,
    hasOtherMode ? [["Its mode went from ", code(f.oldMode), " to ", code(f.mode), becameRunnable ? ", so it can run." : "."]] : null,
    f.binary ? ["A binary file: its lines don’t show.", view] : f.truncated ? ["Too large to show here: " + plural(f.additions + f.deletions, "line") + " changed.", view]
      : isUnchanged && !isMoved && !hasOtherMode ? [f.status === "added" ? "An empty file, added." : f.status === "deleted" ? "An empty file, removed." : "An empty file."] : null].filter(Boolean);
}

// expansion is how far the gaps of file f of a diff show (lib/context.js), and its text at the diff's head, read from
// repository repo (the API's path) once its viewer first asks for more: read() answers the text, as fileLines splits
// it, and sizes the gap after the last hunk; a file whose text the API doesn't answer rejects, and a read that failed
// is tried again.
function expansion(f, repo, head) {
  const ex = { gaps: fileGaps(f.hunks), file: null, reading: null };
  // A binary or cut-short file's text can't fill its gaps, so it shows its hunks alone.
  if (f.binary || f.truncated) for (const g of ex.gaps) g.size = 0;
  ex.read = () => ex.reading ??= api("GET", repo + "/blob?ref=" + encodeURIComponent(head) + "&path=" + encodeURIComponent(f.path)).then((b) => {
    if (b.binary || b.truncated || typeof b.text !== "string") throw new Error("it is too large to show here");
    ex.file = fileLines(b.text);
    sizeEnd(ex.gaps, ex.file.lines.length);
    return ex.file;
  }).catch((err) => {
    ex.reading = null;
    throw err;
  });
  return ex;
}

// hunksView is the lines of file f's hunks, laid out as layout says, rowsOf drawing lines in it, with what ex (its
// expansion) shows of the lines around them: each hunk's header row, and a row after the last hunk while the file goes
// on, show more of them, in place, so the rest of the card and comments being written in it stay. It answers the body
// (the lines, or a long change folded until its viewer asks), problem (why more of the file didn't show, once it
// didn't) and whole (Whole file, which shows all of it or the changes alone again, while the file has lines outside its
// hunks). fresh runs before the lines are drawn anew. A hunk's header goes once every line between it and the change
// above, or the file's start, shows, so the two read as one.
function hunksView(f, ex, layout, rowsOf, fresh) {
  // Why more of the file didn't show, once it didn't.
  const problem = diffNote();
  // gapRows are the rows of the gaps that show (diffGap), the n-th gap's under n; drawn tells whether the
  // hunks' lines show yet.
  let gapRows = [], drawn = false, body;
  const count = f.hunks.length;
  const shows = (n) => rowShows(ex.gaps[n], n, count);
  const paintGap = (n) => {
    if (shows(n)) gapRows[n].buttons.replaceChildren(...gapControls(ex.gaps[n], n, count).map((kind) => expandButton(f, ex.gaps[n], kind, () => showMore(n, kind))));
    else {
      gapRows[n].el.remove();
      gapRows[n] = null;
    }
  };
  const gapRow = (n) => {
    gapRows[n] = diffGap(n < count ? hunkHead(f.hunks[n]) : "", layout === "split");
    paintGap(n);
    return gapRows[n].el;
  };
  // rows are the hunks' lines between their gaps, each gap's lines that show around its row.
  const rows = () => {
    gapRows = [];
    drawn = true;
    fresh();
    const out = [];
    for (let n = 0; n <= count; n++) {
      const g = ex.gaps[n];
      out.push(...rowsOf(shownLines(g, ex.file, "top")));
      if (shows(n)) out.push(gapRow(n));
      out.push(...rowsOf(shownLines(g, ex.file, "bottom")));
      if (n < count) out.push(...rowsOf(f.hunks[n].lines));
    }
    return diffLines(out, layout === "split");
  };
  const redraw = () => {
    const next = rows();
    body.replaceWith(next);
    body = next;
  };
  // allShown tells whether every unchanged line of the file shows, its whole file.
  const allShown = () => !!ex.file && ex.gaps.every((g) => hiddenLines(g) === 0);
  const paintWhole = () => {
    whole?.show(allShown());
    // The file's text may tell that its last change ends it.
    if (allShown() && ex.gaps.every((g) => g.size === 0)) whole?.el.remove();
  };
  const read = (showReading) => readFile(ex, showReading, problem);
  // showMore shows more of the n-th gap's lines: a step over the change below it (up), under the change above it
  // (down), or all that are left (all), in place, so the rest of the card, and comments being written in it, stay.
  const showMore = async (n, kind) => {
    const head = gapRows[n];
    if (!await read((on) => { for (const button of head.buttons.children) button.disabled = on; }) || gapRows[n] !== head) return;
    const g = ex.gaps[n];
    if (kind === "up") head.el.after(...rowsOf(showLines(g, ex.file, "bottom", step)));
    else head.el.before(...rowsOf(showLines(g, ex.file, "top", kind === "all" ? hiddenLines(g) : step)));
    paintGap(n);
    paintWhole();
  };
  // toggleWhole shows the whole file, or, when it shows, the changes alone again.
  const toggleWhole = async () => {
    if (allShown()) {
      for (const g of ex.gaps) g.top = g.bottom = 0;
      redraw();
    } else if (await read((on) => (on ? showBusy : showReady)(whole.el))) {
      for (let n = 0; n <= count; n++) {
        const g = ex.gaps[n], hidden = hiddenLines(g);
        if (!hidden) continue;
        const lines = showLines(g, ex.file, "top", hidden);
        if (drawn && gapRows[n]) gapRows[n].el.before(...rowsOf(lines));
      }
      if (drawn) gapRows.forEach((head, n) => { if (head) paintGap(n); });
      else redraw();
    }
    paintWhole();
  };
  const whole = ex.gaps.some((g) => g.size !== 0) ? wholeFileButton(f.path, toggleWhole) : null;
  const lineCount = f.hunks.reduce((n, hk) => n + hk.lines.length, 0);
  body = lineCount <= longFile ? rows() : diffNote("A long change, folded.", secondaryButton("Show " + plural(lineCount, "line"), { size: "xs", onclick: redraw }));
  paintWhole();
  return { body, problem, whole: whole?.el };
}

// readFile reads the text of the file whose expansion is ex, once, and answers whether it could; showReading(on) shows
// on what its viewer pressed that it is being read, and problem says why it couldn't, and hides once it could.
async function readFile(ex, showReading, problem) {
  showReading(true);
  try {
    await ex.read();
    problem.hidden = true;
    return true;
  } catch (err) {
    problem.textContent = "More of the file couldn’t be read: " + err.message;
    problem.hidden = false;
    return false;
  } finally {
    showReading(false);
  }
}

// expandButton is the button of gap g of file f that shows what kind (lib/context.js gapControls) names of its lines when
// pressed.
const expandButton = (f, g, kind, press) => kind === "all" ? diffGapButton("all", "Show " + plural(hiddenLines(g), "hidden line"), f.path, press)
  : kind === "up" ? diffGapButton("above", "Show more lines above", f.path, press) : diffGapButton("below", "Show more lines below", f.path, press);

// fileItems are the rows of a file's menu: View the file, at the commit that holds it, and Copy its path.
const fileItems = (f, file) => [file ? menuItem("View the file", { glyph: "file", href: file, "data-nav": "" }) : null,
  menuItem("Copy its path", { glyph: "copy", onclick: () => navigator.clipboard.writeText(f.path).catch(() => {}) })];

// hunkHead is a hunk's header line: its ranges in the old file and the new, and the section it falls in.
const hunkHead = (hk) => "@@ -" + hk.oldStart + "," + hk.oldLines + " +" + hk.newStart + "," + hk.newLines + " @@" + (hk.section ? " " + hk.section : "");

// unifiedRows are lines in one column, each with below(line) beneath it; with drafter, a line takes a comment. A changed
// line marks what changed from its pair (lib/inlinechanges.js).
function unifiedRows(lines, drafter, below) {
  const changes = lineChanges(lines);
  return lines.flatMap((l) => {
    const row = diffLine(l, changes.get(l), drafter?.comment(l));
    return [row, ...below(l, row)];
  });
}

// splitRows are lines with the old beside the new: context on both sides, and a removed line beside the added line at
// its place in the change, which replaced it (changeRows), each marking what changed from the other when they are
// alike; a line with none at its place has the other side empty. What shows below a line spans both. With drafter, a
// removed line takes a comment on the old side and every other line on the new.
function splitRows(lines, drafter, below) {
  const changes = lineChanges(lines);
  const half = (l, takesComment) => l && { line: l, changes: changes.get(l), comment: takesComment ? drafter?.comment(l) : null };
  const row = (old, now) => {
    const el = diffSplitLine(half(old, old?.kind === "removed"), half(now, now?.kind !== "removed"));
    return [el, ...(old && old.kind === "removed" ? below(old, el) : []), ...(now ? below(now, el) : [])];
  };
  const out = [];
  for (let i = 0; i < lines.length;) {
    if (lines[i].kind === "context") {
      out.push(...row(lines[i], lines[i]));
      i++;
      continue;
    }
    const removedLines = [], addedLines = [];
    while (i < lines.length && lines[i].kind === "removed") removedLines.push(lines[i++]);
    while (i < lines.length && lines[i].kind === "added") addedLines.push(lines[i++]);
    out.push(...changeRows(removedLines, addedLines, row));
  }
  return out;
}

// changeRows are Split's rows for a run of removed lines and the run of added lines right after it, as row draws an
// old line beside a new one: the n-th removed line and the n-th added line share a row, alike or not, so a line and
// what replaced it read across (ENG-547). The longer run's other lines follow, with nothing on the other side.
function changeRows(removedLines, addedLines, row) {
  const out = [];
  for (let j = 0; j < Math.max(removedLines.length, addedLines.length); j++) out.push(...row(removedLines[j] || null, addedLines[j] || null));
  return out;
}

// anchorOf is where line l of file f of diff d is: an added or unchanged line at its number in d's head, a removed one
// at its number in d's base, where a reviewer saw it.
const anchorOf = (f, d, l) => l.kind === "removed" ? { sha: d.base, path: f.oldPath || f.path, startLine: l.oldLine, endLine: l.oldLine }
  : { sha: d.head, path: f.path, startLine: l.newLine, endLine: l.newLine };

// lineDrafter drafts comments on the lines of file f of diff d into drafting's: on the line whose button is pressed, or on
// those around it that its reader selected, all on its side of the file. A comment shows under its last line, or at the
// top of the file while that doesn't show, as one written on another commit does, whose page at links: top answers the
// element that holds those, and takes back every comment on the file, and under(l, row) those on line l, which row shows.
// So a comment, written or being written, is one element that moves as the file's lines are drawn anew.
function lineDrafter(f, d, drafting, at) {
  const paths = pathsOf(f), drafts = new Map(), anchors = new Map(), loose = diffThreads();
  const isOn = (c, a) => lineKey(c.anchor) === lineKey(a);
  // draftOf is the element of comment c, whose words say which lines it is on where it shows away from them, or is on several.
  const draftOf = (c, isAway) => {
    if (!drafts.has(c)) {
      const where = h("span", {});
      const el = diffDraft(draftCard(drafting.comments, c, () => drafting.changed(), () => el.remove(), where));
      drafts.set(c, { el, where });
    }
    const { el, where } = drafts.get(c), { sha, startLine, endLine } = c.anchor, lines = linesOf(c.anchor);
    where.replaceChildren(...(isAway ? [lines, ...(sha === d.head || sha === d.base ? [] : [" at ", h("code", {}, commitLink(at, sha))])] : [endLine > startLine ? lines + " · Sent with your review" : "Sent with your review"]));
    return el;
  };
  // selected is anchor a, over the lines that its reader selected across row, which shows a's line.
  const selected = (a, row) => {
    const selection = getSelection(), range = selection && selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
    // A selection of whole lines ends before the first character of the line after them.
    const holds = (el) => range.intersectsNode(el) && !(range.endOffset === 0 && el.contains(range.endContainer) && !el.contains(range.startContainer));
    if (!range || !holds(row)) return a;
    const lines = [...anchors].filter(([el]) => el.isConnected && holds(el)).flatMap(([, on]) => on).filter((o) => o.sha === a.sha && o.path === a.path).map((o) => o.endLine);
    return { ...a, startLine: Math.min(a.startLine, ...lines), endLine: Math.max(a.endLine, ...lines) };
  };
  const open = (a, row) => {
    const anchor = selected(a, row);
    let c = drafting.comments.find((o) => !o.body && isOn(o, anchor));
    if (!c) {
      c = { anchor, body: "", edited: "" };
      drafting.comments.push(c);
      const [last] = [...anchors].findLast(([el, on]) => el.isConnected && on.some((o) => isOn(c, o))) || [row];
      last.after(draftOf(c, false));
    }
    draftOf(c, false).querySelector("textarea").focus();
  };
  return {
    comment: (l) => {
      const a = anchorOf(f, d, l);
      return { label: "Comment on line " + a.startLine + " of " + a.path, press: (row) => open(a, row) };
    },
    top: () => {
      anchors.clear();
      loose.replaceChildren(...drafting.comments.filter((c) => paths.includes(c.anchor.path)).map((c) => draftOf(c, true)));
      return loose;
    },
    under: (l, row) => {
      const a = anchorOf(f, d, l);
      anchors.set(row, [...(anchors.get(row) || []), a]);
      return drafting.comments.filter((c) => isOn(c, a)).map((c) => draftOf(c, false));
    },
  };
}
