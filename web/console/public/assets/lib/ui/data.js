// What a page counts, and what goes through it stop by stop, as the section Data of Figma's Components page draws it
// (ui/data.css): a function for each component, which every page calls in place of writing its markup. They answer
// elements and know nothing of the API. The attributes a builder takes are its element's own, and class is what its
// page's layout says of it.

import { h } from "../dom.js";
import { icon } from "../icons.js";

// classes joins those of names that hold.
const classes = (...names) => names.filter(Boolean).join(" ");

// What a stop of a line can be: its icon, and what assistive technology says of it unless its page says it better.
const stopStates = {
  done: { glyph: "check", says: "Done" },
  live: { glyph: "check", says: "Live" },
  now: { glyph: "loader-circle", says: "Under way" },
  agent: { glyph: "bot", says: "An agent works on it" },
  "needs-you": { glyph: "user", says: "Needs you" },
  failed: { glyph: "x", says: "Failed" },
  next: { glyph: "circle", says: "Not started" },
};

// lineStop is a Line stop: its disc, which says its state, its word and an optional note, as a link where it has an href,
// to what it stands for. glyph is another icon for its state, such as a skipped stop's.
const lineStop = (size, { state, word, note, says = stopStates[state].says, glyph = stopStates[state].glyph, selected = false, ...attrs }) =>
  h(attrs.href ? "a" : "div", { class: `line-stop line-stop-${size} line-stop-${state}`, "aria-current": selected ? "true" : null, ...attrs },
    h("span", { class: "line-stop-disc" }, icon(glyph, says)), " ", h("span", { class: "line-stop-word" }, word), note ? [" ", h("span", { class: "line-stop-note" }, note)] : null);

// lineOfStops is a Line of stops, which label names: steps in their order, and how far they are. Each of stops is a Line
// stop's state, word, note, whether it is selected, and its link's attributes. size is large for a page's own line,
// medium in a card, vertical down a narrow one, and mini for a row of a list, one picture of dots that says them all.
export function lineOfStops(label, stops, { size = "large", class: layoutClass } = {}) {
  const className = classes("line-of-stops", "line-of-stops-" + size, layoutClass);
  if (size === "mini") {
    return h("span", { class: className, role: "img", "aria-label": label + ": " + stops.map(({ word, state, says = stopStates[state].says }) => word + ", " + says).join("; ") },
      stops.map(({ state }) => h("span", { class: "line-stop line-stop-mini line-stop-" + state })));
  }
  return h(stops.some(({ href }) => href) ? "nav" : "div", { class: className, role: stops.some(({ href }) => href) ? null : "group", "aria-label": label },
    h("ol", {}, stops.map((stop) => h("li", {}, lineStop(size, stop)))));
}

// The tone of a branch on a rail, by what it does now, and the icon and the tone of how main's last delivery went.
const branchTones = { now: "info", "needs-you": "warning", ready: "success", failed: "danger" };
const mainStates = { live: { glyph: "circle-check", tone: "success" }, delivering: { glyph: "loader-circle", tone: "info" }, failed: { glyph: "circle-x", tone: "danger" } };

// rail is a Rail, which label names: a repository's open branches on their way to main. Each of stages has a name and its
// branches, a link each: its name, why it stands there, its state, one of branchTones, and whether an agent holds it.
// main is how its last delivery went, one of mainStates, and the words that say so.
export const rail = (label, stages, main, { class: layoutClass } = {}) =>
  h("div", { class: classes("rail", layoutClass), role: "group", "aria-label": label, style: "--rail-column-count: " + (stages.length + 1) },
    stages.map(({ name, branches }) => h("ul", { class: "rail-stage", "aria-label": name }, branches.map(({ name: branchName, reason, state, agent = false, ...attrs }) => h("li", {},
      h("a", { class: classes("rail-branch", agent && "rail-branch-agent", "tone-" + branchTones[state]), "aria-label": branchName + ": " + reason, ...attrs },
        h("span", { class: "rail-card" }, branchName, h("span", { class: "rail-reason" }, reason))))))),
    h("span", { class: "rail-main tone-" + mainStates[main.state].tone }, icon(mainStates[main.state].glyph), main.words));
