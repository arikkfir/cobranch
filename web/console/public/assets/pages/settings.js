import { api } from "../lib/api.js";
import { tabPages } from "../lib/assets.js";
import { h } from "../lib/dom.js";
import { replaceKeeping } from "../lib/keepstate.js";
import { busyUntil } from "../lib/reads.js";
import { go, redirect } from "../lib/router.js";
import { ownSettings } from "../lib/sentences/settings.js";
import { scopeSwitch, settingsStanding } from "../lib/settings.js";
import { base, me } from "../lib/state.js";
import { tabsOf } from "../lib/tabs.js";
import { onThemeChange, theme } from "../lib/theme.js";
import { failure } from "../lib/ui/containers.js";

// The viewer's own settings, which the menu under their picture opens. They open as an organization's do
// (pages/org/settings.js), with a sentence on how their parts stand and a tile for each, over the part shown, a tab whose
// module of pages/settings/ (lib/tabs.js) is at /settings/<part>. Profile, its index.js, is at /settings/profile, and at
// /settings too, where a phone shows the parts alone (lib/settings.css).

// partOf is the part that the route names after settings/, "" for Profile, and tabOf its tab's module, if one is there.
const partOf = (sub) => (sub === "profile" ? "" : sub || "");
const tabOf = (sub) => (tabPages.get("settings") || new Map()).get(partOf(sub));
export const view = ([sub]) => tabOf(sub)?.view || "settings";

export const crumbs = ({ rest: [sub] }) => [{ label: "Your settings", href: base + "settings" }, ...(sub && tabOf(sub) ? [{ label: tabOf(sub).tab.label }] : [])];

// movedParts are the parts that had an address of their own on the page of them all, as a fragment of it.
const movedParts = ["connected-apps", "ssh-keys"];

// readActing reads what acts as the viewer and who sees what is theirs, each list a promise of its own, for a part to draw
// its own though another fails.
const readActing = () => Object.fromEntries([["sshKeys", "/me/ssh-keys"], ["tokens", "/me/tokens"], ["connectedApps", "/me/connected-apps"], ["grants", "/me/artifact-access"], ["sessions", "/me/sessions"]]
  .map(([list, path]) => [list, api("GET", path).then((answer) => answer[list])]));

// allOf is the lists of acting, once every one of them was read.
const allOf = async (acting) => Object.fromEntries(await Promise.all(Object.entries(acting).map(async ([list, read]) => [list, await read])));

// sayTheme has the settings drawn last say the theme again, wherever it was chosen: on Preferences or under the viewer's picture.
let sayTheme = () => {};
onThemeChange(() => sayTheme());

// The part that the route names draws under what the settings open with, given acting (readActing); refresh, which draws the
// page again once something in it changed; restate, which has the opening say again what the Console knows without a read,
// such as the username; and fail, which says over the part what went wrong.
export default async function show({ main, rest, org }) {
  const moved = !rest.length && movedParts.find((part) => location.hash === "#" + part);
  if (moved) return go("/settings/" + moved, true);
  const part = partOf(rest[0]), shown = tabOf(rest[0]);
  if (!shown || rest.length > 1) return redirect("/settings");
  const acting = readActing(), error = failure();
  const standing = settingsStanding("/me", tabsOf("settings").map(([p, { tab }]) => ({ part: p, words: tab.label, glyph: tab.glyph, href: base + "settings/" + (p || "profile"), current: p === part })),
    (read, failed) => ownSettings(me, theme(), read, failed), () => allOf(acting));
  sayTheme = standing.show;
  const opening = h("div", { class: "app-page-heading " + (rest[0] ? "settings-part" : "settings-parts") }, scopeSwitch({ org, scope: "you" }), standing.el);
  const [drawn] = await Promise.all([shown.default({ acting, refresh: () => show({ main, rest, org }), restate: standing.show, fail: error.fail }), busyUntil(opening, standing.settled, [standing.read()])]);
  replaceKeeping(main, [opening, error.el, drawn]);
  return undefined;
}
