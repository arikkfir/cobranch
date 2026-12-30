// Settings · Roles of an organization (Figma "Settings", Roles): each role, built in or its own, with what it is for and who
// holds it. A role's menu shows what it may do, and whoever manages roles defines, changes and deletes the
// organization's own.

import { api } from "../../../lib/api.js";
import { openDialog } from "../../../lib/dialog.js";
import { h } from "../../../lib/dom.js";
import { andList, capitalized, plural } from "../../../lib/format.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { setRoles } from "../../../lib/state.js";
import { primaryButton } from "../../../lib/ui/actions.js";
import { listOf, listRow, rowAside, settingsCard } from "../../../lib/ui/containers.js";
import { checkbox, fieldRow, formField, groupField, option, optionsField, textField } from "../../../lib/ui/forms.js";
import { menuItem, moreButton } from "../../../lib/ui/overlay.js";

export const tab = { label: "Roles", order: 20, glyph: "shield-check" };
export const view = "organization.roles";
export default ({ org, main, can }) => showRoles(org, main, can);

// byWeight orders the built-in roles first, those that hold most first, then the organization's own by name.
const byWeight = (a, b) => b.builtIn - a.builtIn || (a.builtIn ? b.permissions.length - a.permissions.length : 0) || a.name.localeCompare(b.name);

// deeds is what permissions, as people read them, let a role do, in one sentence.
const deeds = (permissions) => andList(permissions.map((p) => p.label.charAt(0).toLowerCase() + p.label.slice(1)));

// purpose is what a role is for, as its row says it: its description, or else the first of what it may do.
function purpose(r, labels) {
  const may = labels.filter((p) => r.permissions.includes(p.id));
  const said = r.description || deeds(may.length > 4 ? [...may.slice(0, 3), { label: may.length - 3 + " more" }] : may);
  return r.builtIn ? said.replace(/\.$/, "") : "Yours: " + said.replace(/\.$/, "");
}

// heldBy counts who holds a role, by kind, as its row says it.
const heldBy = ({ memberCount, agentCount, apiKeyCount }) =>
  [[memberCount, "member"], [agentCount, "agent"], [apiKeyCount, "API key"]].filter(([count]) => count).map(([count, kind]) => plural(count, kind)).join(", ") || "Nobody yet";

// showRoles draws the page from the roles, which it follows while it shows, and again once they change, here or elsewhere.
async function showRoles(org, main, can) {
  const path = "/orgs/" + org.slug + "/roles", manages = can("org.grants.manage");
  const [list, labels] = await Promise.all([readTagged(path), api("GET", "/permissions?scope=organization").then((d) => d.labels)]);
  const { roles } = list.data, refresh = () => showRoles(org, main, can);
  setRoles(roles);
  const row = (r) => listRow({ glyph: "shield-check", title: r.name, meta: purpose(r, labels), wrapped: true }, rowAside(heldBy(r.holders)),
    moreButton("More for " + r.name, () => manages && !r.builtIn ? [
      menuItem("Change the role", { glyph: "pencil", onclick: () => define(path, labels, refresh, r) }),
      menuItem("Delete the role", { glyph: "trash-2", danger: true, why: whyKept(org, r), onclick: () => remove(path, r, refresh) })]
      : menuItem("See what it may do", { glyph: "eye", onclick: () => show(r, labels) })));
  const card = settingsCard({ title: "Roles", about: "A role is a set of permissions. Cobranch checks permissions, never role names.",
    actions: manages ? primaryButton("New role", { size: "l", glyph: "plus", onclick: () => define(path, labels, refresh) }) : null }, listOf([...roles].sort(byWeight).map(row), { flush: true }));
  main.replaceChildren(card);
  const still = () => card.isConnected;
  followLists([[path, list.tag]], still, () => drawAgain(refresh, still));
}

// whyKept says why a role can't be deleted now, or nothing when it can.
const whyKept = (org, r) => r.id === org.membershipRoleID ? "Whoever joins starts with it: pick another under General first."
  : r.holderCount ? "Take it from everyone who holds it first." : null;

// byArea is labels, permissions as people read them, by the area of Cobranch they are about.
const byArea = (labels) => [...Map.groupBy(labels, (p) => p.group)];

// show says what a role may do, by area, to whoever can't change it.
const show = (r, labels) => openDialog({ title: r.name, body: [
  h("p", {}, [r.description, r.builtIn ? "It is built in, so nobody changes it." : null].filter(Boolean).join(" ")),
  ...byArea(labels.filter((p) => r.permissions.includes(p.id))).map(([area, may]) => groupField(area, capitalized(deeds(may))))] });

// define asks for a new role's name, what it is for and what it may do, by area, and defines it, or changes role, one of
// the organization's own, given it. It sends what changed alone, so that it takes back nothing that somebody else changed
// meanwhile.
function define(path, labels, refresh, role = null) {
  const was = role ? { name: role.name, description: role.description, permissions: labels.filter((p) => role.permissions.includes(p.id)).map((p) => p.id) } : {};
  const name = textField({ name: "name", size: "l", required: true, maxlength: 50, placeholder: "Release manager", value: was.name ?? "" });
  const description = textField({ name: "description", size: "l", maxlength: 500, placeholder: "Merges and delivers", value: was.description ?? "" });
  const boxes = new Map(labels.map((p) => [p.id, checkbox({ value: p.id, checked: !!was.permissions?.includes(p.id) })]));
  const send = () => {
    const now = { name: name.value, description: description.value, permissions: labels.filter((p) => boxes.get(p.id).checked).map((p) => p.id) };
    const changes = Object.fromEntries(Object.entries(now).filter(([field, value]) => JSON.stringify(value) !== JSON.stringify(was[field])));
    return role ? api("PATCH", path + "/" + role.id, changes) : api("POST", path, changes);
  };
  openDialog({ title: role ? "Change " + role.name : "New role", action: role ? "Save" : "Create role", wide: true, submit: () => send().then(refresh),
    body: [fieldRow([formField("Name", name), formField("Description", description)], "Give it only what you hold here yourself. " +
      (role?.holderCount ? "It changes at once for the " + (role.holderCount === 1 ? "one who holds it." : role.holderCount + " who hold it.") : "Changing it later changes it for everyone who holds it.")),
    h("div", { class: "role-permissions" }, byArea(labels).map(([area, permissions]) => optionsField(area, permissions.map((p) => option(boxes.get(p.id), p.label)))))] });
}

// remove asks before it deletes one of the organization's own roles.
const remove = (path, r, refresh) => openDialog({ title: "Delete " + r.name + "?", action: "Delete", danger: true,
  body: h("p", {}, "Nobody holds it, so nothing changes for anyone. Invitations that offer it are cancelled."),
  submit: () => api("DELETE", path + "/" + r.id).then(refresh) });
