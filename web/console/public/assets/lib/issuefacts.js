// An issue's properties, and the menus that change them: under the subject line of its page, side by side, as Facts in the side
// panel (lib/issuepanel.js), and one by one in the issues' table and in New issue.

import { taskPage, worksIn } from "./agent.js";
import { h } from "./dom.js";
import { capitalized, monthDay, since, whenExactly } from "./format.js";
import { shareDialog } from "./issueshare.js";
import { epicItems, epicValue, issuePath, issueStatuses, labelPill, mayMove, moveDialog, propertyIcon, statusItems } from "./issues.js";
import { issueEstimates, issuePriorities } from "./issueviews.js";
import { labelsLink } from "./labels.js";
import { principalAvatar, principalParts } from "./principal.js";
import { base, me } from "./state.js";
import { subjectLine } from "./subjectline.js";
import { link, valueButton } from "./ui/actions.js";
import { fact, noValue } from "./ui/containers.js";
import { choicesButton, menuButton, menuDivider, menuItem, menuNote, showSaving } from "./ui/overlay.js";
import { agentAvatar, personAvatar, unclaimedAvatar } from "./ui/people.js";
import { statusWord } from "./ui/status.js";

// taskAtWork are the states of a task still at work on its issue, which the issue's Task row shows as a Status word.
export const taskAtWork = { queued: ["neutral", "clock", "Queued"], running: ["ai", "loader-circle", "Running"], waiting: ["neutral", "circle-pause", "Waiting"] };

// openedWords say when an issue was opened: how long ago on its first day, its date after. openedAt shows words, those.
const openedWords = (at) => (Date.now() - new Date(at).getTime() < 24 * 60 * 60 * 1000 ? since(at) : monthDay(at));
const openedAt = (at, words = openedWords(at)) => h("span", { title: whenExactly(at) }, words);
// openedBy is who opened it, as the end of a sentence.
const openedBy = (org, issue) => (issue.createdBy ? principalParts(issue.createdBy, { org }).name : "someone since gone");

// propertyValue is an issue's value of property (status, priority, estimate, assignee or epic) after its icon, but for a
// size, which is its letter alone; what the issue has none of reads as less.
export function propertyValue(property, issue) {
  if (property === "epic") return epicValue(issue.epic);
  if (property === "assignee") return issue.assignee ? [principalAvatar(issue.assignee), issue.assignee.displayName] : nobody();
  return choiceValue(property, issue[property]);
}
// choiceValue is the value v of a property that takes one of a few (propertyChoices).
const choiceValue = (property, v) => property !== "estimate" ? [propertyIcon(property, v, 14), propertyChoices[property][v].word]
  : v === "none" ? [noValue("No size")] : [h("span", { class: "issue-size" }, propertyChoices.estimate[v].word)];
// aloneValue is the same where no name stands before it, as on the issue's page: a size says that it is one, and no priority
// reads as less.
const aloneValue = (property, v) => (property === "estimate" && v !== "none" ? [h("span", { class: "issue-size-name" }, "Size"), choiceValue(property, v)]
  : property === "priority" && v === "none" ? [propertyIcon(property, v, 14), noValue(propertyChoices[property][v].word)] : choiceValue(property, v));
// nobody is the value of an issue's assignee when it has none.
const nobody = () => [unclaimedAvatar(), noValue("Nobody yet")];
// labelsValue is an issue's labels, each its Pill.
export const labelsValue = (labels) => (labels.length ? labels.map(labelPill) : [noValue("No labels")]);
// propertyChoices are the values of the properties that take one of a few, each with its word.
export const propertyChoices = { status: issueStatuses, priority: issuePriorities, estimate: issueEstimates };

// valueMenu is a Value button of size that shows value, the property name's, and opens a Menu of the items that build(choose)
// returns: choose(value, patch) saves patch with save, the button showing value saving meanwhile (showSaving).
export function valueMenu(name, value, build, save, size = "xs") {
  const button = valueButton(value, { size, "aria-label": name + ": change it" });
  return menuButton(button, () => build((picked, patch) => showSaving(button, picked, save(patch))), { name });
}

