// Getting around, as Figma's Components page draws it (ui/shell.css): the Island with its menus, the Crumbs, and on a phone
// the Phone header and the Phone bar. The shell draws them here, so a change to their markup is one change. They draw what
// they are given and know no page: lib/menu.js says how a menu opens, and the shell what its rows are.
//
// The island and the phone's bars stand as the page changes. Each builder answers el, and show, which tells it what holds
// now. An organization is { name, rows }, without rows where it opens no menu, as for a visitor. A place is { name, href,
// glyph, rows }, a link to its page whose menu opens beside it, or without rows a link alone. A viewer is { name, rows },
// or, signed out, { signInHref }. Every rows answers a menu's rows as it opens, and is given what has it asked again while
// the menu is open, for rows that are read meanwhile; onClose beside it hears the menu close.

import { mark } from "../brand.js";
import { h } from "../dom.js";
import { icon } from "../icons.js";
import { ghostButton, iconButton, primaryButton, valueButton } from "./actions.js";
import { cutWords } from "./containers.js";
import { menu, menuButton, menuItem, menuNote, moreButton } from "./overlay.js";
import { agentAvatar, initialsOf, personAvatar } from "./people.js";
import { statusWord } from "./status.js";

// opening is how the island's menus open: on a hover too, 12 under the name, and at most 480 high. placeOpening is how a
// place's does: centred on its name, and an Island menu.
const opening = { hover: true, gap: 12, maxHeight: 480 };
const placeOpening = { ...opening, align: "center", class: "island-menu" };

// islandMenu is an Island menu, what the place name opens, as its rows are now.
export const islandMenu = (name, rows) => menu(name, rows, { class: placeOpening.class });

// standing answers el with show, which draws again only those of parts whose data changed, so that a hover, the focus and
// an open menu outlive a move to another page. Each of parts is what it is of, out of what holds, and how it is drawn: from
// that, and from what answers it as it is by then, which its menus ask, since what they call isn't compared. held is what
// holds as el is built.
function standing(el, held, ...parts) {
  const drawn = [];
  const dataOf = (value) => JSON.stringify(value, (key, part) => (typeof part === "function" ? "" : part));
  const show = (now) => parts.forEach(([of, draw], i) => {
    const value = of(now), data = dataOf(value), isSame = drawn[i]?.data === data;
    drawn[i] = { value, data };
    if (!isSame) draw(value, () => drawn[i].value);
  });
  show(held);
  return { el, show };
}

// opensRows makes button open the menu of what latest answers by then, an organization, a place or a viewer.
const opensRows = (button, latest, options = opening) => menuButton(button, (redraw) => latest().rows(redraw), { ...options, onClose: () => latest()?.onClose?.() });

// drawsStart draws in el the mark, a link to homeHref, and the name of an organization, which opens its menu.
const drawsStart = (el, homeHref) => (organization, latest) => {
  const name = h("span", { class: "island-name" }, organization.name);
  el.replaceChildren(h("a", { class: "island-home", href: homeHref, "data-nav": "", "aria-label": "Cobranch: home" }, mark()),
    organization.rows ? opensRows(valueButton(name, { size: "m", menu: true, class: "island-organization", ...cutWords(name) }), latest) : name);
};

// viewerButton is the avatar of a viewer, which opens their menu, or Sign in, of size.
function viewerButton(viewer, latest, { avatarSize, signInSize }) {
  if (viewer.signInHref) return primaryButton("Sign in", { size: signInSize, href: viewer.signInHref, "data-nav": "" });
  const button = h("button", { class: "island-account", type: "button", "aria-label": "Your account, " + viewer.name, title: viewer.name }, personAvatar(viewer.name, { size: avatarSize }));
  return opensRows(button, latest, { ...opening, name: "Your account", align: "end" });
}

// drawsPlaces draws in el the places, each by what link answers for it, which opens its menu.
const drawsPlaces = (el, link) => (places, latest) => el.replaceChildren(...places.map((place) => {
  const drawn = link(place, { href: place.href, "data-nav": "" });
  return place.rows ? opensRows(drawn, () => latest().find(({ name }) => name === place.name), placeOpening) : drawn;
}));

// marksCurrent marks the one of el's places that leads to currentHref, if any does.
const marksCurrent = (el) => ({ currentHref }) => {
  for (const place of el.children) {
    if (place.getAttribute("href") === currentHref) place.setAttribute("aria-current", "page");
    else place.removeAttribute("aria-current");
  }
};

// island is the Island: organization's name beside the mark, places, the one at currentHref the current one, and viewer.
// conversation is the button that opens the page's conversation, an Icon button of 36, which its page hides where there is
// none; homeHref is where the mark leads. show takes what changed with the page: organization, places, currentHref, viewer.
export function island({ homeHref, conversation, ...held }) {
  const start = h("div", { class: "island-start" }), places = h("nav", { class: "island-places", "aria-label": "Places" }), end = h("div", { class: "island-end" });
  const room = conversation ? h("div", { class: "island-room" }, conversation) : null;
  const el = h("header", { class: "island" }, start, h("hr", { class: "island-divider" }), places, room, end);
  return standing(el, held, [(now) => now.organization, drawsStart(start, homeHref)], [(now) => now.places, drawsPlaces(places, ({ name }, attrs) => ghostButton(name, { size: "m", ...attrs }))],
    [({ places: all, currentHref }) => ({ all, currentHref }), marksCurrent(places)],
    [(now) => now.viewer, (viewer, latest) => {
      el.classList.toggle("island-signed-out", Boolean(viewer.signInHref));
      end.replaceChildren(...[viewer.signInHref ? h("hr", { class: "island-divider" }) : null, viewerButton(viewer, latest, { avatarSize: 32, signInSize: "l" })].filter(Boolean));
    }]);
}

