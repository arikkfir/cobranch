// The head of an issue: what is done with it as a whole. In the side panel those are Edit, More and Give it to an agent, and on
// its page the shell draws them, at the end of the breadcrumbs, or in a phone's header and at its foot (lib/layout.js recrumb),
// over the subject line and the properties.

import { worksIn } from "./agent.js";
import { api } from "./api.js";
import { copyIcon } from "./code.js";
import { ask } from "./dialog.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { editButton } from "./issuedraft.js";
import { factsRow } from "./issuefacts.js";
import { issuePath } from "./issues.js";
import { visiting } from "./organization.js";
import { base } from "./state.js";
import { plainSubject, subjectLine } from "./subjectline.js";
import { aiButton, ghostButton, secondaryButton } from "./ui/actions.js";
import { pageTitle } from "./ui/containers.js";
import { menuButton, menuDivider, menuItem, moreButton, showSaving } from "./ui/overlay.js";
import { agentAvatar } from "./ui/people.js";

// issueHead is the head of the page of page's issue: its subject line over its properties, with grants, whom it is shared with.
export const issueHead = (page, grants) => h("header", { class: "issue-head" }, pageTitle(subjectLine(page.issue.title, "title"), { large: true }), factsRow(page, grants));

// issueCrumbs are the breadcrumbs of page's issue, as recrumb takes them, with what a member does with it: under the issues, and
// an epic under the epics there. A visitor finds it under its repository's issues.
export function issueCrumbs(page) {
  const { org, issue } = page, home = { label: org.name, href: base + org.slug }, its = { label: issue.identifier, code: true, phone: { name: issue.identifier } };
  if (visiting(org)) {
    const { slug } = issue.repository ?? {};
    return [home, ...(slug ? [{ label: slug, href: home.href + "/" + slug, code: true }, { label: "Issues", href: home.href + "/" + slug + "/issues" }] : []), its];
  }
  const more = () => moreItems(page), branch = branchName(issue), issues = home.href + "/issues", isEpic = issue.kind === "epic";
  return [home, { label: "Issues", href: issues }, ...(isEpic ? [{ label: "Epics", href: issues + "/views/epics" }] : []), { ...its, copyButton: isEpic ? null : copyIcon(branch, "Copy a branch name: " + branch, "git-branch"),
    tools: [editButton(page, (attrs) => ghostButton("Edit", { size: "m", glyph: "pencil", ...attrs })), moreButton("More", more, { size: 36 }), giveToAgent(page)],
    phone: { ...its.phone, more, actions: [giveToAgent(page), editButton(page, (attrs) => secondaryButton("Edit", { size: "l", ...attrs }))].filter(Boolean) } }];
}

// branchName is the name to give a branch that works on an issue: its identifier and the words of its subject line in
// lowercase, cut at a word within 60 characters, as Linear's "Copy git branch name" does.
function branchName(i) {
  const words = plainSubject(i.title).toLowerCase().normalize("NFKD").replace(/[̀-ͯ'’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const name = (i.identifier.toLowerCase() + "-" + words).replace(/-$/, "");
  return name.length <= 60 ? name : name.slice(0, 61).replace(/-[^-]*$/, "");
}

// moreItems are what else is done with page's issue: its key, a name for its branch and its link to copy, and Delete for
// issues.manage. issueMore is More, which opens them, for a member.
function moreItems({ org, issue, can, fail, path, tag, onDelete }) {
  const isEpic = issue.kind === "epic";
  const copy = (word, glyph, text) => menuItem(word, { glyph, title: text, onclick: () => navigator.clipboard.writeText(text).catch(fail) });
  const remove = () => ask("Delete " + issue.identifier + "?", isEpic ? "It goes with its activity, comments and relations. Its issues stay, in no epic. An epic that won\u2019t be done is Canceled instead."
    : "It goes with its activity, comments and relations. Its branches stay. An issue that won\u2019t be done is Canceled instead.", "Delete",
  () => api("DELETE", path, undefined, { "If-Match": tag }).then(() => onDelete()));
  return [copy("Copy key", "copy", issue.identifier), isEpic ? null : copy("Copy branch name", "git-branch", branchName(issue)), copy("Copy link", "link", location.origin + base + issuePath(org, issue).slice(1)),
    can("issues.manage") ? [menuDivider(), menuItem(isEpic ? "Delete epic" : "Delete issue", { glyph: "trash-2", danger: true, onclick: remove })] : null];
}
export const issueMore = (page) => (visiting(page.org) ? null : moreButton("More", () => moreItems(page)));

// giveToAgent is Give it to an agent, which opens a Menu of the organization's agents and assigns the issue to the one
// picked, which plans it first, showing it saving (showSaving) meanwhile. It is null for a viewer who may not assign it,
// for an epic, on which no agent works, while an agent works on it, and where none works on what it is about.
export function giveToAgent({ issue, can, choices, save }) {
  if (issue.kind === "epic" || issue.drive || !can("issues.write") || !can("agents.assign")) return null;
  return agentsMenu("Give it to an agent", choices.agents.filter((a) => worksIn(a, issue.repository?.id)), (a, button) =>
    showSaving(button, [icon("sparkles"), "Giving it to " + a.name], save({ assigneeID: a.id })), issue.assignee?.id);
}

// agentsMenu is the violet button that says words over a menu of agents, the one of ID assigneeID checked: pick(agent,
// button) takes the one picked. Null where there is no agent.
export function agentsMenu(words, agents, pick, assigneeID) {
  if (!agents.length) return null;
  const button = aiButton(words, { size: "l", glyph: "sparkles", class: "issue-assign" });
  return menuButton(button, () => agents.map((a) => menuItem(a.name, { lead: agentAvatar(a.name), checked: a.id === assigneeID, onclick: () => pick(a, button) })));
}
