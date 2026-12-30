// Where files, changes, logs and terminals show, as the section Code of Figma's Components page draws them (ui/code.css):
// a function for each component, which every page calls in place of writing its markup. They answer elements and know
// nothing of the API: what a link opens, what a press does and what a time says is their caller's.

import { h } from "../dom.js";
import { plural } from "../format.js";
import { icon } from "../icons.js";
import { ghostButton, link } from "./actions.js";
import { searchField } from "./forms.js";

// nameLink is a name that leads to href within the Console, in the look of its own component, or without an address the
// same words alone.
const nameLink = (className, href, words, title) => h(href ? "a" : "span", { class: className, href, "data-nav": href ? "" : null, title }, words);

// fileCard is a File card: the icon glyph names and a file's name, which may be a link, over body. facts says what the
// file is, "128 lines · Go", and actions are the header's buttons.
// fileEditor is who edited the file last, for facts, which a phone leaves out over a leading document (fileDocument).
export const fileCard = (glyph, name, facts, actions, ...body) => h("section", { class: "file-card" },
  h("div", { class: "file-card-header" }, icon(glyph), h("h2", { class: "file-card-name" }, name), h("span", { class: "file-card-facts" }, facts),
    actions ? h("div", { class: "file-card-actions" }, actions) : null), body);
export const fileEditor = (title, ...words) => h("span", { class: "file-card-editor", title }, words);

// fileDocument, fileText, filePicture and fileLink are what a File card holds in place of lines: a rendered document, a
// text whose lines nobody counts, a picture, and the file at href that a link's target names, with note after it. A
// document is leading where it is what its page is about, as a repository's README is, and has more room around it.
export const fileDocument = (content, { leading = false } = {}) => h("div", { class: "file-card-document" + (leading ? " file-card-document-leading" : "") }, content);
export const fileText = (text) => h("pre", { class: "file-card-text" }, text);
export const filePicture = (img) => h("div", { class: "file-card-picture" }, img);
export const fileLink = (href, target, note) => h("div", { class: "file-card-link" }, icon("arrow-right"), link(target, href, { "data-nav": "" }), note);

// codeText is a line's text: words, or the parts of it, each words or { text, kind }, which are drawn in the colour of what
// they are in their language, a comment, a string or a keyword (lib/codecolours.js).
const codeText = (line) => (typeof line === "string" ? line : line.map((part) => (typeof part === "string" ? part : h("span", { class: "code-" + part.kind }, part.text))));

// codeLines are the Code lines of texts (codeText), numbered from 1, or from firstNumber, with those from commented[0] to
// commented[1], which a comment is on, in the warning's tint. With picking, { pick, copy }, each number is a button:
// a press calls pick(number, extend), extend with Shift held, and the numbers are one stop of the Tab key, between which
// the arrows, Home and End move. It answers the element, its rows, brought(numbered), which shows the lines numbered so
// as those that one commit brought, and mark(range), which shows the lines from range[0] to range[1] as picked, the first
// with a button that calls copy, or none of them without a range.
export function codeLines(texts, picking = null, { firstNumber = 1, commented = [0, 0] } = {}) {
  const numbers = texts.map((_, i) => picking
    ? h("button", { class: "code-line-number", type: "button", tabindex: i ? "-1" : "0", "aria-label": "Line " + (i + 1), "aria-pressed": "false" }, String(i + 1))
    : h("span", { class: "code-line-number" }, String(i + firstNumber)));
  const isCommented = (number) => number >= commented[0] && number <= commented[1];
  const rows = texts.map((text, i) => h("div", { class: "code-line" + (isCommented(i + firstNumber) ? " code-line-commented" : "") }, numbers[i], h("span", { class: "code-line-text" }, codeText(text))));
  const list = h("div", { class: "code-lines-rows" }, rows);
  const el = h("div", { class: "code-lines" }, list);
  const brought = (numbered) => { const brings = new Set(numbered); rows.forEach((row, i) => row.classList.toggle("code-line-brought", brings.has(i + 1))); };
  if (!picking) return { el, rows, brought };
  const copyLink = copiedButton("code-line-link", "link", "Copy a link to these lines", picking.copy);
  let stop = 0, marked = null;
  // stopAt makes the i-th number the one that the Tab key reaches.
  const stopAt = (i) => { numbers[stop].setAttribute("tabindex", "-1"); numbers[stop = i].setAttribute("tabindex", "0"); };
  list.addEventListener("click", (e) => {
    const i = numbers.indexOf(e.target);
    if (i < 0) return;
    stopAt(i);
    picking.pick(i + 1, e.shiftKey);
  });
  list.addEventListener("keydown", (e) => {
    const at = numbers.indexOf(e.target);
    const to = at < 0 ? undefined : { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: numbers.length - 1 }[e.key];
    if (to === undefined || !numbers[to]) return;
    e.preventDefault();
    stopAt(to);
    numbers[to].focus();
  });
  const show = (range, on) => {
    for (let i = range[0] - 1; i < Math.min(range[1], rows.length); i++) {
      rows[i].classList.toggle("code-line-picked", on);
      numbers[i].setAttribute("aria-pressed", String(on));
    }
  };
  return { el, rows, brought, mark(range) {
    if (marked) show(marked, false);
    copyLink.remove();
    marked = range && rows[range[0] - 1] ? range : null;
    if (!marked) return;
    show(range, true);
    stopAt(range[0] - 1);
    rows[range[0] - 1].append(copyLink);
  } };
}

