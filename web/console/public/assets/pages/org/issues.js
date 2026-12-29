import { worksIn } from "../../lib/agent.js";
import { agentAtWork, needsYouNotice } from "../../lib/agentatwork.js";
import { api } from "../../lib/api.js";
import { issueSubject } from "../../lib/chat.js";
import { ask, openDialog } from "../../lib/dialog.js";
import { h, putChildren } from "../../lib/dom.js";
import { epicHead } from "../../lib/epic.js";
import { assignToAgent, branchesCard, descriptionField, descriptionHelp, descriptionView, issueActivity, issueContext, issueFacts, issueHeader, noDescription,
  readIssue, relationsCard, sharedCard, subjectHelp } from "../../lib/issue.js";
import { filesCard } from "../../lib/issuefiles.js";
import { holdsIssues, issueCan, issueChoices, issuePath, issuesPath, issueStatuses, labelPill, labelTones, latestIssueOrder, latestIssuePaths } from "../../lib/issues.js";
import { leadsTo } from "../../lib/island.js";
import { conditionOf, epicName, filterParams } from "../../lib/issueviews.js";
import { pageHeading, recrumb } from "../../lib/layout.js";
import { drawAgain, followLists, readTagged } from "../../lib/live.js";
import { visiting } from "../../lib/organization.js";
import { go, redirect } from "../../lib/router.js";
import { remember } from "../../lib/sections.js";
import { base, me } from "../../lib/state.js";
import { issueStatusIcon } from "../../lib/statusicons.js";
import { subjectLine } from "../../lib/subjectline.js";
import { ghostButton, link, primaryButton, secondaryButton, showBusy, showReady } from "../../lib/ui/actions.js";
import { card, cardBody, cardFooter, emptyCard, factsOf, failure, notice } from "../../lib/ui/containers.js";
import { actionsCell, actionsColumn, cell, mutedCell, numberCell, table, tableBody, tableRow } from "../../lib/ui/data.js";
import { formField, groupField, select, showChoices, textArea, textField } from "../../lib/ui/forms.js";
import { menuDivider, menuGroup, menuItem } from "../../lib/ui/overlay.js";
import { latestIssue } from "../../lib/ui/shell.js";
import { pill } from "../../lib/ui/status.js";
import { issuesView, viewHref, viewIcons } from "../../lib/viewbar.js";

// nav is the island's Issues, whose menu holds the views, then five issues at most, from those the viewer opened last and
// the open ones that changed last (lib/issues.js latestIssueOrder), then New issue. It follows the open ones; the views
// have no ETag to follow, so the pages that pin, rename or delete one read the section again.
export const nav = { label: "Issues", order: 10, icon: "circle-dot", itemOrder: latestIssueOrder, items: readLatest, rows: issueRows };
async function readLatest({ org, visited }) {
  const paths = latestIssuePaths(org, visited);
  const views = visiting(org) ? Promise.resolve([]) : api("GET", "/orgs/" + org.slug + "/issue-views").then((d) => d.views).catch(() => []);
  const lists = await Promise.all(paths.map((path) => readTagged(path)));
  const listed = new Map(lists.flatMap((l) => l.data.issues).map((i) => [i.number, issueItem(org, i)]));
  return { items: [...listed.values()], views: await views, sought: visited, follow: [paths[0], lists[0].tag] };
}
function issueRows({ org, href, read, latest }) {
  return [
    menuGroup("Views", [menuItem("All issues", { glyph: viewIcons.all, ...leadsTo(href, { exact: true }) }), ...pinnedViews(read?.views ?? []).map((v) =>
      menuItem(v.id === "mine" ? "My issues" : v.name, { glyph: viewIcons[v.id] ?? "pin", ...leadsTo(base + viewHref(org, {}, v.id).slice(1), { exact: true }) }))]),
    latest((i) => latestIssue(i.identifier, subjectLine(i.title), { lead: issueStatusIcon(issueStatuses[i.status]), ...leadsTo(i.href) }), { heading: "Lately", nothing: "No issue yet." }),
    holdsIssues(org, "issues.write") ? [menuDivider(), menuItem("New issue", { glyph: "plus", ...leadsTo(href + "/new") })] : null];
}
// pinnedViews are the ones of views that the menu shows under All issues: Board, My issues and Epics, built in, then those
// the viewer pinned, by name.
function pinnedViews(views) {
  const builtInIDs = Object.keys(viewIcons), builtIn = views.filter((v) => v.builtIn && v.id !== "all" && viewIcons[v.id]);
  return [...builtIn.sort((a, b) => builtInIDs.indexOf(a.id) - builtInIDs.indexOf(b.id)), ...views.filter((v) => !v.builtIn && v.pinned).sort((a, b) => a.name.localeCompare(b.name))];
}
// allowed opens the list and the labels to a member with issues.read at the organization or on any of its repositories,
// and an issue's page to anyone else too: a visitor reads the issues of the repositories it makes public, one by one, and the API answers no other.
export const allowed = (can, sub, org) => (!visiting(org) && holdsIssues(org, "issues.read")) || (!!sub && sub !== "new" && sub !== "labels" && sub !== "views");
// crumbs names the list, its labels, its form or an issue; a visitor's issue alone, until its page names its repository's
// issues before it (visitorCrumbs), since a visitor has no list of the organization's.
export const crumbs = ({ org, sub }) => sub === "labels" ? [{ label: "Labels" }] : visiting(org) ? [{ label: sub, code: true }] : [{ label: "Issues", href: base + org.slug + "/issues" },
  ...(sub === "new" ? [{ label: "New" }] : sub === "views" ? [] : sub ? [{ label: sub, code: true }] : [])];
