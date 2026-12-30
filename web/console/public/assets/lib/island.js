// What the shell's island holds, and on a phone its header and its bar (lib/ui/shell.js draws them, lib/layout.js places
// them): an organization's places, each with a menu of its latest, and the menus of the organization and of the viewer.
// No list here names a page: a place is an organization page, or one under it, whose module's nav puts it there
// (lib/assets.js), and nav.rows draws the menu of a page of its own.
//
// Nothing here follows a list while its menu is closed. The menu of a place reads its section as it opens, shows what it
// had meanwhile, and follows one list until it closes (lib/sections.js), so that the shell never holds more than two
// requests: that one, and the viewer's organizations (lib/orgs.js).

import { orgPages, tabPages } from "./assets.js";
import { credit } from "./brand.js";
import { signOut, themeSwitch } from "./layout.js";
import { monthOf, readMonth } from "./month.js";
import { visiting } from "./organization.js";
import { followSection, latestItems, sectionEntry } from "./sections.js";
import { base, me, orgs, publicAccess, shownAddress } from "./state.js";
import { menuDivider, menuHeading, menuItem, menuNote } from "./ui/overlay.js";
import { latestRows, menuSetting, organizationChoice } from "./ui/shell.js";

// isShown is whether the page at href shows, or one under it unless exact, with every parameter that href names.
function isShown(href, exact) {
  const { pathname, searchParams } = new URL(href, location.origin), params = new URLSearchParams(location.search);
  return (location.pathname === pathname || (!exact && location.pathname.startsWith(pathname + "/"))) && [...searchParams].every(([name, value]) => params.get(name) === value);
}

// leadsTo are the attributes of a menu's row that leads to the page at href, current while that page shows, or one under
// it unless exact.
export const leadsTo = (href, { exact = false } = {}) => ({ href, "data-nav": "", "aria-current": isShown(href, exact) ? "page" : null });

// openMenu is the menu open now of those that read something: its key, and what stops what it reads.
let openMenu = null;

// readingMenu is what opens the menu at key, one of each kind of an organization, whose rows draw answers: read starts to
// read what they need as it opens, given what draws them again and the signal that stops it, which aborts as it closes.
function readingMenu(key, read, draw) {
  return {
    rows: (redraw) => {
      if (openMenu?.key !== key) {
        openMenu?.stop.abort();
        openMenu = { key, stop: new AbortController() };
        read(redraw, openMenu.stop.signal);
      }
      return draw(redraw, openMenu.stop.signal);
    },
    onClose: () => {
      if (openMenu?.key !== key) return; // the next one opens before this one closes
      openMenu.stop.abort();
      openMenu = null;
    },
  };
}

// placeMenu is the menu of the place at href, org's page part, where the viewer acts with can. One whose rows say
// something of the month (nav.monthShown) reads it beside its section, which shows without waiting for it.
function placeMenu(org, can, part, href) {
  const { nav } = orgPages.get(part);
  const read = (redraw, signal) => {
    if (nav.monthShown) readMonth(org).then(redraw);
    followSection(org, part, redraw, signal);
  };
  return readingMenu(org.slug + "/" + part, read, (redraw, signal) => {
    const { value, failed, reading } = sectionEntry(org, part);
    // latest is what the menu holds of its latest: a row, which draw answers, for each, or what stands in their place.
    const latest = (draw, { heading, nothing }) => latestRows(nav.label.toLowerCase(), latestItems(org, part).map(draw),
      { heading, nothing, state: value ? "read" : failed && !reading ? "failed" : "loading", readAgain: () => { read(redraw, signal); redraw(); } });
    return nav.rows({ org, can, href, read: value, latest });
  });
}

// organizationMenu is the menu of org's name: the viewer's organizations, org checked, then those of its places that stand
// here, its members, and the way to create or join another.
function organizationMenu(org, places) {
  const isMember = !visiting(org), membersHref = base + org.slug + "/settings/members", hrefs = [...places.map(({ href }) => href), membersHref];
  // A page here may be under another's address, as its members are under its Settings: only the nearest row is current.
  const current = () => hrefs.filter((href) => isShown(href)).sort((a, b) => b.length - a.length)[0];
  const row = (name, glyph, href, attrs) => menuItem(name, { glyph, href, "data-nav": "", "aria-current": href === current() ? "page" : null, ...attrs });
  const read = (redraw) => { if (isMember) readMonth(org).then(redraw); };
  return readingMenu(org.slug, read, () => [
    orgs.map((o) => organizationChoice(o.name, { current: o.slug === org.slug, href: base + o.slug, "data-nav": "" })), menuDivider(),
    isMember ? [places.map(({ name, glyph, href }) => row(name, glyph, href)), row("Members", "users", membersHref, { tail: monthOf(org)?.members }), menuDivider()] : null,
    newOrganization()]);
}
const newOrganization = () => menuItem("Create or join an organization", { glyph: "plus", ...leadsTo(base + "new") });

