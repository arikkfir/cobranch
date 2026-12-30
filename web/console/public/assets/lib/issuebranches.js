// The branches linked to an issue: on its page a row each, with its stops, under the sentence that says where the issue is
// (Figma "Where this issue is"), in the side panel a Side line each, and the dialog that links one.

import { api } from "./api.js";
import { branchPill } from "./branches.js";
import { copyBranchName } from "./code.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { whenExactly } from "./format.js";
import { closedStatuses, issueBranchHref, linkHow, linkOrigins, linkVerbs } from "./issues.js";
import { visiting } from "./organization.js";
import { branchStages, issueBranchIcon } from "./statusicons.js";
import { branchStanding, branchStops } from "./stops.js";
import { ghostButton, iconButton, showBusy, showReady } from "./ui/actions.js";
import { sideLine, sideLines, sideNote, sideSection } from "./ui/containers.js";
import { formField, groupField, option, optionsField, pickField, radio, searchField, select, showError, showHelp, showPicked } from "./ui/forms.js";
import { menuItem, menuNote } from "./ui/overlay.js";
import { pill, statusIcon, statusWord } from "./ui/status.js";

const countOfBranches = ({ length }) => length + (length === 1 ? " branch" : " branches");
// branchesDo is what branches do for an issue, before how many there are: some fix it, or all are only a part of it.
const branchesDo = (branches) => (branches.length && branches.every((b) => b.verb !== "fixes") ? "Worked on by" : "Fixed by");

// branchesOnPage are the branches linked to page's issue, under how many there are, or how to link one. Whoever has
// issues.write links another here, where they read a repository to link one of. none is what stands there without any
// while an agent has the issue.
export function branchesOnPage(page, branches, none = null) {
  const isLinker = page.can("issues.write") && page.choices.repositories.length > 0;
  return h("section", { class: "issue-branches" },
    h("header", { class: "issue-branches-head" }, h("h2", { class: "issue-branches-title" }, branchesDo(branches) + (branches.length ? " " + countOfBranches(branches) : "")),
      isLinker ? ghostButton("Link a branch", { size: "xs", glyph: "plus", onclick: () => linkBranch(page, branches) }) : null),
    branches.length ? h("ul", { class: "issue-branch-rows" }, branches.map((b) => branchRow(page, b))) : h("p", { class: "issue-branches-none" }, none ?? noBranch(page, isLinker)));
}

// noBranch says that no branch works on page's issue, and, while it is open and to a member, how one is linked to it.
function noBranch({ org, issue }, isLinker) {
  if (closedStatuses.includes(issue.status)) return "No branch.";
  const key = issue.identifier, named = "Push one whose name holds " + key.toLowerCase(), written = "write \u201cPart of " + key + "\u201d in a branch\u2019s description";
  return "No branch yet." + (visiting(org) ? "" : " " + named + (isLinker ? ", " + written + ", or link one here." : ", or " + written + "."));
}

const branchPath = (org, repository, name) => "/orgs/" + org.slug + "/repos/" + repository.slug + "/branches/" + encodeURIComponent(name) + "/issues/";

// branchRow is b, a branch linked to page's issue: its name, which opens it, its number, what it does for the issue, whose
// tooltip says how it was linked, its repository and how far it got. One that was archived without a merge says so alone.
// Whoever has issues.write takes it off, which holds: neither its name nor its description links it again.
function branchRow(page, b) {
  const { org, issue, can, refresh, fail } = page, isDropped = b.stage === "abandoned";
  const { tone, glyph, words } = isDropped ? { tone: "neutral" } : b.stops ? branchStanding(b.stops) : { tone: branchStages[b.stage].tone, words: branchStages[b.stage].word };
  const unlink = can("issues.write") ? iconButton("x", "Unlink " + b.name, { title: "Unlink", class: "issue-row-action", onclick: () => {
    showBusy(unlink);
    api("DELETE", branchPath(org, b.repository, b.name) + issue.number).then(() => refresh()).catch((err) => { showReady(unlink); fail(err); });
  } }) : null;
  return h("li", { class: "issue-branch" },
    h("div", { class: "issue-branch-name" }, statusIcon(tone, "git-branch"), h("a", { class: "issue-branch-link", href: issueBranchHref(org, b), "data-nav": "", title: b.name }, b.name),
      h("span", { class: "issue-branch-code" }, "#" + b.number), pill(linkVerbs[b.verb], { title: linkHow(b) + ", " + whenExactly(b.linkedAt), class: "issue-branch-verb" }),
      h("span", { class: "issue-branch-code issue-branch-repository" }, b.repository.slug)),
    isDropped ? null : branchStops("The stops of " + b.name, b.stops, { size: "wide", class: "issue-branch-stops" }),
    h("div", { class: "issue-branch-standing" }, isDropped ? pill("Archived", { glyph: "archive" }) : statusWord(tone, glyph, words)), unlink);
}