// visitorCrumbs is an issue's breadcrumbs as a visitor reads it: under its repository's issues, where they found it.
const visitorCrumbs = (org, main, issue) => recrumb(main, [{ label: org.name, href: base + org.slug },
  ...(issue.repository ? [{ label: issue.repository.slug, href: base + org.slug + "/" + issue.repository.slug, code: true },
    { label: "Issues", href: base + org.slug + "/" + issue.repository.slug + "/issues" }] : []), { label: issue.identifier, code: true }]);
// visitorsSeeSubject says that a visitor reads an issue's comments on its page; subject is that conversation, where what
// the viewer may do is what the issue says, unless they may do everything at the organization, or only visit it.
export const visitorsSeeSubject = true;
export const placement = "beside";
export const subject = ({ org, can, sub }) => {
  const number = sub && /^(?:[A-Za-z][A-Za-z0-9]*-)?(\d+)$/.exec(sub);
  if (!number) return null;
  const subjectFor = (canHere) => issueSubject(org, Number(number[1]), sub, canHere);
  if (visiting(org) || can("issues.manage")) return subjectFor(can);
  return api("GET", "/orgs/" + org.slug + "/issues/" + number[1]).then((issue) => subjectFor((p) => issueCan(can, [])(p, issue)));
};

// newKind is the kind of what the New issue form creates, as its address says.
const newKind = () => (new URLSearchParams(location.search).get("kind") === "epic" ? "epic" : "issue");

// heading is the issues' Page header, with New issue, or New epic over the view Epics, for a viewer with issues.write
// on any repository, over the view the page shows; New issue's, New epic's and Labels'; and none on an issue's page, which heads itself.
export const heading = ({ org, sub, rest }) => {
  if (sub === "new" && newKind() === "epic") return pageHeading({ title: "New epic", description: "Say what the work is for, and when it is done. Its issues say how, one by one." });
  if (sub === "new") return pageHeading({ title: "New issue", description: "Say what should change and why. Assign it to an agent to have it plan the work first." });
  if (sub === "labels") return pageHeading({ title: "Labels", description: org.name + "'s labels, shared by every repository's issues. A label an issue names that doesn't exist yet is created here.", actions: [] });
  if (sub && sub !== "views") return null;
  return pageHeading({ title: "Issues", description: "What " + org.name + " has decided to do, across its repositories. Assign an issue to an agent and it plans the work first.",
    actions: holdsIssues(org, "issues.write") ? [newIssueButton(org, sub === "views" && rest?.[0] === "epics" ? "epic" : "issue")] : [] });
};
export default ({ org, main, can, sub, rest, head }) => showIssues(org, main, can, sub, rest, head);

const newIssueButton = (org, kind) => primaryButton("New " + kind, { size: "m", glyph: "plus", href: base + org.slug + "/issues/new" + (kind === "epic" ? "?kind=epic" : ""), "data-nav": "" });

// issueItem is an issue as one of the latest of the section Issues (lib/sections.js), which its status and the time it last
// changed order.
const issueItem = (org, i) => ({ key: String(i.number), identifier: i.identifier, title: i.title, href: base + issuePath(org, i).slice(1), status: i.status, updatedAt: i.updatedAt });
// A label's colour, by the names the label dialog offers.
const labelColors = { gray: "Gray", blue: "Blue", green: "Green", yellow: "Yellow", red: "Red" };

