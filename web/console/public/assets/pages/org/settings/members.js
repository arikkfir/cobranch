// Settings · Members of an organization (Figma "Settings", Members): who asked to join, first, since they wait for an
// answer; its members, with the roles each holds; and who is invited. Someone who manages members answers, invites and
// removes, someone who manages roles changes them from a member's row, and anyone may leave.

import { api } from "../../../lib/api.js";
import { openDialog } from "../../../lib/dialog.js";
import { h } from "../../../lib/dom.js";
import { ago, separated, when } from "../../../lib/format.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { changeRoles, isOwnerRole, roleSelect, rolesMenu } from "../../../lib/organization.js";
import { principalParts } from "../../../lib/principal.js";
import { rowSearch } from "../../../lib/rowsearch.js";
import { base, me, roles, setRoles } from "../../../lib/state.js";
import { recount } from "../../../lib/tabs.js";
import { link, primaryButton, secondaryButton } from "../../../lib/ui/actions.js";
import { failure, listOf, listRow, rowAside, settingsCard, statusSentence } from "../../../lib/ui/containers.js";
import { fieldRow, formField, textField } from "../../../lib/ui/forms.js";
import { menuItem, moreButton } from "../../../lib/ui/overlay.js";
import { personAvatar } from "../../../lib/ui/people.js";
import { statusWord } from "../../../lib/ui/status.js";

export const tab = { label: "Members", order: 10 };
export const count = ({ org }) => api("GET", "/orgs/" + org.slug + "/members").then((d) => d.members.length);
export const view = "organization.members";
export default ({ org, main, can }) => showMembers(org, main, can);

// readAtOnce is how many rows are read at a glance: a longer list has a filter.
const readAtOnce = 9;

// showMembers draws the page from its lists, which it follows while it shows, and again once one changes, here or
// elsewhere; failed is why the change that drew it was refused.
async function showMembers(org, main, can, failed = null) {
  const manages = can("org.members.manage"), path = "/orgs/" + org.slug;
  const error = failure();
  if (failed) error.fail(failed);
  const refresh = () => showMembers(org, main, can);
  // act makes a change, then draws the page again with what was saved and what failed, if anything, and answers once
  // it has; the page doesn't follow its lists meanwhile, as a draw then would replace the notice the failure shows on.
  let isSaving = false;
  const still = () => error.el.isConnected && !isSaving;
  const act = (call) => {
    isSaving = true;
    return call.then(() => null, (err) => err).then((err) => showMembers(org, main, can, err)).catch(error.fail);
  };
  // The roles are read with the rest but not followed, to hold no more requests open than a page may: granting one changes
  // the members too.
  const lists = [path + "/members", ...(manages ? [path + "/invitations", path + "/join-requests"] : [])];
  const [{ roles: orgRoles }, ...answers] = await Promise.all([api("GET", path + "/roles"), ...lists.map((list) => readTagged(list))]);
  const [{ members }, { invitations } = { invitations: [] }, { joinRequests } = { joinRequests: [] }] = answers.map((answer) => answer.data);
  setRoles(orgRoles);
  recount("members", members.length);

  const drawn = { org, path, manages, grants: can("org.grants.manage"), act, refresh, fail: error.fail };
  const rows = [...joinRequests.map((request) => requestRow(request, drawn)), ...members.map((member) => memberRow(member, drawn)), ...invitations.map((invitation) => invitationRow(invitation, drawn))];
  const list = listOf(rows, { flush: true });
  const none = statusSentence("neutral", "search", "Nobody matches.", "Look for another name, username or email.");
  none.hidden = true;
  main.replaceChildren(error.el, settingsCard({ title: "Members", about: ["People, and what they may do. Agents are members too: they are under ", link("Agents", base + org.slug + "/agents", { inSentence: true, "data-nav": "" }), "."],
    actions: [rows.length > readAtOnce ? rowSearch("Filter people", rows, list, none) : null, manages ? primaryButton("Invite someone", { size: "l", glyph: "plus", onclick: () => invite(org, refresh) }) : null] }, list, none));
  followLists(lists.map((followed, i) => [followed, answers[i].tag]), still, () => drawAgain(refresh, still));
}

// words are a row's data-filter, what the filter finds it by.
const words = (...said) => said.filter(Boolean).join(" ").toLowerCase();

