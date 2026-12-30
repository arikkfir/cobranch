// Whom an issue is shared with (Figma "What an issue shows", "Who it is shared with"): a dialog that its page opens from its
// properties, in which whoever manages the issue gives somebody a role on it alone, and takes it back.

import { api } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { principalParts } from "./principal.js";
import { iconButton, showBusy, showReady } from "./ui/actions.js";
import { failure, listOf, listRow, rowAside, well } from "./ui/containers.js";
import { fieldRow, formField, select } from "./ui/forms.js";

// issueRoles are the roles someone may hold on one issue alone, each with its word.
const issueRoles = { reader: "Reader", editor: "Editor" };

// shareDialog shows whom page's issue is shared with by name, grants, and who reads it by their role. For a viewer with
// issues.manage, Share gives a member or an agent of the organization a role on the issue alone, in place of any they held on
// it, and an x takes one back at once.
export function shareDialog(page, grants) {
  const { issue, path, refresh } = page, isManager = page.can("issues.manage"), holders = h("div", {}), error = failure();
  const show = (shown) => holders.replaceChildren(well(listOf([...shown.map((g) => holderRow(g, isManager ? (button) => stop(g, shown, button) : null)), byRole(issue, shown)], { flush: true })));
  const stop = (g, shown, button) => {
    showBusy(button);
    error.el.hidden = true;
    api("DELETE", path + "/access/" + g.principalID).then(() => { show(shown.filter((other) => other !== g)); return refresh(); }).catch((err) => { showReady(button); error.fail(err); });
  };
  show(grants);
  if (!isManager) return openDialog({ title: "Who reads " + issue.identifier, body: holders });
  const who = select([["", "Choose someone"], ...peopleOf(page.choices).map(({ id, name }) => [id, name])], { name: "principalID", size: "l", required: true });
  const role = select(Object.entries(issueRoles), { name: "role", size: "l" });
  return openDialog({ title: "Share " + issue.identifier, action: "Share", submit: () => api("POST", path + "/access", { principalID: who.value, role: role.value }).then(() => refresh()),
    body: [error.el, fieldRow([formField("Share with", who), formField("As", role)], "They get " + issue.identifier
      + " alone: nothing of the repository, or of its other issues. A Reader only reads it. An Editor changes it and comments on it."), holders] });
}

// peopleOf are the members and the agents of choices whom an issue may be shared with, by name.
const peopleOf = ({ members, agents }) => [...members.map((m) => ({ id: m.userID, name: m.displayName })),
  ...agents.filter((a) => !a.retiredAt).map((a) => ({ id: a.id, name: a.name + " (agent)" }))].sort((a, b) => a.name.localeCompare(b.name));

// holderRow is somebody who holds a role on an issue by name, g, with stop, for whom may take it back.
function holderRow(g, stop) {
  const { avatar, name } = principalParts(g, { agent: g.kind === "agent", size: 28 });
  const button = stop ? iconButton("x", "Stop sharing with " + g.displayName, { title: "Stop sharing", onclick: () => stop(button) }) : null;
  return listRow({ lead: avatar, title: name, meta: "By name" }, rowAside(issueRoles[g.role]), button);
}

// byRole are those whom nobody shared issue with, who read it since they read its repository's issues.
const byRole = (issue, grants) => listRow({ glyph: "users", title: "Whoever reads " + (issue.repository ? issue.repository.slug + "\u2019s" : "its repository\u2019s") + " issues", meta: grants.length ? null : "Nobody else, by name" }, rowAside("By role"));