// showIssues is the Issues page's: a view of the issues, the form that creates one, the labels, or an issue's page,
// by what follows issues/. Its address alone shows view All issues, and views/<id> another, as an epic's page does.
async function showIssues(org, main, can, sub, rest, head) {
  if (sub === "new" && holdsIssues(org, "issues.write")) return showNewIssue(org, main, can);
  if (sub === "labels") return showLabels(org, main, can, head);
  if (sub === "views" && rest?.[0]) return main.replaceChildren(...await issuesView({ org, can, viewID: rest[0] }));
  if (sub && sub !== "new" && sub !== "views") return showIssue(org, main, can, sub, { viewID: (rest?.[0] === "views" && rest[1]) || "all" });
  main.replaceChildren(...await issuesView({ org, can }));
}

// showNewIssue is the form that creates an issue, or an epic (newKind): the repository it belongs to, one where the
// viewer holds issues.write, the epic it is in, for an issue, its title and description, whom it is assigned to and its labels, by name, those the organization lacks made
// first for a viewer with issues.manage.
async function showNewIssue(org, main, can) {
  const { members, agents, repositories, labels, epics } = await issueChoices(org);
  const kind = newKind();
  const error = failure();
  const writable = repositories.filter((r) => issueCan(can, repositories)("issues.write", { repository: r }));
  // A repository's Issues tab asks for one in it.
  const asked = writable.length === 1 ? writable[0].id : new URLSearchParams(location.search).get("repository");
  const repository = select([["", "Choose a repository"], ...writable.map((r) => [r.id, r.slug])], { name: "repositoryID", required: true, value: asked });
  // An epic's Add issue asks for one in it.
  const inEpic = new URLSearchParams(location.search).get("epic");
  const epic = kind === "epic" ? null : select([["", "No epic"], ...epics.filter((e) => e.open || String(e.number) === inEpic).map((e) => [String(e.number), epicName(e)])],
    { name: "epicNumber", value: inEpic });
  const title = textField({ name: "title", required: true, autofocus: true, maxlength: 200, placeholder: kind === "epic" ? "Sign in with a passkey" : "Show pushes before the worker finishes" });
  const description = textArea({ name: "description", rows: 4, maxlength: 65536 });
  const assign = can("agents.assign");
  // offer lists who may take the issue: its members, and the agents that work in the repository it is about, drawn
  // again when that changes, keeping the choice while it is still offered.
  const assignee = select([], { name: "assigneeID" });
  const offer = () => showChoices(assignee, [["", "Nobody yet"], ...members.map((m) => [m.userID, m.displayName + (m.userID === me.id ? " (you)" : "")]),
    ...(assign ? agents.filter((a) => worksIn(a, repository.value || undefined)).map((a) => [a.id, a.name + (a.repositorySlug ? " · " + a.repositorySlug + "'s agent" : " · agent")]) : [])], assignee.value);
  offer();
  repository.addEventListener("change", offer);
  const labelsInput = textField({ name: "labels", placeholder: labels.slice(0, 2).map((l) => l.name).join(", ") || "bug, docs", autocomplete: "off" });
  const create = primaryButton("Create " + kind, { type: "submit" });
  main.replaceChildren(error.el, card({ class: "new-issue", onsubmit: async (e) => {
    e.preventDefault();
    showBusy(create);
    try {
      const labelIDs = await labelsNamed(org, labels, labelsInput.value, can("issues.manage"));
      const i = await api("POST", "/orgs/" + org.slug + "/issues", { kind, epicNumber: Number(epic?.value) || undefined, title: title.value, description: description.value,
        assigneeID: assignee.value || undefined, repositoryID: repository.value, labelIDs });
      go(issuePath(org, i));
    } catch (err) {
      error.fail(err);
      showReady(create);
    }
  } },
  cardBody([formField("Repository", repository, kind === "epic" ? "Whoever may read this repository’s issues reads this epic. Its issues can be in any repository."
      : "Whoever may read this repository’s issues reads this one. Its branches can be in any repository."),
    epic ? formField("Epic", epic, "Optional. The larger piece of work this issue is part of.") : null,
    formField("Subject line", title, subjectHelp),
    descriptionField(org, description, "new", descriptionHelp + (kind === "epic" ? "" : " Evidence and \"Done when\" help an agent act on it.")),
    formField("Assignee", assignee, (kind === "epic" ? "Who leads it: nobody yet, or a member" + (assign ? " or an agent" : "") + " who may read it."
      : "Nobody yet, or a member" + (assign ? " or an agent" : "") + " who may read the issue." + (assign ? " An agent plans it first." : ""))),
    formField("Labels", labelsInput, can("issues.manage") ? "Comma-separated; new ones are created." : "Comma-separated, of the organization's labels.")]),
  cardFooter(secondaryButton("Cancel", { href: base + org.slug + "/issues" + (kind === "epic" ? "/views/epics" : ""), "data-nav": "" }), create)));
}

