// The rows of two fields that the dialogs about an agent add to and take from (lib/agentdialogs.js, lib/agentchanges.js):
// its roles, each with where it holds, and its secrets, each with the variable it goes in.

import { grantableRoles } from "./agentgrants.js";
import { api } from "./api.js";
import { h } from "./dom.js";
import { roles } from "./state.js";
import { ghostButton, iconButton } from "./ui/actions.js";
import { formField, select, selectBox, showChoices } from "./ui/forms.js";

// pairRows are rows of two controls, which labels name over the first of them. make(one) answers the controls of a row, and
// value, what the row holds: of each of held as it starts, then of nothing for each that the button under them adds. noun
// is what one row is, such as "role". A button takes a row away, but not the first where one is always asked for
// (keepsFirst). values answers what the rows hold, from the first.
export function pairRows(labels, { held, make, noun, keepsFirst = false }) {
  const rows = h("div", { class: "agent-rows" }), made = [];
  const rowOf = (pair, i) => {
    const fields = pair.controls.map((control, at) => {
      control.setAttribute("aria-label", labels[at]);
      return i ? (control.tagName.toLowerCase() === "select" ? selectBox(control) : control) : formField(labels[at], control);
    });
    return h("div", { class: "agent-row" }, fields, i || !keepsFirst ? iconButton("x", "Take this " + noun + " away", { size: 40, onclick: () => { made.splice(made.indexOf(pair), 1); draw(); add.focus(); } }) : null);
  };
  const append = (one) => made.push(make(one));
  const words = h("span", {}), add = ghostButton(words, { glyph: "plus", onclick: () => { append(); draw(); made.at(-1).controls[0].focus(); } });
  const draw = () => {
    rows.replaceChildren(...made.map(rowOf));
    words.textContent = (made.length ? "Add another " : "Add a ") + noun;
  };
  held.forEach(append);
  draw();
  return { el: h("div", { class: "agent-rows" }, rows, add), values: () => made.map(({ value }) => value()) };
}

// repositoryChoices are repos, by ID, for a select, after first, what it offers besides them.
export const repositoryChoices = (repos, ...first) => [...first, ...repos.map((r) => [r.id, r.name])];

// roleRows are pairRows of an agent's roles in org: a role, and where it holds, the organization or one of repos, whose own
// roles it is then one of. They start with held, its grants, or with an empty one, and values answers those picked, each once.
export function roleRows(org, repos, held) {
  const none = ["", "No role"], ownRoles = new Map();
  const rolesOf = (repo) => {
    if (!ownRoles.has(repo.id)) ownRoles.set(repo.id, api("GET", "/orgs/" + org.slug + "/repos/" + repo.slug + "/roles").then((d) => d.roles, () => []));
    return ownRoles.get(repo.id);
  };
  const make = (grant) => {
    const role = select([none, ...(grant ? [[grant.roleID, grant.roleName]] : [])], { size: "l", value: grant?.roleID });
    const place = select([...repositoryChoices(repos, ["", "The organization"]), grant?.repositoryID && !repos.some((r) => r.id === grant.repositoryID) ? [grant.repositoryID, grant.repositorySlug] : null], { size: "l", value: grant?.repositoryID ?? "" });
    // The role that the agent holds there stays among those offered, whether or not the viewer may give it.
    const offer = (list) => showChoices(role, [none, ...list.map((r) => [r.id, r.name]), grant && place.value === (grant.repositoryID ?? "") && !list.some((r) => r.id === grant.roleID) ? [grant.roleID, grant.roleName] : null], role.value);
    const fill = async () => {
      const at = place.value, repo = repos.find((r) => r.id === at);
      if (!at) return offer(grantableRoles(roles, org.viewerPermissions));
      const own = repo ? await rolesOf(repo) : [];
      if (place.value === at) offer(own);
    };
    place.addEventListener("change", () => { showChoices(role, [none], ""); fill(); });
    fill();
    return { controls: [role, place], value: () => (role.value ? { roleID: role.value, ...(place.value ? { repositoryID: place.value } : {}) } : null) };
  };
  const { el, values } = pairRows(["Role", "In"], { held: held ?? [null], make, noun: "role", keepsFirst: !held });
  return { el, grants: () => [...new Map(values().filter(Boolean).map((grant) => [grantKey(grant), grant])).values()] };
}

// grantKey is what makes two grants the same: the role, and where it holds.
export const grantKey = ({ roleID, repositoryID = "" }) => roleID + " " + repositoryID;
