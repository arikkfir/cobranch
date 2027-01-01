// What a page counts, and what goes through it stop by stop, as the section Data of Figma's Components page draws it
// (ui/data.css): a function for each component, which every page calls in place of writing its markup. They answer
// elements and know nothing of the API. The attributes a builder takes are its element's own, and class is what its
// page's layout says of it.

import { h } from "../dom.js";
import { icon } from "../icons.js";
import { moveAlong } from "./actions.js";

// classes joins those of names that hold.
const classes = (...names) => names.filter(Boolean).join(" ");

// What a stop of a line can be: its icon, and what assistive technology says of it unless its page says it better.
const stopStates = {
  done: { glyph: "check", says: "Done" },
  live: { glyph: "check", says: "Live" },
  now: { glyph: "loader-circle", says: "Under way" },
  agent: { glyph: "bot", says: "An agent works on it" },
  "needs-you": { glyph: "user", says: "Needs you" },
  ready: { glyph: "user", says: "Ready, and waits for a person" },
  failed: { glyph: "x", says: "Failed" },
  dry: { glyph: "eye", says: "Only compared" },
  next: { glyph: "circle", says: "Not started" },
};

// lineStop is a Line stop: its disc, which says its state, its word and an optional note, as a link where it has an href,
// to what it stands for. glyph is another icon for its state, such as a skipped stop's, none for a slim one to come, and
// number stands in the icon's place.
const lineStop = (size, { state, word, note, number, says = stopStates[state].says, glyph = size === "slim" && state === "next" ? null : stopStates[state].glyph, selected = false, ...attrs }) =>
  h(attrs.href ? "a" : "div", { class: `line-stop line-stop-${size} line-stop-${state}`, "aria-current": selected ? "true" : null, ...attrs },
    number || !glyph ? h("span", { class: "line-stop-disc", role: "img", "aria-label": says }, number) : h("span", { class: "line-stop-disc" }, icon(glyph, says)),
    " ", h("span", { class: "line-stop-word" }, word), note ? [" ", h("span", { class: "line-stop-note" }, note)] : null);

// lineOfStops is a Line of stops, which label names: steps in their order, and how far they are. Each of stops is a Line
// stop's state, word, note, whether it is selected, and its link's attributes. size is large for a page's own line,
// medium in a card, slim in a card that tells of more than how far its thing is, whose words a phone leaves to assistive
// technology, numbered for stops that are told by their numbers, such as an artifact's versions, and vertical down a narrow
// one. small, its words under its discs, mini, dots alone for a row of a list, and row, discs as far apart as the
// columns of its list, whose stop to come is an empty one (stopRow), are each one picture, which says them all and leads
// nowhere.
export function lineOfStops(label, stops, { size = "large", class: layoutClass } = {}) {
  const className = classes("line-of-stops", "line-of-stops-" + size, layoutClass);
  if (["mini", "wide", "small", "row"].includes(size)) {
    const disc = ({ state, glyph = state === "next" ? null : stopStates[state].glyph }) => h("span", { class: "line-stop-disc" }, glyph ? icon(glyph) : null);
    return h("span", { class: className, role: "img", "aria-label": label + ": " + stops.map(({ word, state, says = stopStates[state].says }) => word + ", " + says).join("; ") },
      stops.map((stop) => h("span", { class: `line-stop line-stop-${size} line-stop-${stop.state}` }, size === "small" ? h("span", { class: "line-stop-word" }, stop.word) : size === "row" ? disc(stop) : null)));
  }
  return h(stops.some(({ href }) => href) ? "nav" : "div", { class: className, role: stops.some(({ href }) => href) ? null : "group", "aria-label": label },
    h("ol", {}, stops.map((stop) => h("li", {}, lineStop(size, stop)))));
}

// columnsOfStops are Columns of stops, for steps that go side by side: label names them all, and each of columns has the
// steps that start together, stops as a Line of stops takes them, under a caption, and whether all of them went, which draws
// the line that leads on from it in ink. A column alone leads nowhere, and its stops stand in a grid.
export const columnsOfStops = (label, columns, { class: layoutClass } = {}) => h("nav", { class: classes("columns-of-stops", columns.length === 1 && "columns-of-stops-one", layoutClass), "aria-label": label },
  columns.map(({ caption, went = false, stops }) => h("div", { class: classes("stop-column", went && "stop-column-went") }, h("span", { class: "stop-column-name", "aria-hidden": "true" }, caption),
    h("ul", { "aria-label": caption }, stops.map((stop) => h("li", {}, lineStop("compact", stop)))))));

