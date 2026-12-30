// What the families' specimens on /help/components share (pages/help.js, and lib/ in a file per family, such as lib/codespecimens.js).

import { h } from "./dom.js";

// section is one of the page's sections, at the part of the page that its title names: what it says, names, the components
// it shows, each its name in the Figma file and the builders or classes that draw it, and draw, which draws them in each of
// their states once the page shows. Help's index needs the names alone.
export const section = (title, says, names, draw) => ({ id: title.toLowerCase().replaceAll(" ", "-"), title, says, names, draw });

// grid lays specimens out under column headings, a row of them per line, as the Figma page does.
export const grid = (heads, rows) => h("div", { class: "specimens-grid", style: "--columns: " + heads.length }, heads.map((t) => h("span", { class: "specimens-head" }, t)),
  rows.flat().map((cell) => h("div", {}, cell)));

// states are a component's states: each a name, then what the component's builder draws in it.
export const states = (...drawn) => h("div", { class: "specimens-states" }, drawn.map(([name, ...specimen]) => [h("span", { class: "specimens-head" }, name), h("div", {}, specimen)]));
