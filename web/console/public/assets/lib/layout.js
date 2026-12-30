// The app shell every signed-in page sits in: the island, or on a phone its header and its bar of places, which stand as
// the document scrolls the page under them, the breadcrumbs and the heading over the page, the ask bar, the
// palette, and the conversation's host; and the Panel a page outside it draws (signing in, the welcome, a page that couldn't load).

import { askBarButton, askBarElement, isWritingInAskBar, leaveAskBar } from "./askbar.js";
import { credit } from "./brand.js";
import { closeOverPage, conversationElement, conversationToggle, converse, leave, showGiven } from "./conversationhost.js";
import { app, h } from "./dom.js";
import { currentHref, shellOf } from "./island.js";
import { replaceKeeping } from "./keepstate.js";
import { closeMenu, closeMenuIn } from "./menu.js";
import { close as closePalette, paletteElement, phoneSearchButton, searchButton, setPalettePage } from "./palette.js";
import { arrival, openAtPlace } from "./place.js";
import { previewNotice, previewing } from "./preview.js";
import { endProgress } from "./progress.js";
import { setScrollTop } from "./scroll.js";
import { base, config, me } from "./state.js";
import { dropPendingPage, showPage } from "./swap.js";
import { setTheme, theme, themes } from "./theme.js";
import { secondaryButton, segmentedControl } from "./ui/actions.js";
import { pageHeader, panel } from "./ui/containers.js";
import { crumbTrail, island, islandDonate, phoneActions, phoneBar, phoneHeader } from "./ui/shell.js";

// outsideArrival is the arrival (lib/place.js) whose page was last drawn outside the shell.
let outsideArrival = null;

// showOutside draws nodes as a page outside the shell, in a body of the class given, in place of the shell and of a page
// that it still held back (lib/swap.js), and ends the line of the move there. It opens at its top, whatever page the
// document scrolled before it, and one that draws itself again, as the welcome does, stays where it is read.
export function showOutside({ class: className }, ...nodes) {
  leave();
  closeMenu();
  closePalette(false);
  dropPendingPage();
  document.body.className = className;
  app.replaceChildren(...nodes);
  endProgress();
  if (outsideArrival !== arrival) setScrollTop(0);
  outsideArrival = arrival;
  takeFocus();
}

// showPanel draws a page outside the shell, a Panel of what says and body (panel), and names the browser's tab after it.
export function showPanel(says, ...body) {
  showOutside({ class: "centered" }, panel(says, ...body));
  document.title = says.title + " · Cobranch";
}

export function signOut() {
  fetch(config.authURL + "/sign-out", { method: "POST", credentials: "include" }).finally(() => location.replace(base));
}

// showUnreachable says, before there is a shell to say it in, that Cobranch doesn't answer.
export const showUnreachable = () => showPanel({ title: "REST API unreachable", text: "The Console couldn't reach this installation's REST API. Try again in a moment." });

// themeLooks are the icon and the name of each theme that lib/theme.js knows.
const themeLooks = { light: ["sun", "Light"], dark: ["moon", "Dark"], system: ["monitor", "System"] };

// themeSwitch is the theme as a segmented control of size, by its themes' names or, unless isNamed, by their icons, which
// changes it at once and saves it with the person; onSaved hears how each save ended, null or its error, which the avatar
// menu's switch leaves to Preferences to report.
export function themeSwitch({ size = "m", isNamed = true, onSaved = () => {} } = {}) {
  const segment = (value) => { const [glyph, name] = themeLooks[value]; return isNamed ? { value, words: name } : { value, glyph, title: name, "aria-label": name }; };
  return segmentedControl("Theme", themes.map(segment), theme(), (value) => setTheme(value).then(() => onSaved(null), onSaved), { size, repeatable: true });
}

// pageHeading is the heading a group of pages shares, as a repository's and Settings' do: a Page header, then their Facets
// (lib/tabs.js), each a link to its page.
export const pageHeading = ({ facets, class: layoutClass, ...header }) => h("div", { class: "app-page-heading" + (layoutClass ? " " + layoutClass : "") }, pageHeader(header), facets);

// The shell's elements, which every page shown in it keeps, the ask bar and the palette among them, and the conversation's host above all: it keeps following its conversation
// while the viewer moves between pages. island, header and bar show what they are told (lib/ui/shell.js).
let shell = null;
// latest is what the page that the shell drew last gave it: main, its main element, org, can, crumbs, its breadcrumbs,
// trail, the element that holds them, subject, the conversation's, and held, what the island and a phone's header and bar
// hold (lib/island.js shellOf), and list, as frame takes it; then pathname, the address it is at, and isLeft, once the
// viewer moves on from it.
let latest = null;
// movedFrom is what had the focus as the viewer last moved to another address, until the page there takes it.
let movedFrom = null;

