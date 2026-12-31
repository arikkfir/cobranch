// The side panel beside a view of issues (Figma "Issue panel", and "What the side panel shows"), whichever layout draws
// the view. With one issue selected it shows the issue in full, as its page does (lib/issue.js), in sections of its
// own, with its activity beneath it. With several, it shows the properties they share,
// Mixed where they differ, and changes one on all of them: each issue changes on its own, from the version read, and the
// panel says which didn't and why. It asks before an agent starts on several. It follows what it shows, live, and draws
// again only the parts that changed, so a description stays as it is while its issue's status moves.

import { worksIn } from "./agent.js";
import { dropFilter } from "./activityfilter.js";
import { agentNotice } from "./agentatwork.js";
import { converseOn } from "./conversationhost.js";
import { openDialog } from "./dialog.js";
import { h, putChildren } from "./dom.js";
import { epicIssues, issueLine } from "./epic.js";
import { andList, plural } from "./format.js";
import { icon } from "./icons.js";
import { descriptionView, issueContext, noDescription, readIssue } from "./issue.js";
import { issueActivity } from "./issueactivity.js";
import { branchesInPanel } from "./issuebranches.js";
import { editButton } from "./issuedraft.js";
import { assigneeItems, choiceItems, issueFacts, labelChoices, labelsMenu, labelsValue, propertyChoices, propertyValue, taskAtWork, valueMenu } from "./issuefacts.js";
import { filesInPanel } from "./issuefiles.js";
import { changeIssue, settled } from "./issuegroups.js";
import { agentsMenu, giveToAgent, issueMore } from "./issuehead.js";
import { relationsInPanel } from "./issuerelations.js";
import { blockedByMark, closedStatuses, epicIcon, epicItems, issuePath, issuesPath } from "./issues.js";
import { keepSidePanel } from "./layout.js";
import { pause, readTagged, watchLists } from "./live.js";
import { base, follows } from "./state.js";
import { subjectLine } from "./subjectline.js";
import { ghostButton, iconButton } from "./ui/actions.js";
import { fact, failure, mixedValue, notice, sideFacts, sideLines, sideSection } from "./ui/containers.js";
import { showSaving } from "./ui/overlay.js";

// settleMillis is how long, in milliseconds, the panel waits before it reads another selection, so holding an arrow
// key reads only the issue it stops at.
const settleMillis = 200;
// readCount is how many of the issues selected one read asks for, which is the most a condition of a filter names.
const readCount = 100;
// changesAtOnce is how many issues a change of several sends to the API at a time.
const changesAtOnce = 6;

// issuePanel is the side panel of a view of org's issues, for a viewer who may do what can answers, with choices
// (issueChoices) for its menus. selection holds the numbers of the issues selected, as text; show() shows them once
// they changed, hides the panel when none is, and answers once it shows. onName hears the identifier of the one issue
// it shows, or its number while a read of it fails, null for none or several, and onClose drops the selection.
export function issuePanel({ org, can, choices, selection, onName, onClose }) {
  const p = { org, can, choices, selection, onName, onClose, key: "", activity: null, isOpened: false, epicIssues: null, parts: new Map(), failures: null, error: failure(),
    card: h("aside", { class: "issue-panel", "aria-label": "Selected issues" }) };
  p.el = h("div", { class: "issue-side", hidden: true }, p.card);
  keepSidePanel(p.el, onClose);
  return { el: p.el, show: () => show(p) };
}

// followed is the signal of what the panel follows from now on, in place of what it followed before.
function followed() {
  const stop = new AbortController();
  follows(stop, "panel");
  return stop.signal;
}

// showActivity shows activity, that of the one issue that the panel shows, beneath the panel, in place of the page's
// conversation, or none for null.
function showActivity(p, activity) {
  if (p.activity === activity) return;
  p.activity?.stop();
  p.activity?.el.remove();
  p.activity = activity;
  if (activity) p.el.append(activity.el);
  converseOn(!activity);
}

