// Written documents, as the section Code of Figma's Components page draws them (ui/document.css): the frame that holds
// one, what a wide table scrolls in, and its diagrams. lib/markdown.js sizes a frame, follows its links and draws its
// diagrams; nothing here does more than its markup.

import { h } from "../dom.js";
import { fullSizeDialog } from "./overlay.js";

// A document draws with the rules that name a class of its own, and with those of the Console's components that one may
// hold, where the component's class starts the selector or one of the selectors it lists, in :is() too: a mention, a link
// to a branch or an issue with its status, and those that stand in for Starlight's (frames/starlight.js).
const ownClasses = /\.((document|diagram)(-[a-z-]+)?|md-[a-z]+)(?![\w-])/;
const componentClasses = /^\.(mention(-agent)?|principal(-name)?|avatar(-[a-z0-9]+)*|icon(-spin)?|branch-link|status-icon(-[a-z0-9]+)*|pill(-[a-z]+)?|notice(-[a-z]+)?|card(-[a-z]+)?|steps|facets?)(?![\w-])/;

// listed are the selectors that selectorText lists: those between its commas, and those of the :is() or :where() that one
// starts with.
function listed(selectorText) {
  const selectors = [];
  let depth = 0, start = 0;
  for (let i = 0; i <= selectorText.length; i++) {
    const c = selectorText[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === undefined || (c === "," && depth === 0)) { selectors.push(selectorText.slice(start, i).trim()); start = i + 1; }
  }
  return selectors.flatMap((selector) => {
    const inner = /^:(?:is|where)\(/.exec(selector);
    if (!inner) return [selector];
    let end = inner[0].length;
    for (let open = 1; open > 0 && end < selector.length; end++) open += selector[end] === "(" ? 1 : selector[end] === ")" ? -1 : 0;
    return listed(selector.slice(inner[0].length, end - 1));
  });
}

// isDocumentRule says whether a document draws with rule: one that names such a class, the turn of an In progress icon,
// or a media query for paper or for what the reader prefers, less motion or colours of their own, whose rules are all a document's.
const isDocumentRule = (rule) => rule.selectorText ? ownClasses.test(rule.selectorText) || listed(rule.selectorText).some((selector) => componentClasses.test(selector))
  : rule.name === "icon-spin" || /prefers-|forced-colors|print/.test(rule.media?.mediaText ?? "") && [...rule.cssRules].every(isDocumentRule);

// documentRules are the rules of the page's own stylesheets that every document draws with, read once, so that it looks
// as the page around it does.
let rules = null;
const documentRules = () => rules ??= rulesIn(document).filter(isDocumentRule).map((rule) => rule.cssText).join("");

// rulesIn are the rules at the top of doc's stylesheets.
const rulesIn = (doc) => [...doc.styleSheets].flatMap((sheet) => { try { return [...sheet.cssRules]; } catch { return []; } }); // another origin's sheet keeps its rules

// fonts is the Console's typefaces' stylesheet, which a frame loads from where the Console's modules come from.
const fonts = new URL("../../fonts.css", import.meta.url);

// drawnTheme is the theme the Console draws, light or dark: the person's choice, which data-theme on its <html> holds,
// or the system's while they follow it.
function drawnTheme() {
  const theme = document.documentElement.dataset.theme;
  if (theme === "light" || theme === "dark") return theme;
  return getComputedStyle(document.documentElement).colorScheme === "dark" ? "dark" : "light";
}

// tokens are the tokens names of a document, as the page has them now, and its colour scheme. One the page has no value
// for, such as --tone-fg, which only a tone sets, is left out: an empty value would keep its var() from falling back.
function tokens(names) {
  const style = getComputedStyle(document.documentElement);
  const values = names.map((name) => [name, style.getPropertyValue(name)]).filter(([, value]) => value);
  return ":root{" + values.map(([name, value]) => name + ":" + value).join(";") + ";color-scheme:" + style.colorScheme + "}";
}

// tokenNames holds the tokens that each frame's document draws with.
const tokenNames = new WeakMap();

// documentFrame is a Document: html, which the API rendered and sanitized, in a frame that runs nothing and loads only
// images and the Console's typefaces: sandboxed without scripts and under its own Content Security Policy, as a second
// guard behind the sanitizer. style is a stylesheet of the document's own, which wins over the tags' look but over no
// component's. onCanvas says that the frame stands on the page's canvas, where a document's code is on the surface, and
// compact that it stands among a panel's words, as large as they are. With
// change, the html holds a change's marks, all of them or, with side, those of the document before it ("old") or after it
// ("new"). Its <html> says the theme in data-theme, as the docs site's always does, so that a
// document's own rules for a theme apply in its frame too.
export function documentFrame(html, { style = "", onCanvas = false, compact = false, change = false, side = "", title = documentTitles[side] } = {}) {
  const css = documentRules() + style, names = [...new Set((css + html).match(/--[a-z0-9-]+/g))];
  const policy = "default-src 'none'; img-src * data:; style-src 'unsafe-inline' " + fonts.origin + "; font-src " + fonts.origin;
  const classes = ["document", onCanvas ? "document-on-canvas" : "", compact ? "document-compact" : "", change ? "document-change" : "", side ? "document-" + side : ""].filter(Boolean).join(" ");
  const frame = h("iframe", { class: change ? "document-frame document-frame-change" : "document-frame", sandbox: "allow-same-origin", title,
    srcdoc: '<!doctype html><html data-theme="' + drawnTheme() + '">' +
      '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + policy + '">' +
      '<link rel="stylesheet" href="' + fonts.href + '"><style id="tokens">' + tokens(names) + "</style><style>" + css + `</style><body class="${classes}">` + html });
  tokenNames.set(frame, names);
  return frame;
}

// documentTitles name the frame of a document, and of a changed one before the change and after it.
export const documentTitles = { "": "Rendered document", old: "Rendered document, before", new: "Rendered document, after" };

// drawInTheme draws a loaded frame's document in the theme the page has now, but for its diagrams.
export function drawInTheme(frame) {
  frame.contentDocument.getElementById("tokens").textContent = tokens(tokenNames.get(frame));
  frame.contentDocument.documentElement.dataset.theme = drawnTheme();
}

// documentTables puts each table of doc, a frame's document, in a box of its own, where it scrolls when it is wider than
// the document. The box takes the marks of a change that added or removed the whole table.
export function documentTables(doc) {
  for (const table of doc.querySelectorAll("table")) {
    const marks = marksOf(table), box = h("div", { class: ["document-table", ...marks].join(" ") });
    table.classList.remove(...marks);
    table.before(box);
    box.append(table);
  }
}

// markWideTables marks the tables of doc, a frame's document, that are wider than their box as it is now: on paper, where
// no box scrolls, their words break anywhere, while a table that fits keeps its own whole.
export function markWideTables(doc) {
  for (const box of doc.querySelectorAll(".document-table")) {
    box.classList.remove("document-table-wide");
    box.classList.toggle("document-table-wide", box.scrollWidth > box.clientWidth + 1);
  }
}

// heightOnPaper is how tall frame's loaded document is on a sheet with room for width pixels, by its rules for paper.
export function heightOnPaper(frame, width) {
  const doc = frame.contentDocument, printed = rulesIn(doc).filter((rule) => rule.media?.mediaText === "print");
  const drawFor = (media, frameWidth) => {
    for (const rule of printed) rule.media.mediaText = media;
    frame.style.width = frameWidth;
    markWideTables(doc);
  };
  drawFor("all", width + "px");
  const { height } = doc.documentElement.getBoundingClientRect();
  drawFor("print", "");
  return Math.ceil(height);
}

// marksOf are the classes that the marks of a change gave an element (internal/adapters/markdown/diff.go).
export const marksOf = (el) => [...el.classList].filter((name) => name.startsWith("md-"));

// diagram is a Diagram: svg, a drawing, with the marks that a change gave the block it was drawn from.
export const diagram = (svg, marks = []) => h("figure", { class: ["diagram", ...marks].join(" ") }, svg);

// markShrunk marks a diagram as shrunk while its document shows the drawing, width pixels wide at full size, narrower
// than that, and then lets a click or Enter open it at full size: it is a button to assistive technology and takes the
// keyboard's focus. A drawing that fits is only a drawing.
export function markShrunk(figure, width) {
  const shrunk = width > figure.clientWidth + 1;
  figure.classList.toggle("diagram-shrunk", shrunk);
  if (shrunk) {
    figure.tabIndex = 0;
    figure.setAttribute("role", "button");
    figure.setAttribute("aria-label", "Diagram. Open it at full size");
  } else {
    for (const name of ["tabindex", "role", "aria-label"]) figure.removeAttribute(name);
  }
}

// diagramError is the line over the source of a diagram that can't be drawn, which says why.
export const diagramError = (reason) => h("p", { class: "diagram-error" }, "This diagram can't be drawn: " + reason + ".");

// diagramRenderer is the frame of html that Mermaid draws diagrams in: it may run script, and has no origin. No one sees
// or reaches it.
export const diagramRenderer = (html) => h("iframe", { class: "diagram-renderer", sandbox: "allow-scripts", "aria-hidden": "true", tabindex: "-1", srcdoc: html });

// diagramDialog is a diagram at full size, width pixels, over the page: frame, which holds the drawing, in a panel that
// scrolls when it is larger than the window. Escape or a click outside the panel closes it. The panel takes the focus as
// it opens, since the page hears no key that is pressed in a frame, and the frame hands on Escape once a click moved the
// focus there.
export function diagramDialog(frame, width, onclose) {
  const el = fullSizeDialog(frame.getAttribute("title"), frame, { onclose });
  frame.style.setProperty("--document-width", width + "px");
  frame.addEventListener("load", () => frame.contentDocument.addEventListener("keydown", (e) => { if (e.key === "Escape") el.close(); }));
  return el;
}
