// What opens over a page and goes away again, as Figma's Components page draws it (ui/overlay.css): a Menu with its rows,
// headings, dividers and notes, the Menu button that opens it, a Popover, a Tooltip and a Dialog. Every page draws them
// here, so a change to their markup is one change. What a button opens, where it stands and what the keys do in it is
// lib/menu.js's, which these give it to; lib/dialog.js opens the dialogs and runs what they do, and lib/tooltip.js shows
// the tooltips.

import { h } from "../dom.js";
import { icon } from "../icons.js";
import { closeMenu, opens, toggleOver } from "../menu.js";
import { aiButton, destructiveButton, iconButton, primaryButton, secondaryButton, valueButton } from "./actions.js";
import { cutWords, failure } from "./containers.js";
import { key } from "./status.js";

// classed is a component's class with layoutClass, which a page sets its layout by.
const classed = (component, layoutClass) => component + (layoutClass ? " " + layoutClass : "");

// menuItem is a Menu item, a row of a menu: words, or a Pill in their place, after the icon glyph names or lead, a Status
// icon or an avatar, with tail at its end, a count, a state or a Key. It is a link where its attributes hold an href, and otherwise a button. danger is for what
// can't be undone. With checked, true, false or "mixed", it is a choice, one of several where several may be checked, and
// its mark says so. why locks it: it stays, does nothing, and says why under its words. With keepsOpen its menu stays open
// as it is taken, for one that has its menu drawn again. One whose page shows is aria-current. code is for words that are
// code, such as a file's name.
export function menuItem(words, { glyph, lead = glyph ? icon(glyph) : null, tail, code = false, danger = false, checked, several = false, why, keepsOpen = false, class: layoutClass, ...attrs } = {}) {
  const isChoice = checked !== undefined, line = h("span", { class: "menu-item-words" + (code ? " menu-item-code" : "") }, words);
  const row = h(attrs.href ? "a" : "button", { class: classed("menu-item" + (danger ? " menu-item-danger" : ""), layoutClass), ...(attrs.href ? {} : { type: "button" }),
    role: isChoice ? (several ? "menuitemcheckbox" : "menuitemradio") : "menuitem", "data-keeps-open": keepsOpen ? "" : null, ...(attrs.title ? {} : cutWords(line)), ...attrs },
  lead, h("span", { class: "menu-item-text" }, line), tail ? h("span", { class: "menu-item-tail" }, tail) : null, isChoice ? h("span", { class: "menu-item-mark" }) : null);
  if (isChoice) showChecked(row, checked);
  if (why) lockItem(row, why);
  return row;
}

// showChecked shows row, a choice, as checked or not, or as mixed while it holds for only some of what its menu is about.
export function showChecked(row, checked) {
  row.setAttribute("aria-checked", String(checked));
  row.querySelector(".menu-item-mark").replaceChildren(...(checked ? [icon(checked === "mixed" ? "minus" : "check")] : []));
}

// lockItem locks row, which then says why under its words, or unlocks it when why says nothing.
export function lockItem(row, why) {
  row.querySelector(".menu-item-why")?.remove();
  if (!why) return row.removeAttribute("aria-disabled");
  row.setAttribute("aria-disabled", "true");
  row.querySelector(".menu-item-text").append(h("span", { class: "menu-item-why" }, why));
}

// menuGroup is rows of a menu under their Menu heading, which names the group; menuDivider sets groups apart, and
// menuNote is what a menu says of itself, or in its rows' place.
export const menuHeading = (words) => h("div", { class: "menu-heading", role: "presentation" }, words);
export const menuGroup = (name, rows) => h("div", { role: "group", "aria-label": name }, menuHeading(name), rows);
export const menuDivider = () => h("hr", { class: "menu-divider" });
export const menuNote = (...words) => h("p", { class: "menu-note" }, words);

// menu is a Menu of rows; name says what it is of, for assistive technology.
export const menu = (name, rows, { class: layoutClass, ...attrs } = {}) => h("div", { class: classed("menu", layoutClass), role: "menu", "aria-label": name, tabindex: "-1", ...attrs }, rows);

