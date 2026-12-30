// Settings · Access of a repository (Figma "Settings", Access): who holds a role that reaches it, those given one here first,
// then those whose roles at the organization reach every repository of it. Someone who manages the organization's grants gives
// access, and changes from anyone's row but their own the roles held here.

import { api } from "../../../lib/api.js";
import { openDialog } from "../../../lib/dialog.js";
import { readTagged } from "../../../lib/live.js";
import { changeRoles, rolesMenu } from "../../../lib/organization.js";
import { principalParts } from "../../../lib/principal.js";
import { render } from "../../../lib/router.js";
import { filteredList } from "../../../lib/rowsearch.js";
import { accessWords, givenHere } from "../../../lib/sentences/access.js";
import { agents, base, me } from "../../../lib/state.js";
import { link, primaryButton, showBusy, showReady } from "../../../lib/ui/actions.js";
import { listRow, rowAside, settingsCard } from "../../../lib/ui/containers.js";
import { fieldRow, formField, select, showChoices } from "../../../lib/ui/forms.js";

export const tab = { label: "Access", order: 10, glyph: "users" };

export default async ({ org, repo, path, can, orgCan, fail, follow }) => {
  const manages = orgCan("org.grants.manage"), listPath = path + "/access";
  const [{ data: { access }, tag }, { roles }] = await Promise.all([readTagged(listPath), manages ? api("GET", path + "/roles") : { roles: [] }]);
  follow(listPath, tag);
  // The API takes a grant, and takes one back, only from whoever holds all that its role allows here.
  const isGiveable = (role) => role.permissions.every(can);
  const place = { org, repo, listPath, access, roles, isGiveable, manages, listsKeys: orgCan("org.principals.manage"), fail };
  const isHere = (a) => a.grants.some(givenHere), rows = [...access.filter(isHere), ...access.filter((a) => !isHere(a))].map((a) => accessRow(place, a));
  const { listing, search } = filteredList(rows, "Filter by name or role", "Nobody matches.", "Look for another name, or for a role.");
  return [settingsCard({ title: "Access", about: "Who may do what here: given here first, then what " + org.name + " gives.",
    actions: [search, manages && roles.some(isGiveable) ? primaryButton("Give access", { size: "l", glyph: "plus", onclick: (e) => giveAccess(place, e.currentTarget).catch(fail) }) : null],
    foot: ["Roles at " + org.name + " reach every repository, and change under ", link("Members", base + org.slug + "/settings/members", { inSentence: true, "data-nav": "" }), "."] }, ...listing)];
};

// isOwnAgent is whether the principal at id is an agent that repo's own cobranch.yaml declares.
const isOwnAgent = (repo, id) => agents.get(id)?.repositorySlug === repo.slug;

// rolesFor are those of roles that a principal may be given here: Secret reader alone for what the repository's own file
// declares the rest of, its jobs, its delivery targets, its mirrors and its agents.
const rolesFor = ({ repo, roles }, { kind, principalID }) => (["job", "target", "mirror"].includes(kind) || isOwnAgent(repo, principalID) ? roles.filter((role) => role.builtIn && role.name === "Secret reader") : roles);

// glyphs stand before a holder without a face, by its kind.
const glyphs = { api_key: "key-round", job: "cog", target: "server", mirror: "git-fork" };

// accessRow is somebody with a role that reaches the repository: who they are, how they came to it, and the roles they hold
// here, if any beside those they have at the organization.
function accessRow(place, a) {
  const { org, repo, listPath, isGiveable, manages, fail } = place, rolesPath = listPath + "/" + a.principalID + "/roles";
  const who = glyphs[a.kind] ? { name: a.displayName } : principalParts(a, { size: 32 }), among = rolesFor(place, a);
  const held = manages && a.principalID !== me.id ? rolesMenu(a.roles, "The roles " + a.displayName + " holds here", (granted, revoked) =>
    changeRoles(granted, revoked, (role) => api("POST", rolesPath, { roleID: role.id }), (role) => api("DELETE", rolesPath + "/" + role.id)).then(render, fail),
  { among: [...among, ...a.roles.filter((role) => !among.some((one) => one.id === role.id))], empty: "Same here",
    whyLocked: (role, isHeld) => (isGiveable(role) ? null : "Only someone who holds all it allows here " + (isHeld ? "takes it back." : "gives it.")) })
    : rowAside(a.roles.map((role) => role.name).join(", ") || "Same here");
  return listRow({ lead: who.avatar, glyph: glyphs[a.kind], title: who.name, code: !!glyphs[a.kind], wrapped: true, meta: accessWords(a, org.name, isOwnAgent(repo, a.principalID)),
    "data-filter": [a.displayName, a.username, ...a.grants.map((grant) => grant.role.name)].filter(Boolean).join(" ").toLowerCase() }, held);
}

// giveAccess asks who gets which role here, and gives it: a member, an agent or, for someone who lists them, an API key of the
// organization that a role is left for, and those of its roles that the viewer may give and they don't hold here yet. button
// shows that they are being read.
async function giveAccess(place, button) {
  const { org, listPath, access, isGiveable, listsKeys } = place, orgPath = "/orgs/" + org.slug;
  showBusy(button);
  const [{ members }, { apiKeys }] = await Promise.all([api("GET", orgPath + "/members"), listsKeys ? api("GET", orgPath + "/api-keys") : { apiKeys: [] }]).finally(() => showReady(button));
  const left = (principal) => {
    const held = access.find((a) => a.principalID === principal.principalID)?.roles ?? [];
    return rolesFor(place, principal).filter((role) => isGiveable(role) && !held.some((one) => one.id === role.id));
  };
  // The agent of another repository holds nothing here.
  const ofKind = (kind, list, idOf, nameOf) => list.map((one) => ({ kind, principalID: idOf(one), name: nameOf(one) })).filter((principal) => principal.principalID !== me.id && left(principal).length);
  const groups = [["Members", ofKind("user", members, (m) => m.userID, (m) => m.displayName)], ["API keys", ofKind("api_key", apiKeys, (k) => k.id, (k) => k.name)],
    ["Agents", ofKind("agent", [...agents.values()].filter((a) => !a.retiredAt && (!a.repositorySlug || a.repositorySlug === place.repo.slug)), (a) => a.id, (a) => a.name)]];
  const principals = groups.flatMap(([, principals]) => principals);
  const showRoles = () => {
    const picked = principals.find((principal) => principal.principalID === who.value);
    showChoices(role, [["", "Pick a role"], ...(picked ? left(picked) : place.roles.filter(isGiveable)).map((one) => [one.id, one.name])], role.value);
  };
  const who = select([["", "Pick someone"], ...groups.map(([label, list]) => ({ label, choices: list.map((principal) => [principal.principalID, principal.name]) }))], { name: "principalID", size: "l", required: true, onchange: showRoles });
  const role = select([], { name: "roleID", size: "l", required: true });
  showRoles();
  openDialog({ title: "Give access", action: "Give access",
    body: fieldRow([formField("Who", who), formField("Role", role)], "It holds here alone, beside the roles they have at " + org.name + ". Only roles whose every permission you hold here yourself."),
    submit: () => api("POST", listPath + "/" + who.value + "/roles", { roleID: role.value }).then(render) });
}
