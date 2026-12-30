import { api } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { plural } from "./format.js";
import { icon } from "./icons.js";
import { agentStateOf, agentStates, issueKinds, issueNumber, issuePriorities } from "./issueviews.js";
import { visiting } from "./organization.js";
import { base } from "./state.js";
import { issueIcon, issueStatuses } from "./statusicons.js";
import { plainSubject, subjectLine } from "./subjectline.js";
import { link } from "./ui/actions.js";
import { notice, noValue } from "./ui/containers.js";
import { shareMeter } from "./ui/data.js";
import { formField, textField } from "./ui/forms.js";
import { menuItem } from "./ui/overlay.js";
import { pill, statusIcon, statusWord } from "./ui/status.js";

// issueStatuses are the issue statuses, as lib/statusicons.js draws them.
export { issueStatuses };
// issueStatusPill is an issue's status as a Pill, as its page and a branch's link dialog show it.
export const issueStatusPill = (status) => pill(issueStatuses[status].word, { tone: issueStatuses[status].tone, glyph: issueStatuses[status].icon });
// issueStatusGlyph is the same as an icon alone, in a line that has no room for its word, which its tooltip says. It needs a
// card's ground, on which amber is strong enough to stand alone.
export const issueStatusGlyph = (status) => statusIcon(issueStatuses[status].tone, issueStatuses[status].icon, null, { role: "img", "aria-label": issueStatuses[status].word, title: issueStatuses[status].word });

// linkVerbs are the words for what a branch does for an issue it links to, by the link's verb, in the order a branch
// lists its issues: those it fixes, then those it is part of.
export const linkVerbs = { fixes: "fixes", "part-of": "part of" };
// linkOrigins say what made a branch's link to an issue: its name, its description or a person.
export const linkOrigins = { name: "by its name", description: "by its description", hand: "by hand" };
// branchIssueLinks are the issues a branch works on as its meta line names them, each linked to its page after its
// live status icon: those it fixes, then those it is part of, such as " · fixes ACME-42, ACME-43 · part of ACME-30".
export const branchIssueLinks = (org, issues) => Object.keys(linkVerbs).map((verb) => {
  const linked = issues.filter((i) => i.verb === verb);
  return linked.length ? [" · " + linkVerbs[verb] + " ", linked.flatMap((i, n) => [n ? ", " : null, issueIcon(org.slug, i, { size: 14 }), "\u00a0",
    link(i.identifier, base + org.slug + "/issues/" + i.identifier, { inSentence: true, "data-nav": "", title: plainSubject(i.title) })])] : null;
});

// linkHow says what made a branch's link to issue i, and what set its verb where that was something else: a person, or
// the description saying part of.
export function linkHow(i) {
  const made = "Linked " + linkOrigins[i.linkOrigin];
  if (i.verbOrigin === "hand") return i.linkOrigin === "hand" ? made : made + ", its verb set by hand";
  if (i.verb !== "part-of") return made;
  return made + (i.linkOrigin === "description" ? ", which says part of" : ", and its description says part of");
}

// linkEventWords says what a link event did with a branch, and what did it: linked it, with what it does for the issue
// unless the event is older than verbs, changed its verb, or unlinked it, by hand or because its name or description
// stopped naming the issue. A branch the viewer can't read goes unnamed.
export function linkEventWords(e) {
  const b = e.branch || {};
  const what = b.name ? b.repository + "/" + b.name : "a branch of a repository you don't read";
  if (e.kind === "issue.branch_unlinked") return "unlinked " + what + (b.origin === "name" || b.origin === "description" ? ", whose " + b.origin + " no longer names it" : "");
  if (b.previousVerb) return "changed " + what + " from " + linkVerbs[b.previousVerb] + " to " + linkVerbs[b.verb] + ", " + linkOrigins[b.origin];
  if (!b.verb) return "linked " + what + (b.origin === "name" ? " by its name" : "");
  return "linked " + what + ", which " + (b.verb === "fixes" ? "fixes it" : "is part of it") + ", " + linkOrigins[b.origin];
}