async function show(p) {
  const signal = followed();
  const { size } = p.selection.numbers;
  p.failures = null;
  if (size !== 1) {
    dropEpicIssues(p);
    p.onName(null);
    showActivity(p, null);
  }
  if (!size) {
    p.el.hidden = true;
    return place(p, "", []);
  }
  if (!p.el.hidden) await new Promise((resolve) => setTimeout(resolve, settleMillis));
  if (!signal.aborted) await draw(p, signal);
}

// draw reads the issues selected, draws them, and follows them. A read that fails says why in their place, and is
// tried again after delay, then longer, unless the viewer may not read them. Another issue's activity goes, and this one's
// stays, with what the viewer writes there.
async function draw(p, signal, said = null, delay = 1000) {
  const numbers = [...p.selection.numbers];
  try {
    const lists = numbers.length === 1 ? await drawIssue(p, numbers[0], signal, said) : await drawIssues(p, numbers, signal);
    if (!signal.aborted) follow(p, lists, signal);
  } catch (err) {
    if (signal.aborted) return;
    const refused = [401, 403].includes(err.status), named = numbers.map((number) => identifierOf(p, number)).join(" · "), what = numbers.length === 1 ? "issue" : "issues";
    dropEpicIssues(p);
    place(p, "failed", [["head", named, () => panelHead(p, named)], ["title", named, () => panelTitle((numbers.length === 1 ? named : "The issues") + " can’t be shown now")],
      ["failed", err.message, () => notice("danger", err.status ? null : "Cobranch didn’t answer", (err.status ? err.message + (/[.!?]$/.test(err.message) ? " " : ". ") : "")
        + (refused ? "" : "The panel asks again by itself, and shows the " + what + " once it can."))]]);
    if (numbers.length === 1) p.onName(numbers[0]);
    if (numbers.length === 1 && Number(numbers[0]) !== p.activity?.number) showActivity(p, null);
    if (refused) return;
    pause(delay).then((longer) => { if (!signal.aborted) draw(p, signal, said, longer); });
  }
}

// follow draws the panel again once one of lists, what it shows, changes, and the viewer has no menu or dialog open.
async function follow(p, lists, signal) {
  if (!await watchLists(lists, () => true, signal, { gone: true })) return;
  await settled(p, signal);
  if (!signal.aborted) draw(p, signal);
}