// copiedButton is an icon button that copies: a press calls copy, which answers a promise, and once it has copied, the
// button shows a check for two seconds.
function copiedButton(className, glyph, label, copy) {
  const button = h("button", { class: className, type: "button", "aria-label": label, title: label, onclick: () => copy().then(() => {
    button.replaceChildren(icon("check"));
    setTimeout(() => button.replaceChildren(icon(glyph)), 2000);
  }, () => {}) }, icon(glyph)); // a browser that refuses the clipboard leaves the button as it is
  return button;
}

// blameCell is the Blame of a line. strength, from 0 to 1, says how recent its commit is among the file's. The first
// line of a run shows face, who wrote the commit, its title, { href, words }, and when it came, { words, exactly }; the
// second the branch that brought it, a link; the rest nothing. A commit the Console knows only by name has no face.
export function blameCell(strength, { face, title, branch, when } = {}) {
  const age = h("span", { class: "blame-age", style: "opacity: " + strength.toFixed(2) });
  if (!title) return h("span", { class: "blame" }, age, branch ? h("span", { class: "blame-branch" }, branch) : null);
  return h("span", { class: "blame blame-first" }, age, face, nameLink(face ? "blame-title" : "blame-title blame-title-sha", title.href, title.words, title.words), branch,
    when ? h("span", { class: "blame-when", title: when.exactly }, when.words) : null);
}

// commitStops is the line of the commits that changed something, the latest first, and commitStop a Commit stop on it: face,
// who wrote the commit, its title, by, who and when, which may hold links, and note, how it came in. With pick, title is a
// button all over the stop, which pick hears pressed, of value, the commit's name, and pressed while isPicked: it shows
// what the commit changed. Without it, title leads to href. pickCommitStop shows the one of value as the one picked, or
// none.
export const commitStops = (name, stops) => h("ol", { class: "commit-stops", "aria-label": name }, stops);
export const commitStop = ({ face, title, href, by, note, value, isPicked = false, pick }) => h("li", { class: "commit-stop" }, face, h("div", { class: "commit-stop-words" },
  pick ? h("button", { class: "commit-stop-title", type: "button", value, "aria-pressed": String(isPicked), onclick: pick }, title) : nameLink("commit-stop-title", href, title),
  h("p", { class: "commit-stop-by" }, by), note ? h("p", { class: "commit-stop-by" }, note) : null));
export const pickCommitStop = (stops, value) => stops.querySelectorAll("button.commit-stop-title").forEach((title) => title.setAttribute("aria-pressed", String(title.getAttribute("value") === value)));

// commitGraph is a row's part of the lines that a history's commits are on: at, the lane of the row's own commit, whose dot
// it draws, through, the lanes that pass the row, comes, those that lead down to the dot, and leaves, those that lead on from
// it. Without at, as over a day's commits, the lanes pass alone. It is as wide as the lanes it holds, and stretches to the
// height of its row, in a hundredth of which it is drawn, but for its strokes.
const laneStep = 16, laneStart = 12; // pixels
const laneAt = (lane) => laneStart + laneStep * lane;
export function commitGraph({ at, through = [], comes = [], leaves = [] }) {
  const width = laneAt(Math.max(0, at ?? 0, ...through, ...comes, ...leaves)) + laneStep, ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg");
  for (const [name, value] of Object.entries({ width, height: "100%", viewBox: "0 0 " + width + " 100", preserveAspectRatio: "none" })) svg.setAttribute(name, String(value));
  const line = (lane, d) => {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("class", laneClass(lane));
    path.setAttribute("d", d);
    svg.append(path);
  };
  const x = laneAt(at);
  through.forEach((lane) => line(lane, "M" + laneAt(lane) + " 0V100"));
  comes.forEach((lane) => line(lane, "M" + laneAt(lane) + (lane === at ? " 0V50" : " 0V22L" + x + " 50")));
  leaves.forEach((lane) => line(lane, "M" + x + (lane === at ? " 50V100" : " 50L" + laneAt(lane) + " 78V100")));
  return h("span", { class: "commit-graph", "aria-hidden": "true" }, svg, at === undefined ? null : h("span", { class: "commit-dot " + laneClass(at), style: "left:" + x + "px" }));
}
// laneClass has the colour of a lane: the first is main's ink, and the others have three colours in turn.
const laneClass = (lane) => "commit-lane-" + (lane ? 1 + ((lane - 1) % 3) : 0);

