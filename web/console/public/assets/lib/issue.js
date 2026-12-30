// An issue in full, as its page (lib/issuepage.js) and the side panel beside a view of issues (lib/issuepanel.js)
// show it: what they read of it, and its parts. Its header, description, properties, relations, branches and activity
// are each built from what was read, and save each change at once, from the version read.

import { taskPage, worksIn } from "./agent.js";
import { api } from "./api.js";
import { readArtifacts } from "./artifacts.js";
import { branchPill } from "./branches.js";
import { copyBranchName, copyIssueKey } from "./code.js";
import { markCode } from "./codemarks.js";
import { ask, openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { ago, capitalized, since, when, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { agentMark, blockedByMark, branchHref, causeWords, epicIcon, epicItems, epicMark, epicValue, exampleOf, issuePath, issueStatuses, issueStatusPill, labelPill, linkEventWords,
  linkOrigins, linkVerbs, mayMove, moveDialog, otherNumber, propertyIcon, statusItems } from "./issues.js";
import { takeFiles } from "./issuefiles.js";
import { issueEstimates, issuePriorities } from "./issueviews.js";
import { labelsLink } from "./labels.js";
import { readTagged } from "./live.js";
import { renderedFrame, writtenFrame } from "./markdown.js";
import { renderDescription, sentence } from "./mdx.js";
import { designStyle } from "./mdxpage.js";
import { mentionMenu } from "./mentionmenu.js";
import { visiting } from "./organization.js";
import { principal, principalAvatar, principalParts } from "./principal.js";
import { base, me } from "./state.js";
import { issueIcon } from "./statusicons.js";
import { plainSubject, subjectLine } from "./subjectline.js";
import { aiButton, ghostButton, iconButton, link, segmentedControl, valueButton } from "./ui/actions.js";
import { card, cardNote, eventRow, eventsOf, fact, listOf, listRow, notice, noValue, pageTitle, rowAside } from "./ui/containers.js";
import { formField, select, textArea, textField } from "./ui/forms.js";
import { choicesButton, menuButton, menuDivider, menuItem, menuNote, moreButton, showSaving } from "./ui/overlay.js";
import { agentAvatar, personAvatar, unclaimedAvatar } from "./ui/people.js";
import { pill, statusWord } from "./ui/status.js";

// readIssue reads an issue of org in full, by its number: the issue, its activity's events, its relations, its branches
// and its files, for withGrants whom it is shared with (grants), and its agent's work on it (drive), null when no agent
// works on it, with its path in the API and the lists to follow it by, each a path and the ETag of what was read. The
// issue changes with its agent's work, so its list follows both, and an epic, which no branch fixes, follows no branches.
export async function readIssue(org, number, withGrants = false) {
  const path = "/orgs/" + org.slug + "/issues/" + number;
  const paths = ["", "/activity", "/relations", "/branches", "/artifacts", ...(withGrants ? ["/access"] : [])].map((part) => path + part);
  const answers = await Promise.all(paths.map((p) => (p === path + "/artifacts" ? readArtifacts(p) : readTagged(p))));
  const [issue, { events }, { relations }, { branches }, { artifacts: files }, { grants } = { grants: [] }] = answers.map((a) => a.data);
  const drive = issue.drive ? await liveDrive(path) : null;
  return { issue, events, relations, branches, files, grants, drive, path, lists: paths.map((p, n) => [p, answers[n].tag]).filter(([p]) => issue.kind !== "epic" || p !== path + "/branches") };
}

// liveDrive is the work of the agent on the issue at path in the API; null once it ended, as it may have since the issue
// was read.
const liveDrive = (path) => api("GET", path + "/drive").then((d) => (d.state === "ended" ? null : d), (err) => (err.status === 404 ? null : Promise.reject(err)));

// issueContext is what the parts of an issue read in full (readIssue) are built from: the issue, org, what the viewer
// may do with it (can, as issueCan answers it), choices as issueChoices answers them, and save(patch), which changes the fields patch names from the
// version read, and shows the issue as it then is, through refresh(message): when someone changed it meanwhile, as they
// left it, message saying so. fail shows any other refusal, and onDelete runs once the viewer deleted it.
export function issueContext({ issue, path }, { org, can, choices, refresh, fail, onDelete }) {
  const tag = '"' + issue.version + '"';
  const save = (patch) => api("PATCH", path, patch, { "Content-Type": "application/merge-patch+json", "If-Match": tag })
    .then(() => refresh()).catch((err) => (err.status === 412 ? refresh("Someone changed it meanwhile: here it is as they left it. Make your change again.") : fail(err)));
  return { org, issue, can: (p, other = issue) => can(p, other), choices, save, fail, path, tag, refresh, onDelete };
}

// taskAtWork are the states of a task still at work on its issue, which the issue's Task row shows as a Status word.
export const taskAtWork = { queued: ["neutral", "clock", "Queued"], running: ["ai", "loader-circle", "Running"], waiting: ["neutral", "circle-pause", "Waiting"] };

// openedLabel is when an issue was opened, as its properties say it: how long ago on its first day, its date after.
const openedLabel = (at) => Date.now() - new Date(at).getTime() < 24 * 60 * 60 * 1000 ? capitalized(since(at)) : when(at);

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
// nobody is the value of an issue's assignee when it has none.
const nobody = () => [unclaimedAvatar(), noValue("Nobody yet")];
// labelsValue is an issue's labels, each its Pill.
export const labelsValue = (labels) => (labels.length ? labels.map(labelPill) : [noValue("No labels")]);
// propertyChoices are the values of the properties that take one of a few, each with its word.
export const propertyChoices = { status: issueStatuses, priority: issuePriorities, estimate: issueEstimates };

// factMenu is a Fact whose value is an XS Value button that opens a Menu of the items build(choose) returns;
// choose(value, patch) saves patch with save, the button showing value saving meanwhile (showSaving).
export function factMenu(label, value, build, save) {
  const button = valueButton(value, { size: "xs", "aria-label": label + ": change it" });
  return fact(label, menuButton(button, () => build((picked, patch) => showSaving(button, picked, save(patch))), { name: label }));
}

// labelsMenu is the Labels Fact, whose value opens a menu of choices, labelChoices, and saves what changed as the menu
// closes: save(added, removed) takes their IDs, and shown(picked), given the choices then checked, is what shows meanwhile.
export function labelsMenu(value, choices, save, shown) {
  const button = valueButton(value, { size: "xs", "aria-label": "Labels: change them" }), ids = (changed) => changed.map((c) => c.id);
  return fact("Labels", choicesButton(button, choices, (added, removed, picked) => showSaving(button, shown(ids(picked)), save(ids(added), ids(removed))), { name: "Labels" }));
}

// choiceItems are the items of a menu that picks a value of property among choices, words by value, each with its
// icon, the one at value checked.
export const choiceItems = (property, choices, value, choose) => Object.entries(choices).map(([v, { word }]) =>
  menuItem(word, { lead: propertyIcon(property, v), checked: v === value, onclick: () => choose(choiceValue(property, v), { [property]: v }) }));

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

// issueFacts are an issue's properties as Facts: its status, priority, size, assignee, the task its agent works on it in
// where nothing says how the agent's work stands (lib/agentatwork.js), labels, the epic it is in unless it is one itself,
// repository, and when and by whom it was opened, and closed. For a viewer with issues.write each but the last two is an XS
// Value button that opens a Menu of its choices, checked as the issue stands, and saves a pick at once, showing it saving
// (showSaving); its labels save as their menu closes (labelsMenu). The Status menu's Duplicate asks first which issue it
// duplicates (duplicateDialog), and the Repository menu, of those the viewer may move it to (mayMove), whether to move it
// there (moveDialog). page is the issue's issueContext.
export function issueFacts(page) {
  const { org, issue, can, choices, save } = page;
  const write = can("issues.write");
  // menu is a fact as a menu, or its value alone for a reader.
  const menu = (label, value, build) => (write ? factMenu(label, value, build, save) : fact(label, value));
  const listMenu = (label, property) => menu(label, propertyValue(property, issue), (choose) => choiceItems(property, propertyChoices[property], issue[property], choose));
  const { members, agents, repositories, labels, epics } = choices;
  const labelIDs = issue.labels.map((l) => l.id);
  const repositoryValue = [propertyIcon("repository", repositories.find((r) => r.id === issue.repository?.id)),
    issue.repository ? h("code", {}, issue.repository.slug) : noValue("One you can’t read")];
  const targets = repositories.filter((r) => r.id === issue.repository?.id || mayMove(can, issue, r));
  const movable = targets.some((r) => r.id !== issue.repository?.id);
  const moveTo = (r) => { if (r.id !== issue.repository?.id) moveDialog({ org, issue, repository: r, move: () => save({ repositoryID: r.id }) }); };
  const offered = agents.filter((a) => (can("agents.assign") && worksIn(a, issue.repository?.id)) || a.id === issue.assignee?.id);
  return [
    menu("Status", propertyValue("status", issue), (choose) => statusItems(page, choose)),
    listMenu("Priority", "priority"),
    listMenu("Size", "estimate"),
    menu("Assignee", propertyValue("assignee", issue), (choose) => assigneeItems({ members, agents: offered }, issue.assignee?.id ?? null, choose)),
    !issue.drive && issue.task && taskAtWork[issue.task.state] ? fact("Task", [link("#" + issue.task.number, taskPage(org, issue.task, issue.assignee.id), { class: "issue-task", "data-nav": "" }),
      statusWord(...taskAtWork[issue.task.state])]) : null,
    write && labels.length ? labelsMenu(labelsValue(issue.labels), labelChoices(labels, (l) => ({ checked: labelIDs.includes(l.id) })),
      (added, removed) => save({ labelIDs: [...labelIDs.filter((id) => !removed.includes(id)), ...added] }), (picked) => labelsValue(labels.filter((l) => picked.includes(l.id))))
      : menu("Labels", labelsValue(issue.labels), () => [can("issues.manage", null) ? menuItem("No labels yet: make one", labelsLink(page, () => page.refresh())) : menuNote("No labels yet. Whoever manages issues makes them.")]),
    issue.kind === "epic" ? null : menu("Epic", propertyValue("epic", issue), (choose) => epicItems(epics, issue.epic?.number ?? null, choose)),
    movable ? menu("Repository", repositoryValue, () => targets.map((r) => menuItem(r.slug, { lead: propertyIcon("repository", r), checked: r.id === issue.repository?.id, onclick: () => moveTo(r) })))
      : fact("Repository", repositoryValue),
    fact("Opened", h("span", {}, h("span", { title: whenExactly(issue.createdAt) }, openedLabel(issue.createdAt)), " by ", issue.createdBy ? principalParts(issue.createdBy, { org }).name : "someone since gone"), { muted: true }),
    issue.closedAt ? fact("Closed", h("span", { title: whenExactly(issue.closedAt) }, when(issue.closedAt)), { muted: true }) : null,
  ];
}

// subjectHelp says, under a subject line's field, which of its Markdown renders.
export const subjectHelp = "One line. Code, bold, italic and strikethrough render.";

// descriptionHelp says, under a description's field, what it is written in.
export const descriptionHelp = "Markdown, or MDX when it uses Cobranch's components: Aside, Badge, Card, CardGrid, Steps, Tabs and TabItem, Flow and Sequence.";

// branchName is the name to give a branch that works on an issue: its identifier and the words of its subject line in
// lowercase, cut at a word within 60 characters, as Linear's "Copy git branch name" does.
function branchName(i) {
  const words = plainSubject(i.title).toLowerCase().normalize("NFKD").replace(/[̀-ͯ'’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const name = (i.identifier.toLowerCase() + "-" + words).replace(/-$/, "");
  return name.length <= 60 ? name : name.slice(0, 61).replace(/-[^-]*$/, "");
}
// descriptionView is an issue's description as its page shows it: MDX rendered in the browser, Markdown as the API
// rendered it, or what nothing says when it has none. ground says what it stands on, as documentFrame takes it
// (lib/ui/document.js).
export const descriptionView = (org, issue, nothing, ground = {}) => issue.descriptionFormat === "mdx" ? mdxDescription(org, issue, ground)
  : issue.descriptionHTML ? writtenFrame(issue.descriptionHTML, ground) : h("p", { class: "muted-paragraph" }, nothing);

// noDescription is what an issue without a description says in its place, to a viewer who may do what can answers.
export const noDescription = (can) => (can("issues.write") ? "No description yet. Edit adds one." : "No description.");

// descriptionPreview is a draft of an issue's description as the issue's page will show it once saved: el, and
// show(draft), which has the API render draft, and shows the latest answer only. The issue is identifier, "new" for one not
// yet filed.
export function descriptionPreview(org, identifier) {
  const el = h("div", { class: "issue-description" });
  let asked = 0;
  const show = (draft) => {
    const mine = ++asked;
    el.replaceChildren(h("p", { class: "caption" }, "Rendering…"));
    // An answer to an earlier draft draws nothing, so the browser doesn't render an MDX draft nobody will see.
    const latest = (draw) => (answer) => { if (mine === asked) el.replaceChildren(draw(answer)); };
    api("POST", "/orgs/" + org.slug + "/issues/preview", { description: draft }).then(
      latest((rendered) => descriptionView(org, { ...rendered, description: draft, identifier }, "Nothing to preview yet.")),
      latest((err) => notice("danger", "This draft can't be previewed", err.message)));
  };
  return { el, show };
}

// writeOrPreview is the switch between what a draft is written in and how it will show, which tells show whether it is the
// latter. A press of Preview while it shows renders the draft again.
export const writeOrPreview = (show, attrs) => segmentedControl("View", [{ value: "write", words: "Write" }, { value: "preview", words: "Preview" }], "write",
  (view) => show(view === "preview"), { size: "s", repeatable: true, ...attrs });

// descriptionField is the Description field of an issue's editor: Write and Preview beside its label, then the text
// box, or under Preview the draft as the issue's page will show it once saved (descriptionPreview), then help.
export function descriptionField(org, description, identifier, help) {
  const box = markCode(mentionMenu(description)), preview = descriptionPreview(org, identifier);
  preview.el.hidden = true;
  const views = writeOrPreview((isPreview) => {
    box.hidden = isPreview;
    preview.el.hidden = !isPreview;
    if (isPreview) preview.show(description.value);
    else description.focus();
  }, { class: "issue-description-views" });
  return h("div", { class: "issue-description-editor" }, views, formField("Description", [box, preview.el], help, { class: "issue-description-field" }));
}

// mdxDescription is an issue's MDX description, which the browser renders (lib/mdx.js renderDescription): Rendering…,
// and busy, until it shows, with the design pages' stylesheet when it draws a diagram. When it can't be shown, it says
// why, over its source, which shows as a document's code block does.
function mdxDescription(org, issue, ground) {
  const el = h("div", { class: "issue-description", "aria-busy": "true" }, h("p", { class: "caption" }, "Rendering…"));
  renderDescription(issue.description, org.slug, issue.identifier)
    .then(async (page) => (page.error === undefined && page.html.includes("dg-fig") ? { ...page, style: page.style + await designStyle() } : page))
    .catch((err) => ({ error: String((err && err.message) || err) }))
    .then((page) => el.replaceChildren(...(page.error === undefined ? [writtenFrame(page.html, { ...ground, style: page.style })]
      : [notice("danger", "This description can't be shown", sentence(page.error)), renderedFrame(h("pre", {}, h("code", {}, issue.description)).outerHTML, ground)])))
    .finally(() => el.removeAttribute("aria-busy"));
  return el;
}

// issueMore is More of page's issue, for a member: its branch name and its link to copy, and Delete for issues.manage.
export function issueMore({ org, issue, can, fail, path, tag, onDelete }) {
  if (visiting(org)) return null;
  const epic = issue.kind === "epic";
  const copy = (word, glyph, text) => menuItem(word, { glyph, title: text, onclick: () => navigator.clipboard.writeText(text).catch(fail) });
  return moreButton("More", () => [epic ? null : copy("Copy branch name", "git-branch", branchName(issue)),
    copy("Copy link", "link", location.origin + base + issuePath(org, issue).slice(1)),
    can("issues.manage") ? [menuDivider(), menuItem(epic ? "Delete epic" : "Delete issue", { glyph: "x", danger: true, onclick: () =>
      ask("Delete " + issue.identifier + "?", epic ? "It goes with its activity and comments. Its issues stay, in no epic. An epic that won't be done is Canceled instead."
        : "It goes with its activity and comments. An issue that won't be done is Canceled instead.", "Delete",
        () => api("DELETE", path, undefined, { "If-Match": tag }).then(() => onDelete())) })] : null]);
}

// editButton is build's button that edits the subject line and the description of page's issue in a dialog, null for a
// viewer without issues.write.
export function editButton({ org, issue, can, save, fail }, build) {
  if (!can("issues.write")) return null;
  return build({ onclick: () => {
    const title = textField({ name: "title", required: true, maxlength: 200, value: issue.title });
    const description = takeFiles(textArea({ name: "description", value: issue.description, rows: 10, maxlength: 65536 }), org, issue.number, fail);
    openDialog({ title: "Edit " + issue.identifier, action: "Save", body: [formField("Subject line", title, subjectHelp), descriptionField(org, description, issue.identifier, descriptionHelp)],
      submit: () => save({ title: title.value, description: description.value }) });
  } });
}

// issueHeader is the top of an issue's page: its key line, then its subject line. The key line is its key, after an epic's
// icon, and Copy issue key, its status, its Blocked by mark, where its agent stands and the epic it is in, then Edit and More.
export function issueHeader(page) {
  const { org, issue } = page;
  return h("header", { class: "issue-header" }, h("div", { class: "issue-key" }, h("div", { class: "issue-marks" }, epicIcon(issue), h("code", {}, issue.identifier), copyIssueKey(issue.identifier),
    issueStatusPill(issue.status), blockedByMark(issue), agentMark(issue), epicMark(org, issue)),
  editButton(page, (attrs) => ghostButton("Edit", { size: "xs", glyph: "pencil", ...attrs })), issueMore(page)), pageTitle(subjectLine(issue.title, "large")));
}

// relationKinds are the ways an issue relates to another, as the issue names each: the word and the icon of its row in
// the Relations card, and what its activity says was done (added) and undone (removed) to relate them, given the other
// issue's identifier.
export const relationKinds = {
  blocked_by: { word: "Blocked by", icon: "arrow-left", added: (o) => "marked it blocked by " + o, removed: (o) => "unmarked it blocked by " + o },
  blocks: { word: "Blocks", icon: "arrow-right", added: (o) => "marked it blocking " + o, removed: (o) => "unmarked it blocking " + o },
  duplicates: { word: "Duplicates", icon: "copy", added: (o) => "marked it a duplicate of " + o, removed: (o) => "unmarked it a duplicate of " + o },
  duplicated_by: { word: "Duplicated by", icon: "copy", added: (o) => "marked " + o + " a duplicate of it", removed: (o) => "unmarked " + o + " a duplicate of it" },
  related: { word: "Related to", icon: "link", added: (o) => "related it to " + o, removed: (o) => "unrelated it from " + o },
};
// artifactWords say what an event did to an artifact on an issue, by its title while it is on the issue.
const artifactName = (a) => (a && a.title ? "“" + a.title + "”" : "an artifact");
const artifactWords = {
  "issue.artifact_added": (a) => "added " + artifactName(a),
  "issue.artifact_opened": (a) => "opened " + artifactName(a) + " to everyone who can read this",
  "issue.artifact_closed": (a) => "closed " + artifactName(a) + " to those it isn't shared with",
  "issue.artifact_removed": (a) => "removed " + artifactName(a),
};
// driveWords say what an event did to the work of the issue's agent. What waits for a person came from the agent, or, where
// its task stopped, perhaps from the person who cancelled it.
const driveWords = {
  "issue.drive_needs_you": ({ actor, drive }) => (drive.needs === "approval" ? "posted plan " + drive.plan : drive.needs === "answer" ? "asked a question"
    : actor && actor.displayName !== drive.agentName ? "stopped " + drive.agentName + "’s task" : "stopped before the work was done"),
  "issue.drive_approved": ({ drive }) => "approved plan " + drive.plan,
  "issue.drive_changes_asked": ({ drive }) => "asked for changes to plan " + drive.plan,
  "issue.drive_paused": ({ drive }) => "paused " + drive.agentName,
  "issue.drive_resumed": ({ drive }) => "resumed " + drive.agentName,
};
// relationChoices are the relations Add relation offers, in the words of the issue it relates.
const relationChoices = ["related", "blocks", "blocked_by", "duplicates", "duplicated_by"];

// relationsCard is the card of an issue's relations to the organization's other issues that the viewer reads: each a
// Card/Row of the other issue, linked to its page, which starts with its live status icon, over the relation's name.
// For a viewer with issues.write, Add relation opens relateDialog and each row's Remove takes its relation off; with
// none, the card says what a relation is. A reader sees no card while the issue has no relation.
export function relationsCard(page, relations) {
  const { org, can } = page;
  const write = can("issues.write");
  if (!write && !relations.length) return null;
  const row = (r) => listRow({ glyph: relationKinds[r.kind].icon, title: [issueIcon(org.slug, r.issue), " ", r.issue.identifier, " ", subjectLine(r.issue.title)],
    href: base + issuePath(org, r.issue).slice(1), meta: relationKinds[r.kind].word, wrapped: true },
  write ? ghostButton("Remove", { size: "xs", onclick: () => removeRelation(page, r) }) : null);
  return card({ title: "Relations", meta: relations.length === 1 ? "1 issue" : relations.length + " issues",
    actions: write ? ghostButton("Add relation", { size: "xs", glyph: "plus", onclick: () => relateDialog(page) }) : null },
    relations.length ? listOf(relations.map(row))
      : cardNote("No relation yet. A relation links another issue: one this one blocks, one that blocks it, one it duplicates, or one about the same thing."));
}

// removeRelation takes relation r off page's issue.
export const removeRelation = ({ path, refresh, fail }, r) => api("DELETE", path + "/relations/" + r.kind + "/" + r.issue.number).then(() => refresh(), fail);

// relateDialog relates the issue to another of the organization's issues, in a dialog: how it relates, then the other
// issue by its key and number. Duplicates makes it a duplicate of the other.
export function relateDialog({ issue, path, refresh }) {
  const kind = select(relationChoices.map((k) => [k, relationKinds[k].word]), { name: "kind" });
  const other = textField({ name: "other", required: true, autocomplete: "off", autofocus: true });
  openDialog({ title: "Relate " + issue.identifier, action: "Relate",
    body: [formField("Relation", kind, "How " + issue.identifier + " relates to the other issue."),
      formField("Issue", other, "Its key and number, such as " + exampleOf(issue) + ". Two issues have one relation at most.")],
    submit: () => api("PUT", path + "/relations/" + kind.value + "/" + otherNumber(other.value, exampleOf(issue))).then(() => refresh()) });
}

// branchesCard is an issue's Fixed by card: the branches linked to it, each a row, its name, linked to its
// page, which opens the archived branch's once it is archived, over its repository, its verb and what made the link,
// and its status, or that it is archived; with none, how a member links one.
// Copy branch name follows each name.
export function branchesCard(org, issue, branches) {
  const row = (b) => listRow({ glyph: "git-branch", title: b.name, href: branchHref(org, b.repository.slug, b.name), code: true, mark: copyBranchName(b.name),
    meta: [b.repository.slug + " · " + linkVerbs[b.verb] + " · ", h("span", { title: "Linked " + whenExactly(b.linkedAt) }, "linked " + linkOrigins[b.linkOrigin])] },
  b.deleted ? pill("Archived", { glyph: "archive" }) : b.status ? branchPill(b.status) : null);
  const key = issue.identifier;
  return card({ title: "Fixed by", meta: branches.length === 1 ? "1 branch" : branches.length + " branches" }, branches.length ? listOf(branches.map(row))
    : cardNote("No branch works on it yet" + (visiting(org) ? "." : ": push one whose name holds " + key.toLowerCase() +
      ", write “Part of " + key + "” in a branch’s description, or link one from its page.")));
}

// issueRoles are the roles someone may hold on one issue alone, each with its word.
const issueRoles = { reader: "Reader", editor: "Editor" };

// sharedCard is an issue's Shared with card: who holds a role on it alone (grants), each with that role. For a viewer
// with issues.manage, Share opens shareDialog and each row's x takes the role back; with none, the card says who reads
// it already. Anyone else sees no card while it is shared with nobody.
export function sharedCard(page, grants) {
  const { can, issue, path, fail, refresh } = page;
  const manage = can("issues.manage");
  if (!manage && !grants.length) return null;
  const unshare = (g) => api("DELETE", path + "/access/" + g.principalID).then(() => refresh(), fail);
  const row = (g) => {
    const named = principalParts(g, { agent: g.kind === "agent", size: 24 });
    return listRow({ lead: named.avatar, title: named.name }, rowAside(issueRoles[g.role]),
      manage ? iconButton("x", "Stop sharing with " + g.displayName, { title: "Stop sharing", onclick: () => unshare(g) }) : null);
  };
  return card({ title: "Shared with", actions: manage ? ghostButton("Share", { size: "xs", glyph: "users", onclick: () => shareDialog(page) }) : null },
    grants.length ? listOf(grants.map(row)) : cardNote("Nobody by name. Whoever may read the issues of " + (issue.repository?.slug || "its repository") + " reads it."));
}

// shareDialog gives a member or an agent of the organization a role on the issue alone, in place of any they held on it.
function shareDialog({ issue, choices, path, refresh }) {
  const people = [...choices.members.map((m) => ({ id: m.userID, name: m.displayName })),
    ...choices.agents.filter((a) => !a.retiredAt).map((a) => ({ id: a.id, name: a.name + " (agent)" }))].sort((a, b) => a.name.localeCompare(b.name));
  const who = select([["", "Choose someone"], ...people.map((p) => [p.id, p.name])], { name: "principalID", required: true });
  const role = select(Object.entries(issueRoles), { name: "role" });
  openDialog({ title: "Share " + issue.identifier, action: "Share",
    body: [formField("Share with", who, "They get " + issue.identifier + " alone: nothing of the repository, or of its other issues."),
      formField("As", role, "A Reader only reads it. An Editor changes it and comments on it.")],
    submit: () => api("POST", path + "/access", { principalID: who.value, role: role.value }).then(() => refresh()) });
}

// issueActivity is the card of what happened to an issue (issueEvents).
export const issueActivity = (issue, events) => card({ title: "Activity" }, issueEvents(issue, events));

// issueEvents are an issue's events, newest first: each a line of who did what, through which app if one acted as them, and
// when.
export const issueEvents = (issue, events) => eventsOf([...events].reverse().map((e) => {
  const who = e.actor ? principalParts(e.actor) : { avatar: unclaimedAvatar(), name: e.kind === "issue.drive_needs_you" ? e.drive.agentName : "Someone since gone" };
  return eventRow({ face: who.avatar, name: who.name, when: { at: e.at, words: capitalized(ago(e.at)), exactly: whenExactly(e.at) } }, (e.app ? " via " + e.app.name : "") + " ", eventWords(issue, e));
}));

// eventWords says what an event did to issue, a change each field it changed, joined by dots: a new subject line
// shows as it renders. A move that the branches made also names the branch behind it, and an epic's the issue.
export function eventWords(issue, e) {
  if (e.kind === "issue.created") return "opened " + issue.identifier;
  if (e.kind === "issue.imported") return "imported " + issue.identifier;
  if (e.kind === "issue.task_started") return "started task #" + e.task.number + (e.task.branch ? " on " + e.task.branch : "");
  if (e.kind === "issue.branch_linked" || e.kind === "issue.branch_unlinked") return linkEventWords(e);
  if (e.kind === "issue.relation_added" || e.kind === "issue.relation_removed") {
    const r = e.relation;
    if (!r) return "changed its relations";
    const other = r.identifier + (r.deleted ? ", since deleted," : "");
    return e.kind === "issue.relation_added" ? relationKinds[r.kind].added(other) : relationKinds[r.kind].removed(other);
  }
  if (driveWords[e.kind]) return driveWords[e.kind](e);
  if (artifactWords[e.kind]) return artifactWords[e.kind](e.artifact);
  if (e.kind !== "issue.changed") return e.kind;
  const word = (names, v) => (names[v] ? names[v].word : v);
  const changeWords = e.changes.map((c) => {
    switch (c.field) {
      case "title": return ["renamed it to “", subjectLine(c.to, "small"), "”"];
      case "description": return "edited its description";
      case "status": return "moved it to " + word(issueStatuses, c.to);
      case "priority": return "set its priority to " + word(issuePriorities, c.to);
      case "estimate": return c.to === "none" ? "took off its size" : "sized it " + word(issueEstimates, c.to);
      case "assignee": return c.to ? "assigned " + c.to : "unassigned " + (c.from || "it");
      case "repository": return !c.to ? (c.from ? "moved it out of " + c.from : "moved it to another repository") : c.from ? "moved it from " + c.from + " to " + c.to : "moved it to " + c.to;
      case "epic": return !c.to ? "took it out of epic " + c.from : c.from ? "moved it from epic " + c.from + " to " + c.to : "put it in epic " + c.to;
      case "labels": return c.to ? "labeled it " + c.to : "took off its labels";
    }
    return "changed its " + c.field;
  }).flatMap((words, n) => (n ? [" · ", words] : [words]));
  return e.cause ? [...changeWords, ", because " + causeWords(e.cause)] : changeWords;
}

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
