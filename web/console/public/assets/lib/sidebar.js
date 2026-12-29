// The app shell's sidebar (App/Sidebar): the logo, which opens the Console's home, the organization's
// places, the switcher between the viewer's organizations, and Settings at its foot. No list here names a page: each
// place is an organization page whose module's nav puts it there (lib/assets.js), and a section's five sub items are
// those the viewer opened last in this browser, topped up from the section's own items, in the order its nav names
// (itemOrder) when it names one, unless its nav names a
// windowItemCount: then it shows its items in their own order, that many around the one the page shows, with More...
// rows (lib/subwindow.js). The sidebar follows the lists its sections read, across pages, and draws a section again
// once its list changes (lib/live.js).

import { orgPages } from "./assets.js";
import { logo, mark } from "./brand.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { watchLists } from "./live.js";
import { popover } from "./menu.js";
import { busyUntil } from "./reads.js";
import { go } from "./router.js";
import { onSectionChange, readSection, sectionEntry, subItems, visitsChanged } from "./sections.js";
import { base, me, orgs } from "./state.js";
import { issueStatusIcon } from "./statusicons.js";
import { plainSubject, subjectLine } from "./subjectline.js";
import { revealedRange, shownRange } from "./subwindow.js";
import { iconButton } from "./ui/actions.js";
import { agentAvatar } from "./ui/people.js";

// watching stops the followers of the sections the sidebar follows, by the organization's slug and the section's part.
const watching = new Map();
// shownRanges holds the part of its items each section that shows a window of them showed last, { start, end }, by
// the organization's slug and the section's part, so opening one of them, or another page, keeps the window in place.
const shownRanges = new Map();
// drawn is the slug of the organization whose sidebar was drawn last, so a section read for another starts no follower.
let drawn = "";
// sectionElements are the sections of that sidebar, by their part.
const sectionElements = new Map();
// railKey is where this browser keeps whether the viewer collapsed the sidebar to its rail: "collapsed" or "expanded".
const railKey = "cobranch.sidebar";

// current is whether a link's path is the page shown, or a page under it unless exact, with every parameter its query
// names.
function current(href, exact = false) {
  const link = new URL(href, location.origin);
  const params = new URLSearchParams(location.search);
  return (location.pathname === link.pathname || (!exact && location.pathname.startsWith(link.pathname + "/"))) && [...link.searchParams].every(([k, v]) => params.get(k) === v);
}

// subItem is a section's row (Nav/Sub item): its leading icon, Status icon or an agent's avatar, its label, its
// status dot, and a small icon after the dot for an item with a badge (a repository's visibility, which badgeLabel
// names). The dot pulses while what the row names is working (Pulsing). An issue's label holds its subject line,
// which renders.
export function subItem(i) {
  const glyph = i.avatar === "agent" ? agentAvatar(i.label, { class: "nav-sub-item-avatar" }) : i.statusIcon ? issueStatusIcon(i.statusIcon) : icon(i.icon || "circle");
  const label = i.subject ? subjectLine(i.label, "small") : i.label;
  return h("a", { class: "nav-sub-item", href: i.href, "data-nav": "", "aria-current": current(i.href, i.exact) ? "page" : null, title: i.title || (i.subject ? plainSubject(i.label) : i.label) },
    glyph, h(i.code ? "code" : "span", { class: "nav-sub-item-label" }, label),
    i.dot ? h("span", { class: "nav-sub-item-dot tone-" + i.dot + (i.pulsing ? " nav-sub-item-dot-pulsing" : ""), role: "img", "aria-label": i.dotLabel || null }) : null,
    i.badge ? h("span", { class: "nav-sub-item-badge", role: "img", "aria-label": i.badgeLabel || null }, icon(i.badge)) : null);
}

// moreItem is the row at either end of a section's window (Nav/Sub item, State=More) that shows more of its items.
const moreItem = (onclick) => h("button", { class: "nav-sub-item", type: "button", onclick },
  icon("ellipsis"), h("span", { class: "nav-sub-item-label" }, "More..."));

// windowItems are the rows of a section that shows a window of its items, as many as entry's windowItemCount: those of
// its shownRange, between a More... row at each end beyond which there are more, which reveals more of them that way
// and moves the focus to the one it reveals next to the row.
function windowItems(org, part, section, entry) {
  const key = org.slug + "/" + part;
  const items = entry.items;
  const range = shownRange(items.length, items.findIndex((i) => current(i.href)), shownRanges.get(key), entry.windowItemCount);
  shownRanges.set(key, range);
  const reveal = (before) => () => {
    shownRanges.set(key, revealedRange(items.length, range, entry.windowItemCount, before));
    drawItems(org, part, section);
    const first = items[before ? range.start - 1 : range.end];
    [...section.querySelectorAll("a.nav-sub-item")].find((a) => a.getAttribute("href") === first.href)?.focus();
  };
  return [range.start > 0 ? moreItem(reveal(true)) : null, ...items.slice(range.start, range.end).map(subItem),
    range.end < items.length ? moreItem(reveal(false)) : null].filter(Boolean);
}