// parentOf is what the page of crumbs is in, for a phone's header, which has the way back in the crumbs' stead: the page
// above it, or, right under the organization, its place, unless the page is that place.
function parentOf({ org, crumbs, held }, placeHref) {
  const above = crumbs.at(-2);
  if (above?.href && above.href !== base + org?.slug) return { name: above.label, href: above.href, child: crumbs.at(-1).phone?.name };
  const place = held.island.places.find(({ href }) => href === placeHref);
  return place && place.href !== location.pathname && place.name !== crumbs.at(-1).label ? { name: place.name, href: place.href } : null;
}

// tellShell tells the island and a phone's header and bar what holds now, by the page drawn last and the address shown.
function tellShell() {
  const { island: { organization, places, viewer }, phone } = latest.held, currentPlaceHref = currentHref(places, latest.org);
  const { more, actions = [] } = (!latest.isLeft && latest.crumbs.at(-1)?.phone) || {};
  shell.island.show({ organization, places, currentHref: currentPlaceHref, viewer });
  shell.header.show({ organization: phone.organization, viewer, parent: parentOf(latest, currentPlaceHref), more });
  shell.bar.show({ places: phone.places, currentHref: currentPlaceHref });
  shell.bar.el.hidden = actions.length > 0;
  shell.actions.show(actions);
}

// build makes the shell, for the page that latest is of. Whoever is signed out has no avatar's menu, which ends in the
// credit, so each of their pages does.
function build() {
  const { island: held, phone } = latest.held;
  const content = h("div", { class: "app-content" });
  const donate = config.donationLinks?.length ? islandDonate(config.donationLinks) : null;
  const parts = { island: island({ homeHref: base, search: searchButton(), donate, conversation: conversationToggle(), ...held }), header: phoneHeader({ homeHref: base, search: phoneSearchButton(), conversation: conversationToggle(), ...phone }), bar: phoneBar(phone), actions: phoneActions() };
  const skip = secondaryButton("Skip to the page", { class: "app-skip", href: "#page", onclick: (e) => { e.preventDefault(); focusPage(); } });
  const root = h("div", { class: me ? "app" : "app app-signed-out" }, skip, h("div", { class: "app-wide" }, parts.island.el), h("div", { class: "app-phone" }, parts.header.el, h("div", { class: "app-phone-foot" }, parts.bar.el, parts.actions.el, askBarButton())),
    h("div", { class: "app-body" }, content, me ? null : h("footer", { class: "app-credit" }, credit), askBarElement(), paletteElement(), conversationElement()));
  return { root, content, ...parts };
}

// shown is the first element of the page shown that selector matches, but for one in what somebody wrote, as in a message.
const shown = (selector) => [...(shell?.root.isConnected ? shell.content : app).querySelectorAll(selector)].find((el) => !el.closest(".app-pending, .message-body"));

// focusPage puts the focus at the head of the page shown: on its own main heading, or else the one it shares with a group
// of pages (pageHeading), or on its main element while it has neither.
function focusPage(options) {
  const heading = shown("main h1") ?? shown("h1") ?? shown("main");
  heading.tabIndex = -1; // for code alone: Tab goes on from it, and never to it
  heading.focus(options);
}

// showMove says at once that the viewer moves to the address shown, whose page is still to be read: what is open closes, a
// conversation or an ask bar that covers the page too, and the place that the address is in becomes the current one.
export function showMove() {
  movedFrom = document.activeElement;
  if (latest) latest.isLeft = true;
  closeMenu();
  closePalette(false);
  closeOverPage();
  leaveAskBar();
  if (shell?.root.isConnected) tellShell();
}

// takeFocus has a page that shows after a move take the focus, in the field that it says comes first (autofocus), which a
// browser heeds only as the Console loads, or else at its head, unless its viewer put it elsewhere meanwhile, or writes in
// the conversation or in the ask bar, which stay as the page changes.
function takeFocus() {
  const focused = document.activeElement;
  const isWriting = isWritingInAskBar() || (!conversationElement().hidden && conversationElement().contains(focused) && focused.matches("textarea, input"));
  if (movedFrom && !isWriting && [movedFrom, document.body].includes(focused)) {
    const field = shown("main [autofocus]:enabled");
    if (field) field.focus();
    else focusPage({ preventScroll: true });
  }
  movedFrom = null;
}

// trailOf draws crumbs, each { label, href, code, beside }, the last with a copyButton when it has one (crumbTrail), and at
// the end of their line the last one's tools, where it has any: what changes which page of its kind shows, such as the
// branch whose files do, or what is done with the page. A phone shows the tools alone, since its header has the way back, and
// not even those of a page that has something of its own there (phone). A last crumb with isTitled is left out: the page's own
// title names it.
function trailOf(crumbs) {
  const { copyButton, tools, phone, isTitled } = crumbs.at(-1) ?? {};
  return [crumbTrail(isTitled ? crumbs.slice(0, -1) : crumbs, { copyButton, endsAtPage: !isTitled }), tools ? h("div", { class: "app-crumbs-tools" + (phone ? " app-crumbs-tools-wide" : "") }, tools) : null].filter(Boolean);
}

// nameWindow names the browser's tab after the last of the latest page's crumbs.
function nameWindow() {
  const last = latest.crumbs.at(-1);
  document.title = (last ? (last.windowTitle || last.label) + " · " : "") + "Cobranch";
}

