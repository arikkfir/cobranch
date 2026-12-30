import { api } from "../../lib/api.js";
import { tabPages } from "../../lib/assets.js";
import { h } from "../../lib/dom.js";
import { busyUntil } from "../../lib/reads.js";
import { redirect } from "../../lib/router.js";
import { repositorySettings } from "../../lib/sentences/settings.js";
import { scopeSwitch, settingsStanding } from "../../lib/settings.js";
import { tabsOf } from "../../lib/tabs.js";

// Settings: a page of the repository that the gear of its heading opens. It opens as an organization's do
// (pages/org/settings.js), with a sentence on how its parts stand and a tile for each, in the heading's place, over the part
// shown, a tab whose module of pages/repo/settings/ (lib/tabs.js) is at <repository>/settings/<part>. General, its index.js,
// is at <repository>/settings/general, and at <repository>/settings too, where a phone shows the parts alone (lib/settings.css).
export const nav = { label: "Settings", order: 90, glyph: "settings" };
export const heading = false;
export const hint = ({ repo }) => "Say what you want to change: “let Noa manage secrets in " + repo.slug + "”";

// partOf is the part that the route names after settings/, "" for General, and tabOf its tab's module, whether or not the
// viewer may open it.
const partOf = (sub) => (sub === "general" ? "" : sub || "");
const tabOf = (sub) => (tabPages.get("repo/settings") || new Map()).get(partOf(sub));

export const crumbs = ({ root, rest: [sub] }) => [{ label: "Settings", href: root + "/settings" }, ...(sub ? [{ label: tabOf(sub).tab.label }] : [])];
// view names the page the API records a tab's views under: the page each tab was before it became one.
export const view = (rest) => ({ access: "repository.access", secrets: "repository.secrets", mirrors: "repository.mirrors", webhooks: "repository.webhooks", publication: "repository.publication" })[rest[0]] || "repository.settings";
// allowed keeps Settings to members: no Settings page is ever a visitor's.
export const allowed = (can, orgCan) => orgCan("org.read");
export const accepts = (rest) => rest.length < 2 && !!tabOf(rest[0])?.tab;

// readRules reads what Settings say of the repository at path beside itself: summary, how each part stands, and requirements,
// what a merge into main needs, or null while there is no main, before the first push to it.
async function readRules(path) {
  const [summary, main] = await Promise.all([api("GET", path + "/settings-summary"), api("GET", path + "/branches/main").catch((err) => {
    if (err.status !== 404) throw err;
    return null;
  })]);
  return { summary, requirements: main?.requirements ?? null };
}

// The part that the route names draws under what Settings open with, given rules, the promise of what readRules read; one
// that the viewer may not open opens General.
export default async (ctx) => {
  const { org, repo, path, root, rest, can } = ctx;
  const part = partOf(rest[0]), tabs = tabsOf("repo/settings", can), shown = tabs.find(([p]) => p === part)?.[1];
  if (!shown) {
    redirect("/" + org.slug + "/" + repo.slug + "/settings");
    return [];
  }
  const rules = readRules(path);
  const standing = settingsStanding(path + "/settings-summary", tabs.map(([p, { tab }]) =>
    ({ part: p, words: tab.label, glyph: tab.glyph, href: root + "/settings/" + (p || "general"), current: p === part })), (read, failed) => repositorySettings(repo, read, can, failed), () => rules);
  const opening = h("div", { class: "app-page-heading " + (rest[0] ? "settings-part" : "settings-parts") }, scopeSwitch({ org, repositorySlug: repo.slug, scope: "repository" }), standing.el);
  const [sections] = await Promise.all([shown.default({ ...ctx, rules }), busyUntil(opening, standing.settled, [standing.read()])]);
  return [opening, ...sections];
};