// placeFlyout keeps the top of the section an event reached, as the window shows it, for the section's menu on the rail.
const placeFlyout = (e) => e.currentTarget.style.setProperty("--nav-flyout-top", e.currentTarget.getBoundingClientRect().top + "px");

// working says whether any of a section's items, as its entry holds them, is working, which shows its Working dot.
export const working = (entry) => !!entry && entry.items.some((i) => i.pulsing);

// drawItems draws a section's sub items, and its count when its items know it. On the rail, the section's icon carries
// a pulsing dot while any of its items is working.
function drawItems(org, part, section) {
  const entry = sectionEntry(org, part)?.value;
  for (const count of section.querySelectorAll(".nav-item-count")) {
    count.textContent = entry && entry.count !== undefined && entry.count !== null ? String(entry.count) : "";
  }
  const dot = section.querySelector(".nav-item-dot");
  if (dot) dot.hidden = !working(entry);
  const rows = entry && entry.windowItemCount ? windowItems(org, part, section, entry) : subItems(org, part).map(subItem);
  section.querySelector(".nav-sub-items").replaceChildren(...(entry?.leading || []).map(subItem), ...rows);
}

// A section the sidebar shows draws its items again at once when they change.
onSectionChange((org, part) => {
  if (org.slug === drawn && sectionElements.has(part)) drawItems(org, part, sectionElements.get(part));
});

// followed is the lists a section read, none once its read failed: the next page reads and follows it again.
function followed(org, part) {
  const entry = sectionEntry(org, part);
  return entry && !entry.failed && entry.value ? entry.value.follow : [];
}

// stopWatching stops following the sections of every organization but the one whose slug is kept.
function stopWatching(keptOrgSlug) {
  for (const [key, stop] of watching) {
    if (key.startsWith(keptOrgSlug + "/")) continue;
    stop.abort();
    watching.delete(key);
  }
}

// watch follows the lists a section of org's sidebar read, across pages, and reads the section again once one of them
// changes, until the sidebar draws another organization; a section whose lists the viewer may no longer read, or that
// read none it can follow, stops, and the next page that draws it follows it anew. With anew, it stops following the
// lists the section read before, and follows those it read last.
async function watch(org, part, anew = false) {
  const key = org.slug + "/" + part;
  stopWatching(org.slug);
  if (watching.has(key) && !anew) return;
  watching.get(key)?.abort();
  const stop = new AbortController();
  watching.set(key, stop);
  while (!stop.signal.aborted && await watchLists(followed(org, part), () => true, stop.signal)) await readSection(org, part, true);
  if (watching.get(key) === stop) watching.delete(key);
}

// navItem is one of the sidebar's places (Nav item): its icon, its label and, for a section, its count. On the rail
// (Nav/Rail item) it shows its icon alone, and a section's carries its Working dot, in the tone its nav names (info
// unless it names another), while one of its items is working.
export const navItem = (org, part, m, selected) => h("a", { class: "nav-item", href: base + org.slug + (part ? "/" + part : ""), "data-nav": "", "aria-current": selected ? "page" : null, title: m.nav.label },
  icon(m.nav.icon || "circle"), h("span", { class: "nav-item-label" }, m.nav.label), m.nav.items ? h("span", { class: "nav-item-count" }) : null,
  m.nav.items ? h("span", { class: "nav-item-dot nav-sub-item-dot nav-sub-item-dot-pulsing tone-" + (m.nav.workingTone || "info"), hidden: true, role: "img", "aria-label": "Working" }) : null);

// railed is whether the viewer collapsed the sidebar to its rail in this browser.
export function railed() {
  try {
    return localStorage.getItem(railKey) === "collapsed";
  } catch {
    return false;
  }
}

// logoRow is the sidebar's top row: the logo, which opens the Console's home, and Collapse sidebar after it. On the
// rail it shows the mark alone, and hovering the row shows Expand sidebar in the mark's place. Both buttons set
// whether aside, the sidebar, shows as its rail, and this browser keeps which.
export function logoRow(aside) {
  const set = (collapsed, focus) => () => {
    aside.classList.toggle("app-sidebar-rail", collapsed);
    try {
      localStorage.setItem(railKey, collapsed ? "collapsed" : "expanded");
    } catch { /* a convenience: the next page shows the sidebar whole */ }
    // The button that undoes it takes the focus, so the keyboard stays where it was.
    focus().focus();
  };
  const collapse = iconButton("panel-left-close", "Collapse sidebar", { class: "app-sidebar-collapse", onclick: set(true, () => expand) });
  const expand = iconButton("panel-left-open", "Expand sidebar", { class: "app-sidebar-expand", onclick: set(false, () => collapse) });
  return h("div", { class: "app-sidebar-logo-row" },
    h("a", { class: "app-sidebar-logo", href: base, "data-nav": "", "aria-label": "Cobranch: home" },
      h("span", { class: "app-sidebar-logo-full" }, logo()), h("span", { class: "app-sidebar-logo-mark" }, mark())),
    collapse, expand);
}

// orgMark is an organization's mark: the first letter of its name, on ink.
export const orgMark = (org) => h("span", { class: "app-org-mark", "aria-hidden": "true" }, (org.name.trim()[0] || "?").toUpperCase());

