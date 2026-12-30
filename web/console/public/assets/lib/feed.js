// What happened, as a page lists it all: Events on a line (lib/ui/containers.js eventRow) under the name of their day, over
// them what narrows them, a field for their words and a choice, and how many show. An organization's Activity
// (pages/org/activity.js) and the last 24 hours of its agents (pages/org/agents/activity.js) are such lists.

import { h } from "./dom.js";
import { dayName } from "./format.js";
import { eventsOf } from "./ui/containers.js";
import { searchField } from "./ui/forms.js";

// byDay are entries, newest first, as the sections of a feed, one for each day of the viewer's calendar: an entry is an
// event, which happened at its at, and row, how the page draws it, whose data-filter holds its words in lower case.
export const byDay = (entries) => [...Map.groupBy(entries, ({ event }) => dayName(event.at))].map(([name, own]) => ({ name, entries: own }));

// feed are the parts of such a list: the line of what narrows it, its sections, each of a name and entries, untitled for one
// whose name only a screen reader says, and what stands for them where none shows. find is what the field says it finds. picks says
// whether an event is among those the viewer chose, by the control that pickerOf makes, if any, given what to call once they
// chose others. countWords say how many entries show.
export function feed(sections, { find, picks, pickerOf, countWords }) {
  const drawn = sections.map(({ name, entries, untitled = false }) => ({ entries,
    el: h("section", { "aria-label": name }, untitled ? null : h("h2", { class: "feed-day" }, name), eventsOf(entries.map(({ row }) => row), { onLine: true })) }));
  const count = h("span", { class: "filters-count feed-count", role: "status" }), none = h("p", { class: "feed-nothing" }, "No event matches.");
  let typed = "";
  const keep = () => {
    let shownCount = 0;
    for (const { entries, el } of drawn) {
      for (const { event, row } of entries) row.hidden = !row.dataset.filter.includes(typed) || !picks(event);
      const ownCount = entries.filter(({ row }) => !row.hidden).length;
      el.hidden = !ownCount;
      shownCount += ownCount;
    }
    none.hidden = shownCount > 0;
    count.textContent = countWords(shownCount);
  };
  const picker = pickerOf(keep);
  keep();
  return [h("div", { class: "filters" }, searchField(find, (words) => { typed = words.toLowerCase(); keep(); }, { class: "feed-find" }), picker && h("div", { class: "feed-picker" }, picker), count),
    drawn.map(({ el }) => el), none];
}