// stopRows is a list of Rows of stops (stopRow), which label names, for things that go the same way: stopNames, over them,
// are what the stops of each are, in their order, or null where none shows any. Where the list is narrow its rows show dots,
// and no names. With pickedOnPhone, a phone shows its picked row alone, for a list that another page has whole. toMain is for
// branches: main, their last stop, is a line down the list that they all go to. Its caption says over them how they are
// sorted, and others is the title that a phone gives those that wait for nobody, under the cards of those that do.
export const stopRows = (label, stopNames, rows, { pickedOnPhone = false, toMain } = {}) => h("div", { class: classes("stop-rows", pickedOnPhone && "stop-rows-picked-on-phone", toMain && "stop-rows-to-main") },
  stopNames ? h("div", { class: "stop-rows-names", "aria-hidden": "true" }, toMain ? h("span", {}, toMain.caption) : null, h("div", {}, stopNames.map((name) => h("span", {}, name)))) : null,
  h("ul", { "aria-label": label }, toMain?.others ? h("li", { class: "stop-rows-others" }, toMain.others) : null, rows));

// stopRow is a Row of stops: what a thing is, by the icon glyph names, or by lead, such as the avatar of who is behind it, its
// title, which href makes a link that takes a press anywhere on the row, with its number after it, and meta, where it comes
// from; how far it is, stops as a Line of stops takes them; and how it stands, words in tone, over says, what it waits for.
// ends are what can be done about it. One that waits for the viewer (waits) is a card on a phone, ahead of the others. The one
// that the page is about is selected.
export const stopRow = ({ glyph, lead, tone, title, number, href, meta, stops, words, says, ends = [], waits = false, selected = false, ...attrs }) => h("li", { class: classes("stop-row tone-" + tone, waits && "stop-row-waits"), "aria-current": selected ? "true" : null, ...attrs },
  h("div", { class: "stop-row-thing" }, lead ? h("span", { class: "stop-row-lead" }, lead) : h("span", { class: "stop-row-tile stop-row-tile-" + tone }, icon(glyph)),
    h("div", { class: "stop-row-text" }, number ? h("div", { class: "stop-row-title" }, rowName(title, href, says), " ", h("span", { class: "stop-row-number" }, number)) : rowName(title, href, says), h("span", { class: "stop-row-meta", title: meta }, meta))),
  stops ? lineOfStops(title, stops, { size: "row" }) : null, h("span", { class: "stop-row-words" }, words, says ? [" ", h("span", { class: "stop-row-says" }, says)] : null),
  ends.length ? h("div", { class: "stop-row-ends" }, ends) : null);
// rowName is the title of a Row of stops, whose link lies over all of the row, so its tooltip says all that the row may cut.
const rowName = (title, href, says = null) => h("a", { class: "stop-row-name", href, "data-nav": "", title: says ? title + ": " + says : null }, title);

// partsOf is what a thing is made of, each a Part (part), and part is one: the icon glyph names, its name, a link where it has an
// href, what kind of thing it is, with mark after that, such as a button that opens its notes, why it is unwell, amount, how
// much of it there is, and standing, its Status word.
export const partsOf = (rows) => h("ul", { class: "parts" }, rows);
export const part = ({ glyph, name, href, kind, mark, why, amount, standing, ...attrs }) => h("li", { class: "part", ...attrs }, icon(glyph),
  h("div", {}, h("div", { class: "part-line" }, h(href ? "a" : "span", { class: "part-name", href, "data-nav": href ? "" : null }, name), h("span", { class: "part-kind" }, kind), mark), why ? h("p", { class: "part-why" }, why) : null),
  amount ? h("span", { class: "part-amount" }, amount) : null, h("span", { class: "part-standing" }, standing));

// objectChanges is what was done to each of the things that label names, each an Object change (objectChange), in tone: the icon
// glyph names, the name of the thing, detail, how it stands or what else there is to know of it, word, what was done to it,
// and error, why that failed, under it.
export const objectChanges = (label, rows) => h("ul", { class: "object-changes", "aria-label": label }, rows);
export const objectChange = ({ tone, glyph, name, detail, word, error, ...attrs }) => h("li", { class: "object-change object-change-" + tone + " tone-" + tone, ...attrs }, h("span", { class: "object-change-tile" }, icon(glyph)),
  h("div", { class: "object-change-text" }, h("span", { class: "object-change-name" }, name), detail ? [" ", h("span", { class: "object-change-detail" }, detail)] : null, error ? h("p", { class: "object-change-error" }, error) : null),
  h("span", { class: "object-change-word" }, word));

