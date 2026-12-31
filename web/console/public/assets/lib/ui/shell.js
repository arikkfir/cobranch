// Getting around, as Figma's Components page draws it (ui/shell.css): the Island with its menus, the Crumbs, and on a phone
// the Phone header, the Phone bar and the Phone actions. The shell draws them here, so a change to their markup is one change. They draw what
// they are given and know no page: lib/menu.js says how a menu opens, and the shell what its rows are.
//
// The island and the phone's bars stand as the page changes. Each builder answers el, and show, which is told each time all
// that holds now but what is the builder's alone (homeHref, search, chat), and draws again only what changed. An
// organization is { name, rows }, without rows where it opens no menu, as while signed out. A place is { name, href, glyph,
// rows }, a link to its page whose menu opens beside it, or without rows a link alone. A viewer is { name, rows }, or,
// signed out, { signInHref, onSignIn }, whose onSignIn hears the press. Every rows answers a menu's rows as it opens, and is given what has it asked again while the
// menu is open, for rows that are read meanwhile; onClose beside it hears the menu close.

import { mark } from "../brand.js";
import { h, putChildren } from "../dom.js";
import { icon } from "../icons.js";
import { replaceKeeping } from "../keepstate.js";
import { closeMenuIn } from "../menu.js";
import { ghostButton, iconButton, primaryButton, valueButton } from "./actions.js";
import { cutWords } from "./containers.js";
import { menu, menuButton, menuGroup, menuItem, menuNote, moreButton } from "./overlay.js";
import { agentAvatar, initialsOf, personAvatar } from "./people.js";
import { key, statusWord } from "./status.js";

// menuMaxHeight is how high a menu of the way around grows before it scrolls.
const menuMaxHeight = 480;
// opening is how the island's menus open: on a hover too, and 12 under the name. placeOpening is how a place's does:
// centred on its name, and an Island menu.
const opening = { hover: true, gap: 12, maxHeight: menuMaxHeight };
const placeOpening = { ...opening, align: "center", class: "island-menu" };

// islandMenu is an Island menu, what the place name opens, as its rows are now.
export const islandMenu = (name, rows) => menu(name, rows, { class: placeOpening.class });

// standing answers what puts parts in el, in their order: each a name, the data that it shows and what draws it. A part
// whose data are as they were stays where it is, so that a hover, the focus and an open menu outlive a move to another
// page. Another is drawn anew, and the focus goes to it from the one that had its name. The menu of one that goes closes
// first. draw is given latest, which answers the data as they are by then, for its menu: what that calls isn't compared.
function standing(el) {
  let parts = new Map();
  const sourceOf = (data) => JSON.stringify(data, (key, value) => (typeof value === "function" ? "" : value));
  return (shown) => {
    const before = parts;
    parts = new Map(shown.filter(Boolean).map(([name, data, draw]) => {
      const source = sourceOf(data), was = before.get(name);
      if (was?.source === source) return [name, Object.assign(was, { data })];
      const part = { source, data };
      part.el = draw(data, () => part.data);
      return [name, part];
    }));
    const gone = [...before].filter(([name, part]) => parts.get(name) !== part);
    for (const [, part] of gone) closeMenuIn(part.el);
    const [focused] = gone.find(([, part]) => part.el.contains(document.activeElement)) ?? [];
    putChildren(el, [...parts.values()].map((part) => part.el));
    parts.get(focused)?.el.focus({ preventScroll: true });
  };
}

// opensRows makes button open the menu of what latest answers by then, an organization, a place or a viewer.
const opensRows = (button, latest, options = opening) => menuButton(button, (redraw) => latest().rows(redraw), { ...options, onClose: () => latest().onClose?.() });

// startOf are the parts of the start: the mark, a link to homeHref, and organization's name, which opens its menu.
const startOf = (homeHref, organization) => [
  ["home", homeHref, () => h("a", { class: "island-home", href: homeHref, "data-nav": "", "aria-label": "Cobranch: home" }, mark())],
  ["organization", organization, ({ name, rows }, latest) => {
    const words = h("span", { class: "island-name" }, name);
    return rows ? opensRows(valueButton(words, { size: "m", menu: true, class: "island-organization", ...cutWords(words) }), latest) : words;
  }]];

// viewerPart is the avatar of viewer, which opens their menu, or Sign in, each of its size.
const viewerPart = (viewer, { avatarSize, signInSize }) => ["viewer", viewer, ({ name, signInHref }, latest) => {
  if (signInHref) return primaryButton("Sign in", { size: signInSize, href: signInHref, "data-nav": "", onclick: (e) => latest().onSignIn?.(e) });
  const button = h("button", { class: "island-account", type: "button", "aria-label": "Your account, " + name, title: name }, personAvatar(name, { size: avatarSize }));
  return opensRows(button, latest, { ...opening, name: "Your account", align: "end" });
}];