// labelsNamed answers the IDs of the labels a comma-separated text names, by name in any case, making those the
// organization lacks for a viewer who may (manage), and refusing them otherwise.
async function labelsNamed(org, labels, text, manage) {
  const names = [...new Set(text.split(",").map((n) => n.trim()).filter(Boolean))];
  const ids = [];
  for (const name of names) {
    const knownLabel = labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (knownLabel) { ids.push(knownLabel.id); continue; }
    if (!manage) throw new Error("There is no label " + name + ", and making one takes issues.manage.");
    const newLabel = await api("POST", "/orgs/" + org.slug + "/labels", { name, color: "gray", description: "" });
    labels.push(newLabel);
    ids.push(newLabel.id);
  }
  return ids;
}

// showIssue is an issue's page: its key, status and title over its rendered description, its files, its relations to
// other issues, the branches linked to it and its activity, oldest first, under a notice while its agent waits for the
// viewer, without its comments, which the
// conversation holds; beside them, its properties, each changed from its menu for a viewer with issues.write on it, from the
// version the page shows, the agent that works on it (agentAtWork) or Assign to an agent, and for a member whom it is shared with. An epic's page shows its issues (epicSection), at the page's full
// width, in place of branches and of Assign to an agent, in the view of viewID; epic is the section that shows them
// already, when the page draws itself again, with message, what it has to say. It opens the issue by the number its
// identifier ends in, so a link made before the organization changed its key still opens it. It follows the issue, its
// activity, its files, its relations and its branches, and draws itself again once one changes, or once the issue is
// deleted. A visitor finds it under its repository's issues in the breadcrumbs.
async function showIssue(org, main, can, identifier, { viewID = "all", message = "", epic = null } = {}) {
  const number = /^(?:[A-Za-z][A-Za-z0-9]*-)?(\d+)$/.exec(identifier);
  if (!number) return redirect("/" + org.slug + "/issues");
  let read, choices;
  try {
    [read, choices] = await Promise.all([readIssue(org, number[1], !visiting(org)), issueChoices(org)]);
  } catch (err) {
    if (err.status !== 404) throw err;
    return main.replaceChildren(emptyCard("circle-dot", "No such issue",
      "There is no " + (visiting(org) ? "public issue " : "issue ") + identifier + " in " + org.name + ".",
      visiting(org) ? secondaryButton("Back to its repositories", { size: "m", href: base + org.slug, "data-nav": "" })
        : secondaryButton("Back to the issues", { size: "m", href: base + org.slug + "/issues", "data-nav": "" })));
  }
  const { issue } = read;
  if (issue.identifier !== identifier) return redirect(viewHref(org, { epic: issue }, viewID));
  if (visiting(org)) visitorCrumbs(org, main, issue);
  else remember(org, "issues", issueItem(org, issue));
  const error = failure();
  const again = (says) => showIssue(org, main, can, issue.identifier, { viewID, message: says, epic: section });
  const page = issueContext(read, { org, can: issueCan(can, choices.repositories), choices, fail: error.fail, refresh: again, onDelete: () => go("/" + org.slug + "/issues") });
  const section = issue.kind === "epic" ? epic || await epicSection(page, viewID) : null;
  section?.show(page);
  const columns = (...parts) => h("div", { class: "issue-columns" }, h("div", { class: "issue-main" }, issueHeader(page), needsYouNotice(page, read.drive), descriptionView(org, issue, noDescription(page.can), { onCanvas: true }), parts),
    h("aside", { class: "issue-side" }, card({}, factsOf(issueFacts(page))), agentAtWork(page, read.drive) || assignToAgent(page), sharedCard(page, read.grants)));
  const files = filesCard(page, read.files);
  const relations = relationsCard(page, read.relations);
  const activity = issueActivity(issue, read.events);
  // The section stays in the page while the rest is drawn again, with its scroll and a drag in it.
  putChildren(main, [message ? notice("warning", null, message) : null, error.el,
    ...(section ? [columns(), section.el, files, relations, activity] : [columns(files, relations, branchesCard(org, issue, read.branches), activity)])].filter(Boolean));
  const still = () => error.el.isConnected;
  followLists(read.lists, still, () => drawAgain(() => again(), still), { gone: true });
}

