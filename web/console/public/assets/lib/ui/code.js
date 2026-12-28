// Where files, changes, logs and terminals show, as the section Code of Figma's Components page draws them (ui/code.css):
// a function for each component, which every page calls in place of writing its markup. They answer elements and know
// nothing of the API: what a link opens, what a press does and what a time says is their caller's.

import { h } from "../dom.js";
import { icon } from "../icons.js";

// link is a link within the Console to href, or without one the same words alone.
const link = (className, href, words, title) => h(href ? "a" : "span", { class: className, href, "data-nav": href ? "" : null, title }, words);

// fileCard is a File card: the icon glyph names and a file's name, which may be a link, over body. facts says what the
// file is, "128 lines · Go", and actions are the header's buttons.
export const fileCard = (glyph, name, facts, actions, ...body) => h("section", { class: "file-card" },
  h("div", { class: "file-card-header" }, icon(glyph), h("h2", { class: "file-card-name" }, name), h("span", { class: "file-card-facts" }, facts),
    actions ? h("div", { class: "file-card-actions" }, actions) : null), body);

// fileDocument, fileText, filePicture and fileLink are what a File card holds in place of lines: a rendered document, a
// text whose lines nobody counts, a picture, and the file at href that a link's target names, with note after it.
export const fileDocument = (content) => h("div", { class: "file-card-document" }, content);
export const fileText = (text) => h("pre", { class: "file-card-text" }, text);
export const filePicture = (img) => h("div", { class: "file-card-picture" }, img);
export const fileLink = (href, target, note) => h("div", { class: "file-card-link" }, icon("arrow-right"), link(null, href, target), note);

// codeLines are the Code lines of texts, numbered from 1. With picking, { pick, copy }, each number is a button: a press
// calls pick(number, extend), extend with Shift held, and the numbers are one stop of the Tab key, between which the
// arrows, Home and End move. It answers the element, its rows, and mark(range), which shows the lines from range[0] to
// range[1] as picked, the first with a button that calls copy, or none of them without a range.
export function codeLines(texts, picking = null) {
  const numbers = texts.map((_, i) => picking
    ? h("button", { class: "code-line-number", type: "button", tabindex: i ? "-1" : "0", "aria-label": "Line " + (i + 1), "aria-pressed": "false" }, String(i + 1))
    : h("span", { class: "code-line-number" }, String(i + 1)));
  const rows = texts.map((text, i) => h("div", { class: "code-line" }, numbers[i], h("span", { class: "code-line-text" }, text)));
  const list = h("div", { class: "code-lines-rows" }, rows);
  const el = h("div", { class: "code-lines" }, list);
  if (!picking) return { el, rows };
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
      rows[i].className = on ? "code-line code-line-picked" : "code-line";
      numbers[i].setAttribute("aria-pressed", String(on));
    }
  };
  return { el, rows, mark(range) {
    if (marked) show(marked, false);
    copyLink.remove();
    marked = range;
    if (!range || !rows[range[0] - 1]) return;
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
  return h("span", { class: "blame blame-first" }, age, face, link(face ? "blame-title" : "blame-title blame-title-sha", title.href, title.words, title.words), branch,
    when ? h("span", { class: "blame-when", title: when.exactly }, when.words) : null);
}

// tree is the list that holds a directory's rows.
export const tree = (rows) => h("ul", { class: "tree" }, rows);

// treeRow is a Tree row, by its kind: up, folder, file or submodule. message, { href, words }, is the title of the commit
// that last changed it, and when, { words, exactly }, says how long ago; title is what name leaves out.
export function treeRow(kind, { href, name, title, message, when }) {
  const named = link("tree-row-name", href, name, title);
  if (kind === "up") named.setAttribute("aria-label", "Up a directory");
  return h("li", { class: kind === "folder" ? "tree-row tree-row-folder" : "tree-row" },
    icon({ up: "arrow-left", folder: "folder", file: "file", submodule: "folder-git-2" }[kind]), named,
    link("tree-row-message", message?.href, message?.words, message?.words), h("span", { class: "tree-row-when", title: when?.exactly }, when?.words));
}
