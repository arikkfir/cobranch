// Your settings · Your artifacts (Figma "Settings", Your artifacts): who lists or reads every artifact the viewer owns, in the
// organizations both are in, whom they share them all with here, and with whom they stop.

import { api } from "../../lib/api.js";
import { ask, openDialog } from "../../lib/dialog.js";
import { h } from "../../lib/dom.js";
import { principalParts } from "../../lib/principal.js";
import { filteredList } from "../../lib/rowsearch.js";
import { granteeWords } from "../../lib/sentences/account.js";
import { me, orgs } from "../../lib/state.js";
import { primaryButton, showBusy, showReady, valueButton } from "../../lib/ui/actions.js";
import { listRow, settingsCard, statusSentence } from "../../lib/ui/containers.js";
import { fieldRow, formField, select } from "../../lib/ui/forms.js";
import { menuButton, menuItem, moreButton } from "../../lib/ui/overlay.js";

export const tab = { label: "Your artifacts", order: 50, glyph: "file-text" };
export const view = "settings.artifacts";

// roleWords are what each role on all of the viewer's artifacts lets somebody do, as a row says it, as its menu does, and as the
// dialog that gives it does.
const roleWords = { lister: ["Lists them", "Lists them, by title", "List them, by title"], viewer: ["Reads them", "Reads them", "Read them"] };

export default async ({ acting, refresh, fail }) => {
  const grants = await acting.grants, { known, isWhole } = grants.length ? await readKnown() : {};
  const share = ({ currentTarget: button }) => {
    showBusy(button);
    return readKnown().then((read) => shareAll(read, grants, refresh)).catch(fail).finally(() => showReady(button));
  };
  const { listing, search } = filteredList(grants.map((grant) => granteeRow(grant, known.get(grant.principalID) ?? (isWhole ? { orgs: [] } : null), refresh, fail)), "Filter by name", "Nobody matches.", "Look for another name.");
  return settingsCard({ title: "Your artifacts", about: "Who lists or reads every artifact you own, in the organizations you share with them.",
    actions: [search, primaryButton("Share them all", { size: "l", glyph: "plus", onclick: share })], foot: "An artifact shared by itself says so on its own page." },
  ...(grants.length ? listing : [statusSentence("neutral", "lock", "Only you.", "What agents write for you is private until you share it: one artifact from its page, or all of them here.")]));
};

// readKnown reads whom the viewer shares an organization with, by their ID: each member and each agent at work, with the
// organizations both are in, and an agent's record; and isWhole, whether every one of those lists could be read.
async function readKnown() {
  const known = new Map();
  let isWhole = true;
  const listOf = (org, list) => api("GET", "/orgs/" + org.slug + "/" + list).then((answer) => answer[list], () => { isWhole = false; return []; });
  const add = (org, principal) => known.set(principal.principalID, { ...principal, orgs: [...(known.get(principal.principalID)?.orgs ?? []), org] });
  const listed = await Promise.all(orgs.map((org) => Promise.all([org, listOf(org, "members"), listOf(org, "agents")])));
  listed.forEach(([org, members, agents]) => {
    members.filter((m) => m.userID !== me.id).forEach((m) => add(org, { principalID: m.userID, kind: "user", name: m.displayName }));
    agents.forEach((a) => add(org, { principalID: a.id, kind: "agent", name: a.name, record: a }));
  });
  return { known, isWhole };
}

// giveRole gives the principal at principalID role on all of the viewer's artifacts, in place of the one they held.
const giveRole = (principalID, role) => api("POST", "/me/artifact-access", { principalID, role });

// granteeRow is somebody who sees all of the viewer's artifacts: how the viewer knows them, who as readKnown read them, where
// that is known, and what they see, which a menu changes.
function granteeRow(grant, who, refresh, fail) {
  const { displayName, principalID, role, kind } = grant, parts = principalParts(grant, { size: 32, org: who?.orgs[0], record: who?.record });
  const roles = () => Object.entries(roleWords).map(([value, [, words]]) => menuItem(words, { checked: value === role, onclick: () => { if (value !== role) giveRole(principalID, value).then(refresh).catch(fail); } }));
  const stop = () => ask("Stop sharing with " + displayName + "?", "They keep what is shared with them one artifact at a time, and what their own roles reach.", "Stop sharing", () => api("DELETE", "/me/artifact-access/" + principalID).then(refresh));
  return listRow({ lead: parts.avatar, title: parts.name, meta: who && granteeWords(kind, who.orgs), wrapped: true, "data-filter": displayName.toLowerCase() },
    menuButton(valueButton(roleWords[role][0], { size: "xs", menu: true }), roles, { name: "What " + displayName + " sees", align: "end" }),
    moreButton("More for " + displayName, () => [menuItem("Stop sharing with them", { glyph: "x", danger: true, onclick: stop })]));
}

// shareAll asks whom among known, as readKnown read them, those whom grants leaves out, the viewer shares all their artifacts
// with, and what they see, or says that nobody is left, as far as could be read.
function shareAll({ known, isWhole }, grants, refresh) {
  const left = [...known.values()].filter((one) => !one.record?.retiredAt && !grants.some((grant) => grant.principalID === one.principalID)).sort((a, b) => a.name.localeCompare(b.name));
  if (!left.length) throw new Error(isWhole ? "Nobody in your organizations is left to share them with." : "Who is in your organizations couldn’t all be read, and nobody else is left to share them with.");
  const group = (label, kind, wordsOf) => ({ label, choices: left.filter((one) => one.kind === kind).map((one) => [one.principalID, wordsOf(one)]) });
  const who = select([["", "Pick someone"], group("Members", "user", (one) => one.name), group("Agents", "agent", (one) => one.name + ", of " + one.orgs[0].name)], { name: "principalID", size: "l", required: true });
  const role = select(Object.entries(roleWords).map(([value, [, , words]]) => [value, words]), { name: "role", size: "l", value: "viewer" });
  openDialog({ title: "Share all your artifacts", action: "Share",
    body: [h("p", {}, "They reach every artifact you own in each organization you share with them, those that agents write for you later included."),
      fieldRow([formField("With", who), formField("They", role)], "Whoever lists them sees their titles, and whoever reads them opens them.")],
    submit: () => giveRole(who.value, role.value).then(refresh) });
}