// epicSection is the issues of page's issue, an epic, on its page: how many are delivered, Add issue, and the view of
// viewID, as Issues shows it (lib/viewbar.js). show(page) draws the epic's progress as page has it. The view follows its
// issues itself, until the Console draws another page.
async function epicSection({ org, can, choices, issue }, viewID) {
  const head = h("div", { class: "epic-section-head" });
  const view = await issuesView({ org, can, choicesRead: choices, epic: issue, viewID });
  return { el: h("section", { class: "epic-section" }, head, view), show: (page) => head.replaceChildren(...epicHead(page, "section")) };
}

// showLabels lists the organization's labels by name, each with what it is for and how many issues carry it, which
// opens them; for a viewer with issues.manage, New label and each row's Edit and Delete, from the version shown, in
// dialogs.
async function showLabels(org, main, can, head) {
  const path = "/orgs/" + org.slug + "/labels";
  const labels = (await api("GET", path)).labels;
  const manage = can("issues.manage");
  const error = failure();
  const refresh = () => showLabels(org, main, can, head);
  const remove = (l) => ask("Delete " + l.name + "?", l.issues ? "It comes off " + (l.issues === 1 ? "its issue." : "its " + l.issues + " issues.") : "No issue carries it.", "Delete",
    () => api("DELETE", path + "/" + l.id, undefined, { "If-Match": '"' + l.version + '"' }).then(refresh));
  const actions = head?.querySelector(".page-header-actions");
  if (actions) actions.replaceChildren(manage ? primaryButton("New label", { size: "m", glyph: "plus", onclick: () => labelDialog(path, null, refresh) }) : "");
  const row = (l) => tableRow([cell(labelPill(l)), mutedCell(l.description),
    numberCell(link(String(l.issues), base + viewHref(org, {}, "all").slice(1) + "?" + filterParams([conditionOf("labels", "is", [l.id])]), { "data-nav": "", title: l.issues === 1 ? "1 issue" : l.issues + " issues" })),
    manage ? actionsCell([ghostButton("Edit", { size: "xs", onclick: () => labelDialog(path, l, refresh) }),
      ghostButton("Delete", { size: "xs", onclick: () => remove(l) })]) : null]);
  main.replaceChildren(error.el, labels.length
    ? table("Labels", ["Label", "Description", { name: "Issues", number: true }, manage ? actionsColumn : null], tableBody(labels.map(row)), { fixed: true, class: "labels-table" })
    : emptyCard("circle-dot", "No labels yet",
      manage ? "A label tags issues to find them by. Make the first." : "Nobody has made a label yet.",
      manage ? primaryButton("New label", { size: "m", glyph: "plus", onclick: () => labelDialog(path, null, refresh) }) : null));
}

// labelDialog makes a label, or changes l from the version shown, in a dialog: its name, in lower case, its colour
// picked from Swatches that show the name as each colour's Pill, and its description; then refresh.
function labelDialog(path, l, refresh) {
  const name = textField({ name: "name", required: true, maxlength: 50, value: l ? l.name : "", autocomplete: "off" });
  const description = textField({ name: "description", maxlength: 200, value: l ? l.description : "" });
  const shownNames = [];
  const swatches = h("div", { class: "swatches" }, Object.keys(labelTones).map((c) => {
    const shownName = h("span", {}, name.value || "label");
    shownNames.push(shownName);
    const chosen = c === (l ? l.color : "blue");
    return h("label", { class: "swatch" + (chosen ? " is-chosen" : ""), title: labelColors[c] }, h("input", { type: "radio", name: "color", value: c, checked: chosen, "aria-label": labelColors[c] }), pill(shownName, { tone: labelTones[c], glyph: "check" }));
  }));
  swatches.addEventListener("change", () => {
    for (const s of swatches.children) s.classList.toggle("is-chosen", s.firstChild.checked);
  });
  name.addEventListener("input", () => {
    const at = name.selectionStart;
    name.value = name.value.toLowerCase();
    name.setSelectionRange(at, at);
    for (const shownName of shownNames) shownName.textContent = name.value || "label";
  });
  const body = () => ({ name: name.value, color: swatches.querySelector("input:checked").value, description: description.value });
  openDialog({ title: l ? "Edit label" : "New label", action: l ? "Save" : "Create label",
    body: [formField("Name", name, "Lower case; shown as a tag on the issue."),
      groupField("Colour", swatches, "Blue reads as a topic, green as done, yellow as a warning, red as a bug.", { role: "radiogroup" }),
      formField("Description", description, "Optional; shown on the Labels page and as the tag's tooltip.")],
    submit: () => (l ? api("PATCH", path + "/" + l.id, body(), { "Content-Type": "application/merge-patch+json", "If-Match": '"' + l.version + '"' })
      : api("POST", path, body())).then(refresh) });
}