// commitDays are the commits of a history by day, with name, and commitDay one of them: its rows under its title, with graph,
// the lanes that pass between the commits of the day before and its own. roomForLanes makes room for as many lanes beside
// each of days.
export const commitDays = (attrs) => h("div", { class: "commit-days", ...attrs });
export const commitDay = (title, rows, graph) => h("section", { class: "commit-day" }, h("h3", { class: "commit-day-title" }, graph, title), rows);
export const commitRows = (rows) => h("ol", { class: "commit-rows" }, rows);
export const roomForLanes = (days, laneCount) => days.style.setProperty("--commit-lanes-width", laneAt(laneCount) + "px");

// commitRow is a Commit row: a commit of a history, beside graph, its part of the lines. face is its author's, title leads to
// href, whole says the title as it was written, and by says who did what, and when. branch, what the commit came in with,
// marks, how its checks stand, sha, a link, and copy, a button, are the row's end.
export const commitRow = ({ graph, face, title, isCode = false, whole, href, by, branch, marks, sha, copy }) => h("li", { class: "commit-row" }, graph, face,
  h("div", { class: "commit-row-words" }, nameLink("commit-row-title" + (isCode ? " commit-row-code" : ""), href, title, whole), h("p", { class: "commit-row-by" }, by)),
  branch ? h("span", { class: "commit-row-branch" }, branch) : null, marks ? h("div", { class: "commit-row-marks" }, marks) : null, h("code", { class: "commit-row-sha" }, sha), copy);

// mergeStops are the stops of a line of merges, with name, the newest first, and mergeStop one of them, whose title, a
// heading, is a branch's that landed, or, not isMerge, a commit's that was pushed there. branch leads to that branch, by says who
// landed it, with what, and when; marks, chip, sha and copy are its end. A stop with toggle opens to what came with it: a press
// anywhere on it calls toggle. One without has a title that leads to href. openMergeStop shows content under stop, or with
// none closes it, and openStopKeys are the keys of the stops in el that are open.
export function mergeStop({ isMerge = true, key, title, isCode = false, href, branch, by, marks, chip, sha, copy, toggle }) {
  const words = "merge-stop-name" + (isCode ? " merge-stop-code" : "");
  return h("li", { class: "merge-stop", "data-key": key }, h("div", { class: "merge-stop-head" }, h("span", { class: "merge-stop-disc" }, icon(isMerge ? "git-merge" : "git-commit-horizontal")),
    h("div", { class: "merge-stop-words" }, h("div", { class: "merge-stop-line" },
      h("h3", { class: "merge-stop-title" }, toggle ? h("button", { class: words, type: "button", "aria-expanded": "false", onclick: toggle }, title) : nameLink(words, href, title)),
      branch ? h("span", { class: "merge-stop-branch" }, branch) : null), h("p", { class: "merge-stop-by" }, by)),
    h("div", { class: "merge-stop-end" }, marks ? h("div", { class: "merge-stop-marks" }, marks) : null, chip, h("code", { class: "merge-stop-sha" }, sha), copy), toggle ? icon("chevron-right") : null));
}
export const mergeStops = (attrs) => h("ol", { class: "merge-stops", ...attrs });
export function openMergeStop(stop, content) {
  stop.querySelector(".merge-stop-name").setAttribute("aria-expanded", String(Boolean(content)));
  stop.classList.toggle("merge-stop-open", Boolean(content));
  stop.replaceChildren(stop.firstChild, ...(content ? [h("div", { class: "merge-stop-brought" }, content)] : []));
}
export const openStopKeys = (el) => [...el.querySelectorAll(".merge-stop-open")].map((stop) => stop.getAttribute("data-key"));

