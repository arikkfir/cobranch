// An organization's sections: the pages whose modules' nav has items (Issues, Repositories, Agents, Artifacts), each
// with the items it holds, as read last, and those the viewer opened last in this browser. The sidebar draws them
// (lib/sidebar.js), and hears of each change (onSectionChange); a page that shows an item says so here (remember), and
// one that changed what a section lists has it read again (readSectionAgain), whether anything draws it or not.
//
// It draws nothing, so its tests run in Node (web/console/tests/sections.test.js).

import { orgPages } from "./assets.js";
import { readStore } from "./reads.js";

// subItemCount is how many sub items a section shows.
const subItemCount = 5;
// freshMillis is how long a section's items stay as they were read last, in milliseconds, before whoever shows it reads
// them again.
const freshMillis = 60000;
// sections holds each section as read last, by the organization's slug and the section's part.
const sections = readStore(freshMillis);
const sectionKey = (org, part) => org.slug + "/" + part;
// listeners are called with the organization and the part of each section that changes.
const listeners = new Set();
const tellChange = (org, part) => listeners.forEach((f) => f(org, part));

// onSectionChange calls f(org, part) whenever what a section shows changes: its items were read again, or the viewer
// opened one of them.
export function onSectionChange(f) {
  listeners.add(f);
}

// sectionEntry is a section as read last (lib/reads.js): its value, what the section holds (readSection), whether a read
// of it settled yet, and whether the newest failed; undefined before the first.
export const sectionEntry = (org, part) => sections.entry(sectionKey(org, part));

// recentKey is where this browser keeps the items of an organization's section the viewer opened last.
const recentKey = (org, part) => "cobranch.recent." + org.id + "." + part;

// recent is the items of an organization's section the viewer opened last in this browser, the last first.
function recent(org, part) {
  try {
    const list = JSON.parse(localStorage.getItem(recentKey(org, part)) || "[]");
    return Array.isArray(list) ? list.filter((i) => i && typeof i.key === "string" && typeof i.href === "string") : [];
  } catch {
    return [];
  }
}

// remember puts item, a sub item of an organization's section (the page part that opens the section: "issues",
// "agents"), first among those its viewer opened last, as a page that shows the item does: an issue's, an agent's. An
// item is { key, label, href, code, icon }, with avatar "agent" for an agent's, or with statusIcon, a status to lead
// with as its Status icon (lib/statusicons.js), for an issue's.
export function remember(org, part, item) {
  const list = [item, ...recent(org, part).filter((i) => i.key !== item.key)].slice(0, subItemCount * 2);
  try {
    localStorage.setItem(recentKey(org, part), JSON.stringify(list));
  } catch { /* a convenience: the section shows its own items instead */ }
  tellChange(org, part);
}

// subItems are the five sub items a section shows (subItemsOf).
export const subItems = (org, part) => subItemsOf(sectionEntry(org, part)?.value, recent(org, part));

// subItemsOf are the five sub items of a section whose read entry holds, where the viewer opened visited last, the
// last first: those visited, as the section's items have them now, then the section's items. A section whose nav
// orders its items (itemOrder) sorts them all that way, and the order of visits breaks a tie. A section whose items
// are all of them (whole), or that looked for those visited (sought), drops what the viewer opened that is gone; one
// that reads only its newest keeps them.
export function subItemsOf(entry, visited) {
  const items = entry ? entry.items : [];
  const byKey = new Map(items.map((i) => [i.key, i]));
  const gone = (i) => !!entry && (entry.whole || !!entry.sought?.includes(i.key)) && !byKey.has(i.key);
  const recentItems = visited.filter((i) => !gone(i)).map((i) => byKey.get(i.key) || i);
  const keys = new Set(recentItems.map((i) => i.key));
  const listed = [...recentItems, ...items.filter((i) => !keys.has(i.key))];
  return (entry?.itemOrder ? listed.toSorted(entry.itemOrder) : listed).slice(0, subItemCount);
}

// visitsChanged is whether the viewer opened an item of a section that its last read didn't look for, in a section
// that looks for those the viewer opened (sought). Whoever shows the section reads it again then.
export function visitsChanged(org, part) {
  const sought = sectionEntry(org, part)?.value?.sought;
  if (!sought) return false;
  const keys = recent(org, part).map((i) => i.key);
  return keys.length !== sought.length || keys.some((k) => !sought.includes(k));
}

// readSection reads a section's items from its module's nav.items, unless they were read less than a minute ago and
// again is false; a section that fails to read keeps those it had. It answers once they arrived, or the read failed,
// the read started before included. nav.items takes the keys of the items the viewer opened last (visited) and whether
// to read its lists anew (again), and answers the items, their count, whether they are all of them (whole), the keys of
// those visited it looked for (sought), when it looks for them, the lists they came from (follow), each an API path and
// the ETag of what it read, and the items it always shows before the five (leading), such as the views of Issues;
// nav.windowItemCount, when there is one, how many of them the section shows around the one the page shows, and
// nav.itemOrder, when there is one, how it orders its sub items, as a comparison of two.
export function readSection(org, part, again = false) {
  const { nav } = orgPages.get(part);
  const load = async () => {
    const r = await nav.items({ org, visited: recent(org, part).map((i) => i.key), again });
    return { items: r.items, leading: r.leading || [], count: r.count, whole: !!r.whole, sought: r.sought, follow: r.follow || [], windowItemCount: nav.windowItemCount,
      itemOrder: nav.itemOrder };
  };
  return sections.read(sectionKey(org, part), load, again, () => tellChange(org, part));
}

// readSectionAgain reads an organization's section again, as a page does once the viewer changed what it lists, such as
// the views they pinned under Issues.
export function readSectionAgain(org, part) {
  if (orgPages.get(part)?.nav?.items) readSection(org, part, true);
}
