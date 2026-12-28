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

// figure is a Figure: value, one number of a page, under label, which says what it counts, with note beside it: what it
// is out of or, in a tone, what is wrong. It has no ground of its own: a card holds it, or the bars below it.
export const figure = (label, value, note = null, { tone, class: layoutClass, ...attrs } = {}) =>
  h("div", { class: classes("figure", layoutClass), ...attrs }, h("span", { class: "figure-label" }, label), " ", h("span", { class: "figure-line" }, h("span", { class: "figure-value" }, value),
    note ? [" ", h("span", { class: classes("figure-note", tone && "tone-" + tone) }, note)] : null));

// Which way a key moves between the days of Bars.
const daySteps = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity };
// moveDay moves the focus from the day that has it, which is the plot's one stop of Tab, to the one that a key asks for.
function moveDay(e) {
  const days = [...e.currentTarget.children], step = daySteps[e.key];
  if (!step) return;
  e.preventDefault();
  const next = days[Math.min(days.length - 1, Math.max(0, days.indexOf(e.target) + step))];
  e.target.setAttribute("tabindex", "-1");
  next.setAttribute("tabindex", "0");
  next.focus();
}

// bars is Bars: a value by day, under the Figure of label, its total and its note. Each of days, one at least, has its
// name, its amount, and says, the amount in words, which a tooltip shows with the name while the day is pointed at or
// focused. The bars are in tone: ai for agents' work and money, inverse for machines'. While at most one day has an
// amount, one bar would say nothing that a number doesn't, so that day's words stand in the bars' place.
// Stacked, a day has amounts, one for each of stack: a tone, and words with its total, which the legend shows after a
// person's round mark or an agent's square one.
export function bars(label, total, note, days, { tone = "inverse", stack = null, class: layoutClass, ...attrs } = {}) {
  const all = days.map(({ amount, amounts = [amount], ...day }) => ({ ...day, amounts, sum: amounts.reduce((sum, n) => sum + n, 0) }));
  const valued = all.filter(({ sum }) => sum), most = Math.max(...all.map(({ sum }) => sum)), last = all.length - 1;
  const frame = (...parts) => h("div", { class: classes("bars", layoutClass), role: "group", "aria-label": label, ...attrs }, figure(label, total, note), parts);
  if (valued.length < 2) {
    const [{ says, name }] = valued.length ? valued : all;
    return frame(h("div", { class: "bars-lone" }, h("span", { class: "bars-lone-value" }, says), " ", h("span", {}, valued.length || !last ? name : name + " \u2013 " + all[last].name)));
  }
  const height = (amount) => (100 * amount / most).toFixed(1) + "%";
  const part = (amount, i, tone) => (amount ? h("span", { class: classes("bars-part", !stack && i < last && "bars-part-past", "tone-" + tone), style: "height: " + height(amount) }) : null);
  const drawn = all.map(({ name, says, amounts, sum, ...more }, i) => h("span", { class: "bars-day", role: "img", "aria-label": name + " \u00b7 " + says, "data-tooltip": name + " \u00b7 " + says,
    tabindex: i === last ? "0" : "-1", style: "--day-height: " + height(sum), ...more }, sum ? amounts.map((amount, k) => part(amount, i, stack ? stack[k].tone : tone)) : h("span", { class: "bars-part bars-part-none" })));
  return frame(h("div", { class: "bars-days" }, h("div", { class: "bars-plot", onkeydown: moveDay }, drawn), h("div", { class: "bars-axis" }, h("span", {}, all[0].name), h("span", {}, all[last].name)),
    stack ? h("div", { class: "bars-legend" }, stack.map(({ tone, words, agent = false }) => h("span", { class: classes("bars-key", agent && "bars-key-agent", "tone-" + tone) }, words))) : null));
}
