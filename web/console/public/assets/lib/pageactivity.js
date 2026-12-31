// What a page with an activity at its right (lib/activity.js) has beside it, whatever the page is about.

import { h } from "./dom.js";
import { replaceKeeping } from "./keepstate.js";
import { segmentedControl } from "./ui/actions.js";

// pageActivity is where a page has the activity of what it is about, el, an activityColumn (lib/ui/activity.js): at its right, or,
// in a window with no room for both, where pageTabs say so, in the place of its details (lib/shell.css).
export const pageActivity = (el) => h("div", { class: "page-activity" }, el);

// pageTabs are Details and Activity, of which a window with no room for both shows one (lib/shell.css): el, which goes right
// under the page's title, show(part), which shows one of them, and count(entryCount), which says how much is in the activity.
export function pageTabs() {
  const el = h("div", { class: "activity-tabs" });
  let entryCount;
  const show = (part) => {
    el.dataset.part = part;
    replaceKeeping(el, [segmentedControl("Show", [{ value: "details", words: "Details" }, { value: "activity", words: "Activity", count: entryCount }], part, (picked) => { el.dataset.part = picked; })]);
  };
  show("details");
  return { el, show, count: (count) => {
    if (count === entryCount) return;
    entryCount = count;
    show(el.dataset.part);
  } };
}