// islandChat is the island's Chat, which opens the chat with an agent, with its shortcut, the Key keyName; a narrow island has
// its icon alone. phoneChat is the round button that does so on a phone, beside the bar of places. showAnswered has either
// say, by a dot, that an agent answered there.
export const islandChat = (keyName, attrs) => ghostButton([h("span", { class: "island-chat-words" }, "Chat"), key(keyName, { class: "island-chat-words" }), answeredDot()], { size: "s", glyph: "sparkles", class: "island-chat", "aria-label": "Chat", ...attrs });
export const phoneChat = (attrs) => h("button", { class: "phone-chat", type: "button", "aria-label": "Chat", ...attrs }, icon("sparkles"), answeredDot());
const answeredDot = () => h("span", { class: "chat-answered-dot" });
export function showAnswered(button, isAnswered) {
  button.classList.toggle("chat-answered", isAnswered);
  button.setAttribute("aria-label", isAnswered ? "Chat, an agent answered" : "Chat");
}

// islandSearch is the island's Search, which opens what finds a thing by its name, with its shortcut, the Key keyName; a
// narrow island has its icon alone.
export const islandSearch = (keyName, attrs) => ghostButton([h("span", { class: "island-search-words" }, "Search"), key(keyName, { class: "island-search-words" })], { size: "s", glyph: "search", class: "island-search", "aria-label": "Search", ...attrs });

// islandDonate is the island's Donate, whose menu holds links, the installation's ways to donate, each { name, note, url }: a
// link to a tab of its own, with what note says of it. A narrow island has its heart alone.
export const islandDonate = (links) => menuButton(ghostButton(h("span", { class: "island-donate-words" }, "Donate"), { size: "s", glyph: "heart", class: "island-donate", "aria-label": "Donate" }),
  () => links.map(({ name, note, url }) => menuItem(name, { tail: note, href: url, target: "_blank", rel: "noopener" })), placeOpening);

// placesIn answers what has el hold places, each by what link draws for it, and marks the one at currentHref, if any.
function placesIn(el, link) {
  const showPlaces = standing(el);
  return ({ places, currentHref }) => {
    showPlaces(places.map((place) => [place.name, place, ({ href, rows }, latest) => {
      const drawn = link(place, { href, "data-nav": "" });
      return rows ? opensRows(drawn, latest, placeOpening) : drawn;
    }]));
    for (const place of el.children) {
      if (place.getAttribute("href") === currentHref) place.setAttribute("aria-current", "page");
      else place.removeAttribute("aria-current");
    }
  };
}

const divider = () => h("hr", { class: "island-divider" });

// island is the Island: organization's name beside the mark, places, the one at currentHref the current one, chat, search and
// viewer. chat is an islandChat and search an islandSearch, which hide with their divider where there is nobody to chat with
// and nothing to find, donate an islandDonate, where the installation has ways to; homeHref is where the mark leads.
export function island({ homeHref, chat, search, donate, ...held }) {
  const start = h("div", { class: "island-start" }), nav = h("nav", { class: "island-places", "aria-label": "Places" }), end = h("div", { class: "island-end" });
  const el = h("header", { class: "island" }, start, divider(), nav, chat || search ? divider() : null, chat ?? null, search ?? null, donate ?? null, end);
  const showStart = standing(start), showPlaces = placesIn(nav, ({ name }, attrs) => ghostButton(name, { size: "m", ...attrs })), showEnd = standing(end);
  const show = ({ organization, places, currentHref, viewer }) => {
    const isSignedOut = Boolean(viewer.signInHref);
    el.classList.toggle("island-signed-out", isSignedOut);
    showStart(startOf(homeHref, organization));
    showPlaces({ places, currentHref });
    showEnd([isSignedOut && ["divider", null, divider], viewerPart(viewer, { avatarSize: 32, signInSize: "l" })]);
  };
  show(held);
  return { el, show };
}

