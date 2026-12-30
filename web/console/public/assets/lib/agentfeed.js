// What an organization's agents did, as its pages list it: the tasks and the issues that say so, read a page at a time, and
// each thing that happened as an Event on a line (lib/ui/containers.js eventRow), with what waits for the viewer because of
// it. What happened is lib/agentstanding.js's to work out, and the words are lib/sentences/agents.js's.

import { activeTask, eventGlyphs, hiddenTask, taskPage, taskTitle } from "./agent.js";
import { apiPage } from "./api.js";
import { h } from "./dom.js";
import { clock, money, shownTask, whenExactly } from "./format.js";
import { issuePath, issuesPath } from "./issues.js";
import { principalParts } from "./principal.js";
import { didWords, planTask, waitingWords } from "./sentences/agents.js";
import { base } from "./state.js";
import { plainSubject, subjectLine } from "./subjectline.js";
import { segmentedControl } from "./ui/actions.js";
import { eventRow, eventSubject } from "./ui/containers.js";
import { agentAvatar } from "./ui/people.js";
import { pill } from "./ui/status.js";

export const dayMillis = 24 * 60 * 60 * 1000;
// longestRead is how many pages of a list a page of agents reads at most.
const longestRead = 5;

// readPages reads the list at the API's path, whose answers hold it as listName, a page at a time while more says to go
// on after what it read, and answers it with the ETag of its first page.
async function readPages(path, listName, more = () => true) {
  const list = [];
  let next = path, tag = null;
  for (let count = 0; next && count < longestRead; count++) {
    const page = await apiPage(next);
    tag ??= page.tag;
    list.push(...page.data[listName]);
    next = list.length && more(list) ? page.next : null;
  }
  return { list, tag };
}

// recentTasks are the organization's tasks given in the last two days, newest first, and those given with them on a page,
// with what a page of them follows: what happened in the last day is in them, but to a task that ran longer than a day.
export async function recentTasks(org) {
  const newest = "/orgs/" + org.slug + "/tasks?limit=100";
  const { list, tag } = await readPages(newest, "tasks", (tasks) => Date.now() - new Date(tasks.at(-1).createdAt).getTime() < 2 * dayMillis);
  return { tasks: list.map((t) => shownTask(t)), follow: [newest, tag] };
}

// heldIssues are the organization's open issues and epics that agents hold, or those of agentIDs alone, for a viewer who reads
// its issues.
export async function heldIssues(org, can, ...agentIDs) {
  if (!can("issues.read")) return [];
  const conditions = [{ property: "kind", operator: "any_of", values: ["issue", "epic"] }, { property: "agent", operator: "is_set" }];
  if (agentIDs.length) conditions.push({ property: "assignee", operator: "any_of", values: agentIDs });
  return (await readPages(issuesPath(org, { filter: { conditions }, sort: "-updated", limit: "100" }), "issues")).list;
}

// issueHref is the address of an issue's page.
export const issueHref = (org, issue) => base + issuePath(org, issue).slice(1);

// subjectOf is what a task is about, as an Event names it: its issue by its key and its subject line, or else its title. It
// leads to the task's page, or to href.
function subjectOf(org, t, href = hiddenTask(t) ? null : taskPage(org, t)) {
  const attrs = href ? { href, "data-nav": "" } : {};
  return eventSubject(t.issue && !hiddenTask(t) ? issueWords(t.issue) : taskTitle(t), attrs);
}
const issueWords = (issue) => [h("code", {}, issue.identifier), " ", subjectLine(issue.title)];

// nameOf names an agent or a person in an Event's words, by a link that opens their card.
const nameOf = (org, principal, isAgent) => principalParts(principal, isAgent ? { agent: true, org } : {}).name;
const waitsPill = () => pill("waits for you", { tone: "warning" });
// facedBy is the face of an Event, its agent's avatar with the icon of what happened.
const facedBy = (agent, glyph) => agentAvatar(agent.displayName, { size: 28, glyph });
const glyphOf = ({ kind, task }) => (kind !== "succeeded" ? eventGlyphs[kind][0] : planTask(task) ? "file-text" : /chat$/.test(task.kind) ? "message-square" : eventGlyphs.succeeded[0]);

// taskEvent is one of eventsSince's events as an Event on a line: who did what, to which task, when, and what that task
// spent once it ended, unless somebody asked it in private. With whole it says on a second line what the agent said of it, or why it ended. While an issue waits
// for a viewer who directs agents since then, it says so and leads to the issue. Its data-filter holds its words, to search.
export function taskEvent(org, event, { directs, whole = false } = {}) {
  const { at, task, waiting } = event, { who, verb, whom, after, more } = didWords(event), waits = Boolean(waiting) && directs;
  const isAgent = who === task.agent, subject = subjectOf(org, task, waits ? issueHref(org, waiting) : undefined);
  const row = eventRow({ face: facedBy(task.agent, glyphOf(event)), name: nameOf(org, who, isAgent), when: { at, words: clock(at), exactly: whenExactly(at) },
    more: whole && more ? subjectLine(more) : null, aside: waits ? waitsPill() : null, amount: activeTask(task) || hiddenTask(task) || at !== task.endedAt ? null : money(task.spentUSD) },
  " " + verb + " ", whom ? [nameOf(org, whom, true), " "] : null, subject, whole && more ? null : after);
  row.dataset.filter = [who.displayName, verb, whom?.displayName, task.issue ? task.issue.identifier + " " + plainSubject(task.issue.title) : taskTitle(task), "#" + task.number, after, more].filter(Boolean).join(" ").toLowerCase();
  row.dataset.agent = task.agent.id;
  return row;
}

// waitingEvent is an Event on a line for an issue that waits for the viewer since none of the events of its page. Its
// data-filter holds its words, to search.
export function waitingEvent(org, issue) {
  const { verb, glyph } = waitingWords(issue);
  const row = eventRow({ face: facedBy(issue.assignee, glyph), name: nameOf(org, issue.assignee, true), aside: waitsPill() }, " " + verb + " ", eventSubject(issueWords(issue), { href: issueHref(org, issue), "data-nav": "" }));
  row.dataset.filter = [issue.assignee.displayName, verb, issue.identifier, plainSubject(issue.title)].join(" ").toLowerCase();
  return row;
}

// whosePicker picks whose of the events a page lists: everybody's, for a viewer who directs agents those that wait for them,
// or one agent's, of the agentCount that did the most. It keeps the pick in picked.did, "" for everybody's, "waiting" or an
// agent's ID, lets go of one that it no longer offers, and calls draw once the viewer picks. Null where there is nothing to
// pick.
export function whosePicker(happened, agentCount, directs, picked, draw) {
  const doings = Map.groupBy(happened, ({ task }) => task.agent.id);
  const busiest = doings.size < 2 ? [] : [...doings.values()].sort((a, b) => b.length - a.length).slice(0, agentCount).map(([{ task }]) => ({ value: task.agent.id, words: task.agent.displayName }));
  const choices = [{ value: "", words: "All" }, ...(directs ? [{ value: "waiting", words: "Need you" }] : []), ...busiest];
  if (!choices.some(({ value }) => value === picked.did)) picked.did = "";
  return choices.length < 2 ? null : segmentedControl("Whose", choices, picked.did, (value) => { picked.did = value; draw(); }, { size: "s" });
}