// branchEvents say what happened to the branch that moved an issue, after the branch's name.
const branchEvents = { linked: "was linked", unlinked: "was unlinked", verb_changed: "changed its verb", pushed: "got new commits",
  reviewed: "got a review", merged: "was merged", delivered: "was delivered", archived: "was archived", restored: "was restored" };

// issueEvents say what happened to the issue that moved the epic it is in, after the issue's identifier.
const issueEvents = { joined: "joined it", left: "left it", deleted: "was deleted", status_changed: "changed status" };

// causeWords say which branch moved an issue, or which of an epic's issues moved the epic, and what happened to it.
export function causeWords(c) {
  if (issueEvents[c.event]) return (c.issue || "an issue you don't read") + " " + issueEvents[c.event];
  const what = c.branch ? c.repository + "/" + c.branch : "a branch of a repository you don't read";
  return what + " " + (branchEvents[c.event] || c.event);
}

// issueMark is a mark of an issue, a Pill whose words a narrow place leaves out for its icon.
const issueMark = (words, attrs) => pill(h("span", { class: "issue-mark-words" }, words), { ...attrs, class: "issue-mark" });
// blockedByMark is the mark of an issue that open issues block: it names the first and counts the others, or brief says
// Blocked alone, and its title names them all; null while none does. Its status says Blocked only once someone sets it.
export function blockedByMark(issue, { brief = false } = {}) {
  const [first, ...others] = issue.blockedBy || [];
  if (!first) return null;
  const attrs = { tone: "danger", glyph: "octagon-alert", title: "Blocked by " + issue.blockedBy.join(", ") };
  if (brief) return issueMark("Blocked", attrs);
  return pill([h("span", { class: "issue-mark-words" }, "Blocked by "), h("span", {}, first + (others.length ? " +" + others.length : ""))], { ...attrs, class: "issue-mark" });
}

// agentMark is the mark of an issue that an agent works on: where it stands (agentStates), such as that it waits for a
// person; null for an issue without one, and once its work ended.
export function agentMark(issue) {
  const state = agentStates[agentStateOf(issue.drive)];
  return state ? issueMark(state.word, { tone: state.tone, glyph: state.icon, title: state.says }) : null;
}
// agentStateWord is where an issue's agent stands (agentStates), as a Status word.
export const agentStateWord = (state) => statusWord(agentStates[state].tone, agentStates[state].icon, agentStates[state].word);

// epicIcon is the icon that tells an epic from an issue, before its identifier; null for an issue.
export function epicIcon(issue) {
  if (issue.kind !== "epic") return null;
  const el = icon(issueKinds.epic.icon, "Epic");
  el.className += " epic-icon";
  return el;
}
// epicMark is the mark of an issue in an epic: a Pill that names the epic and opens it; null in none.
export const epicMark = (org, { epic }) => (epic ? pill(h("span", { class: "issue-mark-words" }, plainSubject(epic.title)),
  { glyph: issueKinds.epic.icon, href: base + issuePath(org, epic).slice(1), "data-nav": "", title: "In epic " + epic.identifier, class: "issue-mark" }) : null);
// epicLink is that mark where there is room for its icon alone, which opens the epic; null in none.
export const epicLink = (org, { epic }) => (epic ? h("a", { class: "issue-epic-link", href: base + issuePath(org, epic).slice(1), "data-nav": "", draggable: "false",
  title: "In epic " + epic.identifier + " " + plainSubject(epic.title) }, icon(issueKinds.epic.icon, "In epic " + epic.identifier)) : null);
// progressWords say how many of an epic's issues are delivered, and progressMeter shows it as a Meter, with words beside
// it unless the page says them already; attrs are its attributes.
export const progressWords = ({ deliveredCount, issueCount }) => deliveredCount + " of " + issueCount;
export const progressMeter = (progress, words = progressWords(progress), attrs = {}) =>
  shareMeter("Issues delivered", progress.deliveredCount / progress.issueCount, words, { tone: "success", fill: true, ...attrs });

// closedStatuses are the statuses that close an issue: Delivered, Canceled and Duplicate.
export const closedStatuses = ["delivered", "canceled", "duplicate"];