// outcomes are how the latest of what label names went, oldest first, an Outcome each, a link in the tone of how it went:
// says is all that it says, and the one that the page is about is selected, and taller.
export const outcomes = (label, marks, { class: layoutClass } = {}) => h("ol", { class: classes("outcomes", layoutClass), "aria-label": label }, marks.map(({ tone, says, selected = false, ...attrs }) =>
  h("li", {}, h("a", { class: "outcome outcome-" + tone, "aria-label": says, title: says, "aria-current": selected ? "true" : null, "data-nav": "", ...attrs }))));

// historyOf is what a thing went through, newest first, each a History step (historyStep), on a line. label names it.
export const historyOf = (label, steps) => h("ol", { class: "history", "aria-label": label }, steps);

// historyStep is a History step in state: holds, for the one that holds now, past, now, for one under way, failed, or never, for
// one that never ran. Its title opens it, code is the commit that it brought, words say when and how it went, cut to a line, and
// took how long; whole is what its tooltip says.
export const historyStep = ({ state, title, href, code, words, took, whole, ...attrs }) => h("li", { class: "history-step history-step-" + state, title: whole, ...attrs },
  h("div", { class: "history-step-text" }, h("a", { class: "history-step-title", href, "data-nav": "" }, title), h("div", { class: "history-step-line" }, code ? [code, h("span", {}, " \u00b7 ")] : null, h("span", {}, words))),
  took ? h("span", { class: "history-step-took" }, took) : null);

// numberedSteps are what to do in order, each a Step: its number beside what it says. They are the catalogue's: the
// worker that renders an MDX page can load no builder, and writes the same markup itself (frames/starlight.js).
export const numberedSteps = (steps, { class: layoutClass, ...attrs } = {}) => h("div", { class: classes("steps", layoutClass), ...attrs }, h("ol", {}, steps.map((step) => h("li", {}, step))));

// rail is a Rail, which label names: a repository's open branches on their way to main. Each of stages has a name and its
// branches, a link each: its name, why it stands there, that in a tone, and whether an agent holds it. more, { words, says,
// href }, is a link to those of a stage that the rail has no room for. main is how main stands, a tone, an icon and words, at
// the end of the line, or null where its row says it: main keeps its place there, the last column, and the line runs on to it.
// size is large, or small.
export const rail = (label, stages, main, { size = "large", class: layoutClass } = {}) =>
  h("div", { class: classes("rail", size === "small" && "rail-small", layoutClass), role: "group", "aria-label": label, style: "--rail-column-count: " + (stages.length + 1) },
    stages.map(({ name, branches, more }) => h("ul", { class: "rail-stage", "aria-label": name }, branches.map(({ name: branchName, reason, tone, agent = false, ...attrs }) => h("li", {},
      h("a", { class: classes("rail-branch", agent && "rail-branch-agent", "tone-" + tone), "aria-label": branchName + ": " + reason, ...attrs },
        h("span", { class: "rail-card" }, branchName, h("span", { class: "rail-reason" }, reason))))),
    more ? h("li", {}, h("a", { class: "rail-more", href: more.href, "data-nav": "", "aria-label": more.says, title: more.says }, more.words)) : null)),
    main ? h("span", { class: "rail-main tone-" + main.tone }, icon(main.glyph), main.words) : null);

// railRows is a list of Rows of a rail (railRow), which label names: columnNames, over them, are what the columns of each
// one's rail are, main's included, or null where none says, and note, under them, what a dot is. size is large, or small for a
// list among others on its page, and so is that of the rails in its rows. Where the list is narrow its rows show no rail.
export const railRows = (label, columnNames, rows, { size = "large", note } = {}) => h("div", { class: classes("rail-rows", size === "small" && "rail-rows-small") },
  columnNames ? h("div", { class: "rail-rows-names", "aria-hidden": "true" }, h("div", {}, columnNames.map((name) => h("span", {}, name)))) : null, h("ul", { "aria-label": label }, rows), note ? h("p", { class: "rail-rows-note" }, note) : null);