// broughtCommits are what a stop of a line of merges opens to, each a Brought commit: its title, as it was written, which leads
// to href, marks, how its checks stand, by, its author, and sha, a link. broughtNote says what else there is to say under
// them, or in their place, with the icon glyph names, for a failure.
export const broughtCommits = (rows) => h("ol", { class: "brought-commits" }, rows);
export const broughtCommit = ({ title, href, marks, by, sha }) => h("li", { class: "brought-commit" }, icon("git-commit-horizontal"), nameLink("brought-commit-title", href, title, title), marks,
  h("span", { class: "brought-commit-by" }, by), h("code", { class: "brought-commit-sha" }, sha));
export const broughtNote = (words, action, glyph) => h("p", { class: "brought-note" + (glyph ? " brought-note-failed" : "") }, glyph ? icon(glyph) : null, h("span", {}, words), action);

// tree is the list that holds a directory's rows.
export const tree = (rows) => h("ul", { class: "tree" }, rows);

// treeRow is a Tree row, by its kind: up, folder, file or submodule. message, { href, words }, is the title of the commit
// that last changed it, and when, { words, exactly }, says how long ago; title says the whole of name, which may be cut.
export function treeRow(kind, { href, name, title = kind === "up" ? "Up a directory" : name, message, when }) {
  const named = nameLink("tree-row-name", href, name, title);
  if (kind === "up") named.setAttribute("aria-label", title);
  return h("li", { class: kind === "folder" ? "tree-row tree-row-folder" : "tree-row" },
    icon({ up: "arrow-left", folder: "folder", file: "file", submodule: "folder-git-2" }[kind], { folder: "Folder", submodule: "Submodule" }[kind]), named,
    nameLink("tree-row-message", message?.href, message?.words, message?.words), h("span", { class: "tree-row-when", title: when?.exactly }, when?.words));
}

// diffStat is a Diff stat: how many lines a change adds and removes, the side it has none of left out.
export const diffStat = (additions, deletions) => h("span", { class: "diff-stat", role: "img", "aria-label": plural(additions, "line") + " added, " + deletions + " removed" },
  additions || !deletions ? h("span", { class: "diff-stat-added" }, "+" + additions) : null, deletions ? h("span", { class: "diff-stat-removed" }, "−" + deletions) : null);

// threadCount is a Thread count: how many of a file's review threads are open, or, once none is, how many its people
// resolved. It is hidden while the file has none, and count(open, resolved) counts them again.
export function threadCount() {
  const el = h("span", { class: "thread-count", role: "img", hidden: true });
  return { el, count(open, resolved) {
    const words = plural(open, "open thread") + ", " + plural(resolved, "resolved thread");
    el.hidden = !open && !resolved;
    el.classList.toggle("thread-count-open", open > 0);
    el.setAttribute("aria-label", words);
    el.setAttribute("title", words);
    el.replaceChildren(icon(open ? "message-square" : "circle-check"), String(open || resolved));
  } };
}

// changedFiles is the list of a change's files, each a changedFile, under changedFilesHeading where they stand by what
// they share: a folder's path, or words after face, who made the commit they came with.
export const changedFiles = (rows, attrs) => h("ul", { class: "changed-files", ...attrs }, rows);
export const changedFilesHeading = (words, face) => h("li", { class: face ? "changed-files-heading changed-files-commit" : "changed-files-heading", title: words }, face, h("span", {}, words));

// changedFile is a Changed file, the row that leads to a file's change, which open follows: its number, or a check once
// its reader read it, name, which title says whole, over under, the folder of one that no heading says it of, threads, a
// threadCount's, and how much it changes. It answers the element, and read(isRead), choose(isChosen) and draft(count), which
// show it as read, as the one whose change shows, and with as many comments that wait for its reader's review.
export function changedFile({ href, number, name, title = name, under, open, threads, binary, additions, deletions }) {
  const mark = h("span", { class: "changed-file-mark" }, String(number)), drafts = h("span", { class: "changed-file-drafts", role: "img", hidden: true });
  const row = h("a", { class: "changed-file", href, title, onclick: open }, mark, h("span", { class: "changed-file-words" }, h("span", { class: "changed-file-name" }, name), under ? h("span", { class: "changed-file-folder" }, under) : null),
    drafts, threads, binary ? h("span", { class: "changed-file-binary" }, "binary") : diffStat(additions, deletions));
  return { el: h("li", {}, row), row,
    read(isRead) {
      row.classList.toggle("changed-file-read", isRead);
      mark.replaceChildren(isRead ? icon("check", "Read") : String(number));
    },
    choose(isChosen) { if (isChosen) row.setAttribute("aria-current", "true"); else row.removeAttribute("aria-current"); },
    draft(count) {
      drafts.hidden = !count;
      drafts.setAttribute("aria-label", plural(count, "draft"));
      drafts.replaceChildren(icon("pencil"), String(count));
    } };
}