// openFilter is the API's filter of the issues still open: those in no status that closes one.
export const openFilter = { conditions: [{ property: "status", operator: "none_of", values: closedStatuses }] };
// doneStatuses are the statuses whose issues the island's Issues menu lists after the open ones. Merged is one of them
// there, unlike in the lists: its work is done, and only its delivery is to come.
const doneStatuses = ["merged", ...closedStatuses];
// latestIssuePaths are the API's paths of the issues that menu picks its latest from: the five it counts as open that
// changed last, a list that so changes with any of them, then those the viewer opened last, by the numbers that visited
// holds, when it holds any. A key that is no issue's number is left out.
export function latestIssuePaths(org, visited) {
  const newest = issuesPath(org, { filter: { conditions: [{ property: "status", operator: "none_of", values: doneStatuses }] }, sort: "-updated", limit: "5" });
  const numbers = visited.filter((key) => /^[1-9][0-9]{0,9}$/.test(key) && Number(key) < 2 ** 31);
  if (!numbers.length) return [newest];
  return [newest, issuesPath(org, { filter: { conditions: [{ property: "identifier", operator: "any_of", values: numbers }] }, limit: String(numbers.length) })];
}
// latestIssueOrder orders them, each with its status and the time it last changed (updatedAt): the open ones first, then
// the one that changed last.
export function latestIssueOrder(a, b) {
  const closed = (i) => (doneStatuses.includes(i.status) ? 1 : 0);
  const changedAt = (i) => Date.parse(i.updatedAt) || 0;
  return closed(a) - closed(b) || changedAt(b) - changedAt(a);
}
// issueItem is an issue as one of the latest of the section Issues (lib/sections.js), which its status and the time it last
// changed order.
export const issueItem = (org, i) => ({ key: String(i.number), kind: i.kind, identifier: i.identifier, title: i.title, href: base + issuePath(org, i).slice(1), status: i.status, updatedAt: i.updatedAt });
// issuesPath is the API's path of an organization's issues, or with groups of how many there are by status, that
// filter shows, with the query's other parameters.
export function issuesPath(org, { filter, groups, ...query } = {}) {
  const params = new URLSearchParams(query);
  if (filter?.conditions?.length) params.set("filter", JSON.stringify(filter));
  if (groups) params.set("groupBy", "status");
  return "/orgs/" + org.slug + "/issues" + (groups ? "/groups" : "") + (params.toString() ? "?" + params : "");
}
// propertyIcon is the icon that leads the value of an issue's property wherever the Console shows it with one, in its
// row or its menu, where the value's word says what it means: a status's Status icon, a priority's own icon, the ruler
// of every estimate, a kind's own icon, the epic's of every epic, and a repository's own icon, or the folder of one
// that has none. A repository's value is the repository as the API lists it. size is the Status icon's: 14 in a Value
// button or on a card, whose other icons are smaller.
export function propertyIcon(property, value, size = 16) {
  switch (property) {
    case "status": return statusIcon(issueStatuses[value].tone, issueStatuses[value].icon, null, { size });
    case "priority": {
      const { icon: glyph, tone } = issuePriorities[value] ?? issuePriorities.none;
      return tone ? statusIcon(tone, glyph, null, { size }) : icon(glyph);
    }
    case "estimate": return icon("ruler");
    case "kind": return icon(issueKinds[value].icon);
    case "epic": return icon(issueKinds.epic.icon);
    case "repository": return icon(value?.summary?.icon || "folder-git-2");
  }
  return null;
}
// issuePath is an issue's page under the Console's root: by its identifier, though the page reads only its number.
export const issuePath = (org, i) => "/" + org.slug + "/issues/" + i.identifier;
// issueKeyLink is an issue's identifier as the link to its page, muted as the identifier is.
export const issueKeyLink = (org, i) => h("a", { class: "issue-key-link", href: base + issuePath(org, i).slice(1), "data-nav": "", draggable: "false", title: "Open its page" },
  h("code", {}, i.identifier));