// railRow is a Row of a rail: what a thing is, by the icon glyph names, in tone, its title, which href makes a link that takes
// a press anywhere on the row, after owner, the words and the href of what holds it, and before mark, an icon; meta, a line on
// it; its rail; and at the end state, how it stands, a tone, an icon and words, moving, how much of it moves, with waits, how
// much of that waits for the viewer, and movingTitle, what else there is of it, faces, who works on it, and note, when it was
// last worked on. In a large list the rail says the state, and in a small one the rail says how much moves; in a narrow one
// moving takes the place of meta.
export const railRow = ({ glyph, tone, owner, title, href, mark, meta, rail: line, state, moving, waits, movingTitle, faces, note, ...attrs }) => h("li", { class: "rail-row", ...attrs },
  h("span", { class: "rail-row-tile rail-row-tile-" + tone }, icon(glyph)),
  h("div", { class: "rail-row-name" }, owner ? [h("a", { class: "rail-row-owner", href: owner.href, title: owner.title, "data-nav": "" }, owner.words), "/"] : null, h("a", { class: "rail-row-title", href, "data-nav": "" }, title), mark),
  meta ? h("span", { class: "rail-row-meta", title: meta }, meta) : null, line,
  h("div", { class: "rail-row-end" }, h("span", { class: "rail-row-state tone-" + state.tone }, icon(state.glyph), state.words),
    h("span", { class: "rail-row-moving", title: movingTitle }, moving, waits ? [" ", h("strong", { class: "rail-row-waits" }, waits)] : null), note ? h("span", { class: "rail-row-note" }, note) : null, faces ? h("div", { class: "rail-row-faces" }, faces) : null));

// limitTone is the tone of a meter that shows a share of a limit: its own, amber from 80% of the limit, and red once the
// limit is reached.
export const limitTone = (share, tone = "inverse") => (share >= 1 ? "danger" : share >= 0.8 ? "warning" : tone);

// meterTrack is a Meter's track, which label names to assistive technology, filled as far as share says, in tone. whole
// is what it says the share is of, where label doesn't.
const meterTrack = (label, share, tone, whole) => h("span", { class: "meter-track tone-" + tone, role: "meter", "aria-label": label, "aria-valuemin": "0", "aria-valuemax": "100",
  "aria-valuenow": String(Math.round(100 * Math.min(1, share))), "aria-valuetext": Math.round(100 * share) + "%" + (whole ? " of " + whole : "") }, h("span", { class: "meter-bar", style: "width: " + Math.min(100, 100 * share).toFixed(1) + "%" }));

// meter is a Meter, Kind=Labelled: label, and amount with rest, what it is out of, over the track of how much of that
// share is, as a link where it has an href. Without a share, as nothing limits the amount, it has no track. Its tone is
// limitTone's unless its page gives one: ai for what agents spend, success for what is done. whole is meterTrack's.
export const meter = (label, amount, rest, share = null, { tone = limitTone(share), whole, class: layoutClass, ...attrs } = {}) =>
  h(attrs.href ? "a" : "div", { class: classes("meter", layoutClass), ...attrs }, h("div", { class: "meter-head" }, h("span", { class: "meter-label" }, label), " ", h("span", { class: "meter-value" }, h("span", { class: "meter-amount" }, amount), rest)),
    share === null ? null : meterTrack(label, share, tone, whole));

// shareMeter is a Meter, Kind=Share: a track, which label names, with words beside it that say its share, unless its page
// says that already. It is for a table's cell, or a card that says the rest. fill makes the track take the width there is, and
// row is for the end of a list's row, where the words line up with the other rows' and take the tone of a limit that is near.
export const shareMeter = (label, share, words, { tone = "inverse", fill = false, row = false, class: layoutClass, ...attrs } = {}) =>
  h("span", { class: classes("meter-share", fill && "meter-share-fill", row && "meter-share-row", layoutClass), ...attrs }, meterTrack(label, share, tone),
    words ? [" ", h("span", { class: classes("meter-words", row && tone !== "inverse" && "tone-" + tone) }, words)] : null);

// lowMeter is a Meter, Kind=Low: label, a part of a whole, and words with its share over a low track, in the narrow
// column beside a page's main one.
export const lowMeter = (label, share, words) =>
  h("div", { class: "meter meter-low" }, h("div", { class: "meter-head" }, h("span", { class: "meter-label" }, label), " ", h("span", { class: "meter-value" }, words)), meterTrack(label, share, "inverse"));

// amountMeter is a Meter, Kind=Amount: amount, before a track, which label names, of its share of the most in its column.
// It is for a table's amountCell, whose amounts and tracks then stand in columns of their own.
export const amountMeter = (label, amount, share, { tone = "inverse", whole, class: layoutClass, ...attrs } = {}) =>
  h("span", { class: classes("meter-led", layoutClass), ...attrs }, h("span", { class: "meter-led-amount" }, amount), " ", meterTrack(label, share, tone, whole));

// rowOfCounts is a row of Counts, which label names, that wraps. Each of counts is how many of a thing there are now, its
// amount, the words after it, its icon, and its link's attributes where it leads to them.
export const rowOfCounts = (label, counts) => h("ul", { class: "counts", "aria-label": label }, counts.map(({ glyph, amount, words, ...attrs }) => h("li", {},
  h(attrs.href ? "a" : "span", { class: "count", ...attrs }, icon(glyph), h("span", { class: "count-amount" }, amount), " ", h("span", {}, words)))));