// switcher opens a menu above it of the viewer's organizations, under its caption, the one shown checked, and the
// page that creates or joins one. A signed-out visitor has none of their own: the organization they visit shows in its
// place, as a row that opens nothing.
function switcher(org) {
  if (!me) return h("div", { class: "app-org-switcher app-org-visited", title: org.name }, orgMark(org), h("span", { class: "app-org-name" }, org.name));
  const button = h("button", { class: "app-org-switcher", type: "button", "aria-haspopup": "menu", "aria-label": "Switch organization", title: org.name },
    orgMark(org), h("span", { class: "app-org-name" }, org.name), icon("chevron-down"));
  button.addEventListener("click", () => popover(button, "above", (close) => [
    h("div", { class: "app-org-menu-heading", "aria-hidden": "true" }, "Switch organization"),
    ...orgs.map((o) => h("button", { class: "menu-item", type: "button", role: "menuitemradio", "aria-checked": String(o.slug === org.slug),
      onclick: () => { close(); if (o.slug !== org.slug) go("/" + o.slug); } }, h("span", {}, o.name))),
    h("hr", { class: "menu-divider" }),
    h("button", { class: "menu-item", type: "button", role: "menuitem", onclick: () => { close(); go("/new"); } }, icon("plus"), h("span", {}, "Create or join an organization")),
  ], "app-org-menu"));
  return button;
}

// sidebar draws the sidebar of org, which the viewer may act in with can, where the page shown is the organization's
// part (its page part, or the part of the page it shows under; "repos" for a repository's): the places its pages'
// modules name, in their order, each section with a divider before the first and its sub items, then the switcher and
// the places at the foot.
export function sidebar(org, can, part) {
  drawn = org.slug;
  sectionElements.clear();
  const places = [...orgPages].filter(([, m]) => m.nav && !m.nav.under && (!m.allowed || m.allowed(can, "", org))).sort(([, a], [, b]) => a.nav.order - b.nav.order);
  const nav = h("nav", { class: "app-sidebar-nav", "aria-label": org.name });
  let divided = false;
  const reads = [];
  let settled = true;
  for (const [p, m] of places.filter(([, m]) => m.nav.place !== "foot")) {
    if (m.nav.items && !divided) {
      nav.append(h("hr", { class: "app-sidebar-divider" }));
      divided = true;
    }
    if (!m.nav.items) {
      nav.append(navItem(org, p, m, p === part));
      continue;
    }
    // On the rail, hovering the section, or moving the focus into it, opens its rows beside it: the section's Nav item,
    // then its sub items. The menu is fixed, so it takes the section's top from where the rail has scrolled it.
    const section = h("div", { class: "app-sidebar-section", onmouseenter: placeFlyout, onfocusin: placeFlyout },
      navItem(org, p, m, p === part),
      h("div", { class: "nav-flyout" }, h("div", { class: "nav-flyout-menu" }, h("div", { class: "nav-flyout-heading" }, navItem(org, p, m, false)),
        h("div", { class: "nav-sub-items" }))));
    nav.append(section);
    sectionElements.set(p, section);
    settled &&= !!sectionEntry(org, p)?.settled;
    drawItems(org, p, section);
    const anew = visitsChanged(org, p);
    const reading = readSection(org, p, anew);
    reads.push(reading);
    reading.then(() => drawn === org.slug && watch(org, p, anew));
  }
  // Until every section settled once, the sidebar hides its places, so it draws them once, as they are, rather
  // than one set of items and then another.
  busyUntil(nav, settled, reads);
  const foot = places.filter(([, m]) => m.nav.place === "foot").map(([p, m]) => navItem(org, p, m, p === part));
  const aside = h("aside", { class: "app-sidebar" + (railed() ? " app-sidebar-rail" : "") });
  aside.append(logoRow(aside), h("hr", { class: "app-sidebar-divider" }), nav, h("div", { class: "app-sidebar-flex" }),
    h("hr", { class: "app-sidebar-divider" }), switcher(org), h("hr", { class: "app-sidebar-divider" }), ...foot,
    h("p", { class: "app-sidebar-credit" }, "Cobranch is a Kfirs project"));
  return aside;
}

// bareSidebar is the sidebar of a viewer in no organization yet: the logo, and the page that creates or joins one, for
// a viewer who signed in.
export function bareSidebar() {
  drawn = "";
  stopWatching("");
  return h("aside", { class: "app-sidebar" },
    h("div", { class: "app-sidebar-logo-row" }, h("a", { class: "app-sidebar-logo", href: base, "data-nav": "", "aria-label": "Cobranch: home" }, logo())),
    h("hr", { class: "app-sidebar-divider" }),
    me ? h("nav", { class: "app-sidebar-nav", "aria-label": "Cobranch" }, h("a", { class: "nav-item", href: base + "new", "data-nav": "" }, icon("plus"), h("span", { class: "nav-item-label" }, "Create or join an organization"))) : null,
    h("div", { class: "app-sidebar-flex" }), h("p", { class: "app-sidebar-credit" }, "Cobranch is a Kfirs project"));
}
