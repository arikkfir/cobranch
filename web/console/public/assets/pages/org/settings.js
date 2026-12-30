import { tabPages } from "../../lib/assets.js";
import { h } from "../../lib/dom.js";
import { busyUntil } from "../../lib/reads.js";
import { redirect } from "../../lib/router.js";
import { organizationSettings } from "../../lib/sentences/settings.js";
import { scopeSwitch, settingsStanding } from "../../lib/settings.js";
import { base } from "../../lib/state.js";
import { tabsOf } from "../../lib/tabs.js";

// Settings: always about the organization shown. It opens with how its parts stand, a sentence and a tile for each part
// (lib/settings.js), over the part shown, a tab whose module of pages/org/settings/ (lib/tabs.js) is at
// /<organization>/settings/<part>. General, its index.js, is at /<organization>/settings/general, and at
// /<organization>/settings too, where a phone, which shows either the parts or one of them, shows the parts (lib/settings.css).
// The menu of the organization's name leads there.
export const nav = { label: "Settings", order: 90, icon: "settings", inMenu: "always" };
export const hint = "Say what you want to change: “let Noa manage secrets”";
// allowed keeps Settings to members: no Settings page is ever a visitor's.
export const allowed = (can) => can("org.read");

// partOf is the part that the route names after settings/, "" for General, and tabOf its tab's module, whether or not the
// viewer may open it.
const partOf = (sub) => (sub === "general" ? "" : sub || "");
const tabOf = (sub) => (tabPages.get("org/settings") || new Map()).get(partOf(sub));

export const crumbs = ({ root, sub }) => [{ label: "Settings", href: root + "/settings" }, ...(sub && tabOf(sub)?.tab ? [{ label: tabOf(sub).tab.label }] : [])];
export const view = (after) => tabOf(after[0])?.view || "organization.settings";

// heading holds what Settings open with, which show draws.
export const heading = ({ org, sub }) => h("div", { class: "app-page-heading " + (sub ? "settings-part" : "settings-parts") }, scopeSwitch({ org, scope: "organization" }));

// The part that the route names draws under what Settings open with, given the slot over it that takes its actions, where
// its own card doesn't hold them; one that the viewer may not open, or none, opens General. Whatever has a part draw
// itself again may have changed how it stands, which is read again then, unless the viewer has left.
export default async function show({ org, main, can, sub, rest, head }) {
  const part = partOf(sub), root = "/" + org.slug + "/settings", tabs = tabsOf("org/settings", can);
  const shown = tabs.find(([p]) => p === part)?.[1];
  if (!shown) return redirect(root);
  const standing = settingsStanding("/orgs/" + org.slug + "/settings-summary", tabs.map(([p, { tab }]) =>
    ({ part: p, words: tab.label, glyph: tab.glyph, href: base + root.slice(1) + "/" + (p || "general"), current: p === part })), (summary, failed) => organizationSettings(org, summary, can, failed));
  const actions = h("div", { class: "settings-actions" });
  head.append(standing.el, actions);
  await busyUntil(head, standing.settled, [standing.read()]);
  if (!main.isConnected) return undefined;
  const drawn = await shown.default({ org, main, can, rest, actions });
  new MutationObserver(() => main.isConnected && standing.read()).observe(main, { childList: true });
  return drawn;
}