// figure is a Figure: value, one number of a page, under label, which says what it counts, with note beside it: what it
// is out of or, in a tone, what is wrong. It has no ground of its own: a card holds it, or the bars below it. A large one
// is what its card is about. Its label is a heading of headingLevel where it titles a part of its page, and is left out where
// the card's title says what the number counts.
export const figure = (label, value, note = null, { tone, large = false, headingLevel, class: layoutClass, ...attrs } = {}) =>
  h("div", { class: classes("figure", large && "figure-large", layoutClass), ...attrs }, label ? [h(headingLevel ? "h" + headingLevel : "span", { class: "figure-label" }, label), " "] : null, h("span", { class: "figure-line" }, h("span", { class: "figure-value" }, value),
    note ? [" ", h("span", { class: classes("figure-note", tone && "tone-" + tone) }, note)] : null));

// keepDay makes the day that takes the focus, from a key or a press, the plot's one stop of Tab.
function keepDay(e) {
  for (const day of e.currentTarget.children) day.setAttribute("tabindex", day === e.target ? "0" : "-1");
}

// statistic is a Statistic: value, one number, over words, which say what it counts. A few of them stand in a grid
// (statistics) beside a page's main column, where a Figure's label would title each of them.
export const statistic = (value, words) => h("div", { class: "statistic" }, h("span", { class: "statistic-value" }, value), " ", h("span", { class: "statistic-words" }, words));
export const statistics = (...parts) => h("div", { class: "statistics" }, parts);

// bars is Bars: a value by day, under the Figure of label, its total and its note. Each of days, one at least, has its
// name, its amount, and says, the amount in words, which a tooltip shows with the name while the day is pointed at or
// focused. The bars are in tone: ai for agents' work and money, inverse for machines'. While at most one day has an
// amount, one bar would say nothing that a number doesn't, so that day's words stand in the bars' place.
// Stacked, a day has amounts, one for each of stack: a tone, and words with its total, which the legend shows after a
// person's round mark or an agent's square one. large and headingLevel are the figure's, which figured leaves out where its
// page shows it apart.
export const bars = (label, total, note, days, { figured = true, large, headingLevel, ...options } = {}) =>
  barsUnder(figured ? figure(label, total, note, { large, headingLevel }) : null, label, days, options);

// lowBars are Bars, Size=S, for the narrow column beside a page's main one: their total in words, such as "181 commits",
// over lower bars, which label names to assistive technology.
export const lowBars = (label, total, days, { class: layoutClass, ...options } = {}) =>
  barsUnder(h("div", { class: "bars-total" }, total), label, days, { class: classes("bars-low", layoutClass), ...options });

// barsUnder draws the bars of days under head, their total.
function barsUnder(head, label, days, { tone = "inverse", stack = null, class: layoutClass, ...attrs }) {
  const all = days.map(({ amount, amounts = [amount], ...day }) => ({ ...day, amounts, sum: amounts.reduce((sum, n) => sum + n, 0) }));
  const valued = all.filter(({ sum }) => sum), most = Math.max(...all.map(({ sum }) => sum)), last = all.length - 1;
  const frame = (...parts) => h("div", { class: classes("bars", layoutClass), role: "group", "aria-label": label, ...attrs }, head, parts);
  if (valued.length < 2) {
    const [{ says, name }] = valued.length ? valued : all;
    return frame(h("div", { class: "bars-lone" }, h("span", { class: "bars-lone-value" }, says), " ", h("span", {}, valued.length || !last ? name : name + " \u2013 " + all[last].name)));
  }
  const height = (amount) => (100 * amount / most).toFixed(1) + "%";
  const part = (amount, i, tone) => (amount ? h("span", { class: classes("bars-part", !stack && i < last && "bars-part-past", "tone-" + tone), style: "height: " + height(amount) }) : null);
  const drawn = all.map(({ name, says, amounts, sum, ...more }, i) => h("span", { class: "bars-day", role: "img", "aria-label": name + " \u00b7 " + says, "data-tooltip": name + " \u00b7 " + says,
    tabindex: i === last ? "0" : "-1", ...more }, sum ? amounts.map((amount, k) => part(amount, i, stack ? stack[k].tone : tone)) : h("span", { class: "bars-part bars-part-none" })));
  return frame(h("div", { class: "bars-days" }, h("div", { class: "bars-plot", onkeydown: moveAlong, onfocusin: keepDay }, drawn), h("div", { class: "bars-axis" }, h("span", {}, all[0].name), h("span", {}, all[last].name)),
    stack ? h("div", { class: "bars-legend" }, stack.map(({ tone, words, agent = false }) => h("span", { class: classes("bars-key", agent && "bars-key-agent", "tone-" + tone) }, words))) : null));
}

