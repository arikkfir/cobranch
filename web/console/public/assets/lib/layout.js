// The app shell every signed-in page sits in: the sidebar, the top bar with the breadcrumbs, the conversation toggle
// and the avatar menu, and the conversation pane, all of which stay as the document scrolls the content; and the Panel a
// page outside it draws (signing in, the welcome, a page that couldn't load).

import { app, h } from "./dom.js";
import { replaceKeeping } from "./keepstate.js";
import { closeMenu } from "./menu.js";
import { converse, leave, paneElement, paneToggle } from "./pane.js";
import { arrival, openAtPlace } from "./place.js";
import { previewNotice, previewing } from "./preview.js";
import { setScrollTop } from "./scroll.js";
import { bareSidebar, sidebar } from "./sidebar.js";
import { base, config, me, shownAddress } from "./state.js";
import { showPage } from "./swap.js";
import { setTheme, theme, themes } from "./theme.js";
import { iconButton, primaryButton, secondaryButton, segmentedControl } from "./ui/actions.js";
import { pageHeader, panel, panelButtons } from "./ui/containers.js";
import { menuButton, menuDivider, menuHeading, menuItem } from "./ui/overlay.js";
import { personAvatar } from "./ui/people.js";

// outsideArrival is the arrival (lib/place.js) whose page was last drawn outside the shell.
let outsideArrival = null;

// showOutside draws nodes as a page outside the shell, in a body of the class given. It opens at its top, whatever page
// the document scrolled before it, and one that draws itself again, as the welcome does, stays where it is read.
export function showOutside({ class: className }, ...nodes) {
  leave();
  document.body.className = className;
  app.replaceChildren(...nodes);
  if (outsideArrival !== arrival) setScrollTop(0);
  outsideArrival = arrival;
}

// showPanel draws a page outside the shell, a Panel of what says and body (panel).
export const showPanel = (says, ...body) => showOutside({ class: "centered" }, panel(says, ...body));

export function signOut() {
  fetch(config.authURL + "/sign-out", { method: "POST", credentials: "include" }).finally(() => location.replace(base));
}

export function notFound(slug) {
  showPanel({ title: "No such organization", text: ["There is no organization ", h("code", {}, slug), " that you may see."] },
    panelButtons(secondaryButton("Back", { size: "l", href: base, "data-nav": "" })));
}

// themeNames name the themes lib/theme.js knows.
export const themeNames = { light: "Light", dark: "Dark", system: "System" };

// themeSwitch is the theme as a segmented control of size (Light, Dark, System), which changes it at once and saves it
// with the person; onSaved hears how each save ended, null or its error, which the avatar menu's switch leaves to
// Preferences to report.
export function themeSwitch({ size = "m", onSaved = () => {} } = {}) {
  return segmentedControl("Theme", themes.map((value) => ({ value, words: themeNames[value] })), theme(), (value) => setTheme(value).then(() => onSaved(null), onSaved), { size, repeatable: true });
}

// userItems are the rows of the avatar menu (App/User menu), under who is signed in: their Account and their
// Preferences, the theme, and signing out.
const userItems = () => [
  menuHeading([me.displayName, me.emails?.[0]?.email].filter(Boolean).join(" · ")),
  menuItem("Account", { glyph: "user", href: base + "settings", "data-nav": "" }),
  menuItem("Preferences", { glyph: "cog", href: base + "settings/preferences", "data-nav": "" }),
  menuDivider(), h("div", { class: "app-user-menu-theme" }, h("span", {}, "Theme"), themeSwitch({ size: "s" })),
  menuDivider(), menuItem("Log out", { glyph: "log-out", onclick: signOut }),
];

// pageHeading is the heading a group of pages shares above their tabs, as a repository's and Settings' do: a Page header,
// then its tabs (Tab), each a link to its page.
export const pageHeading = ({ tabs, ...header }) => h("div", { class: "app-page-heading" },
  pageHeader(header), tabs && tabs.length ? h("nav", { class: "tab-bar", "aria-label": header.title }, tabs) : null);

// crumb is one of the breadcrumbs: a link to its page, or the page shown, the last, in code type, as App/Top bar draws
// it. The last crumb's copyButton, when it has one, follows its name: Copy branch name on a branch's page.
const crumb = (c, last) => last ? h("li", { "aria-current": "page" }, h("code", {}, c.label), c.copyButton)
  : h("li", {}, c.href ? h("a", { href: c.href, "data-nav": "" }, c.label) : h("span", {}, c.label));

