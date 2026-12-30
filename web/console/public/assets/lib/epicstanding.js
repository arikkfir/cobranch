// Where an epic is, as its page says it under its head (Figma "Where this epic is"): how many of its issues are delivered and what
// of them waits, in a sentence (lib/sentences/epic.js), over a bar with a part for each of them. An issue's page has where the issue is
// in its place (lib/issuestanding.js).

import { directsAgents } from "./agentatwork.js";
import { h } from "./dom.js";
import { everyIssue } from "./epic.js";
import { sentencePart } from "./issuestanding.js";
import { agentStateOf, groupsPath, leafPath } from "./issueviews.js";
import { readTagged } from "./live.js";
import { visiting } from "./organization.js";
import { epicSentence, epicStanding, listedIssueCount, namedIssueCount } from "./sentences/epic.js";
import { issueSentence, statusHistory } from "./sentences/issue.js";
import { standingGroups } from "./sentences/issues.js";
import { issueStatuses } from "./statusicons.js";
import { card, statusSentence } from "./ui/containers.js";
import { statusIcon } from "./ui/status.js";

// readEpicIssues reads how the issues of epic, one of org's, stand (epicStanding), and the lists to follow them by, each a path
// and the ETag of what was read: each of them, or beyond listedIssueCount the first ones and how many there are of each status.
export async function readEpicIssues(org, epic) {
  const options = { epicNumber: epic.number }, path = leafPath(org, everyIssue, [], options, listedIssueCount + 1), { data: { issues }, tag } = await readTagged(path), lists = [[path, tag]];
  if (issues.length <= listedIssueCount) return { standing: epicStanding(issues), lists };
  const { data: { groups } } = await readTagged(groupsPath(org, { ...everyIssue, groupBy: standingGroups(visiting(org)) }, options));
  return { standing: epicStanding(issues, groups), lists };
}

// barOrder are the statuses that count in an epic, as the bar and its counts put them, those nearest to done first.
const barOrder = ["delivered", "merged", "in_review", "in_progress", "blocked", "todo", "backlog"];

// partLook is the class of a part of the bar for the issues of a status: its tone, none where nothing began.
const partLook = (status) => (status === "backlog" || status === "todo" ? "" : " tone-" + issueStatuses[status].tone + (status === "merged" ? " epic-part-merged" : ""));
// issueLook is the same for one issue, which says where its agent stands first. An epic that was canceled shows only what it delivered.
function issueLook({ status, drive }, isCanceled) {
  if (status === "delivered" || status === "merged") return partLook(status);
  if (isCanceled) return "";
  const state = agentStateOf(drive);
  return state === "needs_you" ? " tone-warning" : state === "planning" || state === "working" ? " epic-part-agent" : partLook(status);
}

// epicBar is the bar over an epic's issues: a part for each, in the epic's order, or a part for each status, as wide as its share,
// where they are too many. Up to namedIssueCount it names each under its part, and beyond, or on a phone, says how many
// there are of each status.
function epicBar({ issues, counts, count }, isCanceled) {
  const isNamed = count <= namedIssueCount, statuses = barOrder.filter((status) => counts[status]), wordOf = (status) => issueStatuses[status].word, iconOf = (status) => statusIcon(issueStatuses[status].tone, issueStatuses[status].icon, null, { size: 14 });
  const parts = count > listedIssueCount ? statuses.map((status) => h("li", { class: "epic-part" + partLook(status), style: "flex-grow: " + counts[status], title: counts[status] + " " + wordOf(status) }))
    : issues.map((issue) => h("li", { class: "epic-part" + issueLook(issue, isCanceled), title: issue.identifier + " " + wordOf(issue.status) },
      isNamed ? h("span", { class: "epic-part-says" }, iconOf(issue.status), h("code", {}, issue.identifier), h("span", { class: "epic-part-status" }, wordOf(issue.status))) : null));
  return [h("ul", { class: "epic-bar" + (isNamed ? " epic-bar-named" : ""), "aria-label": "Its issues" }, parts),
    h("ul", { class: "epic-counts", "aria-label": "Its issues by status" }, statuses.map((status) => h("li", { class: "epic-count" }, iconOf(status), counts[status] + " " + wordOf(status))))];
}

// epicCard is the card of where page's issue, an epic, is, from its events, its relations and standing, its issues (readEpicIssues).
export function epicCard(page, { events, relations }, standing) {
  const { org, issue: epic, can } = page, history = statusHistory(epic, events), partOf = (part) => sentencePart(org, part);
  const { tone, lead, ask, rest, foot } = epic.status === "duplicate" ? duplicateSays(epic, history, relations) : epicSentence(epic, standing, history, { directs: directsAgents(can), isWriter: can("issues.write") });
  const [first = [], ...more] = rest;
  return card({}, h("div", { class: "issue-standing" }, statusSentence(tone, null, [lead].flat().map(partOf), [ask ? [h("strong", { class: "epic-ask tone-" + ask.tone }, "and ", ask.parts.map(partOf), "."), " "] : null, first.map(partOf),
    more.length ? h("span", { class: "epic-more" }, more.map((parts) => [" ", parts.map(partOf)])) : null]), standing.count ? epicBar(standing, epic.status === "canceled") : null, foot ? h("p", { class: "epic-foot" }, foot) : null));
}

// duplicateSays is what an epic that is a duplicate says, as any issue does.
function duplicateSays(epic, history, relations) {
  const { tone, lead, rest } = issueSentence(epic, { history, branches: [], relations });
  return { tone, lead, ask: null, rest: [rest], foot: null };
}