// The classes of a row that a page changes as it goes: of the one that a pane shows or a person picked, and of the one
// that is dragged, as draggedColumnClass is of a column's name, with liftedRowClass on the row that follows the pointer. dropLineClasses are those of the row, of the column's name,
// or of the card on a board, before or after which it would land.
export const selectedRowClass = "row-selected", draggedRowClass = "row-dragging", liftedRowClass = "row-lifted", draggedColumnClass = "column-dragging";
export const dropLineClasses = { before: "drop-line-before", after: "drop-line-after" };

// actionsColumn is the column of a table that holds its rows' actions, which only assistive technology names, and
// tickColumn the first one of a table on its page, for the boxes that pick its rows.
export const actionsColumn = { says: "Actions" };
export const tickColumn = { says: "Picked", width: "calc(var(--space-16) + var(--space-28))" };

// headCell is a Table header cell: a column's name, or what it says where it shows none. number is for counts, sizes and
// shares, amount for those with a track beside them (amountMeter), and time for when something happened. sorted, ascending
// or descending, is for the column that the table is sorted by, and sort hears a press that asks for its order. resize
// hears a press on the edge that sizes it. width is the column's, and leastWidth the least of the one that takes what the
// others leave. The other attributes are the cell's own.
function headCell({ name, says, number = false, amount = false, time = false, sorted, sort, resize, width, leastWidth, ...attrs }) {
  const words = [name, sorted ? h("span", { class: "table-sorted", "aria-hidden": "true" }, sorted === "ascending" ? "\u2191" : "\u2193") : null];
  return h("th", { class: number ? "cell-number" : amount ? "cell-amount" : time ? "cell-time" : null, "aria-label": says, "aria-sort": sorted, ...attrs }, sort ? h("button", { class: "table-sort", type: "button", onclick: sort }, words) : words,
    resize ? h("span", { class: "table-resize", "aria-hidden": "true", onpointerdown: resize }) : null);
}

// shownColumns are the columns that a page gives, each its name or what headCell takes, without those it leaves out.
const shownColumns = (columns) => columns.filter(Boolean).map((column) => (typeof column === "string" ? { name: column } : column));
// tableHead is the head of a Table of columns, which a page that sorts its table draws again for another order.
export const tableHead = (columns) => h("thead", {}, h("tr", {}, shownColumns(columns).map(headCell)));

// table is a Table, which label names, of the columns, each its name or what headCell takes, and body, a tableBody or
// several, one for each group of its rows. fixed keeps the columns at the widths their page gives them, or at their
// own, whatever they hold, and cut makes each of its cells a cut one. onPage is for one that lies on its page itself,
// with no ground of its own and no line between its rows. Narrower than its columns, it scrolls sideways. While it
// scrolls and holds nothing that takes the focus, it takes the focus itself, under its name, so that the keyboard
// reaches the columns past its edge.
export function table(label, columns, body, { fixed = false, cut = false, onPage = false, class: layoutClass, ...attrs } = {}) {
  const shown = shownColumns(columns);
  const leastWidth = shown.some((column) => column.leastWidth) ? shown.map((column) => column.width ?? column.leastWidth).filter(Boolean).join(" + ") : null;
  const rows = h("table", { "aria-label": label, style: leastWidth ? "min-width: calc(" + leastWidth + ")" : null },
    shown.some(({ width }) => width) ? h("colgroup", {}, shown.map(({ width }) => h("col", { style: width ? "width: " + width : null }))) : null,
    tableHead(shown), body);
  const box = h("div", { class: classes("table", onPage && "table-on-page", fixed && "table-fixed", cut && "table-cut", layoutClass), ...attrs }, rows);
  if (!("tabindex" in attrs) && typeof ResizeObserver === "function") {
    const sized = new ResizeObserver(() => reachScrolled(box, label));
    sized.observe(box);
    sized.observe(rows);
  }
  return box;
}
const focusable = "a[href], button, input, select, textarea, [tabindex]";
function reachScrolled(box, label) {
  const reached = box.scrollWidth > box.clientWidth && !box.querySelector(focusable);
  for (const [name, value] of [["tabindex", "0"], ["role", "group"], ["aria-label", label]]) {
    if (reached) box.setAttribute(name, value);
    else box.removeAttribute(name);
  }
}
export const tableBody = (rows = []) => h("tbody", {}, rows);

