// What the menus of the island's places hold (lib/island.js): the latest of each of an organization's sections, the pages
// whose modules' nav has items (Issues, Repositories, Agents, Artifacts), as read last, and those the viewer opened last in
// this browser. A menu reads its section as it opens, and follows it while it is open (followSection). A page that shows an
// item says so here (remember), and one that changed what a section lists has it read again (readSection), so that the menu
// shows it at once.
//
// It draws nothing, so its tests run in Node (web/console/tests/sections.test.js).

import { orgPages } from "./assets.js";
import { watchLists } from "./live.js";
import { readStore } from "./reads.js";

// latestCount is how many of its latest a section shows, unless its nav says otherwise.
const latestCount = 5;
// sections holds each section as read last, by the organization's slug and the section's part. No read is fresh enough
// for the next: a menu reads its section each time it opens.
const sections = readStore(0);
const sectionKey = (org, part) => org.slug + "/" + part;

// sectionEntry is a section as read last (lib/reads.js): its value, what its nav's items answered, whether the newest read
// failed, and the read in flight; undefined before the first.
export const sectionEntry = (org, part) => sections.entry(sectionKey(org, part));

// recentKey is where this browser keeps the items of an organization's section the viewer opened last. Its 2 keeps out
// what the sidebar kept under "cobranch.recent.", items of another shape that the menus' rows can't draw.
const recentKey = (org, part) => "cobranch.recent.2." + org.id + "." + part;

// recent is the items of an organization's section the viewer opened last in this browser, the last first.
function recent(org, part) {
  try {
    const list = JSON.parse(localStorage.getItem(recentKey(org, part)) || "[]");
    return Array.isArray(list) ? list.filter((i) => i && typeof i.key === "string" && typeof i.href === "string") : [];
  } catch {
    return [];
  }
}

// remember puts item, one of an organization's section (the page part that opens the section: "issues", "agents"), first
// among those its viewer opened last, as a page that shows the item does. An item is { key, label, href }, with what else
// its section's rows draw.
export function remember(org, part, item) {
  const list = [item, ...recent(org, part).filter((i) => i.key !== item.key)].slice(0, latestCount * 2);
  try {
    localStorage.setItem(recentKey(org, part), JSON.stringify(list));
  } catch { /* a convenience: the section shows its own items instead */ }
}

// openedKeys are the keys of the items of an organization's section that the viewer opened last in this browser, the last
// first.
export const openedKeys = (org, part) => recent(org, part).map((i) => i.key);

// latestItems are the items a section shows (latestOf).
export const latestItems = (org, part) => latestOf(sectionEntry(org, part)?.value, recent(org, part), orgPages.get(part).nav);

// latestOf are the latest of a section, whose nav's items answered read, where the viewer opened visited last, the last
// first: those visited, as the section has them now, then the section's own. nav.itemOrder, when there is one, sorts them
// all, and the order of visits breaks a tie, and nav.shownCount is how many show, five unless it says. A section that read
// all it has (whole), or that looked for those visited (sought), drops what the viewer opened that is gone; one that reads
// only its newest keeps them.
export function latestOf(read, visited, { itemOrder, shownCount = latestCount } = {}) {
  const items = read ? read.items : [];
  const byKey = new Map(items.map((i) => [i.key, i]));
  const gone = (i) => !!read && (read.whole || !!read.sought?.includes(i.key)) && !byKey.has(i.key);
  const visitedItems = visited.filter((i) => !gone(i)).map((i) => byKey.get(i.key) || i);
  const keys = new Set(visitedItems.map((i) => i.key));
  const listed = [...visitedItems, ...items.filter((i) => !keys.has(i.key))];
  return (itemOrder ? listed.toSorted(itemOrder) : listed).slice(0, shownCount);
}

// readSection reads a section with its nav's items, and answers once it did or failed to, which keeps what it had.
// nav.items takes the organization and the keys of the items the viewer opened last (visited), and answers the items,
// whether they are all of them (whole), the keys of those visited that it looked for (sought), when it looks for them, the
// one list that a menu follows (follow), its path in the API and the ETag of what it read, the one whose change means that
// the others may have changed too, and what else its rows draw.
export function readSection(org, part) {
  const visited = openedKeys(org, part);
  return sections.read(sectionKey(org, part), () => orgPages.get(part).nav.items({ org, visited }));
}

// followSection reads a section, and again each time the list it follows changes, until signal aborts, and calls changed
// once each read has answered or failed. One that failed, or that read no list with an ETag, follows nothing.
export async function followSection(org, part, changed, signal) {
  const follow = () => { const { failed, value } = sectionEntry(org, part); return failed || !value.follow ? [] : [value.follow]; };
  do {
    await readSection(org, part);
    if (signal.aborted) return;
    changed();
  } while (await watchLists(follow(), () => true, signal));
}
