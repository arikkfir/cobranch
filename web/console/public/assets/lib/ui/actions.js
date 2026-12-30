// What a person presses, as Figma's Components page draws it (ui/actions.css): a Button of each type, an Icon button, a
// Title menu, a Setting button, a Link, a Segmented control, a Facet, Facets, a Tile, Tiles, Settings tiles, a Filter chip
// and a Change note. Every page draws them here, so a change to their markup is one change. The attributes a builder takes
// are its element's own, such as onclick, title or disabled, and class for what its page's layout says of it.

import { h } from "../dom.js";
import { icon } from "../icons.js";

// pressable is an element of classes that is pressed: a link where its attributes hold an href, and otherwise a button,
// which submits no form unless its type says so.
const pressable = (classes, { class: layoutClass, ...attrs }, ...children) => h(attrs.href ? "a" : "button",
  { class: layoutClass ? classes + " " + layoutClass : classes, ...(attrs.href ? {} : { type: "button" }), ...attrs }, ...children);

// button builds a Button of one type: its content, words or elements, after the icon glyph names, if any. size is l,
// m, s or xs. With menu it opens one: it shows a chevron, and says so to assistive technology.
const button = (type) => (content, { size = "s", glyph, menu = false, ...attrs } = {}) => pressable(`button button-${type} button-${size}`,
  { ...(menu ? { "aria-haspopup": "menu" } : {}), ...attrs }, glyph ? icon(glyph) : null, content, menu ? icon("chevron-down") : null);

// The Buttons, by type: primary is the one blue action of a view, ai asks an agent for work, value is a value that opens
// what changes it, danger ends what runs, such as a task, and destructive takes away what can't be had back.
export const primaryButton = button("primary");
export const aiButton = button("ai");
export const inverseButton = button("inverse");
export const secondaryButton = button("secondary");
export const softButton = button("soft");
export const ghostButton = button("ghost");
export const valueButton = button("value");
export const dangerButton = button("danger");
export const destructiveButton = button("destructive");

// iconButton is an Icon button: the icon glyph names alone, so name is both its tooltip and its accessible name. type is
// ghost, soft, outlined, inverse or primary, and size its height, 40, 36, 32, 28 or 24.
export const iconButton = (glyph, name, { type = "ghost", size = 28, ...attrs } = {}) =>
  pressable(`icon-button icon-button-${type} icon-button-${size}`, { "aria-label": name, title: name, ...attrs }, icon(glyph));

// setIcon gives an Icon button another icon and name, such as Collapse's once it collapsed; tooltip is its title where
// that says less than its name.
export function setIcon(el, glyph, name, tooltip = name) {
  el.setAttribute("aria-label", name);
  el.setAttribute("title", tooltip);
  el.replaceChildren(icon(glyph));
}

// titleMenu is a Title menu, the button in the heading of a page, or of a part of one, that shows one of several views: the
// view's name, words, which opens a menu of them. size is l for a page's title, and m for a part's.
export const titleMenu = (words, { size = "l", ...attrs } = {}) => pressable("title-menu title-menu-" + size, { "aria-haspopup": "menu", ...attrs }, h("span", { class: "title-menu-words" }, words), icon("chevron-down"));

// settingButton is a Setting button, a Ghost button that says what name is set to, such as Sort Newest first, and opens
// what changes it. showSetting has el, one of them, say another name and value.
export const settingButton = (name, value, attrs) => ghostButton(h("span", { class: "setting-name" }, settingWords(name, value)), attrs);
export const showSetting = (el, name, value) => el.querySelector(".setting-name").replaceChildren(...settingWords(name, value));
const settingWords = (name, value) => [name + " ", h("span", { class: "setting-value" }, value)];

// copyingButton is a Ghost button, or the one that buttonOf builds, that copies what words say: a press calls copy, which
// answers a promise, and once it has copied, the button's icon is a check for two seconds.
export function copyingButton(words, copy, { glyph = "copy", buttonOf = ghostButton, ...options } = {}) {
  const button = buttonOf(h("span", {}, words), { glyph, ...options, onclick: () => copy().then(() => {
    button.firstChild.replaceWith(icon("check"));
    setTimeout(() => button.firstChild.replaceWith(icon(glyph)), 2000);
  }, () => {}) }); // a browser that refuses the clipboard leaves the button as it is
  return button;
}

// loaders are, for each busy button, the loader it shows and the icon that the loader stands in for, if any.
const loaders = new WeakMap();

// showBusy shows el, a Button or an Icon button, busy with what its press began, until showReady: it takes no press,
// and a loader stands in for its icon, or over its words, whose place they go on holding.
export function showBusy(el) {
  if (loaders.has(el)) return;
  const glyph = [...el.children].find((child) => child.className === "icon");
  const loader = icon("loader-circle");
  if (glyph) glyph.replaceWith(loader);
  else {
    loader.className += " button-loader";
    el.prepend(loader);
  }
  loaders.set(el, { loader, glyph });
  el.disabled = true;
  el.setAttribute("aria-busy", "true");
}