// phoneHeader is the Phone header: the island's ends, or, on a page inside a place, the way back to parent, { name, href },
// and what else can be done on the page, which more answers the rows of. conversation and homeHref are as the island's.
// show takes organization, viewer, parent and more.
export function phoneHeader({ homeHref, conversation, ...held }) {
  const start = h("div", { class: "island-start" }), end = h("div", { class: "island-end" });
  const room = conversation ? h("div", { class: "island-room" }, conversation) : null;
  const el = h("header", { class: "phone-header" });
  const drawStart = drawsStart(start, homeHref);
  return standing(el, held, [(now) => now.organization, drawStart], [(now) => now.viewer, (viewer, latest) => end.replaceChildren(viewerButton(viewer, latest, { avatarSize: 36, signInSize: "m" }))],
    [({ parent, more }) => ({ parent, more }), ({ parent, more }, latest) => el.replaceChildren(...(parent ? [
      iconButton("arrow-left", "Back to " + parent.name, { type: "outlined", size: 36, href: parent.href, "data-nav": "" }), h("span", { class: "phone-header-parent" }, parent.name), room,
      more ? moreButton("More", (redraw) => latest().more(redraw), { type: "soft", size: 36 }) : null] : [start, room, end]).filter(Boolean))]);
}

// phoneBar is the Phone bar: places, each with its icon, and the one at currentHref with its name. show takes them both.
export function phoneBar(held) {
  const el = h("nav", { class: "phone-bar", "aria-label": "Places" });
  const link = ({ name, glyph }, attrs) => ghostButton(h("span", { class: "phone-bar-name" }, name), { size: "l", glyph, class: "phone-bar-place", title: name, ...attrs });
  return standing(el, held, [(now) => now.places, drawsPlaces(el, link)], [({ places, currentHref }) => ({ places, currentHref }), marksCurrent(el)]);
}

// The rows of the island's menus that are more than a Menu item's words. latestIssue is an issue: its key and its title,
// after lead, its Status icon. latestRepository is a repository, after the icon glyph names, with who may read it, an icon
// and its word; its tail says how its main stands, a Status word, or that it is quiet. latestAgent is an agent, at work on
// what works says, or free. organizationChoice is one of the viewer's organizations, the current one checked. Each is a
// link where its attributes hold an href.
export const latestIssue = (key, title, attrs) => menuItem([h("span", { class: "island-menu-key" }, key), " ", title], attrs);
export function latestRepository(name, { visibility, ...attrs }) {
  const words = h("span", { class: "island-menu-code" }, name);
  return menuItem(h("span", { class: "island-menu-repository" }, words, icon(...visibility)), { ...cutWords(words), ...attrs });
}
export const latestAgent = (name, { works, ...attrs } = {}) => menuItem(name, { lead: agentAvatar(name, { state: works ? "working" : "free" }), tail: works ? h("span", { class: "island-menu-agent" }, works) : "free", ...attrs });
export const organizationChoice = (name, { current = false, ...attrs } = {}) => menuItem(name, { lead: h("span", { class: "island-menu-mark" + (current ? " island-menu-mark-current" : ""), "aria-hidden": "true" }, initialsOf(name).slice(0, 1)), checked: current, ...attrs });

// latestLoading and latestFailed stand in the place of a menu's latest: while they are read, and once that failed, as words
// says, with the way to read them again.
export const latestLoading = () => menuNote(statusWord("neutral", "loader-circle", "Loading", { size: "s" }));
export const latestFailed = (words, readAgain) => [menuNote(statusWord("danger", "circle-alert", words, { size: "s" })), menuItem("Try again", { glyph: "refresh-cw", keepsOpen: true, onclick: readAgain })];

// menuSetting is a row of a menu that sets something, such as the theme: its name, then control.
export const menuSetting = (name, control) => h("div", { class: "island-menu-setting" }, h("span", {}, name), control);

// crumbTrail is the Crumbs: steps, each { label, href, code }, from the organization to the page itself, the last. code says
// that a step's name is code, and copyButton, an Icon button of 24, follows the last one's name.
export const crumbTrail = (steps, { copyButton } = {}) => h("nav", { class: "crumbs", "aria-label": "Breadcrumb" }, h("ol", {}, steps.map(({ label, href, code }, i) => {
  const isLast = i === steps.length - 1;
  const step = h(isLast || !href ? "span" : "a", { class: "crumbs-step" + (code ? " crumbs-code" : ""), ...(isLast || !href ? {} : { href, "data-nav": "" }) }, label);
  return h("li", { "aria-current": isLast ? "page" : null, ...(isLast ? cutWords(step) : {}) }, step, isLast && copyButton ? h("span", { class: "crumbs-copy" }, copyButton) : null);
})));