// viewerRows are the rows of the avatar's menu: who is signed in, what is theirs, the theme, signing out, and the credit, which whoever
// is signed out reads at the foot of the page (lib/layout.js).
const viewerRows = () => [
  menuHeading([me.displayName, me.emails?.[0]?.email].filter(Boolean).join(" · ")),
  menuItem("Account", { glyph: "user", ...leadsTo(base + "settings", { exact: true }) }),
  menuItem("Connected apps", { glyph: "plug", ...leadsTo(base + "settings/connected-apps") }),
  menuItem("SSH keys", { glyph: "key-round", ...leadsTo(base + "settings/ssh-keys") }),
  menuItem("Preferences", { glyph: "settings", ...leadsTo(base + "settings/preferences") }),
  menuDivider(), menuSetting("Theme", themeSwitch({ size: "s", isNamed: false })), menuDivider(),
  menuItem("Your page", { glyph: "user", tail: "@" + me.username, ...leadsTo(base + "@" + me.username) }),
  menuItem("Sign out", { glyph: "log-out", onclick: signOut }),
  menuDivider(), menuNote(credit),
];

// signInHref is where a signed-out visitor's Sign in goes: the sign-in page, which returns to the page they read.
const signInHref = () => base + "sign-in?" + new URLSearchParams({ return: shownAddress() });
// viewer is who sees the shell: their name and their menu, or, signed out, Sign in, whose press reads the address again,
// since a page changes its own as its visitor filters it or picks a line of a file.
const viewer = () => (me ? { name: me.displayName, rows: viewerRows } : { signInHref: signInHref(), onSignIn: (e) => { e.currentTarget.href = signInHref(); } });

// placesOf are org's places that the viewer, who acts with can, may see, in the order that their pages' nav names: each
// with its page part, what the island draws of it, and when the organization's menu holds it in the island's stead
// (nav.inMenu): "always", or on a "phone", whose bar has no room for it. A visitor's repositories are at the
// organization's own address (lib/organization.js).
function placesOf(org, can) {
  return [...orgPages, ...pagesUnder()].filter(([, m]) => m.nav && (!m.allowed || m.allowed(can, "", org))).sort(([, a], [, b]) => a.nav.order - b.nav.order).map(([part, { nav }]) => {
    const href = base + org.slug + (part && !(part === "repos" && visiting(org)) ? "/" + part : "");
    return { part, inMenu: nav.inMenu, name: nav.label, glyph: nav.icon, href, ...(nav.rows ? placeMenu(org, can, part, href) : {}) };
  });
}

// pagesUnder are the pages under those of an organization, by their addresses, such as activity/month.
const pagesUnder = () => [...tabPages].filter(([dir]) => dir.startsWith("org/")).flatMap(([dir, tabs]) => [...tabs].map(([part, m]) => [dir.slice("org/".length) + "/" + part, m]));

// openPlace is the one place of whoever is in no organization, and visits none: the home, by what is public there, or by its
// own name where the installation shows nothing to anyone.
const openPlace = () => ({ part: null, ...(publicAccess ? { name: "In the open", glyph: "globe" } : { name: "Home", glyph: "house" }), backTo: "the home", href: base });

// shellOf is what the island and a phone's header and bar hold for org, where the viewer acts with can, or for no
// organization: each its organization and its places, and the viewer.
export function shellOf(org, can) {
  const shell = (organization, places) => ({ organization, places, viewer: viewer() });
  if (!org) {
    const nowhere = shell({ name: "Cobranch", ...(me ? { rows: newOrganization } : {}) }, [openPlace()]);
    return { island: nowhere, phone: nowhere };
  }
  const places = placesOf(org, can);
  const holding = (isInMenu) => shell({ name: org.name, ...(me ? organizationMenu(org, places.filter(isInMenu)) : {}) }, places.filter((place) => !isInMenu(place)));
  return { island: holding(({ inMenu }) => inMenu === "always"), phone: holding(({ inMenu }) => Boolean(inMenu)) };
}

// currentHref is the address of the one of places, of org or of no organization, that the address shown is in, if any: its
// own page or one under it, and for a repository's page and New repository, the repositories.
export function currentHref(places, org) {
  const [slug, page = ""] = location.pathname.slice(base.length).split("/");
  if (!org) return slug ? null : base;
  if (slug !== org.slug) return null;
  const isRepositories = page ? page === "new" || !orgPages.has(page) : visiting(org); // every address that is no page's is a repository's
  const part = isRepositories ? "repos" : page;
  return places.find((place) => place.part === part)?.href ?? null;
}
