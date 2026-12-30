import { tabPages } from "../../lib/assets.js";
import { redirect } from "../../lib/router.js";
import { scopeSwitch } from "../../lib/settings.js";
import { tabFacets, tabsOf } from "../../lib/tabs.js";

// Settings: a page of the repository that the gear of its heading opens, whose views are tabs, each a module of
// pages/repo/settings/ (lib/tabs.js) at <repository>/settings/<tab>, General (its index.js) at <repository>/settings.
export const nav = { label: "Settings", order: 90, glyph: "settings" };
export const crumbs = [{ label: "Settings" }];

// tabOf is the tab module at a part of the route after settings/, whether or not the viewer may open it.
const tabOf = (part) => (tabPages.get("repo/settings") || new Map()).get(part || "");

// view names the page the API records a tab's views under: the page each tab was before it became one.
export const view = (rest) => ({ access: "repository.access", secrets: "repository.secrets", mirrors: "repository.mirrors", webhooks: "repository.webhooks", publication: "repository.publication" })[rest[0]] || "repository.settings";
// allowed keeps Settings to members who may open one of its tabs: no Settings page is ever a visitor's.
export const allowed = (can, orgCan) => orgCan("org.read") && tabsOf("repo/settings", can).length > 0;
export const accepts = (rest) => rest.length === 0 || (rest.length === 1 && !!tabOf(rest[0])?.tab);

// The tab the route names draws under the switch between whose settings show (lib/settings.js) and the Facets of Settings'
// tabs; one the viewer may not open opens the first they may.
export default async (ctx) => {
  const { org, repo, root, rest, can } = ctx;
  const tabs = tabsOf("repo/settings", can);
  const part = rest[0] || "";
  const tab = tabs.find(([p]) => p === part);
  if (!tab) {
    redirect("/" + org.slug + "/" + repo.slug + "/settings" + (tabs[0][0] ? "/" + tabs[0][0] : ""));
    return [];
  }
  return [scopeSwitch({ org, repositorySlug: repo.slug, scope: "repository" }), tabFacets(tabs, part, (p) => root + "/settings" + (p ? "/" + p : ""), ctx, "Settings"), ...await tab[1].default(ctx)];
};
