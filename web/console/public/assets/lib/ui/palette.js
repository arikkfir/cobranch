// The Palette, as the section Getting around of Figma's Components page draws it (ui/palette.css): a search field, and over
// it the rows that its words find. It draws what it is given and knows no page: what it finds is lib/palette.js's.

import { h, putChildren } from "../dom.js";
import { icon } from "../icons.js";
import { iconButton } from "./actions.js";
import { cutWords } from "./containers.js";
import { menuHeading, menuItem, menuNote } from "./overlay.js";
import { agentAvatar } from "./people.js";

let paletteCount = 0; // the palettes drawn so far, which gives each IDs of its own

// palette is a Palette, whose field says placeholder before a word is typed, and whose × calls close; class is the page's
// own layout class. It answers el, field, the text field, which keeps the focus while the arrows move through the rows and
// the mouse presses them, and what draws it: show has it hold groups, each { heading, rows, notes }, rows that are each a
// paletteRow or a paletteWorkRow, under heading and with notes under them, and leaves one that it holds already where it is,
// with the press it is in. mark marks the row at index of all of them, the one that Enter goes to, or none at -1, and answers it. holdHeight keeps the rows as high as they are, for a mouse or a finger that is on one: they
// stand on the field, so more of them would move those over them up. toStart has them as high as they are many again, and
// scrolled to the first, and say has a screen reader hear words.
export function palette({ placeholder, close, class: layoutClass }) {
  const id = "palette-" + ++paletteCount;
  let rowCount = 0; // the rows drawn so far, which gives each an ID that it keeps
  const list = h("div", { id, role: "listbox", "aria-label": "Jump to" }), said = h("span", { class: "palette-said", role: "status" });
  const field = h("input", { class: "palette-text", type: "text", role: "combobox", "aria-label": "Jump to", "aria-autocomplete": "list", "aria-controls": id, "aria-expanded": "false", autocomplete: "off", autocapitalize: "none", spellcheck: "false", enterkeyhint: "go", placeholder });
  const results = h("div", { class: "palette-results", tabindex: "-1" }, list), titles = [], groupEls = []; // those of each group, by its place
  let shownRows = [];
  const mark = (index) => {
    shownRows.forEach((row, i) => row.setAttribute("aria-selected", String(i === index)));
    const row = shownRows[index];
    if (row) field.setAttribute("aria-activedescendant", row.id);
    else field.removeAttribute("aria-activedescendant");
    return row;
  };
  const groupOf = ({ heading, rows, notes = [] }, i) => {
    const title = titles[i] ??= menuHeading(""), group = groupEls[i] ??= h("div", { role: "group" });
    title.textContent = heading;
    group.setAttribute("aria-label", heading);
    const lines = notes.map((words) => menuNote(words));
    for (const line of lines) line.setAttribute("role", "presentation"); // no option of the list box: say says it
    putChildren(group, [title, ...rows, ...lines]);
    return group;
  };
  const show = (groups) => {
    shownRows = groups.flatMap(({ rows }) => rows);
    for (const row of shownRows) row.id ||= id + "-" + ++rowCount;
    putChildren(list, groups.map(groupOf));
    field.setAttribute("aria-expanded", String(shownRows.length > 0));
  };
  const keepFocus = (e) => { if (e.target.closest("[role=option]") || !e.target.closest("input, button")) e.preventDefault(); };
  const el = h("div", { class: "palette" + (layoutClass ? " " + layoutClass : ""), role: "dialog", "aria-label": "Jump to", onmousedown: keepFocus }, results,
    h("div", { class: "palette-field" }, icon("search"), field, iconButton("x", "Close", { size: 32, onclick: close })), said);
  const holdHeight = () => { results.style.height ||= results.offsetHeight + "px"; };
  const toStart = () => {
    results.style.height = "";
    results.scrollTop = 0;
  };
  return { el, field, show, mark, holdHeight, toStart, say: (words) => { said.textContent = words; } };
}

// paletteRow is a row of a Palette, a link to where it goes: words, after the icon glyph names or lead, a Status icon or an
// avatar, with what it is or how it stands at its end, which needs somebody where isBlocked. name is all of it, as a screen
// reader hears it.
export const paletteRow = (words, { stands, isBlocked = false, name, ...attrs }) => menuItem(words, { role: "option", tabindex: "-1", "aria-selected": "false", "aria-label": name, "data-nav": attrs.href ? "" : null,
  tail: stands ? h("span", { class: isBlocked ? "palette-blocked" : "" }, stands) : null, ...attrs });

// paletteWorkRow is the paletteRow, a button, that gives the agent called agentName a task: the one that title says, or one
// that is still to be said. isBusy is whether the agent works on another by now, and undefined where that isn't known.
export function paletteWorkRow(agentName, title, { isBusy, ...attrs }) {
  const words = title ? `Ask ${agentName} to ${title}` : `Give ${agentName} a task`, stands = isBusy === undefined ? null : isBusy ? "busy" : "free now";
  return paletteRow(words, { lead: agentAvatar(agentName), stands, name: [words, stands].filter(Boolean).join(", "), ...attrs });
}

// paletteBranchRow is the paletteRow of a branch: its name, cut where there is no room for it, and its number, which never is.
export function paletteBranchRow(branchName, number, attrs) {
  const words = h("span", { class: "palette-branch-name" }, branchName);
  return paletteRow(h("span", { class: "palette-branch" }, words, number ? h("span", {}, "#" + number) : null), { glyph: "git-branch", ...cutWords(words), ...attrs });
}