// phoneHeader is the Phone header: the island's ends, or, on a page inside a place, the way back to parent, { name, href,
// child }, whose child is the page's own name where nothing under the header says it, and what else can be done on the page,
// which more answers the rows of. Whoever is signed out keeps Sign in there, which
// returns to the page. search is the Icon button of 36 that does what the island's does, and homeHref is as the island's.
export function phoneHeader({ homeHref, search, ...held }) {
  const start = h("div", { class: "island-start" }), end = h("div", { class: "island-end" }), el = h("header", { class: "phone-header" });
  const searchPart = search && ["search", null, () => search];
  const showStart = standing(start), showEnd = standing(end), showParts = standing(el);
  const show = ({ organization, viewer, parent, more }) => {
    showStart(startOf(homeHref, organization));
    showEnd([viewerPart(viewer, { avatarSize: 36, signInSize: "m" })]);
    showParts(parent ? [
      ["back", parent, ({ name, href }) => iconButton("arrow-left", "Back to " + name, { type: "outlined", size: 36, href, "data-nav": "" })],
      ["parent", parent, ({ name, child }) => h("span", { class: "phone-header-parent" }, name + (child ? " / " + child : ""))], searchPart, viewer.signInHref && ["end", null, () => end],
      more && ["more", more, (_, latest) => moreButton("More", (redraw) => latest()(redraw), { type: "soft", size: 36 })],
    ] : [["start", null, () => start], searchPart, ["end", null, () => end]]);
  };
  show(held);
  return { el, show };
}

// phoneBar is the Phone bar: places, each with its icon, and the one at currentHref with its name.
export function phoneBar(held) {
  const el = h("nav", { class: "phone-bar", "aria-label": "Places" });
  const show = placesIn(el, ({ name, glyph }, attrs) => ghostButton(h("span", { class: "phone-bar-name" }, name), { size: "l", glyph, class: "phone-bar-place", title: name, ...attrs }));
  show(held);
  return { el, show };
}

// phoneActions are the Phone actions, what a page is there to do, in the Phone bar's place: Buttons of size l, the first over
// all the room that the others leave. show(actions) shows those, or none of it for a page without.
export function phoneActions() {
  const el = h("div", { class: "phone-actions", role: "group", "aria-label": "What to do here", hidden: true });
  const show = (actions) => {
    el.hidden = !actions.length;
    replaceKeeping(el, actions);
  };
  return { el, show };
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

// latestRows is a menu's latest of kind, such as issues, under heading where it has one: rows, or what stands in their
// place while there is none. state says how reading them stands: "loading", "failed", with the way to read them again
// (readAgain), or "read", where nothing says that there is none.
export function latestRows(kind, rows, { heading, state, nothing, readAgain }) {
  if (!rows.length && state === "read") return menuNote(nothing);
  const failed = () => [menuNote(statusWord("danger", "circle-alert", `The ${kind} didn’t load`, { size: "s" })), menuItem("Try again", { glyph: "refresh-cw", keepsOpen: true, onclick: readAgain })];
  const loading = () => menuNote(statusWord("neutral", "loader-circle", "Loading", { size: "s" }));
  const shown = rows.length ? rows : state === "failed" ? failed() : loading();
  return heading ? menuGroup(heading, shown) : shown;
}

// menuSetting is a row of a menu that sets something, such as the theme: its name, then control.
export const menuSetting = (name, control) => h("div", { class: "island-menu-setting" }, h("span", {}, name), control);

// crumbTrail is the Crumbs: steps, each { label, href, code, beside, copyButton, parts }, from the organization to the page
// itself, the last. code says that a step's name is code, and copyButton, an Icon button, follows its name. parts, each
// { label, copyButton }, are a name of several, such as a branch's number and name, each before its own button. beside, { name,
// rows }, is what lies beside a step, such as a directory's other files: a Menu, called name, of what rows answers as it
// opens (lib/ui/overlay.js menuButton), under the step's name, which leads on to its page as before. name says what the
// steps lead through, where that is less than the way from the organization. Without endsAtPage the steps end above the
// page, whose own title names it, so the last leads on as the others do.
export function crumbTrail(steps, { name = "Breadcrumb", endsAtPage = true } = {}) {
  const stepOf = ({ label, href, code, beside }, isLast) => {
    const isLink = href && !isLast, className = "crumbs-step" + (code ? " crumbs-code" : "");
    const el = h(isLink ? "a" : beside ? "button" : "span", { class: className, ...(isLink ? { href, "data-nav": "" } : beside ? { type: "button", "aria-label": beside.name } : {}) }, label);
    return beside ? menuButton(el, beside.rows, { name: beside.name, hover: true, maxHeight: menuMaxHeight }) : el;
  };
  return h("nav", { class: "crumbs", "aria-label": name }, h("ol", {}, steps.map((held, i) => {
    const isLast = endsAtPage && i === steps.length - 1, parts = (held.parts ?? [held]).map((part) => ({ step: stepOf({ ...held, ...part }, isLast), copyButton: part.copyButton }));
    return h("li", { "aria-current": isLast ? "page" : null, ...(isLast && !held.beside ? cutWords(parts.at(-1).step) : {}) },
      parts.map(({ step, copyButton }) => [step, copyButton ? h("span", { class: "crumbs-copy" }, copyButton) : null]));
  })));
}