// labelsMenu is the same for labels, whose menu holds choices, labelChoices, and saves what changed as it closes:
// save(added, removed) takes their IDs, and shown(picked), given the choices then checked, is what shows meanwhile.
export function labelsMenu(value, choices, save, shown, size = "xs") {
  const button = valueButton(value, { size, "aria-label": "Labels: change them" }), ids = (changed) => changed.map((c) => c.id);
  return choicesButton(button, choices, (added, removed, picked) => showSaving(button, shown(ids(picked)), save(ids(added), ids(removed))), { name: "Labels" });
}

// choiceItems are the items of a menu that picks a value of property among choices, words by value, each with its
// icon, the one at value checked, which shows as shown answers it once it is picked.
export const choiceItems = (property, choices, value, choose, shown = choiceValue) => Object.entries(choices).map(([v, { word }]) =>
  menuItem(word, { lead: propertyIcon(property, v), checked: v === value, onclick: () => choose(shown(property, v), { [property]: v }) }));

// assigneeItems are the items of a menu that assigns to nobody, to one of members or to one of agents, the one of ID
// assigneeID checked: null for nobody, undefined for none of them.
export const assigneeItems = ({ members, agents }, assigneeID, choose) => [
  menuItem("Nobody", { lead: unclaimedAvatar(), checked: assigneeID === null, onclick: () => choose(nobody(), { assigneeID: null }) }),
  members.map((m) => menuItem(m.displayName + (m.userID === me.id ? " (you)" : ""), { lead: personAvatar(m.displayName), checked: m.userID === assigneeID,
    onclick: () => choose([personAvatar(m.displayName), m.displayName], { assigneeID: m.userID }) })),
  agents.map((a) => menuItem(a.name, { lead: agentAvatar(a.name), checked: a.id === assigneeID, onclick: () => choose([agentAvatar(a.name), a.name], { assigneeID: a.id }) }))];

// labelChoices are the organization's labels as the choices of a menu (choicesButton in lib/ui/overlay.js), marks(label)
// saying how each is marked.
export const labelChoices = (labels, marks) => labels.map((l) => ({ id: l.id, name: l.name, words: labelPill(l), title: l.description, ...marks(l) }));

// leadValue is an epic's assignee on its page, who leads it.
const leadValue = ({ assignee }) => (assignee ? [principalAvatar(assignee), assignee.displayName + " leads it"] : [unclaimedAvatar(), noValue("Nobody leads it")]);

// issueProperties are the properties of page's issue (issueContext), in the order that its page and the side panel show them, each
// its name, el, which shows it, and isSet, whether the issue has one. For a viewer with issues.write, el is a Value button of
// size that opens a Menu of its choices, checked as the issue stands, and saves a pick at once, showing it saving
// (showSaving); its labels save as their menu closes (labelsMenu). The Status menu's Duplicate asks first which issue it
// duplicates (duplicateDialog), and the Repository menu, of those the viewer may move it to (mayMove), whether to move it
// there (moveDialog). An epic is in none. shown answers what the value of a property that takes one of a few shows as.
function issueProperties(page, size, shown) {
  const { issue, can, choices: { members, agents, repositories, labels, epics }, save } = page, write = can("issues.write");
  const changed = (name, value, build) => (write ? valueMenu(name, value, build, save, size) : value);
  const listed = (name, property) => ({ name, isSet: issue[property] !== "none", el: changed(name, shown(property, issue[property]), (choose) => choiceItems(property, propertyChoices[property], issue[property], choose, shown)) });
  const offered = agents.filter((a) => (can("agents.assign") && worksIn(a, issue.repository?.id)) || a.id === issue.assignee?.id);
  const labelIDs = issue.labels.map((l) => l.id);
  const labelsEl = write && labels.length ? labelsMenu(labelsValue(issue.labels), labelChoices(labels, (l) => ({ checked: labelIDs.includes(l.id) })),
    (added, removed) => save({ labelIDs: [...labelIDs.filter((id) => !removed.includes(id)), ...added] }), (picked) => labelsValue(labels.filter((l) => picked.includes(l.id))), size)
    : changed("Labels", labelsValue(issue.labels), () => [can("issues.manage", null) ? menuItem("No labels yet: make one", labelsLink(page, () => page.refresh())) : menuNote("No labels yet. Whoever manages issues makes them.")]);
  return [
    { name: "Status", isSet: true, el: changed("Status", propertyValue("status", issue), (choose) => statusItems(page, choose)) },
    listed("Priority", "priority"),
    listed("Size", "estimate"),
    { name: "Assignee", isSet: Boolean(issue.assignee), el: changed("Assignee", issue.kind === "epic" && shown === aloneValue ? leadValue(issue) : propertyValue("assignee", issue), (choose) => assigneeItems({ members, agents: offered }, issue.assignee?.id ?? null, choose)) },
    { name: "Labels", isSet: labelIDs.length > 0, el: labelsEl },
    issue.kind === "epic" ? null : { name: "Epic", isSet: Boolean(issue.epic), el: epicOf(page, epics, write, size) },
    { name: "Repository", isSet: true, el: repositoryOf(page, repositories, size) },
  ].filter(Boolean);
}

