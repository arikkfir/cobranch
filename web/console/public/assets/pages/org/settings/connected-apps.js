// Settings · Connected apps of an organization (Figma "Settings", Connected apps): each app that its members let act for them
// here, with what it does and how many let it, and in its menu who they are. It is read by whoever manages keys, and changes
// nothing: only the member who let an app act ends that, from their account.

import { accessWords, appReach } from "../../../lib/apps.js";
import { appHost, onThisComputer } from "../../../lib/consent.js";
import { openDialog } from "../../../lib/dialog.js";
import { h } from "../../../lib/dom.js";
import { fromNow, plural, when } from "../../../lib/format.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { rowSearch } from "../../../lib/rowsearch.js";
import { appDeeds, peopleOf } from "../../../lib/sentences/apps.js";
import { failure, listOf, listRow, rowAside, settingsCard, statusSentence } from "../../../lib/ui/containers.js";
import { menuItem, moreButton } from "../../../lib/ui/overlay.js";
import { personAvatar } from "../../../lib/ui/people.js";

export const tab = { label: "Connected apps", order: 35, glyph: "plug" };
export const allowed = (can) => can("org.principals.manage");
export const view = "organization.connected-apps";
export default ({ org, main }) => showConnectedApps(org, main);

// readAtOnce is how many rows are read at a glance: a longer list has a filter.
const readAtOnce = 9;

const personName = (connection) => connection.person?.displayName ?? "Someone since gone";
const actedWords = (at) => (at ? "last acted " + fromNow(at) : "never acted");

// showConnectedApps draws the page from the connections, each a person's to an app, which it follows while it shows, and
// again once they change. An app is told by the address of its own document, since any app may take any name.
async function showConnectedApps(org, main) {
  const error = failure(), path = "/orgs/" + org.slug + "/connected-apps";
  const list = await readTagged(path);
  const rows = [...Map.groupBy(list.data.connectedApps, (c) => c.app.id).values()].map((connections) => appRow(org, connections));
  const listing = listOf(rows, { flush: true });
  const none = statusSentence("neutral", "search", "No app matches.", "Look for another app, address or person.");
  none.hidden = true;
  main.replaceChildren(error.el, settingsCard({ title: "Connected apps", about: "Apps that members let act for them, such as Claude Code.",
    actions: rows.length > readAtOnce ? rowSearch("Filter apps", rows, listing, none) : null,
    foot: rows.length ? "An app does what its person may do here, and no more than they allowed it. They end its access from their own account." : null },
  ...(rows.length ? [listing, none] : [statusSentence("neutral", "plug", "No app is connected.", "Those that members let act for them show here, with who let them and what they may do.")])));
  const still = () => error.el.isConnected;
  followLists([[path, list.tag]], still, () => drawAgain(() => showConnectedApps(org, main), still));
}

// appRow is an app: where it is from, what it does as those who let it, when it last did, and how many they are.
function appRow(org, connections) {
  const { app } = connections[0], host = appHost(app.id), people = peopleOf(connections), lastUsedAt = connections.map((c) => c.lastUsedAt).filter(Boolean).sort().at(-1);
  return listRow({ glyph: "plug", title: app.name, meta: [host, appDeeds(people), actedWords(lastUsedAt)].join(" · "), wrapped: true,
    "data-filter": [app.name, host, ...connections.map(personName)].join(" ").toLowerCase() },
  rowAside(plural(people.length, "member")), moreButton("More for " + app.name, () => [menuItem("See who let it", { glyph: "eye", onclick: () => showPeople(org, connections) })]));
}

// showPeople says who let an app act, and for each time they did what it may do and where, since when, and when it last did.
function showPeople(org, connections) {
  const { app } = connections[0], orgNames = new Map([[org.id, org.name]]);
  const several = connections.length > peopleOf(connections).length ? " Whoever allowed it more than once has a row for each time." : "";
  openDialog({ title: app.name, wide: true, body: [h("p", {}, "From " + appHost(app.id) + ". It acts as each of them, within what they allowed it." + several),
    listOf(connections.map((c) => listRow({ lead: personAvatar(personName(c), { size: 32 }), title: personName(c), wrapped: true,
      meta: [accessWords[c.access], appReach(c, orgNames), onThisComputer(c.redirectURI) ? "on their computer" : null, "since " + when(c.createdAt), actedWords(c.lastUsedAt)].filter(Boolean).join(" · ") })), { flush: true })] });
}