// tableRow is a Table row of cells: selected is for the one that a pane shows, muted for one that no longer counts.
export const tableRow = (cells, { selected = false, muted = false, class: layoutClass, ...attrs } = {}) =>
  h("tr", { class: classes(selected && selectedRowClass, muted && "row-muted", layoutClass) || null, ...attrs }, cells);
// noteRow is a Table row on its page, State=Loading or Failed: content after the icon glyph names, across the table's
// columnCount columns, in the place of rows that load, or that failed to.
export const noteRow = (glyph, content, columnCount, { failed = false } = {}) =>
  h("tr", {}, h("td", { colspan: String(columnCount) }, h("div", { class: classes("table-note", failed && "table-note-failed") }, icon(glyph), content)));

// The Table cells, by kind: cell holds words or a part below; mutedCell what only says when or where; codeCell a name in
// code; numberCell a figure, under a column of numbers; amountCell one with its track, an amountMeter; timeCell when something happened, under a column of times, at the
// end of a table on its page; menuCell a Value button, whose menu changes the value in place; tickCell the Checkbox that
// picks the row, which shows once the row is pointed at, focused or picked; and actionsCell the row's own actions. A cut one keeps its words on one line, which ends in an ellipsis where its
// column does. A wide one is cut too, and takes the width that the other columns leave.
const cellOf = (kind) => (content, { wide = false, cut = false, class: layoutClass, ...attrs } = {}) => h("td", { class: classes(kind, wide && "cell-wide", cut && "cell-cut", layoutClass) || null, ...attrs }, content);
export const cell = cellOf(null);
export const mutedCell = cellOf("cell-muted");
export const codeCell = cellOf("cell-mono");
export const numberCell = cellOf("cell-number");
export const amountCell = cellOf("cell-amount");
export const timeCell = cellOf("cell-time");
export const menuCell = cellOf("cell-menu");
export const tickCell = (box, attrs) => cellOf("cell-tick")(h("label", {}, box), attrs);
export const actionsCell = cellOf("cell-actions");

// What a cell holds besides words. cellNothing stands for nobody, or for nothing: a dash unless words say it better.
export const cellNothing = (words = "\u2013", attrs = {}) => h("span", { class: "cell-unassigned", ...attrs }, words);
// cellLines are a cell's lines: what the row is about, words or code, over one or two more of what else there is to say
// of it. One that says nothing isn't drawn.
export const cellLines = (first, ...more) => h("span", { class: "cell-lines" }, h("span", { class: "cell-line" }, first), more.filter(Boolean).map((line) => [" ", h("span", { class: "cell-line-more" }, line)]));
// cellSays is what a second line says of how the row stands, in its tone.
export const cellSays = (tone, words) => h("span", { class: "cell-says tone-" + tone }, words);
// cellLed is content after an avatar or an icon, a link where it has an href.
export const cellLed = (lead, content, { class: layoutClass, ...attrs } = {}) => h(attrs.href ? "a" : "span", { class: classes("cell-led", layoutClass), ...attrs }, lead, content);
// cellIssue is an issue in one line: its icons, the link of its key and what copies it, its subject, which is cut before the rest, and marks.
export const cellIssue = (icons, key, subject, marks = []) => h("span", { class: "cell-issue" }, icons, key, h("span", { class: "cell-issue-subject" }, subject), marks);
// cellBranch is a branch: its icon, the link of its name, which is cut before the rest, and what follows it.
export const cellBranch = (...parts) => h("span", { class: "cell-branch" }, parts);
export const cellTags = (tags) => h("span", { class: "cell-tags" }, tags);

// What a Table group shows: its icon or its person, its name, and how many rows it has.
const groupWords = (lead, name, count) => [lead, h("span", { class: "table-group-label" }, name), " ", h("span", { class: "table-group-count" }, String(count))];
// groupRow is a Table group on its page: a row across the table's columnCount columns, over the rows it opens and closes
// once its button is pressed, which toggle hears. Each group stands apart from the one before, and says so while it is
// closed; in a tree, where they follow each other, an arrow says it. level is 1, or 2 for a group within one. A group
// without rows can't open. attrs are its button's.
export function groupRow(lead, name, count, columnCount, { level = 1, tree = false, open, toggle, ...attrs }) {
  const button = h("button", { class: "table-group-toggle", type: "button", "aria-expanded": String(open), disabled: !count, onclick: toggle, ...attrs }, tree ? icon(open ? "chevron-down" : "chevron-right") : null, groupWords(lead, name, count),
    tree || open || !count ? null : [" ", h("span", { class: "table-group-note" }, "\u00b7 closed", h("span", { class: "table-group-hint" }, ", click to open"))]);
  return h("tr", { class: classes("table-group-row", tree && "table-group-row-in-tree", level === 2 && "table-group-row-level-2") }, h("td", { colspan: String(columnCount) }, button));
}