// searchMenu is a Menu under field, a Search field that finds its rows, which has the focus as it opens. So it is a panel to
// assistive technology, and what one checks in it is a checkbox. From the field, Enter takes the first row found, and the
// down arrow goes to it. One that isOfField, which a field opens, may be as wide as that field.
export function searchMenu(name, field, rows, { isOfField = false } = {}) {
  const el = menu(name, [h("div", { class: "menu-search", onkeydown: (e) => {
    const first = [...el.querySelectorAll(".menu-item")].find((row) => !row.hidden);
    if (!first || e.isComposing || (e.key !== "Enter" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    if (e.key === "Enter") first.click();
    else first.focus();
  } }, field), rows], { role: "dialog", class: isOfField ? "menu-of-field" : "" });
  return el;
}

// filesMenu is the Menu that Go to file opens under its field, of the files that hold the letters typed there, each a
// fileItem: its path, with those letters, at positions, marked. The field keeps the focus and moves through the rows, and
// the one that Enter opens, aria-selected, says so.
export const filesMenu = (rows, attrs) => menu("Files", rows, { role: "listbox", class: "menu-files", ...attrs });
export function fileItem(path, positions, attrs) {
  const isTyped = new Set(positions), parts = [];
  for (let start = 0, end = 0; start < path.length; start = end) {
    while (end < path.length && isTyped.has(end) === isTyped.has(start)) end++;
    parts.push(isTyped.has(start) ? h("span", { class: "menu-item-typed" }, path.slice(start, end)) : path.slice(start, end));
  }
  return menuItem(h("span", { class: "menu-item-path" }, parts), { role: "option", tail: key("↵ open"), ...attrs });
}

// popover is a Popover, a panel named name of what isn't a list of rows. It is 320 wide, or --popover-width.
export const popover = (name, content, { class: layoutClass } = {}) => h("div", { class: classed("popover", layoutClass), role: "dialog", "aria-label": name, tabindex: "-1" }, content);

// nameOf is what a button is called.
const nameOf = (button) => button.getAttribute("aria-label") || button.textContent;

// menuButton makes button, or a link, open a Menu under it of what rows answers, as it opens: rows, a promise of them, for
// those read first, or nothing, when there is none to open. rows is given what has it asked again while its menu is open.
// name says what the menu is of where the button doesn't, and class is the menu's. The rest is how it opens (opens in
// lib/menu.js): align, gap, maxHeight, hover and onClose.
export function menuButton(button, rows, { name, class: layoutClass, ...opening } = {}) {
  const draw = (drawn) => (drawn ? menu(name || nameOf(button), drawn, { class: layoutClass }) : null);
  button.setAttribute("aria-haspopup", "menu");
  return opens(button, (redraw) => {
    const drawn = rows(redraw);
    return drawn instanceof Promise ? drawn.then(draw) : draw(drawn);
  }, opening);
}

// moreButton is the ellipsis that opens a menu of what else can be done with what name says.
export const moreButton = (name, rows, { type, size } = {}) => menuButton(iconButton("ellipsis", name, { type, size, title: "More" }), rows, { align: "end" });

// popoverButton makes button open a Popover under it that holds what content answers, and openPopover opens one from
// anchor, or closes it when it is open.
export function popoverButton(button, content, { name, ...options } = {}) {
  button.setAttribute("aria-haspopup", "dialog");
  return opens(button, () => popover(name || nameOf(button), content(), options), options);
}
export const openPopover = (anchor, name, content, options) => toggleOver(anchor, () => popover(name, content, options), options);

// choicesButton makes button open a menu of choices, each { id, name, words, title, checked, mixed, why }, of which several may
// be checked. words are what its row shows in place of its name, such as a label's Pill; why locks one that must stay as it
// is, and says why. The menu stays open while they are, and as it closes calls save(added, removed, picked) with those whose
// check changed, if any, and all those now checked; Escape closes it and saves nothing. A mixed choice stays as it is until
// it is checked, for all, or then unchecked, for none. With keepOne, the last one checked is locked, and why says so.
export function choicesButton(button, choices, save, { keepOne = false, why, ...options } = {}) {
  let checkedIDs, mixedIDs;
  const rows = () => {
    checkedIDs = new Set(choices.filter((c) => c.checked).map((c) => c.id));
    mixedIDs = new Set(choices.filter((c) => c.mixed).map((c) => c.id));
    const drawn = choices.map((c) => menuItem(c.words ?? c.name, { title: c.title || null, checked: false, several: true, onclick: () => {
      mixedIDs.delete(c.id);
      if (!checkedIDs.delete(c.id)) checkedIDs.add(c.id);
      mark();
    } }));
    const mark = () => drawn.forEach((row, i) => {
      const { id } = choices[i], isChecked = checkedIDs.has(id);
      showChecked(row, mixedIDs.has(id) ? "mixed" : isChecked);
      lockItem(row, choices[i].why ?? (keepOne && isChecked && checkedIDs.size === 1 ? why : null));
    });
    mark();
    return drawn;
  };
  return menuButton(button, rows, { ...options, onClose: (escaped) => {
    const added = choices.filter((c) => !c.checked && checkedIDs.has(c.id));
    const removed = choices.filter((c) => (c.checked || c.mixed) && !checkedIDs.has(c.id) && !mixedIDs.has(c.id));
    if (!escaped && (added.length || removed.length)) save(added, removed, choices.filter((c) => checkedIDs.has(c.id)));
  } });
}

// showSaving shows that a choice made in button's menu is saving by itself: button says content, what the value will be,
// with a loader in its chevron's place, and opens nothing until done settles. A page that draws itself again then
// replaces it, and one that doesn't gets it back as it was. A choice in a form shows none, since the form saves it.
export function showSaving(button, content, done) {
  const drawn = [...button.childNodes];
  button.replaceChildren(...[content].flat(), icon("loader-circle", "Saving"));
  button.setAttribute("aria-busy", "true");
  Promise.resolve(done).catch(() => null).finally(() => {
    if (!button.isConnected) return;
    button.replaceChildren(...drawn);
    button.removeAttribute("aria-busy");
  });
}

// choicesValue is a value of several choices, as roles and labels are, that saves by itself: an XS Value button that says
// the names of those checked, or empty when none is, and opens them all (choicesButton).
export function choicesValue({ choices, save, empty, align, keepOne, why, name, ...attrs }) {
  const names = (picked) => picked.map((c) => c.name).join(", ") || empty;
  const button = valueButton(names(choices.filter((c) => c.checked)), { size: "xs", menu: true, ...attrs });
  return choicesButton(button, choices, (added, removed, picked) => showSaving(button, names(picked), save(added, removed)), { align, keepOne, why, name });
}

// tooltip is a Tooltip, which names an icon, says what a number means or gives whole what is cut.
export const tooltip = (words, attrs) => h("div", { class: "tooltip", role: "tooltip", ...attrs }, words);

let dialogCount = 0; // numbers the dialogs, for the ids their labels and forms refer to

// scrimClose are the attributes that have a press on the scrim around a dialog close it, or call leave: one that began
// there, so that a selection in a field whose end is out there leaves the dialog open.
function scrimClose(leave) {
  let isPressed = false;
  return { onpointerdown: (e) => { isPressed = e.target === e.currentTarget; }, onclick: (e) => { if (isPressed && e.target === e.currentTarget) (leave ?? (() => e.currentTarget.close()))(); } };
}

// escapeCalls are the attributes that have Escape, and a phone's Back, call leave in place of closing the dialog. The key
// is taken as it is pressed, since a browser that hears Escape twice with nothing done between closes the dialog unasked.
const escapeCalls = (leave) => ({
  onkeydown: (e) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    leave();
  },
  oncancel: (e) => {
    e.preventDefault();
    leave();
  },
});

// dialog is a Dialog named title, over its body, an answer or a form's fields, and its actions: Cancel, then action, in
// danger where it can't be undone, or in an agent's violet with ai, where it puts one to work, which sends the form;
// without an action, Close alone. lead stands at the actions' start, away from them. With wide, it is 720 wide, for a
// table or many fields. The x, Cancel and a press on the scrim close it, unless done names the one button that does, for
// what is lost once it closes, or leave is what they do instead, such as ask first. With draft, it is something written in
// it, such as a new issue: 720 wide, its title a small line beside tools, over what draftWords and draftFacts draw, and its
// actions under a line. other, where given, stands in Cancel's place: another way to send it, or null. So does also, the
// words of a second action. With foot, it lists things (dialogRows): 640 wide, and foot, what adds one (dialogAdd), or null
// for who may not, stands in its actions' place. It answers its element, its form, its action's button, second, that of its
// second action, and refusal, the failure at its body's head.
export function dialog({ title, body, action, danger = false, ai = false, lead, wide = false, done, leave, draft = false, tools, other, also, foot }) {
  const id = "dialog-" + ++dialogCount;
  const refusal = failure();
  const close = leave ?? (() => el.close());
  const button = action ? (danger ? destructiveButton : ai ? aiButton : primaryButton)(action, { size: "l", type: "submit", form: id + "-form" }) : null;
  const second = also ? secondaryButton(also, { size: "l" }) : null;
  const form = h("form", { class: "dialog-body", id: id + "-form" }, refusal.el, body);
  // A browser that doesn't know closedby has Escape cancel the dialog, which oncancel stops.
  const closing = done ? { closedby: "none", oncancel: (e) => e.preventDefault() } : { ...scrimClose(leave), ...(leave ? escapeCalls(leave) : {}) };
  const kind = draft ? " dialog-wide dialog-draft" : foot !== undefined ? " dialog-listing" : wide ? " dialog-wide" : "";
  const el = h("dialog", { class: "dialog" + kind, "aria-labelledby": id + "-title", ...closing, onclose: () => closeMenu() },
    h("header", { class: "dialog-header" }, h("h2", { class: "dialog-title", id: id + "-title" }, title), tools, done ? null : iconButton("x", "Close", { size: 32, onclick: close })),
    form, foot !== undefined ? foot : h("footer", { class: "dialog-actions" + (second ? " dialog-actions-two" : "") }, lead ? h("div", { class: "dialog-lead" }, lead) : null, other !== undefined ? other : second ?? secondaryButton(done || (action ? "Cancel" : "Close"), { size: "l", onclick: close }), button));
  return { el, form, button, second, refusal };
}

// dialogNote is a word at the end of a Dialog's body on what is over it.
export const dialogNote = (words) => h("p", { class: "dialog-note" }, words);

// dialogRows are the things that a Dialog lists, which scroll between its words and its foot where they don't all fit, and
// name names them. dialogRow is one: tag, a Pill that names it, in a column of its own, words on it, which a phone puts
// under it, and at its end aside, a few words such as a count, and more, its More button. The whole row goes to href, and
// onclick hears it. key tells it from the others once they are drawn again (lib/keepstate.js).
export const dialogRows = (name, rows) => h("ul", { class: "dialog-rows", "aria-label": name }, rows);
export const dialogRow = ({ key, tag, words, aside, more, ...attrs }) => h("li", { class: "dialog-row", "data-key": key }, h("a", { class: "dialog-row-tag", "data-nav": "", ...attrs }, tag),
  h("span", { class: "dialog-row-words" }, words), h("span", { class: "dialog-row-aside" }, aside), more);

// dialogAdd is the row at the foot of a Dialog that lists things, which adds one: name, a dialogAddName, in which its name
// is typed with no box around it, then what else it takes and the button that sends it.
export const dialogAdd = ({ name, ...attrs }, ...rest) => h("form", { class: "dialog-add", ...attrs }, name, h("div", { class: "dialog-add-rest" }, rest));
export const dialogAddName = (attrs) => h("input", { class: "dialog-add-name", type: "text", autocomplete: "off", ...attrs });

// draftSubject and draftText are what a draft is written in, its subject line and its text, which have no box, grow with what
// they hold, and are called what their placeholders say unless attrs name them. Enter in the subject goes on to what
// follows it, and what is pasted there stays on one line.
export function draftSubject({ next, ...attrs }) {
  const el = h("textarea", { class: "draft-subject", rows: 1, ...attrs, onkeydown: (e) => {
    if (e.key !== "Enter" || e.isComposing || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    next();
  }, oninput: () => { if (/[\r\n]/.test(el.value)) el.value = el.value.replace(/\s*[\r\n]+\s*/g, " "); } });
  return el;
}
export const draftText = (attrs) => h("textarea", { class: "draft-text", ...attrs });

// draftWords are a draft's words: its subject over its text, or as they will show, a draftSubjectShown over it.
export const draftWords = (...words) => h("div", { class: "draft-words" }, words);
export const draftSubjectShown = (line) => h("p", { class: "draft-subject" }, line);

// draftFact is a button that sets one thing about a draft, such as its status, and draftFacts is the row of them, which
// name names. showDraftFact has one say what name is set to: lead, an icon or an avatar if any, then shown, its words or an
// array of Pills, which says says for assistive technology where they don't. One that isn't set reads as less.
export const draftFacts = (name, facts) => h("div", { class: "draft-facts", role: "group", "aria-label": name }, facts);
export const draftFact = () => secondaryButton(null, { size: "m", class: "draft-fact" });
export function showDraftFact(button, name, { lead = null, shown, says = shown, isSet = true }) {
  button.setAttribute("aria-label", name + ": " + says);
  button.setAttribute("data-empty", String(!isSet));
  button.replaceChildren(...(lead ? [lead] : []), h("span", { class: Array.isArray(shown) ? "draft-fact-pills" : "draft-fact-words" }, shown));
}

// draftAgentButton is a draft's other way to be sent, which gives it to an agent: in an agent's violet, but no fill, since
// the draft's own action is the main one.
export const draftAgentButton = (words, attrs) => secondaryButton(words, { size: "l", glyph: "sparkles", class: "draft-agent", ...attrs });

// fullSizeDialog is a Dialog of a drawing alone, at its full size, named name: as wide as it, up to the window, where it
// scrolls. It takes the focus itself, so that the arrows scroll it.
export const fullSizeDialog = (name, drawing, attrs) => h("dialog", { class: "dialog dialog-full-size", "aria-label": name, ...scrimClose(), ...attrs },
  h("div", { class: "dialog-drawing", tabindex: "-1", autofocus: "" }, drawing));