// diffCard is a Diff card: the change of the file at path, which its page's address names by id. Its header says which file
// it is: its icon, its path, a link to it at href where the change leaves it one, copy, which copies the path, its threads,
// and stat, how much it changes. After that, or with inTwoLines in a line of their own, stand tools, which show more of the
// change or lay it out another way, and actions, at the header's end. It answers the element and its header, whose first child
// is what says which file. foldDiffCard shows a card's header alone, or all of the card again.
export function diffCard({ id, path, glyph = "file-code", href, lead, copy, threads, stat, tools = [], actions = [], inTwoLines = false }) {
  const folder = path.slice(0, path.lastIndexOf("/") + 1), name = [folder ? h("span", { class: "diff-card-folder" }, folder) : null, h("span", {}, path.slice(folder.length))];
  const header = h("div", { class: "diff-card-header" }, h("div", { class: "diff-card-file" }, lead, icon(glyph), h(href ? "a" : "span", { class: "diff-card-path", title: path, href, "data-nav": href ? "" : null }, name), copy, h("span", { class: "spacer" }), threads, stat),
    h("div", { class: "diff-card-tools" }, tools, h("div", { class: "diff-card-actions" }, actions)));
  return { el: h("section", { class: inTwoLines ? "diff-card diff-card-tall" : "diff-card", id, "aria-label": path }, header), header };
}
export const foldDiffCard = (card, folded) => card.classList.toggle("diff-card-folded", folded);

// markInside has the lines in el, the holder of Diff cards, mark what changed inside each, or be tinted alone.
export const markInside = (el, isMarked) => el.classList.toggle("diff-inside-unmarked", !isMarked);

// wholeFileButton is the button that shows all of the file at path, or its changes alone again, as press does, for a
// change that leaves some of it out. It answers the element, and show(isWhole), which says what a press shows next. Where
// a card has no room for its words, its icon says it.
export function wholeFileButton(path, press) {
  const el = ghostButton(null, { size: "xs", class: "diff-card-whole", onclick: press });
  const show = (isWhole) => {
    const words = isWhole ? "Only the changes" : "Whole file";
    el.setAttribute("aria-label", words + " of " + path);
    el.setAttribute("title", words);
    el.replaceChildren(icon(isWhole ? "fold-vertical" : "unfold-vertical"), h("span", {}, words));
  };
  show(false);
  return { el, show };
}

// diffNote is what a Diff card says in place of its lines or above them, with an action, if any; without words it is
// hidden, until its caller sets some.
export const diffNote = (words, action) => h("p", { class: "diff-note", hidden: !words }, action ? h("span", {}, words) : words, action);

// diffSides are a document before a change beside the same after it, null for a side that has none.
export const diffSides = (sides) => h("div", { class: "diff-sides" }, sides.map((side) => side || h("div", { class: "diff-sides-empty" })));

// diffLines hold a change's lines: in one column, which scroll together, or split.
export const diffLines = (rows, split) => split ? h("div", { class: "diff-lines diff-lines-split" }, rows) : h("div", { class: "diff-lines" }, h("div", { class: "diff-lines-rows" }, rows));

// signs are what a line's sign column shows for each kind of line.
const signs = { context: " ", added: "+", removed: "−" };

// diffNumber, diffSign and diffText are a line's parts: its number, its sign and its text, in which changes, each
// [start, end), are the stretches that changed from the line it pairs with.
const diffNumber = (n) => h("span", { class: "diff-number" }, n || "");
const diffSign = (kind) => h("span", { class: "diff-sign" }, signs[kind]);
function diffText({ text, noNewline }, changes = []) {
  const parts = [];
  let at = 0;
  for (const [start, end] of changes) {
    parts.push(text.slice(at, start), h("span", { class: "diff-change" }, text.slice(start, end)));
    at = end;
  }
  return h("span", { class: "diff-text" }, parts, text.slice(at), noNewline ? h("span", { class: "diff-no-newline" }, "No newline at end of file") : null);
}

// commentButton comments on a line, or on the lines around it that its reader selected, which a press leaves selected:
// comment is { label, press(row) }, which gets the row its box goes under.
const commentButton = ({ label, press }, row) => h("button", { class: "diff-comment", type: "button", title: "Comment on this line", "aria-label": label, onmousedown: (e) => e.preventDefault(), onclick: () => press(row) }, icon("plus"));

