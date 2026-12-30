// What the pages share about agents and their tasks: money and tokens as the Console writes them, a task's state as a
// Status word, the addresses and links of an agent and of a task, what happened to tasks as events, and the month's spend
// report. An agent's page is lib/agentpage.js, a task's lib/task.js, and the dialogs that make an agent and give one a
// task lib/agentdialogs.js.

import { api } from "./api.js";
import { h } from "./dom.js";
import { dollars, providerName } from "./modeldata.js";
import { opensCard } from "./principal.js";
import { base, me } from "./state.js";
import { link } from "./ui/actions.js";
import { cell, cellLed, cellLines, cellNothing, codeCell } from "./ui/data.js";
import { agentAvatar } from "./ui/people.js";
import { statusIcon, statusWord } from "./ui/status.js";

// micros is an amount the API writes in US dollars, such as 3.30, in millionths of a dollar, for sums and shares.
export const micros = (amount) => Math.round(Number(amount || 0) * 1e6);
// usd writes millionths of a dollar as the Console shows a sum of money: $3.30.
export const usd = (m) => "$" + (m / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// dollars and providerName are lib/modeldata.js's, which the pages that draw spend take from here.
export { dollars, providerName };

// tokens is a count of tokens as a column of them shows it: millions from a tenth of one, or thousands.
export function tokens(n) {
  if (n >= 100000) return (n / 1e6).toFixed(1) + " M";
  return n >= 1000 ? Math.round(n / 1000) + " K" : String(n);
}

// lasted is how long a task ran, from one moment to another: 48 s, 14 min, 2 h 5 min.
export function lasted(from, to) {
  const s = Math.max(0, Math.round((new Date(to) - new Date(from)) / 1000));
  if (s < 60) return s + " s";
  if (s < 3600) return Math.round(s / 60) + " min";
  return Math.floor(s / 3600) + " h " + Math.round((s % 3600) / 60) + " min";
}

// taskStatuses are a task's states as a Status word says them on the agent's screens.
export const taskStatuses = { queued: ["neutral", "clock", "Queued"], running: ["ai", "loader-circle", "Working"], waiting: ["warning", "circle-pause", "Waiting"],
  succeeded: ["success", "circle-check", "Done"], failed: ["danger", "circle-x", "Failed"], cancelled: ["neutral", "ban", "Cancelled"] };
export const activeTask = (t) => ["queued", "running", "waiting"].includes(t.state);
export const workingTask = (t) => t.state === "running" || t.state === "waiting";
export const taskWord = (state) => statusWord(...(taskStatuses[state] || ["neutral", "circle-dashed", state]));
// agentWord is an agent's status: Working while one of its tasks runs or waits for an answer, Idle otherwise.
export const agentWord = (working) => working ? statusWord("ai", "loader-circle", "Working") : statusWord("neutral", "circle", "Idle");

// declaredIn is where a repository's agent a is declared: the lines of main's /cobranch.yaml that name it, as a
// repository's Files show them.
export const declaredIn = (org, a) => base + org.slug + "/" + a.repositorySlug + "/blob/main/cobranch.yaml" + (a.line ? "#L" + a.line : "");
// worksIn says whether agent a takes a task in the repository of ID repoID, or anywhere when there is none: an
// organization's agent works anywhere, a repository's in its repository alone, and a retired one nowhere.
export const worksIn = (a, repoID) => !a.retiredAt && (!a.repositoryID || a.repositoryID === repoID);
// retiredWord is a retired agent's status, Retired; none for one main's /cobranch.yaml declares.
export const retiredWord = (a) => a.retiredAt ? statusWord("neutral", "archive", "Retired") : null;

// agentPage is the address of an agent's page.
export const agentPage = (org, id) => base + org.slug + "/agents/" + id;
// agentCrumbs are the breadcrumbs after the organization's that lead to the page of the agent of id, by its name.
export const agentCrumbs = (org, id, name) => [{ label: "Agents", href: base + org.slug + "/agents" }, { label: name, href: agentPage(org, id) }];
// agentItem is agent a as one of the section Agents (lib/sections.js).
export const agentItem = (org, a) => ({ key: a.id, name: a.name, username: a.username, href: agentPage(org, a.id) });

// agentCell is the cell of a table that names agent a of org: its avatar beside its name over line, all a link to its
// page that opens its card. state is its avatar's, on a page that shows who works.
export const agentCell = (org, a, line, { state, ...attrs } = {}) => cell(opensCard(cellLed(agentAvatar(a.name || a.displayName, { size: 32, state }),
  cellLines(a.name || a.displayName, line), { href: agentPage(org, a.id), "data-nav": "" }), a, { agent: true, org }), attrs);
// heldCell is the cell beside it for what the agent holds, such as its secrets, in code on one line: nothing, a dash
// unless it says it better, when it holds none.
export const heldCell = (held, nothing) => (held ? codeCell(held, { cut: true }) : cell(cellNothing(nothing)));
// taskPage is the address of a task's page, under its agent's: t's own agent's, or agent's for a task that doesn't name
// it (TaskCost).
export const taskPage = (org, t, agent) => agentPage(org, t.agent ? t.agent.id : agent) + "/tasks/" + t.number;
// taskTitle is a task's title, or what stands for one its asker keeps private (a redacted place in the queue).
export const taskTitle = (t) => t.title || "Asked for in private";
// hiddenTask says whether t was asked in another's private conversation: the API answers its number, agent, kind, state
// and times alone, and no page of it.
export const hiddenTask = (t) => t.private && !t.title;
// taskLink is a link to t's page, of class cls, holding children; or the children alone for a task asked in another's
// private conversation, which opens no page.
export const taskLink = (org, t, cls, ...children) => hiddenTask(t) ? h("span", { class: cls }, ...children)
  : h("a", { class: cls, href: taskPage(org, t), "data-nav": "" }, ...children);
// taskTitleLink is a Link to t's page by its number and title, or these alone where the task opens no page (taskLink).
export function taskTitleLink(org, t, cls) {
  const words = "#" + t.number + " " + taskTitle(t);
  return hiddenTask(t) ? h("span", { class: cls }, words) : link(words, taskPage(org, t), { class: cls, "data-nav": "" });
}

// events are what happened to tasks, newest first: each was queued, perhaps started, and perhaps ended in its state.
// The tasks' own moments are all there is, so a task that waited and went on shows no event for it.
export function events(tasks) {
  const out = [];
  for (const t of tasks) {
    out.push({ at: t.createdAt, kind: "queued", task: t });
    if (t.startedAt) out.push({ at: t.startedAt, kind: "started", task: t });
    if (t.endedAt) out.push({ at: t.endedAt, kind: t.state, task: t });
  }
  return out.sort((a, b) => new Date(b.at) - new Date(a.at));
}

// eventGlyphs are the icon and tone each kind of event shows.
export const eventGlyphs = { queued: ["clock", "neutral"], started: ["sparkles", "ai"], succeeded: ["circle-check", "success"],
  failed: ["circle-x", "danger"], cancelled: ["ban", "neutral"] };
// eventVerbs say each kind of event, before its task's number.
export const eventVerbs = { queued: "Queued", started: "Started", succeeded: "Finished", failed: "Failed", cancelled: "Cancelled" };

// eventParts says what happened, with the task's number when numbered, in parts: who queued it, who it acts for, what it
// said it did, or why it failed or was cancelled, with who(principal) in place of each principal it names (the
// Console's Principal; its name by default). eventText is the same in words, for a title or a filter.
export function eventParts(e, numbered, who = (p) => p.displayName) {
  const t = e.task;
  const head = eventVerbs[e.kind] + (numbered ? " #" + t.number : "");
  const reason = t.reason ? ". " + t.reason : "";
  if (e.kind === "queued") return t.assignedBy ? [head + " by ", who(t.assignedBy)] : [head];
  if (e.kind === "started") return t.assignedBy ? [head + ", acting for ", who(t.assignedBy)] : [head];
  if (e.kind === "succeeded") return [head + (t.summary ? ": " + t.summary : "")];
  if (e.kind === "cancelled") return t.cancelledBy ? [head + " by ", who(t.cancelledBy), reason] : [head + reason];
  return [head + reason];
}
export const eventText = (e, numbered) => eventParts(e, numbered).join("");
// eventIcon is an event's icon in its tone, before the words that say what happened.
export const eventIcon = (e) => statusIcon(eventGlyphs[e.kind][1], eventGlyphs[e.kind][0]);

// spendReport is what the organization's agents and models spent this month in the viewer's time zone (GET
// /orgs/{org}/spend), or in UTC when the API doesn't know the zone.
export async function spendReport(org) {
  const path = "/orgs/" + org.slug + "/spend";
  const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ""; } })();
  if (!zone) return api("GET", path);
  return api("GET", path + "?" + new URLSearchParams({ zone })).catch((err) => { if (err.status === 400) return api("GET", path); throw err; });
}

// mayEdit is whether the viewer changes agent a: its creator does, and so does whoever manages the organization's
// principals; nobody changes a repository's agent but its main's /cobranch.yaml.
export const mayEdit = (a, can) => !a.repositoryID && ((a.createdBy && a.createdBy.id === me.id) || can("org.principals.manage"));
// editorPage is the address of Settings · Agents with agent a's editor open.
export const editorPage = (org, a) => base + org.slug + "/settings/agents?" + new URLSearchParams({ agent: a.id });
// mayCancel is whether the viewer may cancel t: its assigner may, and so may whoever manages the organization's
// principals, while it hasn't ended.
export const mayCancel = (t, can) => activeTask(t) && ((t.assignedBy && t.assignedBy.id === me.id) || can("org.principals.manage"));
