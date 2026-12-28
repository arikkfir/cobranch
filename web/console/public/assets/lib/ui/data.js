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

// limitTone is the tone of a meter that shows a share of a limit: its own, amber from 80% of the limit, and red once the
// limit is reached.
export const limitTone = (share, tone = "inverse") => (share >= 1 ? "danger" : share >= 0.8 ? "warning" : tone);

// meterTrack is a Meter's track, which label names to assistive technology, filled as far as share says, in tone.
const meterTrack = (label, share, tone) => h("span", { class: "meter-track tone-" + tone, role: "meter", "aria-label": label, "aria-valuemin": "0", "aria-valuemax": "100",
  "aria-valuenow": String(Math.round(100 * Math.min(1, share))), "aria-valuetext": Math.round(100 * share) + "%" }, h("span", { class: "meter-bar", style: "width: " + Math.min(100, 100 * share).toFixed(1) + "%" }));

// meter is a Meter, Kind=Labelled: label, a word or a link, and amount with rest, what it is out of, over the track of
// how much of that share is. Without a share, as nothing limits the amount, it has no track. Its tone is limitTone's
// unless its page gives one: ai for what agents spend, success for what is done.
export const meter = (label, amount, rest, share = null, { tone = limitTone(share), class: layoutClass, ...attrs } = {}) =>
  h("div", { class: classes("meter", layoutClass), ...attrs }, h("div", { class: "meter-head" }, h("span", { class: "meter-label" }, label), " ", h("span", { class: "meter-value" }, h("span", { class: "meter-amount" }, amount), rest)),
    share === null ? null : meterTrack(label.textContent ?? label, share, tone));

// shareMeter is a Meter, Kind=Share: a track, which label names, with words beside it that say its share, unless its page
// says that already. It is for a table's cell, or a card that says the rest. fill makes the track take the width there is.
export const shareMeter = (label, share, words, { tone = "inverse", fill = false, class: layoutClass, ...attrs } = {}) =>
  h("span", { class: classes("meter-share", fill && "meter-share-fill", layoutClass), ...attrs }, meterTrack(label, share, tone), words ? [" ", h("span", { class: "meter-words" }, words)] : null);
