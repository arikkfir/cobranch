// Your settings · Connected apps (Figma "Settings", Connected apps of yours): the apps that the viewer let act as them, each with
// where it is from and what it does, whose access they end here.

import { api } from "../../lib/api.js";
import { ask } from "../../lib/dialog.js";
import { filteredList } from "../../lib/rowsearch.js";
import { appActed, appWords } from "../../lib/sentences/account.js";
import { orgs } from "../../lib/state.js";
import { secondaryButton } from "../../lib/ui/actions.js";
import { listRow, settingsCard, statusSentence } from "../../lib/ui/containers.js";
import { sideWords } from "../../lib/sidewords.js";

export const tab = { label: "Connected apps", order: 40, glyph: "plug" };
export const view = "settings.connected-apps";

export default async ({ acting, refresh }) => {
  const apps = await acting.connectedApps, orgNames = new Map(orgs.map((org) => [org.id, org.name]));
  const { listing, search } = filteredList(apps.map((connected) => appRow(connected, orgNames, refresh)), "Filter apps", "No app matches.", "Look for another name.");
  return settingsCard({ title: "Connected apps", about: "Apps you let act as you. An app asks again before it does more.", actions: search },
    ...(apps.length ? listing : [statusSentence("neutral", "plug", "No connected apps.", "An app that you let act as you, such as Claude, shows here, and you can end its access at any time.")]));
};

// appRow is a connected app: what it does as the viewer, when it last did, and what ends it.
function appRow(connected, orgNames, refresh) {
  const { id, app } = connected, acted = sideWords(appWords(connected, orgNames), appActed(connected));
  const end = () => ask("End " + app.name + "’s access?", "It stops acting as you at once, and its tokens stop working. It can ask you again.", "End access", () => api("DELETE", "/me/connected-apps/" + id).then(refresh));
  return listRow({ glyph: "plug", title: app.name, meta: acted.meta, wrapped: true, "data-filter": app.name.toLowerCase() }, acted.aside, secondaryButton("End access", { "aria-label": "End " + app.name + "’s access", onclick: end }));
}
