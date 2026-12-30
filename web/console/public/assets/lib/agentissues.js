// The issues that an agent holds (lib/agentpage.js), at /<organization>/agents/<agent ID>/issues: how it stands on each, why
// it holds it and what its work on it came to. Its words are lib/sentences/agent.js's.

import { standsPill } from "./agentcards.js";
import { issueHref } from "./agentfeed.js";
import { api } from "./api.js";
import { h } from "./dom.js";
import { money } from "./format.js";
import { holdsIssues } from "./issues.js";
import { agentStateOf } from "./issueviews.js";
import { principalParts } from "./principal.js";
import { issueStands, placedBy } from "./sentences/agent.js";
import { base } from "./state.js";
import { subjectLine } from "./subjectline.js";
import { link, secondaryButton } from "./ui/actions.js";
import { emptyCard, listOf, listRow, rowAside } from "./ui/containers.js";

// issuesPart draws the part of page, which lib/agentpage.js read.
export async function issuesPart(page) {
  const { org, agent, issues, standing } = page, reads = holdsIssues(org, "issues.read");
  if (!issues.length) {
    return emptyCard("circle-dot", "It holds no issue", reads ? "Assign it one, and it writes a plan, waits for a yes, and works until nothing is left to do." : "The issues of " + org.name + " aren\u2019t yours to read.",
      reads && !agent.retiredAt ? secondaryButton("Open the issues", { size: "m", href: base + org.slug + "/issues", "data-nav": "" }) : null);
  }
  const drives = await Promise.all(issues.map((issue) => driveOf(page, issue)));
  return h("div", { class: "agent-column" }, listOf(issues.map((issue, i) => issueRow(org, issue, drives[i], standing.task?.issue?.number === issue.number ? standing.task : null, page.viewer)), { flush: true }),
    h("p", { class: "agent-foot" }, agent.name + " works on each issue until nothing is left to do, one task at a time. Assign an issue to somebody else, and its work on it ends."));
}

// driveOf is an agent's work on issue, or null for one that the viewer can't read. One that didn't change since the page read it
// is kept, but for that of the task it is on, which spends.
function driveOf({ org, standing, kept }, issue) {
  const { state, needs, paused } = issue.drive, key = [issue.number, state, needs, paused].join(" ");
  kept.drives ??= new Map();
  if (standing.task?.issue?.number === issue.number || !kept.drives.has(key)) kept.drives.set(key, api("GET", "/orgs/" + org.slug + "/issues/" + issue.number + "/drive").catch(() => null));
  return kept.drives.get(key);
}

// issueRow is one of the issues: its key and title over how the agent stands on it, then why the agent holds it and what
// the work came to.
const issueRow = (org, issue, drive, task, { directs }) => listRow({ lead: h("code", { class: "agent-issue-key" }, issue.identifier), title: subjectLine(issue.title), href: issueHref(org, issue), meta: issueStands(issue, task) },
  h("span", { class: "agent-row-stands" }, standsPill({ planning: "working" }[agentStateOf(issue.drive)] ?? agentStateOf(issue.drive), directs(issue))),
  rowAside(placedBy(issue, drive, { who: (principal) => principalParts(principal).name, key: (epic) => link(epic.identifier, issueHref(org, epic), { "data-nav": "" }) }), { class: "agent-row-given" }),
  rowAside(drive ? money(drive.spentUSD) : "\u2013", { class: "agent-row-spend" }));