// The states of a card and of a cell that a board changes by itself, beside dropLineClasses, a line above or below a card.
export const pickedCardClass = "issue-card-picked", draggedCardClass = "issue-card-dragging", takingCellClass = "board-cell-taking";

// What names a column of a board or a lane of it: its name, and how many cards it holds.
const boardWords = (name, count) => [h("span", { class: "board-name" }, name), " ", h("span", { class: "board-count" }, String(count))];
// boardColumn is a Board column, over the cards that share something: on a stop, lead, its icon or its person, then its name
// and how many cards it has. onward draws the way from it to the next one, where its cards go next.
export const boardColumn = (lead, name, count, { onward = false, class: layoutClass, ...attrs } = {}) => h("div", { class: classes("board-column", layoutClass), ...attrs },
  h("span", { class: "board-column-stop" }, lead), onward ? h("span", { class: "board-column-way" }) : null, h("div", { class: "board-column-words" }, boardWords(name, count)));
// boardLane is a Board lane, over a row of cells that it shows while it is open: an arrow that says whether it is, its icon
// or its person, its name, a link where nameLink has an href, and how many cards it has. A press on it, but for that
// link, closes or opens it, which toggle hears. key tells its button and its link from those of other lanes.
export const boardLane = (lead, name, count, { open, toggle, key, nameLink = {}, class: layoutClass, ...attrs }) => h("div", { class: classes("board-lane", layoutClass), ...attrs }, h("div", { class: "board-lane-words" },
  h("button", { class: "board-lane-toggle", type: "button", "aria-expanded": String(open), "aria-label": name, "data-key": key, onclick: toggle }, icon(open ? "chevron-down" : "chevron-right")),
  lead, boardWords(nameLink.href ? h("a", { "data-key": key, ...nameLink }, name) : name, count)));
// boardCell is a Board cell, the cards of a column, or of one lane of it. label names it.
export const boardCell = (cards = [], { label, class: layoutClass, ...attrs } = {}) => h("div", { class: classes("board-cell", layoutClass), role: "group", "aria-label": label, ...attrs }, cards);
// boardNote says in a cell, after the icon glyph names, that its cards load, or that they failed to, over what tries again.
export const boardNote = (glyph, words, { failed = false, action = null } = {}) => h("div", { class: classes("board-note", failed && "board-note-failed") }, icon(glyph), h("div", { class: "board-note-words" }, words, action));

// issueCard is an Issue card, an issue on a board. head are its key, what stands beside it and what copies the key, end what stands across from
// them, and subject its subject line. Under it are the lines that it has: its epic, or how far an epic is (progress), its marks and its
// labels, Pills each, its facts and its branches. person is the avatar of who has it, in the corner, after what says that
// it is being saved while saving holds.
export const issueCard = ({ head, end = null, subject, epic, progress, marks = [], labels = [], facts = [], branches = [], person }, { saving = false, class: layoutClass, ...attrs } = {}) =>
  h("article", { class: classes("issue-card", layoutClass), "aria-busy": saving ? "true" : null, ...attrs },
    head.some(Boolean) || end ? h("div", { class: "issue-card-head" }, head, end ? h("span", { class: "issue-card-end" }, end) : null) : null,
    h("span", { class: "issue-card-subject" }, subject), epic, progress,
    marks.length ? h("div", { class: "issue-card-marks" }, marks) : null,
    labels.length ? h("div", { class: "issue-card-marks" }, labels) : null,
    facts.length ? h("div", { class: "issue-card-facts" }, facts) : null,
    branches.length || person || saving ? h("div", { class: "issue-card-foot" }, h("div", { class: "issue-card-branches" }, branches), saving ? icon("loader-circle", "Saving") : null, person) : null);
// cardFact is a fact of an Issue card, or its epic, after its icon; cardBranch a branch of it, its icon and the link of its
// name; and cardMore says how many branches more it has.
export const cardFact = (lead, words, attrs = {}) => h("span", { class: "issue-card-fact", ...attrs }, lead, h("span", { class: "issue-card-fact-words" }, words));
export const cardBranch = (lead, name) => h("span", { class: "issue-card-branch" }, lead, name);
export const cardMore = (words) => h("span", { class: "issue-card-more" }, words);