// epicOf is the epic of page's issue: for a writer as a menu of epics, which opens it too, and for a reader a link to it.
function epicOf({ org, issue, save }, epics, isWriter, size) {
  const { epic } = issue, opens = epic && { href: base + issuePath(org, epic).slice(1), "data-nav": "" };
  if (!isWriter) return epic ? [propertyIcon("epic"), link(subjectLine(epic.title), opens.href, { ...opens, title: "In epic " + epic.identifier })] : epicValue(null);
  return valueMenu("Epic", epicValue(epic), (choose) => [...epicItems(epics, epic?.number ?? null, choose), ...(epic ? [menuDivider(), menuItem("Open " + epic.identifier, { glyph: "arrow-right", ...opens })] : [])], save, size);
}

// repositoryOf is the repository of page's issue, among repositories, those that the viewer reads, as a menu of those to which
// they may move it, where there is another.
function repositoryOf(page, repositories, size) {
  const { org, issue, can, save } = page, isIts = (r) => r.id === issue.repository?.id;
  const value = [propertyIcon("repository", repositories.find(isIts)), issue.repository ? h("code", {}, issue.repository.slug) : noValue("One you can’t read")];
  const targets = repositories.filter((r) => isIts(r) || mayMove(can, issue, r));
  if (targets.every(isIts)) return value;
  const moveTo = (r) => { if (!isIts(r)) moveDialog({ org, issue, repository: r, move: () => save({ repositoryID: r.id }) }); };
  return valueMenu("Repository", value, () => targets.map((r) => menuItem(r.slug, { lead: propertyIcon("repository", r), checked: isIts(r), onclick: () => moveTo(r) })), save, size);
}

// issueFacts are an issue's properties (issueProperties) as Facts, for the side panel, then the task that its agent works on it
// in, where nothing says how the agent's work stands (lib/agentatwork.js), and when and by whom it was opened, and closed.
export function issueFacts(page) {
  const { org, issue } = page, atWork = !issue.drive && issue.task ? taskAtWork[issue.task.state] : null;
  return [...issueProperties(page, "xs", choiceValue).map(({ name, el }) => fact(name, el)),
    atWork ? fact("Task", [link("#" + issue.task.number, taskPage(org, issue.task, issue.assignee.id), { class: "issue-task", "data-nav": "" }), statusWord(...atWork)]) : null,
    fact("Opened", h("span", {}, openedAt(issue.createdAt, capitalized(openedWords(issue.createdAt))), " by ", openedBy(org, issue)), { muted: true }),
    issue.closedAt ? fact("Closed", h("span", { title: whenExactly(issue.closedAt) }, monthDay(issue.closedAt)), { muted: true }) : null,
  ];
}

// factsRow are an issue's properties side by side, under the subject line of its page: those that whoever may write the issue
// changes, and a reader the ones that it has. Then, for a member, whom it is shared with by name (grants), which opens Share
// (shareDialog), and when and by whom it was opened.
export function factsRow(page, grants) {
  const { org, issue } = page, isWriter = page.can("issues.write"), isManager = page.can("issues.manage");
  const shown = (name, el) => (el.tagName === "BUTTON" ? el : h("span", { class: "issue-fact", title: name }, el));
  const shared = isManager || grants.length ? valueButton(grants.length ? "Shared with " + grants.length : "Share", { size: "s", glyph: "users", onclick: () => shareDialog(page, grants) }) : null;
  return h("div", { class: "issue-facts", role: "group", "aria-label": "Properties" }, issueProperties(page, "s", aloneValue).filter(({ isSet }) => isSet || isWriter).map(({ name, el }) => shown(name, el)),
    shared, h("span", { class: "issue-fact issue-fact-opened" }, "Opened ", openedAt(issue.createdAt), " by ", openedBy(org, issue)));
}