// diffLine is a Diff line: line is { kind, text, oldLine, newLine, noNewline }, kind one of context, added and removed;
// with comment, it takes one (commentButton).
export function diffLine(line, changes, comment) {
  const row = h("div", { class: "diff-line diff-line-" + line.kind }, diffNumber(line.oldLine), diffNumber(line.newLine), diffSign(line.kind), diffText(line, changes));
  if (comment) row.prepend(commentButton(comment, row));
  return row;
}

// diffSplitLine is a Diff split line: before and after are each { line, changes, comment }, as diffLine takes them, or
// null for a side with no line at this place. A removed line beside an added one was replaced by it (Kind=Replaced).
export function diffSplitLine(before, after) {
  const half = (side, number) => side ? h("div", { class: "diff-half diff-half-" + side.line.kind }, diffNumber(side.line[number]), diffSign(side.line.kind), diffText(side.line, side.changes))
    : h("div", { class: "diff-half diff-half-empty" });
  const replaced = before?.line.kind === "removed" && after?.line.kind === "added";
  const row = h("div", { class: replaced ? "diff-split-line diff-split-line-replaced" : "diff-split-line" }, half(before, "oldLine"), half(after, "newLine"));
  [before, after].forEach((side, i) => { if (side?.comment) row.children[i].prepend(commentButton(side.comment, row)); });
  return row;
}

// diffGap is a Diff gap: words says where the hunk after it is, on both sides when split. It answers the element and
// buttons, which holds the gap's (diffGapButton).
export function diffGap(words, split) {
  const buttons = h("span", { class: "diff-gap-buttons" });
  const text = () => h("span", { class: "diff-gap-text" }, words);
  const el = split ? h("div", { class: "diff-gap-split" }, h("div", { class: "diff-gap-half" }, buttons, text()), h("div", { class: "diff-gap-half" }, h("span", { class: "diff-gap-buttons" }), text()))
    : h("div", { class: "diff-gap" }, buttons, text());
  return { el, buttons };
}

// diffGapButton shows more of the lines a gap of the file at path leaves out: those above the change below it, those
// below the change above it, or all of them.
export const diffGapButton = (shows, words, path, press) => h("button", { class: "diff-gap-button", type: "button", title: words, "aria-label": words + " in " + path, onclick: press },
  icon({ above: "chevron-up", below: "chevron-down", all: "unfold-vertical" }[shows]));

// diffThreads are the threads at the top of a file, on lines its change no longer shows. diffThread is a Diff thread, the
// box of the thread whose ID is id, over error, why something done to it failed; diffDraft is the row under a line that
// holds what a reviewer writes there (threadForm, threadDraft); and threadDrafts holds the replies drafted to a thread.
export const diffThreads = () => h("div", { class: "diff-threads" });
export const diffThread = (id, thread, error) => h("div", { class: "diff-thread", "data-thread": id }, h("div", { class: "diff-thread-box" }, thread), error);
export const diffDraft = (box) => h("div", { class: "diff-thread" }, box);
export const threadDrafts = () => h("div", { class: "diff-thread-drafts" });

// threadForm is a Diff thread that a reviewer writes: its text's field, after face, their avatar, over its buttons, which
// submit sends.
export const threadForm = (face, field, buttons, submit) => h("form", { class: "diff-thread-box diff-thread-writing", onsubmit: submit }, h("div", { class: "diff-thread-field" }, face, field),
  h("div", { class: "diff-thread-actions" }, buttons));

// threadDraft is a Diff thread that waits for its writer's review: face is their avatar, and where says what it is on.
export const threadDraft = (face, where, text, buttons) => h("div", { class: "diff-thread-box diff-thread-draft" }, h("div", { class: "diff-thread-draft-message" }, face, h("div", { class: "diff-thread-draft-words" },
  h("div", { class: "diff-thread-draft-who" }, h("strong", {}, "Draft"), h("span", {}, where)), h("p", { class: "diff-thread-draft-text" }, text))), h("div", { class: "diff-thread-actions" }, buttons));

// spanClass is the class of a run of text in a log's line, by its style (lib/ansi.js): its tone and how it's emphasised,
// or none for plain text.
export function spanClass(style = {}) {
  const classes = [];
  if (style.tone === "muted" || (style.dim && !style.tone)) classes.push("log-muted");
  else if (style.tone) classes.push("tone-" + style.tone);
  if (style.bold) classes.push("log-bold");
  if (style.italic) classes.push("log-italic");
  if (style.underline) classes.push("log-underline");
  return classes.join(" ");
}

