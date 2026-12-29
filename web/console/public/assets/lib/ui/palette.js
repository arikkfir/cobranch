// The Palette, as the section Getting around of Figma's Components page draws it (ui/palette.css): a search field, and over
// it the rows that its words find. It draws what it is given and knows no page: what it finds is lib/palette.js's.

import { h, putChildren } from "../dom.js";
import { icon } from "../icons.js";
import { iconButton } from "./actions.js";
import { cutWords } from "./containers.js";
import { menuHeading, menuItem, menuNote } from "./overlay.js";

let paletteCount = 0; // the palettes drawn so far, which gives each IDs of its own

// palette is a Palette, whose field says placeholder before a word is typed, and whose × calls close; class is the page's
// own layout class. It answers el, field, the text field, which keeps the focus while the arrows move through the rows and
// the mouse presses them, and what draws it: show has it hold rows, each a paletteRow, under heading, with notes under
// them, and leaves one that it holds already where it is, with the press it is in. mark marks the row at index, the one that
// Enter goes to, and answers it. holdHeight keeps the rows as high as they are, for a mouse or a finger that is on one: they
// stand on the field, so more of them would move those over them up. toStart has them as high as they are many again, and
// scrolled to the first, and say has a screen reader hear words.
export function palette({ placeholder, close, class: layoutClass }) {
  const id = "palette-" + ++paletteCount;
  let rowCount = 0; // the rows drawn so far, which gives each an ID that it keeps
  const list = h("div", { id, role: "listbox" }), said = h("span", { class: "palette-said", role: "status" });
  const field = h("input", { class: "palette-text", type: "text", role: "combobox", "aria-label": "Jump to", "aria-autocomplete": "list", "aria-controls": id, "aria-expanded": "false", autocomplete: "off", autocapitalize: "none", spellcheck: "false", enterkeyhint: "go", placeholder });
  const title = menuHeading(""), results = h("div", { class: "palette-results", tabindex: "-1" });
  const mark = (index) => {
    [...list.children].forEach((row, i) => row.setAttribute("aria-selected", String(i === index)));
    const row = list.children[index];
    if (row) field.setAttribute("aria-activedescendant", row.id);
    else field.removeAttribute("aria-activedescendant");
    return row;
  };
  const show = ({ heading, rows, notes }) => {
    for (const row of rows) row.id ||= id + "-" + ++rowCount;
    putChildren(list, rows);
    list.setAttribute("aria-label", heading);
    field.setAttribute("aria-expanded", String(rows.length > 0));
    title.textContent = heading;
    putChildren(results, [title, list, ...notes.map((words) => menuNote(words))]);
  };
  const keepFocus = (e) => { if (!e.target.closest("input, button")) e.preventDefault(); };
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
export const paletteRow = (words, { stands, isBlocked = false, name, ...attrs }) => menuItem(words, { role: "option", tabindex: "-1", "aria-selected": "false", "aria-label": name, "data-nav": "",
  tail: h("span", { class: isBlocked ? "palette-blocked" : "" }, stands), ...attrs });

// paletteBranchRow is the paletteRow of a branch: its name, cut where there is no room for it, and its number, which never is.
export function paletteBranchRow(branchName, number, attrs) {
  const words = h("span", { class: "palette-branch-name" }, branchName);
  return paletteRow(h("span", { class: "palette-branch" }, words, number ? h("span", {}, "#" + number) : null), { glyph: "git-branch", ...cutWords(words), ...attrs });
}