// place shows parts in the panel, each a name, what it is drawn from and what draws it, for the selection key names.
// A part the panel shows already, drawn from the same, stays where it is: moving a description's frame would load it
// again. The focus stays on the button that held it, by its label, though the button was drawn again.
function place(p, key, parts) {
  const again = p.key === key;
  const focused = p.card.contains(document.activeElement) ? document.activeElement.getAttribute("aria-label") : null;
  const old = again ? p.parts : new Map();
  p.key = key;
  p.error.el.hidden = true;
  p.parts = new Map(parts.map(([name, from, build]) => {
    const source = JSON.stringify(from);
    return [name, old.get(name)?.source === source ? old.get(name) : { source, els: [build()].flat().filter(Boolean) }];
  }));
  const els = [...p.parts.values()].flatMap((part) => part.els);
  putChildren(p.card, els);
  if (!again) p.el.scrollTop = 0;
  if (parts.length) p.el.hidden = false;
  if (focused && !p.card.contains(document.activeElement)) p.card.querySelector('[aria-label="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
}

// identifierOf is how the issue of number is called where it wasn't read.
const identifierOf = ({ org }, number) => (org.issueKey ? org.issueKey + "-" : "#") + number;

// panelHead is the panel's head: which issues it shows, then buttons, and last the one that closes it, which drops the
// selection. panelTitle is its title under that.
const panelHead = (p, named, ...buttons) => h("header", { class: "issue-panel-head" }, h("div", { class: "issue-panel-key" }, named),
  buttons, iconButton("x", "Close the side panel", { title: "Close", onclick: () => p.onClose() }));
const panelTitle = (...content) => h("h2", { class: "issue-panel-title" }, content);
const panelText = (words) => h("p", { class: "issue-panel-text" }, words);

// issueHead is the panel's head over page's issue: its key, after an epic's icon, which opens its page, then Edit
// and More.
const issueHead = (p, page) => panelHead(p, [epicIcon(page.issue), h("a", { class: "issue-panel-link", href: base + issuePath(page.org, page.issue).slice(1), "data-nav": "", title: "Open its page" }, page.issue.identifier)],
  editButton(page, (attrs) => iconButton("pencil", "Edit", attrs)), issueMore(page));

// drawIssue shows the issue of number in full, and answers the lists to follow it by; an issue that isn't there says
// so. Its activity shows beneath the panel.
async function drawIssue(p, number, signal, said) {
  const { org, can, choices } = p;
  const key = "issue " + number;
  let read;
  try {
    read = await readIssue(org, number);
  } catch (err) {
    if (err.status !== 404) throw err;
    if (signal.aborted) return [];
    dropEpicIssues(p);
    p.onName(null);
    showActivity(p, null);
    place(p, key, [["head", "", () => panelHead(p, identifierOf(p, number))], ["title", "", () => panelTitle("No such issue")],
      ["missing", "", () => panelText("It was deleted, or never was in " + org.name + ".")]]);
    return [];
  }
  if (signal.aborted) return [];
  const { issue } = read;
  const page = issueContext(read, { org, can, choices, fail: p.error.fail, refresh: (message) => draw(p, followed(), message ? { key, message } : null), onDelete: p.onClose });
  await showEpicIssues(p, page);
  if (signal.aborted) return [];
  const { message = "" } = said?.key === key ? said : {};
  const isEpic = issue.kind === "epic";
  place(p, key, [
    ["head", issue, () => issueHead(p, page)],
    ["title", issue.title, () => panelTitle(subjectLine(issue.title, "large"))],
    ["marks", issue.blockedBy, () => { const mark = blockedByMark(issue); return mark && h("div", { class: "issue-marks" }, mark); }],
    ["notice", message, () => (message ? notice("warning", null, message) : null)],
    ["error", "", () => p.error.el],
    ["agent", read.drive, () => agentNotice(page, read.drive)],
    ["facts", issue, () => sideFacts(issueFacts(page))],
    ["give", issue, () => giveToAgent(page)],
    ["epic issues", isEpic, () => p.epicIssues?.el],
    ["description", [issue.description, issue.descriptionHTML], () => descriptionView(org, issue, noDescription(page.can), { compact: true })],
    ["linked", [issue.identifier, issue.repository, read.branches, read.relations, read.files], () => linkedParts(p, page, read)],
  ]);
  if (p.activity && p.activity.number !== issue.number) dropFilter();
  p.onName(issue.identifier);
  showActivity(p, Object.assign(issueActivity(page, read.branches, "panelActivity", { kept: p.activity }), { number: issue.number }));
  return read.lists;
}

// linkedParts are the branches of page's issue, its relations and its files, as read has them, under a line that says how many
// they are and unfolds them, which p keeps for the next issue.
function linkedParts(p, page, { branches, relations, files }) {
  const isEpic = page.issue.kind === "epic", counts = [[isEpic ? 0 : branches.length, "branch", "branches"], [relations.length, "relation", "relations"], [files.length, "file", "files"]].filter(([count]) => count);
  const els = [isEpic ? null : branchesInPanel(page, branches), relationsInPanel(page, relations), filesInPanel(page, files)].filter(Boolean);
  if (!els.length) return null;
  const toggle = ghostButton("Show", { size: "xs", onclick: () => { p.isOpened = !p.isOpened; show(); } });
  const show = () => {
    els.forEach((el) => { el.hidden = !p.isOpened; });
    toggle.replaceChildren(p.isOpened ? "Hide" : "Show");
    toggle.setAttribute("aria-expanded", String(p.isOpened));
  };
  show();
  return [h("div", { class: "issue-panel-linked" }, h("span", {}, counts.length ? counts.map(([count, one, many]) => count + " " + (count === 1 ? one : many)).join(" \u00b7 ") : (isEpic ? "" : "No branch, ") + (isEpic ? "No" : "no") + " relation and no file yet"), toggle), ...els];
}

// showEpicIssues readies the Issues section of page's issue, an epic: the one the panel shows already, which follows its
// issues by itself, or a new one. For an issue it drops the section of the epic before.
async function showEpicIssues(p, page) {
  const epicNumber = page.issue.kind === "epic" ? page.issue.number : null;
  if (p.epicIssues?.number !== epicNumber) dropEpicIssues(p);
  if (epicNumber) await (p.epicIssues ??= epicIssues(page, p.el)).show(page);
}
// dropEpicIssues stops following the issues of the epic the panel no longer shows.
function dropEpicIssues(p) {
  p.epicIssues?.stop();
  p.epicIssues = null;
}

// drawIssues shows the issues of numbers together: how many they are, which of them the last change failed for, the
// properties a change of several takes, Give them to an agent, and the issues, each linked to its page. It answers the
// lists to follow them by.
async function drawIssues(p, numbers, signal) {
  const paths = [];
  for (let n = 0; n < numbers.length; n += readCount) {
    paths.push(issuesPath(p.org, { filter: { conditions: [{ property: "identifier", operator: "any_of", values: numbers.slice(n, n + readCount) }] }, limit: String(readCount) }));
  }
  const answers = await Promise.all(paths.map((path) => readTagged(path)));
  if (signal.aborted) return [];
  const issuesByNumber = new Map(answers.flatMap((a) => a.data.issues).map((i) => [String(i.number), i]));
  const issues = numbers.map((number) => issuesByNumber.get(number)).filter(Boolean);
  const kind = issues.length && issues.every((i) => i.kind === "epic") ? "epic" : "issue";
  const named = issues.map((i) => i.identifier).join(" · ");
  const write = issues.length > 0 && issues.every((i) => p.can("issues.write", i));
  place(p, "issues", [
    ["head", named, () => panelHead(p, named)],
    ["title", [issues.length, kind], () => panelTitle(plural(issues.length, kind) + " selected")],
    ["says", write, () => (write ? panelText("A change here goes to every one of them, one save each.") : null)],
    ["failures", p.failures, () => (p.failures ? failuresNotice(p) : null)],
    ["facts", issues, () => (issues.length ? sideFacts(sharedFacts(p, issues)) : null)],
    ["give", issues, () => (write ? giveThemToAgent(p, issues) : null)],
    ["issues", issues.map((i) => [i.identifier, i.title, i.status, i.drive]), () => (issues.length ? sideSection({ title: kind === "epic" ? "The epics" : "The issues" }, sideLines(issues.map((i) => issueLine(p.org, i)))) : null)],
  ]);
  return paths.map((path, n) => [path, answers[n].tag]);
}

// failuresNotice says how many of the issues the last change failed for, and why each did, until the viewer dismisses
// it, changes the issues again or selects others.
function failuresNotice(p) {
  const { count, failures } = p.failures;
  const dismiss = iconButton("x", "Dismiss", { onclick: (e) => {
    p.failures = null;
    e.currentTarget.closest(".notice").remove();
  } });
  return notice("danger", failures.length + " of " + (count === 1 ? "1 issue" : count + " issues") + (failures.length === 1 ? " wasn’t changed" : " weren’t changed"),
    failures.map(([identifier, reason]) => h("span", { class: "issue-panel-failure" }, identifier + ": " + reason)), dismiss);
}

// propertyOf is an issue's value of the field a patch names, as the patch would set it.
const propertyOf = (issue, field) => (field === "assigneeID" ? issue.assignee?.id ?? null : field === "epicNumber" ? issue.epic?.number ?? null : issue[field]);

// sharedFacts are the properties of issues that a change of several takes, as Facts: the value they share, or
// Mixed. For a viewer with issues.write on them all each opens the menu that an issue's own does, but Status offers no Duplicate,
// since a duplicate names its original, and Assignee only the agents who work on what each of the issues is about,
// whom the viewer assigns with agents.assign, beside the one they are all assigned to now; it asks before one starts on
// them (askToGive). Epic shows for issues alone, since an epic is in none.
function sharedFacts(p, issues) {
  const { can, choices } = p;
  if (!issues.length) return [];
  const write = issues.every((i) => can("issues.write", i));
  const statusChoices = Object.fromEntries(Object.entries(propertyChoices.status).filter(([status]) => status !== "duplicate"));
  const row = (label, property, field, items, patchOf = (i, patch) => (patch[field] === propertyOf(i, field) ? null : patch)) => {
    const shared = issues.every((i) => propertyOf(i, field) === propertyOf(issues[0], field));
    const value = shared ? propertyValue(property, issues[0]) : [mixedValue()];
    return fact(label, write ? valueMenu(label, value, (choose) => items(shared ? propertyOf(issues[0], field) : undefined, choose),
      (patch) => changeAll(p, issues, (i) => patchOf(i, patch))) : value);
  };
  const listRow = (label, property, offered = propertyChoices[property]) => row(label, property, property, (value, choose) => choiceItems(property, offered, value, choose));
  const agents = choices.agents.filter((a) => issues.every((i) => (can("agents.assign") && worksIn(a, i.repository?.id)) || a.id === i.assignee?.id));
  // agentOf is the agent that patch assigns, for a viewer who may start one.
  const agentOf = ({ assigneeID }) => (can("agents.assign") ? agents.find((a) => a.id === assigneeID) : undefined);
  const assignItems = (assigneeID, choose) => assigneeItems({ members: choices.members, agents }, assigneeID, (value, patch) => askToGive(issues, agentOf(patch), () => choose(value, patch)));
  return [listRow("Status", "status", statusChoices), listRow("Priority", "priority"), listRow("Size", "estimate"),
    row("Assignee", "assignee", "assigneeID", assignItems, (i, patch) => assignPatch(i, patch.assigneeID, agentOf(patch))),
    labelsRow(p, issues),
    issues.some((i) => i.kind === "epic") ? null : row("Epic", "epic", "epicNumber", (epicNumber, choose) => epicItems(choices.epics, epicNumber, choose))];
}

// labelsRow is the labels of issues as a Fact: those they share when each carries the same, or Mixed. Its
// menu marks a label only some of them carry as mixed, which leaves it as each has it until the viewer checks it, for
// all of them, or then unchecks it, for none.
function labelsRow(p, issues) {
  const labelIDs = (i) => i.labels.map((l) => l.id);
  const carried = (id) => issues.filter((i) => labelIDs(i).includes(id)).length;
  const shared = issues.every((i) => labelIDs(i).every((id) => carried(id) === issues.length));
  const value = shared ? labelsValue(issues[0].labels) : [mixedValue()];
  if (!issues.every((i) => p.can("issues.write", i)) || !p.choices.labels.length) return fact("Labels", value);
  return fact("Labels", labelsMenu(value, labelChoices(p.choices.labels, ({ id }) => ({ checked: carried(id) === issues.length, mixed: carried(id) > 0 && carried(id) < issues.length })),
    (added, removed) => changeAll(p, issues, (i) => labelsPatch(labelIDs(i), added, removed)), () => value));
}

// giveThemToAgent is Give them to an agent, which opens a menu of the agents who work on what every one of issues is about
// and would start on one of them, asks, and assigns them all to the one picked. Null for a viewer who may not assign them,
// and where there is no such agent.
function giveThemToAgent(p, issues) {
  if (!p.can("agents.assign")) return null;
  const agents = p.choices.agents.filter((a) => issues.every((i) => worksIn(a, i.repository?.id)) && issues.some((i) => startsOn(a, i)));
  return agentsMenu("Give them to an agent", agents, (a, button) => askToGive(issues, a, () =>
    showSaving(button, [icon("sparkles"), "Giving them to " + a.name], changeAll(p, issues, (i) => assignPatch(i, a.id, a)))));
}

// startsOn says whether agent starts on issue once issue is assigned to it: not on an epic or a closed issue, nor on one
// that it works on already, by a drive or a task. One that is its own while it does nothing about it, such as an issue
// opened again, it starts on once more.
const startsOn = (agent, issue) => issue.kind !== "epic" && !closedStatuses.includes(issue.status)
  && (issue.assignee?.id !== agent.id || (!issue.drive && !taskAtWork[issue.task?.state]));

// assignPatch is the patch that assigns issue to whom assigneeID names, agent where that is one, or null for nobody. There
// is none for whom it is assigned to already, but for an agent that would start on it.
const assignPatch = (issue, assigneeID, agent) => (assigneeID === propertyOf(issue, "assigneeID") && !(agent && startsOn(agent, issue)) ? null : { assigneeID });

// askToGive asks before agent gets issues, which give then does, since it starts on them (startsOn): how many those are,
// that each costs, and which other agent stops. It gives them at once where none would start, or for no agent.
function askToGive(issues, agent, give) {
  const started = agent ? issues.filter((i) => startsOn(agent, i)) : [];
  if (!started.length) return give();
  const [them, now] = started.length > 1 ? ["them", "each of them now, and each start is work that costs"] : ["it", "it now, and that is work that costs"];
  const stopped = Map.groupBy(started.filter((i) => i.drive && i.assignee), (i) => i.assignee.displayName);
  const stops = [...stopped].map(([name, those]) => name + " stops on " + andList(those.map((i) => i.identifier)) + ".").join(" ");
  openDialog({ title: "Give " + plural(started.length, "issue") + " to " + agent.name + "?", action: "Give " + them + " to " + agent.name, submit: async () => give(),
    body: [h("p", {}, agent.name + " starts on " + now + ". It writes a plan first, and pushes nothing before the plan gets a yes."), stops ? h("p", {}, stops) : null] });
}

// labelsPatch is the patch that gives an issue with labelIDs those added and takes off those removed, null when it
// changes nothing.
export function labelsPatch(labelIDs, added, removed) {
  const changed = [...labelIDs.filter((id) => !removed.includes(id)), ...added.filter((id) => !labelIDs.includes(id))];
  return changed.length === labelIDs.length && changed.every((id) => labelIDs.includes(id)) ? null : { labelIDs: changed };
}

// changeAll changes each of issues as patchOf(issue) says, and shows them as they then are, with those that failed.
async function changeAll(p, issues, patchOf) {
  const { numbers } = p.selection;
  const failures = await changeIssues(issues, patchOf, (i, patch) => changeIssue(p, i, patch));
  if (p.selection.numbers !== numbers) return;
  p.failures = failures.length ? { count: issues.length, failures } : null;
  await draw(p, followed());
}

// changeIssues changes each of issues with change(issue, patch), a few at a time, patchOf(issue) saying what changes,
// null for an issue that stays as it is. Each changes on its own: it answers those that failed, in order, each its
// identifier and why.
export async function changeIssues(issues, patchOf, change) {
  const changes = issues.map((issue) => [issue, patchOf(issue)]).filter(([, patch]) => patch);
  const reasons = new Map();
  const queue = [...changes];
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      try {
        await change(...next);
      } catch (err) {
        reasons.set(next[0], err.status === 412 ? "someone else changed it meanwhile. Try again." : err.message);
      }
    }
  };
  await Promise.all(Array.from({ length: changesAtOnce }, work));
  return issues.filter((i) => reasons.has(i)).map((i) => [i.identifier, reasons.get(i)]);
}
