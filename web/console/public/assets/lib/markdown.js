import { citationLinksIn } from "./branchlinks.js";
import { drawDiagrams, drawingWidth, markShrunkDiagrams, shrunkDiagram } from "./diagrams.js";
import { showDialog } from "./dialog.js";
import { decoded, idPrefix, selectTab } from "./mdx.js";
import { arrival, goesBack, placeIn, settle } from "./place.js";
import { mentionsIn } from "./principal.js";
import { go } from "./router.js";
import { reveal, scrollTop } from "./scroll.js";
import { base, isConsolePage } from "./state.js";
import { onThemeChange } from "./theme.js";
import { diagram, diagramDialog, documentFrame, documentTables, drawInTheme, heightOnPaper, markWideTables } from "./ui/document.js";

// frames are the rendered documents' frames on the page, each with what sizes it to its content, which draw again in the
// theme's colours when it changes, their diagrams too. A frame joins them when it loads, which it does each time it
// enters the page, and each load drops the frames that have left it, a message's or a page's that was replaced, so their
// documents aren't kept.
const frames = new Map();
onThemeChange(() => frames.forEach((fit, frame) => {
  if (frame.isConnected && frame.contentDocument && frame.contentDocument.getElementById("tokens")) {
    drawInTheme(frame);
    drawDiagrams(frame, fit);
  } else if (!frame.isConnected) frames.delete(frame);
}));

// On paper a document wraps anew and gets taller, and a browser prints no more of a frame than the height it had before the
// page is laid out for the sheet. So each frame first gets the height it has on a narrow sheet, A5 between its margins, and
// its own once the page is laid out, and again after the print.
const printedFrames = () => [...frames.keys()].filter((frame) => frame.isConnected && frame.contentDocument);
const fitFrames = () => printedFrames().forEach((frame) => frames.get(frame)());
window.addEventListener("beforeprint", () => printedFrames().forEach((frame) => { frame.style.height = heightOnPaper(frame, 480) + "px"; }));
window.addEventListener("afterprint", fitFrames);
matchMedia("print").addEventListener("change", fitFrames);

// renderedFrame shows a document's HTML, which the API rendered and sanitized, in a frame that runs nothing
// (lib/ui/document.js documentFrame, which options are for). The Console sizes the frame to its content, draws its mermaid
// blocks as their diagrams (lib/diagrams.js), switches its tabs (lib/mdx.js selectTab) and follows its links: its own pages
// within the Console, anchors by scrolling to them, anything else in a new tab. Its mentions draw as the page draws a
// person or an agent, with their cards (lib/principal.js). A frame that has a height as it loads, that of the one it takes
// the place of (lib/keepstate.js), gets no shorter until its document is drawn whole. drawn, when given, draws more in it
// once it loads.
export function renderedFrame(html, { drawn = null, ...options } = {}) {
  const frame = documentFrame(html, options);
  let width = 0, loaded = false, leastHeight = 0;
  const fit = () => {
    const doc = frame.contentDocument;
    if (!loaded || !doc || !doc.body) return;
    markWideTables(doc);
    frame.style.height = Math.max(leastHeight, Math.ceil(doc.documentElement.getBoundingClientRect().height)) + "px";
  };
  frame.addEventListener("load", () => {
    const doc = frame.contentDocument;
    if (!doc) return;
    frames.forEach((_, other) => { if (!other.isConnected) frames.delete(other); });
    frames.set(frame, fit);
    documentTables(doc);
    if (html.includes('class="mention"')) mentionsIn(frame);
    if (drawn) drawn(frame);
    loaded = true;
    leastHeight = parseFloat(frame.style.height) || 0;
    fit();
    doc.querySelectorAll("img").forEach((img) => img.addEventListener("load", fit));
    // A details element that opens or closes changes the document's height; its toggle doesn't bubble.
    doc.addEventListener("toggle", fit, true);
    doc.addEventListener("click", (e) => (selectTab(e) ? fit() : enlarge(e) ? undefined : follow(e, frame)));
    doc.addEventListener("keydown", (e) => (selectTab(e) ? fit() : enlarge(e) ? undefined : handEscape(e, frame)));
    const drawnWhole = Promise.all([doc.fonts.ready.then(fit), drawDiagrams(frame, fit)]).finally(() => { leastHeight = 0; fit(); });
    if (location.hash) openAtAnchor(frame, drawnWhole);
  });
  new ResizeObserver(([entry]) => {
    if (entry.contentRect.width !== width) { width = entry.contentRect.width; fit(); markShrunkDiagrams(frame); }
  }).observe(frame);
  return frame;
}