// branchesInPanel is Fixed by in the side panel: the branches linked to page's issue, each its number, after its repository's slug
// where the issue is of another, and its name, which open its page, or the archived branch's, with its status as a request to
// merge, or that it is archived. A line's tooltip says what the link does and what made it. With none, it says how a member
// links one.
export function branchesInPanel({ org, issue }, branches) {
  const line = (b) => sideLine(issueBranchIcon(b), h("code", {}, b.name), { key: (b.repository.id === issue.repository?.id ? "" : b.repository.slug) + "#" + b.number, href: issueBranchHref(org, b),
    title: b.repository.slug + " \u00b7 " + linkVerbs[b.verb] + " \u00b7 linked " + linkOrigins[b.linkOrigin] + ", " + whenExactly(b.linkedAt),
    more: copyBranchName(b.name), end: b.deleted ? pill("Archived", { glyph: "archive" }) : b.status ? branchPill(b.status) : null });
  return sideSection({ title: branchesDo(branches), meta: branches.length ? countOfBranches(branches) : null }, branches.length ? sideLines(branches.map(line))
    : sideNote("No branch yet." + (visiting(org) ? "" : " Push one whose name holds " + issue.identifier.toLowerCase() + ".")));
}

// linkBranch links a branch to page's issue, in a dialog: its repository, the issue's own first, one of its open branches that
// aren't among linked, those the issue has, and what it does for the issue.
function linkBranch(page, linked) {
  const { org, issue, choices: { repositories }, refresh } = page, key = issue.identifier;
  let repository = repositories.find((r) => r.id === issue.repository?.id) ?? repositories[0], offered = [], picked = null;
  const pick = (b) => {
    picked = b;
    showPicked(field, b && b.name + " #" + b.number, offered.length ? "Pick one" : "No branch to link");
    el.querySelector(".dialog-actions [type=submit]").disabled = !b;
  };
  const place = select(repositories.map((r) => [r.id, r.slug]), { size: "l", value: repository?.id, onchange: () => {
    repository = repositories.find((r) => r.id === place.value);
    read();
  } });
  const field = pickField(() => offeredBranches(offered, picked, pick), { name: "Branch", size: "l", searched: true }), branch = groupField("Branch", field);
  const verbs = [["fixes", "It fixes " + key, "The issue is Merged once the branch is."], ["part-of", "It is part of " + key, "Merging it alone leaves the issue In progress."]]
    .map(([value, words, help]) => option(radio({ name: "verb", value, checked: value === "fixes" }), words, help));
  // read offers the branches of the repository picked, unless another was picked before they arrived.
  const read = async () => {
    const asked = repository, opener = field.querySelector("button");
    offered = [];
    opener.disabled = true;
    pick(null);
    showPicked(field, null, "Reading its branches");
    showHelp(branch, null);
    const answer = await api("GET", "/orgs/" + org.slug + "/repos/" + asked.slug + "/branches").catch((err) => ({ err }));
    if (asked !== repository) return;
    // main is the one branch without a status.
    offered = (answer.branches ?? []).filter((b) => b.status && !linked.some((l) => l.repository.id === asked.id && l.number === b.number));
    opener.disabled = !offered.length;
    pick(null);
    if (answer.err) showError(branch, "Its branches could not be read. " + answer.err.message, opener);
    else showHelp(branch, offered.length ? null : asked.slug + " has no other branch that is open. Push one, and pick it here.");
  };
  const el = openDialog({ title: "Link a branch to " + key, action: "Link the branch", body: [formField("Repository", place), branch, optionsField("What it does", verbs, null, { role: "radiogroup" })],
    submit: () => api("PUT", branchPath(org, repository, picked.name) + issue.number, { verb: el.querySelector("[name=verb]:checked").value }).then(() => refresh()) });
  read();
}

// offeredBranches is what the field of a branch opens: a search that finds one of branches by its name or its number, and
// those, each with its number, the one picked checked. choose hears the one pressed.
function offeredBranches(branches, picked, choose) {
  const rows = branches.map((b) => ({ said: (b.name + " #" + b.number).toLowerCase(), el: menuItem(b.name, { tail: "#" + b.number, checked: b === picked, onclick: () => choose(b) }) }));
  const none = menuNote("No open branch matches.");
  none.hidden = true;
  const find = (words) => {
    for (const { said, el } of rows) el.hidden = !said.includes(words.toLowerCase());
    none.hidden = rows.some(({ el }) => !el.hidden);
  };
  return [searchField("Find a branch", find), [h("div", { role: "group", "aria-label": "Branches" }, rows.map(({ el }) => el)), none]];
}