// branchHref is a live branch's page.
export const branchHref = (org, repo, name) => base + org.slug + "/" + repo + "/branches/" + name.split("/").map(encodeURIComponent).join("/");
// issueBranchHref is the page of b, a branch linked to an issue: an archived one's by its number, since a later branch may have
// taken its name. issueBranchLink is its number as the link to it, whose tooltip names the branch, after its repository's slug
// where the issue i is of another.
export const issueBranchHref = (org, b) => (b.deleted ? base + org.slug + "/" + b.repository.slug + "/" + b.number : branchHref(org, b.repository.slug, b.name));
export const issueBranchLink = (org, i, b) => h("a", { href: issueBranchHref(org, b), "data-nav": "", draggable: "false",
  title: (b.repository.id === i.repository?.id ? "" : b.repository.slug + " · ") + b.name }, "#" + b.number);
// epicsPath is the API's path of an organization's epics, the open ones first, as many as a page holds.
const epicsPath = (org) => issuesPath(org, { filter: { conditions: [{ property: "kind", operator: "is", values: ["epic"] }] }, sort: "status,title", limit: "100" });
// epicChoices are the epics an issue may be in, by subject line, each saying whether it is open: a menu offers those that are.
const epicChoices = (epics) => epics.map((e) => ({ ...e, open: !closedStatuses.includes(e.status) })).sort((a, b) => a.title.localeCompare(b.title));
// issueChoices are whom an issue may be assigned to, what it may be about, what it may carry and what it may be in: the
// organization's members and agents, the repositories the viewer reads, and the organization's labels and epics. A visitor reads
// no member, agent or list of epics of the organization, and its labels only where the API lets them: without them, a visitor's list
// filters by no label, and an issue still shows its own.
export async function issueChoices(org) {
  const visitor = visiting(org);
  const labelsPromise = api("GET", "/orgs/" + org.slug + "/labels").then((d) => d.labels);
  const [members, agents, repositories, labels, epics] = await Promise.all([visitor ? [] : api("GET", "/orgs/" + org.slug + "/members").then((d) => d.members),
    visitor ? [] : api("GET", "/orgs/" + org.slug + "/agents").then((d) => d.agents),
    api("GET", "/orgs/" + org.slug + "/repos").then((d) => d.repositories), visitor ? labelsPromise.catch(() => []) : labelsPromise,
    visitor ? [] : api("GET", epicsPath(org)).then((d) => epicChoices(d.issues))]);
  return { members, agents, repositories, labels, epics, agentIDs: new Set(agents.map((a) => a.id)) };
}
// holdsIssues is whether the viewer holds p, issues.read, issues.write or issues.manage, at org or on at least one of its
// repositories, or issues.read on an issue alone: enough to be offered its issues, a new one, or a shared view.
export const holdsIssues = (org, p) => (org.viewerIssuePermissions || []).includes(p);
// issueCan is what the viewer may do with an issue, as can(permission, issue): what they hold at the organization, as
// can answers it, on the issue itself, as the API lists it, or on the issue's repository, one of repositories as the API lists them.
export const issueCan = (can, repositories) => (p, issue) => can(p) || !!issue?.viewerPermissions?.includes(p)
  || (issue?.repository ? repositories : []).some((r) => r.id === issue.repository.id && r.viewerPermissions.includes(p));
// mayMove is whether the viewer, who may do what can (issueCan) answers, may move issue to repository: with issues.write
// on both repositories, since a role on the issue alone moves it nowhere.
export const mayMove = (can, issue, repository) => [issue.repository, repository].every((r) => can("issues.write", { repository: r }));
// A label's colour is one of the design system's tones, so it reads in both themes.
export const labelTones = { gray: "neutral", blue: "info", green: "success", yellow: "warning", red: "danger" };
// labelPill is a label as a Pill in its colour's tone.
export const labelPill = (l) => pill(l.name, { tone: labelTones[l.color], title: l.description || l.name });
// epicItems are the items of a menu that puts an issue in one of epics, those still open and the one of epicNumber, or in
// none, the one at epicNumber checked: null for none, undefined for none of them.
export const epicItems = (epics, epicNumber, choose) => [
  menuItem("No epic", { lead: propertyIcon("epic"), checked: epicNumber === null, onclick: () => choose(epicValue(null), { epicNumber: null }) }),
  epics.filter((e) => e.open || e.number === epicNumber).map((e) => menuItem([e.identifier, " ", subjectLine(e.title)], { lead: propertyIcon("epic"), checked: e.number === epicNumber,
    onclick: () => choose(epicValue(e), { epicNumber: e.number }) }))];