// showReady shows el, busy until now, ready for a press again. The words it was given meanwhile stay.
export function showReady(el) {
  if (!loaders.has(el)) return;
  const { loader, glyph } = loaders.get(el);
  loaders.delete(el);
  if (glyph) loader.replaceWith(glyph);
  else loader.remove();
  el.disabled = false;
  el.removeAttribute("aria-busy");
}

// link is a Link to href, for one that stands alone, such as a value or an action; with inSentence, for one that its
// sentence's words surround, it is underlined at rest.
export const link = (content, href, { inSentence = false, class: layoutClass, ...attrs } = {}) =>
  h("a", { class: ["link", inSentence ? "link-in-sentence" : "", layoutClass].filter(Boolean).join(" "), href, ...attrs }, content);

// counted is how many a choice holds, after its words; a count that isn't known stays out.
const counted = (className, count) => (count === undefined || count === null ? null : h("span", { class: className }, count.toLocaleString()));

// segmentedControl is a Segmented control that name says the purpose of: a Segment for each of choices, { value, words,
// glyph, count } and its button's own attributes, the one at value chosen. Pressing another chooses it and tells pick
// its value; with repeatable, a press of the chosen one tells it again, for a choice that can fail and be tried again. size is m, or s in a menu, a panel or a card's header.
export function segmentedControl(name, choices, value, pick, { size = "m", repeatable = false, class: layoutClass } = {}) {
  const segment = ({ value: own, words, glyph, count, ...attrs }) => {
    const el = h("button", { class: "segment segment-" + size, type: "button", value: String(own), "aria-pressed": String(own === value), ...attrs, onclick: () => {
      if (!repeatable && el.getAttribute("aria-pressed") === "true") return;
      chooseSegment(control, own);
      pick(own);
    } }, glyph ? icon(glyph) : null, words, counted("segment-count", count));
    return el;
  };
  const control = h("div", { class: "segmented-control" + (layoutClass ? " " + layoutClass : ""), role: "group", "aria-label": name }, choices.map(segment));
  return control;
}

// segmentedLinks is a Segmented control whose Segments are links to pages of one kind, named by what they lead to: for
// each of places its words, then note, what sets it apart, glyph, its href, and whether its page shows.
export const segmentedLinks = (name, places) => h("nav", { class: "segmented-control", "aria-label": name }, places.map(({ words, note, glyph, href, isShown = false }) =>
  h("a", { class: "segment segment-m", href, "data-nav": "", "aria-current": isShown ? "page" : null }, icon(glyph), h("span", {}, words), h("span", { class: "segment-count" }, note))));

// chooseSegment shows the Segment at value chosen in control, a Segmented control, for a choice made elsewhere.
export function chooseSegment(control, value) {
  for (const segment of control.children) segment.setAttribute("aria-pressed", String(segment.getAttribute("value") === String(value)));
}

// chosenIn is how a Facet or a Tile says that it is chosen: a link that its place is shown, a button that it is pressed.
const chosenIn = (attrs, chosen, current) => (attrs.href ? { "aria-current": chosen ? current : null } : { "aria-pressed": String(chosen) });

// facet is a Facet, a filter over a line or a list: its words, then count, how many it keeps, if known.
export const facet = (words, { chosen = false, count, glyph, ...attrs } = {}) => pressable("facet", { ...chosenIn(attrs, chosen, "true"), ...attrs },
  glyph ? icon(glyph) : null, words, counted("facet-count", count));

// chooseFacet shows one of facets, the buttons that filter one list, as the chosen one.
export function chooseFacet(facets, chosen) {
  for (const el of facets) el.setAttribute("aria-pressed", String(el === chosen));
}

// showFacetCount shows count, how many el, a Facet, keeps, in place of the count it showed, or none for one not known.
export function showFacetCount(el, count) {
  el.querySelector(".facet-count")?.remove();
  const shown = counted("facet-count", count);
  if (shown) el.append(shown);
}

// Which way a key moves along a row.
const rowSteps = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity };
// moveAlong moves the focus from the part of a row that has it to the one that a key asks for. With Alt, Control or
// Command the key is the browser's, as Alt and the left arrow go back a page.
export function moveAlong(e) {
  const parts = [...e.currentTarget.children], step = rowSteps[e.key];
  if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  parts[Math.min(parts.length - 1, Math.max(0, parts.indexOf(e.target) + step))].focus();
}

