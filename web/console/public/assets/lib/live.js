// Lists the Console shows live: it reads a list with its ETag, then asks the REST API again with that ETag and a wait,
// and the API answers once the list changes, or 304 when the wait ends without a change. A tab out of sight stops
// asking until it shows again, and its first ask then answers at once with what changed meanwhile.

import { answer, apiPage, apiPathOf, namingPath } from "./api.js";
import { changeSettled, pause, takingTurns, turnMillis, untilShown, watchLists as watchRead } from "./listchange.js";
import { pageCovered } from "./popovers.js";
import { previewHeaders } from "./preview.js";
import { config, follows } from "./state.js";

export { pause, untilShown };

// readTagged reads the list at the API's path, waiting up to wait seconds for it to differ from the one tag names, and
// answers its data and ETag, or null when it is still the one tag names; signal, when given, abandons the read.
export const readTagged = (path, tag = null, wait = 0, signal = undefined) => namingPath(path, readDiffering(path, tag, wait, signal));
async function readDiffering(path, tag, wait, signal) {
  const headers = { Accept: "application/json", ...previewHeaders() };
  if (tag) headers["If-None-Match"] = tag;
  const query = wait ? (path.includes("?") ? "&" : "?") + "waitSeconds=" + wait : "";
  const r = await fetch(config.restURL + "/v1" + path + query, { credentials: "include", headers, signal });
  if (r.status === 304) return null;
  const etag = r.headers.get("ETag");
  return { data: await answer(r), tag: etag };
}

// readPages reads the first pageCount pages of the list at the API's path, and says whether it has more, and what a page that
// shows them follows (followLists).
export async function readPages(path, pageCount) {
  const pages = [], follow = [];
  let next = path;
  while (next && pages.length < pageCount) {
    const page = await apiPage(next);
    pages.push(page.data);
    follow.push([apiPathOf(next), page.tag]);
    next = page.next;
  }
  return { pages, hasMore: Boolean(next), follow };
}

// pageFilters are the page's filters, its search fields, by their names; the shell may hold a search field of its own.
const pageFilters = () => new Map([...document.querySelectorAll('main.page input[type="search"]')].map((el) => [el.getAttribute("aria-label"), el]));

// keepingFilters draws the page again with draw, keeping what the viewer typed in its filters, and the focus of one: a
// page that follows its lists draws itself again once one changes, which may be while the viewer filters it.
export async function keepingFilters(draw) {
  const olds = [...pageFilters()].map(([name, el]) => ({ name, query: el.value, focused: document.activeElement === el }));
  await draw();
  const filters = pageFilters();
  for (const { name, query, focused } of olds) {
    const filter = filters.get(name);
    if (!filter) continue;
    if (query) {
      filter.value = query;
      filter.dispatchEvent(new Event("input"));
    }
    if (focused) filter.focus();
  }
}

// watchLists is lib/listchange.js's watchLists, asking the API with readTagged.
export const watchLists = (lists, still, signal, options) => watchRead(readTagged, lists, still, signal, options);

// followLists follows the lists a page shows, each a path and the ETag of what the page read, while still answers
// true, and calls changed once one of them changes and the burst of changes it came in is over (lib/listchange.js
// changeSettled), and then stops: a page draws itself again then, reading them
// again and following them anew. A list the viewer may no longer read stops it too, without changed unless options
// say a list gone is a change (watchLists), and so does the Console drawing another page, or the page following anew,
// which abandon the reads in flight. It starts a task later, once the draw that called it has put its elements in the
// page, so that a part of a page may follow what it read before the page that awaits it shows it. A page that its reader
// left before it drew follows nothing, and stops nothing that the page shown follows. A page whose lists may be
// many says how many it asks about at a time, heldCount: then they take turns (lib/listchange.js takingTurns).
export async function followLists(lists, still, onChange, { heldCount = lists.length, ...options } = {}) {
  const stop = new AbortController(), read = lists.length > heldCount ? takingTurns(readTagged, heldCount, turnMillis) : readTagged;
  await new Promise((resolve) => setTimeout(resolve));
  if (!still()) return;
  follows(stop);
  if (await changeSettled(read, lists, still, stop.signal, options) && still()) onChange();
}

// typed are the kinds of the page's fields that take text, its filter aside, and those of its activity, which stays as it is
// while the rest is drawn again (lib/activity.js).
const typed = (el) => !el.closest(".activity-column") && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["search", "checkbox", "radio", "button", "submit", "reset", "hidden"].includes(el.type)));

// writing reports whether the viewer is in the middle of something a draw would lose: any dialog, or a menu of the page,
// open; the focus in one of the page's fields that takes text other than its filter; or such a field holding what the
// viewer typed and hasn't saved, which differs from the value the page drew it with (its defaultValue); or an Editable
// word that shows, by its icon, that what they changed is being saved or was just now (lib/ui/forms.js).
function writing() {
  if (pageCovered() || document.querySelector("main.page .editable-word > .icon")) return true;
  const el = document.activeElement;
  if (el && el.closest("main.page") && (el.isContentEditable || el.tagName === "SELECT" || typed(el))) return true;
  return [...document.querySelectorAll("main.page input, main.page textarea")].some((f) => typed(f) && !f.disabled && f.value !== f.defaultValue);
}

// drawAgain draws a page again with draw once a list it follows changed, keeping what the viewer typed in its filters,
// once the viewer is no longer writing in it (writing); a draw that fails leaves the page as it was and is tried again
// a second later, then longer, while still answers true.
export async function drawAgain(draw, still) {
  let delay = 1000;
  while (still()) {
    while (writing() && still()) await new Promise((resolve) => setTimeout(resolve, 1000));
    if (!still()) return;
    try {
      await keepingFilters(draw);
      return;
    } catch {
      delay = await pause(delay);
    }
  }
}
