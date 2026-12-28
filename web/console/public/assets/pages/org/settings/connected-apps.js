import { accessWords, appFrom, appReach, appsCount } from "../../../lib/apps.js";
import { h } from "../../../lib/dom.js";
import { failure } from "../../../lib/forms.js";
import { fromNow, when } from "../../../lib/format.js";
import { avatar, icon } from "../../../lib/icons.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { emptyState } from "../../../lib/ui/containers.js";
import { cell, cellLed, cellLines, cellNothing, mutedCell, table, tableBody, tableRow } from "../../../lib/ui/data.js";

export const tab = { label: "Connected apps", order: 35 };
export const allowed = (can) => can("org.principals.manage");
export const view = "organization.connected-apps";
export default ({ org, main }) => showConnectedApps(org, main);

// showConnectedApps lists, for a viewer with org.principals.manage, the apps the organization's members let act as
// them here: each app, where it is from, whose it is, what it may do, when it was allowed and when it last acted. It
// only reads: a member ends an app's access from their own account. It follows the apps while it shows, and draws
// itself again once they change, keeping the filter.
async function showConnectedApps(org, main) {
  const error = failure();
  const path = "/orgs/" + org.slug + "/connected-apps";
  const list = await readTagged(path);
  const apps = list.data.connectedApps;
  const orgNames = new Map([[org.id, org.name]]);
  const row = (a) => tableRow([
    cell(cellLines(a.app.name, appFrom(a))),
    cell(a.person ? cellLed(avatar(a.person.displayName), h("span", {}, a.person.displayName)) : cellNothing("Someone since gone")),
    cell(cellLines(accessWords[a.access] || a.access, appReach(a, orgNames))),
    mutedCell(when(a.createdAt)),
    mutedCell(a.lastUsedAt ? fromNow(a.lastUsedAt) : "never")], { "data-filter": (a.app.name + " " + appFrom(a) + " " + (a.person ? a.person.displayName : "")).toLowerCase() });
  const rows = apps.map(row);
  const none = h("p", { class: "muted-paragraph", hidden: true }, "No app matches.");
  const listing = table("Connected apps", ["App", "Person", "Access", "Approved", "Last acted"], tableBody(rows));
  const filter = h("input", { type: "search", placeholder: "Filter apps", "aria-label": "Filter apps", oninput: () => {
    const q = filter.value.trim().toLowerCase();
    const visibleCount = rows.filter((r) => { r.hidden = !!q && !r.dataset.filter.includes(q); return !r.hidden; }).length;
    listing.hidden = !visibleCount;
    none.hidden = !!visibleCount;
  } });
  main.replaceChildren(error.el,
    h("header", { class: "section-header" }, h("div", { class: "section-header-text" }, h("h2", { class: "section-header-title" }, "Connected apps"),
      h("p", { class: "section-header-description" }, "Apps that members let act as them. An app acts as its person, within what they allowed, in the organizations they chose. A member ends an app's access from their account."))),
    ...(apps.length ? [h("div", { class: "filters" }, h("div", { class: "input" }, icon("search"), filter), h("span", { class: "filters-count" }, appsCount(apps))), listing, none]
      : [h("div", { class: "card empty-centred" }, emptyState("link", "No connected apps",
        "Apps that members let act as them show here, with who let them and what they may do."))]));
  const still = () => error.el.isConnected;
  followLists([[path, list.tag]], still, () => drawAgain(() => showConnectedApps(org, main), still));
}