// facets is Facets, a page's sections in a row that name says the purpose of: a Facet for each of sections, { words,
// href, current, count } and its link's own attributes, current the one that shows.
export const facets = (name, sections) => h("nav", { class: "facets", "aria-label": name, onkeydown: moveAlong },
  sections.map(({ words, current, ...attrs }) => facet(words, { "data-nav": "", "aria-current": current ? "page" : null, ...attrs })));

// tile is a Tile, a Facet that opens a part of its page and says how the part stands in note, which count, where it has
// one, stands for on a phone.
export const tile = (words, note, { chosen = false, count, ...attrs } = {}) => pressable("tile", { ...chosenIn(attrs, chosen, "page"), ...attrs },
  h("span", {}, words), tileNote(note), counted("tile-count", count));
const tileNote = (note) => h("span", { class: "tile-note" }, note);

// showTileNote shows note, and count on a phone, on el, a Tile, in place of what it said.
export const showTileNote = (el, note, count) => el.replaceChildren(el.firstChild, ...[tileNote(note), counted("tile-count", count)].filter(Boolean));

// tiles is Tiles, the parts of one thing in a row that name says the purpose of: a Tile for each of parts, { words, note,
// chosen, count } and its element's own attributes. On a phone they are as small as Facets, without their notes. Where
// each is a link, the row is a navigation.
export const tiles = (name, parts) => h(parts.every(({ href }) => href) ? "nav" : "div", { class: "tiles", role: parts.every(({ href }) => href) ? null : "group", "aria-label": name, onkeydown: moveAlong },
  parts.map(({ words, note, ...options }) => tile(words, note, options)));

// chooseTile shows one of tiles that are buttons, el, as the chosen one of its row.
export function chooseTile(el) {
  for (const other of el.parentElement.children) if (other.hasAttribute("aria-pressed")) other.setAttribute("aria-pressed", String(other === el));
}

// settingsTiles are Settings tiles, the parts of some settings, which name says whose they are: a link for each of parts, {
// words, glyph, href, current } and its own attributes, current the one that shows, with note, how the part stands, if known,
// and waits, whether something in it waits for the viewer. On a phone they are the rows of a list.
export const settingsTiles = (name, parts) => h("nav", { class: "settings-tiles", "aria-label": name }, parts.map(({ words, glyph, note, waits = false, current, ...attrs }) =>
  h("a", { class: "settings-tile" + (waits ? " settings-tile-waits" : ""), "data-nav": "", "aria-current": current ? "page" : null, ...attrs }, icon(glyph),
    h("span", { class: "settings-tile-text" }, h("span", { class: "settings-tile-words" }, words, waits ? h("span", { class: "settings-tile-dot", role: "img", "aria-label": "Needs a look" }) : null),
      note ? h("span", { class: "settings-tile-note" }, note) : null), icon("chevron-right"))));

// linkCards are Link cards, what somebody who starts can do first: a link for each of cards, { glyph, title, text, href } and
// its own attributes, text what comes of it. The first is the one that most do.
export const linkCards = (name, cards) => h("nav", { class: "link-cards", "aria-label": name }, cards.map(({ glyph, title, text, ...attrs }, i) =>
  h("a", { class: "link-card" + (i ? "" : " link-card-first"), "data-nav": "", ...attrs }, h("span", { class: "link-card-tile" }, icon(glyph)),
    h("span", { class: "link-card-text" }, h("span", { class: "link-card-title" }, title), h("span", {}, text)), icon("arrow-right"))));

// filterChip is a Filter chip, a condition of a filter: its property, its operator and its value, if it takes one. Its x,
// or Delete, calls remove. Its words, when the condition can change, call open with their button, to open an editor
// under it. tone is neutral, or warning on what waits for a person.
export function filterChip([property, operator, value], { tone = "neutral", open, remove }) {
  const words = [h("span", {}, property), " ", h("span", {}, operator), value ? [" ", h("span", { class: "filter-chip-value" }, value)] : null];
  return h("span", { class: "filter-chip" + (tone === "neutral" ? "" : " filter-chip-" + tone), role: "group", "aria-label": [property, operator, value].filter(Boolean).join(" "),
    onkeydown: (e) => { if (e.key === "Delete" || e.key === "Backspace") remove(); } },
  open ? h("button", { class: "filter-chip-words", type: "button", "aria-haspopup": "dialog", "aria-expanded": "false", onclick: (e) => open(e.currentTarget) }, words) : h("span", { class: "filter-chip-words" }, words),
  iconButton("x", "Remove this filter", { size: 24, onclick: () => remove() }));
}

// changeNote is a Change note: words, which say that someone changed what a page shows and hasn't kept it, and what can be
// done about it, Ghost buttons of size xs.
export const changeNote = (words, ...actions) => h("div", { class: "change-note", role: "group", "aria-label": words }, h("span", { class: "change-note-words" }, words), actions);