// logCard is a Log card: the log of one thing that ran, such as a step, under a header that stays in view while the log
// scrolls: name, what it is called, words on how it went, and tools, what finds, labels or opens its lines (logFind).
export const logCard = (name, words, tools, body) => h("section", { class: "log-card" }, h("header", { class: "log-card-header" },
  h("h2", { class: "log-card-name" }, name), h("span", { class: "log-card-words" }, words), h("div", { class: "log-card-tools" }, tools)), body);

// logFind is what finds words in a Log card's log: a Search field (searchField), whose words search takes, after count, an
// element that says how many lines hold them, and arrows, which go from one to the next.
export const logFind = (count, arrows, search, attrs) => h("div", { class: "log-find" }, h("span", { class: "log-find-count", role: "status" }, count), arrows, searchField("Find in the log", search, { class: "log-find-field", ...attrs }));

// logBlock is a log's block, of its lines, or of logNote, which says why it has none. logLine is a Log line: label is how long
// after its step started it came, whose exact time exactly says, or its number; runs are its text (logText).
export const logBlock = (...lines) => h("div", { class: "log" }, lines);
export const logLine = (label, runs, exactly) => h("div", { class: "log-line" }, h("span", { class: "log-label", title: exactly }, String(label)), logText(runs));
export const logNote = (words) => h("p", { class: "log-note" }, words);

// relabelLine gives a Log line another label, and findLine shows it as one that holds what its reader looks for, the one
// they are at when isCurrent, or, when it isn't found, as any other.
export const relabelLine = (line, label) => { line.firstChild.textContent = String(label); };
export function findLine(line, isFound, isCurrent = false) {
  line.classList.toggle("log-line-found", isFound);
  if (isCurrent) line.setAttribute("aria-current", "true"); else line.removeAttribute("aria-current");
}

// logFold is a Log fold, the row in place of the lines that a log leaves out: words say how many, and press shows them.
export const logFold = (words, press) => h("button", { class: "log-fold", type: "button", onclick: press }, icon("chevron-right"), words);

// logText is the text of a line of a log or of a terminal, as runs of it, each { text, style }.
export const logText = (runs) => h("span", { class: "log-text" }, runs.map(({ text, style }) => {
  const className = spanClass(style);
  return className ? h("span", { class: className }, text) : text;
}));

// terminal is the list of what an agent did in its task, and each function after it a Terminal step. at says when the
// step came, { words, exactly }, and inner whether a subagent took it. layoutClass is the class that a page sets the list's
// layout by.
export const terminal = (layoutClass) => h("ol", { class: "terminal" + (layoutClass ? " " + layoutClass : "") });
const terminalItem = (kind, at, content) => h("li", { class: "terminal-step terminal-" + kind + (at.inner ? " terminal-inner" : "") }, content);
const terminalRow = (at, ...parts) => h("div", { class: "terminal-row" }, terminalTime(at), parts);
const terminalTime = (at) => h("span", { class: "terminal-time", title: at?.exactly }, at?.words);
const terminalStep = (kind, at, ...parts) => terminalItem(kind, at, terminalRow(at, parts));
// terminalIcon is a step's icon in its tone: a neutral one takes no tone, and is as quiet as the step's time.
const terminalIcon = (glyph, tone, label) => h("span", { class: tone === "neutral" ? "terminal-icon" : "terminal-icon tone-" + tone }, icon(glyph, label));

// terminalCommand is a command, with a cursor while it is running; its caller appends what it printed, a terminalLine
// each. A line holds a logText, a terminalNote, or terminalMore's button, which shows more of what the step leaves out.
export const terminalCommand = (at, command, running) => terminalStep("command", at, h("span", { class: "terminal-prompt" }, h("span", { class: "terminal-sign" }, "$ "), command,
  running ? h("span", { class: "terminal-cursor", role: "img", "aria-label": "Running" }) : null));
export const terminalLine = (content) => terminalRow(null, content);
export const terminalMore = (words, press) => h("button", { class: "terminal-more", type: "button", onclick: press }, words);
export const terminalNote = (words, failed) => h("span", { class: failed ? "terminal-note terminal-note-failed" : "terminal-note" }, words);