// epicValue is the epic an issue is in, null for none, as the issue's value.
export const epicValue = (epic) => [propertyIcon("epic"), epic ? subjectLine(epic.title) : noValue("No epic")];
// otherNumber is the number of the issue that value names by its key and number, such as ACME-12, or by its number
// alone; it refuses anything else, giving example.
export function otherNumber(value, example) {
  const number = issueNumber(value);
  if (!number) throw new Error("Name the other issue by its key and number, such as " + example + ".");
  return number;
}
// exampleOf is an issue's key with another number, which the relation dialogs give as an example.
export const exampleOf = (issue) => issue.identifier.replace(/\d+$/, String(issue.number > 1 ? issue.number - 1 : issue.number + 1));

// duplicateDialog makes the issue a duplicate of another of the organization's issues, which it asks for by its key
// and number: the Status menu's Duplicate opens it, since an issue is a Duplicate only of another. path is the issue's
// API path, and refresh draws what shows the issue again.
export function duplicateDialog({ issue, path, refresh }) {
  const other = textField({ name: "other", required: true, autocomplete: "off" });
  openDialog({ title: "Mark " + issue.identifier + " a duplicate", action: "Mark duplicate",
    body: [formField("Duplicate of", other, issue.identifier + " closes as Duplicate. Removing the relation later moves it to Backlog.")],
    submit: () => api("PUT", path + "/relations/duplicates/" + otherNumber(other.value, exampleOf(issue))).then(() => refresh()) });
}

// moveDialog asks before the issue moves to repository, which move then does: it says who reads the issue from then on,
// and warns when that is everyone, naming how many of its files are open to them once the API answered.
export function moveDialog({ org, issue, repository, move }) {
  const from = issue.repository?.slug;
  const read = (files) => "Anyone will read " + issue.identifier + " with its comments" + (files ? ", activity and " + files : " and activity") + ", signed in or not.";
  const warning = h("span", {}, read("open files"));
  if (repository.visibility === "public") {
    api("GET", "/orgs/" + org.slug + "/issues/" + issue.number + "/artifacts").then(({ artifacts }) => {
      const openCount = artifacts.filter((a) => a.openToReaders).length;
      warning.textContent = read(openCount ? plural(openCount, "open file") : "");
    }, () => {}); // The warning then names the open files without their number.
  }
  const kept = issue.identifier + (issue.kind === "epic" ? ". Its issues stay in their own repositories." : ".");
  openDialog({ title: "Move " + issue.identifier + " to " + repository.slug, action: "Move " + issue.kind, submit: move,
    body: repository.visibility === "public"
      ? [notice("warning", repository.slug + " is public", warning),
        h("p", {}, (from ? "It leaves " + from + ", and stays " : "It stays ") + kept)]
      : [h("p", {}, "Whoever may read the issues of " + repository.slug + " reads it from then on. "
        + (from ? "Whoever reads only those of " + from + " no longer does, unless it is shared with them. " : "") + "It stays " + kept)] });
}

// statusItems are the Status menu's items, one for each status, as the issue's page and the issues table offer them:
// choose(value, patch) saves the one picked, shown as value, but Duplicate opens duplicateDialog, since an issue is a Duplicate only of
// another.
export const statusItems = (page, choose) => Object.entries(issueStatuses).map(([s, st]) =>
  menuItem(st.word, { lead: propertyIcon("status", s), checked: s === page.issue.status, onclick: s !== "duplicate" ? () => choose([propertyIcon("status", s, 14), st.word], { status: s })
    : () => { if (page.issue.status !== "duplicate") duplicateDialog(page); } }));