// The shell's elements, which every page shown in it keeps, the pane above all: it keeps following its conversation
// while the viewer moves between pages.
let shell = null;
// latestMain is the main element of the page the shell drew last, null before the first, and latestCrumbs its
// breadcrumbs.
let latestMain = null, latestCrumbs = [];

// signInHref is where a signed-out visitor's Sign in goes: the sign-in page, which returns to the page they read.
const signInHref = () => base + "sign-in?" + new URLSearchParams({ return: shownAddress() });

function build() {
  const menu = iconButton("menu", "Menu", { size: 32, class: "app-sidebar-toggle", onclick: () => shell.root.classList.toggle("app-sidebar-open") });
  // A signed-out visitor has no account to open: Sign in takes its place, and comes back to the page they read.
  const viewer = me ? menuButton(h("button", { class: "app-avatar-button", type: "button", "aria-label": "Your account, " + me.displayName, title: me.displayName }, personAvatar(me.displayName, { size: 24 })), userItems, { align: "end" })
    : primaryButton("Sign in", { size: "xs", href: base + "sign-in", onclick: (e) => { e.currentTarget.href = signInHref(); } });
  const crumbs = h("ol");
  const content = h("div", { class: "app-content" });
  const root = h("div", { class: "app" }, h("div", { class: "app-sidebar-slot" }),
    h("div", { class: "app-main" }, h("header", { class: "app-topbar" }, menu, h("nav", { class: "app-crumbs", "aria-label": "Breadcrumb" }, crumbs), paneToggle(), viewer),
      h("div", { class: "app-body" }, content, paneElement())),
    h("div", { class: "app-scrim", onclick: () => root.classList.remove("app-sidebar-open") }));
  shell = { root, crumbs, content, signIn: me ? null : viewer };
}

// recrumb draws the breadcrumbs of the page that draws into main, each { label, href }, the last the page itself, and
// names the browser's tab after it, as frame does, and as a page does again once it has read what it shows, when the
// crumb that has the focus keeps it. The last may carry a copyButton, and a windowTitle that names the tab in its
// label's place. Nothing else writes either, so a page the viewer left before its read answered renames neither.
export function recrumb(main, crumbs) {
  if (main !== latestMain || !main.isConnected) return;
  latestCrumbs = crumbs;
  replaceKeeping(shell.crumbs, crumbs.map((c, i) => crumb(c, i === crumbs.length - 1)));
  const last = crumbs.at(-1);
  document.title = (last ? (last.windowTitle || last.label) + " · " : "") + "Cobranch";
}

// nameCrumb draws the last of main's breadcrumbs again as last, a crumb of recrumb's: what a page calls once it has read
// the name of what it shows, which its address doesn't hold.
export const nameCrumb = (main, last) => recrumb(main, [...latestCrumbs.slice(0, -1), last]);

// frame draws the shell for a page and answers the element the page draws into: the sidebar of org (where the viewer
// acts with can, and the page shown is the organization's part), or of no organization when org is null; the
// breadcrumbs, each { label, href }, the last the page shown; the heading above the page, when its group of
// pages has one (pageHeading); and the conversation pane's subject, as a page's module names it (lib/pane.js). A
// preview's page says so under its header, or over the page when it has none.
export function frame({ org, can, part, crumbs, subject, head }) {
  if (!shell) build();
  closeMenu();
  document.body.className = "app-body-shell";
  const shown = shell.root.isConnected;
  if (!shown) app.replaceChildren(shell.root);
  shell.root.classList.remove("app-sidebar-open");
  shell.root.querySelector(".app-sidebar-slot").replaceChildren(org ? sidebar(org, can, part) : bareSidebar());
  if (shell.signIn) shell.signIn.href = signInHref();
  const main = h("main", { class: "page" });
  // A page that draws itself again keeps what its viewer did to it (lib/keepstate.js).
  main.replaceChildren = (...nodes) => replaceKeeping(main, nodes);
  const notice = previewing() && org ? previewNotice(org) : null;
  const header = notice && head ? head.querySelector(".page-header") : null;
  if (header) header.after(notice);
  showPage(shell.content, [head, header ? null : notice, main].filter(Boolean), main, shown);
  latestMain = main;
  // The last page's crumbs go first, or recrumb would give the focus one of them had to this page's at its place.
  shell.crumbs.replaceChildren();
  recrumb(main, crumbs);
  openAtPlace(main);
  converse(subject, can("agents.assign"));
  return main;
}