// terminalThought is what the agent thought. It answers the step, and show(text, after), which shows text with after it
// what terminalMore or terminalNote says of the rest.
export function terminalThought(at) {
  const thoughts = h("div", { class: "terminal-thoughts" });
  return { el: terminalStep("thought", at, terminalIcon("brain", "ai", "Thought"), thoughts),
    show: (text, after) => thoughts.replaceChildren(...[h("div", { class: "terminal-thoughts-text" }, text), after].filter(Boolean)) };
}

// terminalSubagent names the subagent whose steps follow.
export const terminalSubagent = (at, name) => terminalStep("subagent", at, terminalIcon("bot", "ai"), h("span", { class: "terminal-subagent-name" }, name, h("span", {}, "subagent")));

// terminalSaid is what someone said, in a box with its time: said is its text and elements, after an icon, { glyph, tone,
// label }. With who, { name, note }, the box starts with who said it, for anyone but the task's agent.
export const terminalSaid = (at, { glyph, tone, label }, who, ...said) => terminalItem("said", at, h("div", { class: "terminal-box" }, terminalRow(at, terminalIcon(glyph, tone, label),
  h("div", { class: "terminal-said-text" }, who ? h("div", { class: "terminal-said-who" }, h("strong", {}, who.name), who.note) : null, said))));

// terminalCall is a call of another tool than the shell, in a box with its time: the tool's icon, glyph, and its name, what
// it asked in one line, and how it went. With answer, { content, note, open, toggle }, the box opens to content, each part
// a terminalAnswer, a terminalChange or a terminalWords, with note after it, and tells toggle whether it is open.
export function terminalCall(at, { glyph, name, asked, went, failed }, answer) {
  const line = [terminalTime(at), terminalIcon(glyph, "neutral"), h("span", { class: "terminal-call-name" }, name), h("span", { class: "terminal-call-asked" }, asked),
    h("span", { class: failed ? "terminal-call-went terminal-call-failed" : "terminal-call-went" }, went)];
  if (!answer) return terminalItem("call", at, h("div", { class: "terminal-box" }, h("div", { class: "terminal-row terminal-call-line" }, line)));
  return terminalItem("call", at, h("details", { class: "terminal-box", open: answer.open || null, ontoggle: (e) => answer.toggle(e.currentTarget.open) },
    h("summary", { class: "terminal-row terminal-call-line" }, line, icon("chevron-right")), h("div", { class: "terminal-came" }, answer.content, answer.note ? terminalNote(answer.note) : null)));
}

// terminalAnswer is a text that a call asked or answered, as it was written. terminalWords is one that a person reads, such
// as an agent's notes, a line of it each. terminalChange is what a call changes in a file: its lines, each { kind, text },
// kind one of context, added, removed and place, which says where the lines after it are.
export const terminalAnswer = (text) => h("pre", { class: "terminal-answer" }, text);
export const terminalWords = (lines) => h("div", { class: "terminal-answer terminal-words" }, lines.map((line) => h("p", {}, line)));
export function terminalChange(lines) {
  const runs = [];
  for (const { kind, text } of lines) {
    const line = (signs[kind] ? signs[kind] + " " : "") + text, last = runs.at(-1);
    if (last?.kind === kind) last.lines.push(line); else runs.push({ kind, lines: [line] });
  }
  return h("div", { class: "terminal-answer terminal-change" }, runs.map(({ kind, lines }) => h("div", { class: "terminal-change-" + kind }, lines.join("\n"))));
}

// deedsOf is a list of the latest things an agent did, each a Deed (deed), in words where the terminal has them as they were.
export const deedsOf = (rows) => h("ol", { class: "deeds" }, rows);
// deed is a Deed: its icon, its verb and what the agent did it to, code or words, and how it went, in the danger's ink where it
// failed. It is filled while running. With more, { content, open, toggle }, it opens to content, and tells toggle whether it is.
export function deed({ glyph, verb, what, isCode = false, went, failed = false, running = false, ...attrs }, more) {
  const line = [h("span", { class: "deed-face-ai" }, icon(glyph)), h("span", { class: "deed-words", title: what || null }, h("strong", {}, verb), what ? [" ", h(isCode ? "code" : "span", {}, what)] : null),
    went ? h("span", { class: "deed-went" + (failed ? " deed-went-failed" : "") }, went) : null];
  const row = { class: running ? "deed-running" : null };
  if (!more) return h("li", row, h("div", { class: "deed-line", ...attrs }, line));
  return h("li", row, h("details", { open: more.open || null, ontoggle: (e) => more.toggle(e.currentTarget.open) }, h("summary", { class: "deed-line", ...attrs }, line, icon("chevron-right")), h("div", { class: "deed-more" }, more.content)));
}