// recrumb draws the breadcrumbs of the page that draws into main again, each { label, href, code, beside }, the last the page
// itself, and names the browser's tab after it, once the page has read what it shows. The crumb that has the focus keeps
// it. The last may carry a copyButton, tools (trailOf), and a windowTitle that names the tab in its label's place, and phone,
// { name, more, actions }, what a phone shows in the trail's stead until the viewer leaves the page: its name after its parent's
// in the header, where nothing on the page says it, the rows of the header's More, and what stands in the place of the bar of
// places, the Buttons of phoneActions (lib/ui/shell.js), each a second one beside that of tools. Nothing
// but this and frame writes either, so a page the viewer left before its read answered renames neither.
export function recrumb(main, crumbs) {
  if (main !== latest?.main || !main.isConnected) return;
  latest.crumbs = crumbs;
  replaceKeeping(latest.trail, trailOf(crumbs));
  tellShell();
  nameWindow();
}

// nameCrumb draws the last of main's breadcrumbs again as last, a crumb of recrumb's: what a page calls once it has read
// the name of what it shows, which its address doesn't hold.
export const nameCrumb = (main, last) => recrumb(main, [...(latest?.crumbs ?? []).slice(0, -1), last]);

// frame draws the shell for a page and answers the element the page draws into: the island of org, where the viewer acts
// with can, or of no organization when org is null; the breadcrumbs, each { label, href, code }, the last the page shown,
// whose trailHidden says that they name the browser's tab and a phone's way back alone, under a title that says as much,
// and whose isTitled says it of that last one alone, so that the others still lead up from the page;
// the heading above the page, when its group of pages has one (pageHeading); and its conversation's subject, as a page's
// module names it (lib/conversationhost.js); and list, the address of the list that the page is one of, "above" for the page
// above it in its breadcrumbs, or nothing. A preview's page says so first, under its breadcrumbs.
export function frame({ org, can, crumbs, subject, head, list }) {
  const main = h("main", { class: "page" });
  // A page that draws itself again keeps what its viewer did to it (lib/keepstate.js).
  main.replaceChildren = (...nodes) => replaceKeeping(main, nodes);
  latest = { main, org, can, crumbs, trail: h("div", { class: "app-crumbs", hidden: Boolean(crumbs.at(-1)?.trailHidden) }, trailOf(crumbs)), subject, list, held: shellOf(org, can), pathname: location.pathname, isLeft: false };
  shell ??= build();
  // What opened from the page before goes with it. What opened from the island since the move stays.
  closeMenuIn(shell.content);
  document.body.className = "app-body-shell";
  const isDrawn = shell.root.isConnected;
  if (!isDrawn) app.replaceChildren(shell.root);
  const notice = previewing() && org ? previewNotice(org) : null;
  showPage(shell.content, [latest.trail, notice, head, main].filter(Boolean), main, isDrawn, { isRedraw: () => !movedFrom, onShow: () => { showGiven(); takeFocus(); } });
  tellShell();
  nameWindow();
  setPalettePage(org, can);
  openAtPlace(main);
  converse(subject, can("agents.assign"));
  return main;
}

// frameAddress draws the shell for a page that nothing names but its address, under org, where the viewer acts with can,
// or under no organization, and answers what frame does. The Console's root is Home, as its page says, and no organization's.
export function frameAddress(org, can) {
  const address = location.pathname.slice(base.length);
  const crumbs = address ? [...(org ? [{ label: org.name, href: base + org.slug }] : []), { label: address, code: true }] : [{ label: "Home" }];
  return frame({ org, can, crumbs, subject: null });
}

// frameAgain draws the shell for what stands in the place of a page that can't show, and answers its main element, with
// org and can: under that page's own breadcrumbs once its address drew them, or else under the organization shown last;
// null while there is no shell yet.
export function frameAgain() {
  if (!latest) return null;
  const { org, can, crumbs, subject, list, pathname } = latest;
  return { org, can, main: pathname === location.pathname ? frame({ org, can, crumbs, subject, list }) : frameAddress(org, can) };
}

// hasDrawn is whether the page of the address shown drew something in the shell since the viewer moved there.
export const hasDrawn = () => !!latest && !latest.isLeft && latest.main.childElementCount > 0;

// shownList is the address of the list that the page shown is one of, null for a page of no list and once the viewer moves on.
export function shownList() {
  if (!latest || latest.isLeft) return null;
  return (latest.list === "above" ? latest.crumbs.at(-2)?.href : latest.list) || null;
}

// sidePanel is the panel beside what the page lists, as { el, close }: its element, which is hidden while it is closed, and what
// closes it.
let sidePanel = null;
export const keepSidePanel = (el, close) => { sidePanel = { el, close }; };
// closeSidePanel closes the side panel of the page shown, and answers whether one was open.
export function closeSidePanel() {
  if (!sidePanel?.el.isConnected || sidePanel.el.hidden) return false;
  sidePanel.close();
  return true;
}