// writtenFrame is renderedFrame for a text people and agents write in Cobranch, a branch's description or an issue's: its
// links that cite a branch by its number or an issue by its key show its status (lib/branchlinks.js).
export const writtenFrame = (html, options = {}) => renderedFrame(html, { ...options, drawn: citationLinksIn });

// enlarge opens the shrunk diagram a click or a key press in a rendered document asks for at full size, and says
// whether it did: over the page, in a frame of its own that runs nothing, as its document's does, which leaves the page's
// frames with its panel. The focus then goes back to the diagram, as a browser gives it back only within one document.
function enlarge(e) {
  const figure = shrunkDiagram(e);
  if (!figure) return false;
  e.preventDefault();
  const svg = figure.querySelector("svg");
  const full = renderedFrame(diagram(svg.cloneNode(true)).outerHTML, { title: "Diagram at full size" });
  showDialog(diagramDialog(full, Math.ceil(drawingWidth(svg.getAttribute("viewBox"))), () => { frames.delete(full); figure.focus({ preventScroll: true }); }));
  return true;
}

// handEscape hands an Escape pressed in frame's document on to the page, which hears no key of a frame.
function handEscape(e, frame) {
  if (e.key === "Escape") frame.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", repeat: e.repeat, bubbles: true, cancelable: true }));
}

// follow follows a click on a link in a rendered document's frame: the Console's own pages within the Console, at their
// whole address, whose anchor their frame scrolls to once it loads; an anchor of the document by scrolling to it;
// any other web or mail address in a new tab, and nothing else, whatever the document holds.
export function follow(e, frame) {
  const a = e.target.closest ? e.target.closest("a[href]") : null;
  if (!a) return;
  e.preventDefault();
  const href = a.getAttribute("href");
  if (href.startsWith("#")) {
    const target = anchorTarget(frame, href.slice(1));
    if (target) reveal(target, "start", "smooth");
    return;
  }
  const url = new URL(href, location.href);
  if (!/^(https?|mailto):$/.test(url.protocol)) return;
  if (isConsolePage(url) && !e.metaKey && !e.ctrlKey) return go(url.pathname.slice(base.length - 1) + url.search + url.hash);
  open(url.href, "_blank", "noopener");
}

// anchoredArrival is the arrival (lib/place.js) whose page last showed a document with the anchor its address names.
let anchoredArrival = null;

// openAtAnchor opens the page of a rendered document's frame at the anchor the address names, if the document has it
// and no part of the page goes by that name (lib/place.js):
// once for each arrival, so a document that loads later, as one drawn again does, leaves the page where it is read. A page
// opens at its top, or goes back to where it was left, so one that its reader scrolled down as the document loads is
// being read already, and stays. Typefaces and diagrams
// can move the anchor until the document is drawn whole, when drawnWhole resolves. The page goes to it again then,
// unless its reader has scrolled, which moves the page, or the frame in the window when a part around it scrolls.
function openAtAnchor(frame, drawnWhole) {
  const page = frame.closest("main"), target = anchorTarget(frame, location.hash.slice(1));
  if (!page || !target || anchoredArrival === arrival || placeIn(page)) return;
  anchoredArrival = arrival;
  if (scrollTop() > 0 && !goesBack()) return;
  settle();
  reveal(target, "start");
  const { top } = frame.getBoundingClientRect(), pageTop = scrollTop();
  drawnWhole.then(() => { if (frame.getBoundingClientRect().top === top && scrollTop() === pageTop) reveal(target, "start"); });
}

// anchorTarget is the element of a rendered document's frame that the anchor names, by its id or by that id without
// idPrefix, as documents and people write it; null when it has none.
function anchorTarget(frame, anchor) {
  const id = decoded(anchor), doc = frame.contentDocument;
  return doc && (doc.getElementById(id) || doc.getElementById(idPrefix + id));
}