// memberRow is a member: who they are, since when, their roles, which whoever manages roles changes there, and what takes
// them out. The organization's last Owner stays one, and stays.
function memberRow(m, { org, path, manages, grants, act, refresh }) {
  const who = principalParts(m, { size: 32 }), isViewer = m.userID === me.id;
  const joined = "joined " + new Date(m.joinedAt).toLocaleDateString(undefined, { month: "short", year: "numeric" });
  const whyStays = m.roles.some(isOwnerRole) && roles.find(isOwnerRole)?.holderCount === 1 ? org.name + " keeps an Owner: make someone else one first." : null;
  const rolesPath = path + "/members/" + m.userID + "/roles";
  const held = grants ? rolesMenu(m.roles, "The roles " + m.displayName + " holds", (grantedRoles, revokedRoles) =>
    act(changeRoles(grantedRoles, revokedRoles, (r) => api("POST", rolesPath, { roleID: r.id }), (r) => api("DELETE", rolesPath + "/" + r.id))), { whyKept: (r) => isOwnerRole(r) ? whyStays : null })
    : rowAside(m.roles.map((r) => r.name).join(", ") || "No role");
  const more = isViewer || manages ? moreButton("More for " + m.displayName, () => [isViewer
    ? menuItem("Leave " + org.name, { glyph: "log-out", danger: true, why: whyStays, onclick: () => leave(org) })
    : menuItem("Remove from " + org.name, { glyph: "trash-2", danger: true, why: whyStays, onclick: () => remove(org, m, refresh) })]) : null;
  return listRow({ lead: who.avatar, title: who.name, wrapped: true, meta: separated([m.username, isViewer ? "you" : null, m.email, joined]), "data-filter": words(m.displayName, m.username, m.email) }, held, more);
}

// requestRow is someone who asked to join, with their note: approving them gives them the role that members start with.
function requestRow(r, { org, path, act }) {
  const membership = roles.find((role) => role.id === org.membershipRoleID), answer = (word, body) => act(api("POST", path + "/join-requests/" + r.id + "/" + word, body));
  return listRow({ lead: personAvatar(r.userName, { size: 32 }), title: r.userName, wrapped: true, "data-filter": words(r.userName, r.userUsername),
    meta: separated([r.userUsername, "asked to join " + ago(r.createdAt) + ", until " + when(r.expiresAt), r.note ? "“" + r.note + "”" : null]) },
  secondaryButton("Approve as " + (membership ? membership.name : "a member"), { onclick: () => answer("approve", { roleID: org.membershipRoleID }) }),
  moreButton("More for " + r.userName, () => [menuItem("Decline", { glyph: "x", onclick: () => answer("decline") })]));
}

// invitationRow is someone invited, until they accept or the invitation ends, with the role they start with.
function invitationRow(i, { path, act, fail }) {
  const address = location.origin + base + "invitations#" + i.id;
  return listRow({ glyph: "user", title: i.email, wrapped: true, "data-filter": words(i.email),
    meta: "Invited " + ago(i.createdAt) + (i.roleName ? " as " + i.roleName : " with a role since gone") + ", until " + when(i.expiresAt) },
  statusWord("warning", "clock", "Invited"), moreButton("More for the invitation of " + i.email, () => [
    menuItem("Copy the invitation’s link", { glyph: "link", onclick: () => navigator.clipboard.writeText(address).catch(fail) }),
    menuItem("Cancel the invitation", { glyph: "x", danger: true, onclick: () => act(api("DELETE", path + "/invitations/" + i.id)) })]));
}

// invite asks for an email and a role, and invites them: the invitee accepts it once they sign in with that email,
// verified, or through the link its row copies.
function invite(org, refresh) {
  const email = textField({ name: "email", type: "email", size: "l", required: true, placeholder: "pat@example.com", autocomplete: "off" });
  const role = roleSelect(org.membershipRoleID, { size: "l", onchange: () => showRole() });
  const about = h("span"), showRole = () => about.replaceChildren(...roles.filter((r) => r.id === role.value && r.description).map((r) => r.name + ": " + r.description));
  showRole();
  openDialog({ title: "Invite someone", action: "Invite",
    body: fieldRow([formField("Email", email), formField("Role", role)], ["They accept on their welcome page once they sign in with it, or through the invitation’s link. ", about]),
    submit: () => api("POST", "/orgs/" + org.slug + "/invitations", { email: email.value, roleID: role.value }).then(refresh) });
}

// remove asks before it removes a member, and what they hold here, from the organization. What they made stays, and so do
// the issues that they are assigned.
function remove(org, m, refresh) {
  openDialog({ title: "Remove " + m.displayName + "?", action: "Remove", danger: true,
    body: [h("p", {}, m.displayName + " loses every role in " + org.name + " and its repositories, and can be invited again."),
      h("p", {}, "What they wrote stays, their branches stay open, and issues stay assigned to them.")],
    submit: () => api("DELETE", "/orgs/" + org.slug + "/members/" + m.userID).then(refresh) });
}

// leave asks before the viewer leaves the organization, then opens the Console's home.
function leave(org) {
  openDialog({ title: "Leave " + org.name + "?", action: "Leave", danger: true,
    body: [h("p", {}, "You lose every role you hold in " + org.name + " and its repositories. Whoever manages its members can invite you again."),
      h("p", {}, "What you wrote stays, your branches stay open, and issues stay assigned to you.")],
    submit: () => api("POST", "/orgs/" + org.slug + "/leave").then(() => location.replace(base)) });
}
