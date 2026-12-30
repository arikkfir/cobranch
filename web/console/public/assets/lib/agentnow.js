// What an agent is on now (lib/agentpage.js), at /<organization>/agents/<agent ID>: its task, or the issue that it stands
// still on, with how far its work on it is, what it does step by step, what waits after it, its notes on the issue and its
// last few tasks. Its words are lib/sentences/agent.js's.

import { activeTask, agentPage, eventGlyphs, hiddenTask, mayCancel, taskPage } from "./agent.js";
import { issueHref } from "./agentfeed.js";
import { api } from "./api.js";
import { artifactHref } from "./artifacts.js";
import { messageNodes } from "./chat.js";
import { deedsOfTask } from "./deeds.js";
import { ask, openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { ago, separated } from "./format.js";
import { icon } from "./icons.js";
import { agentStateOf } from "./issueviews.js";
import { principalParts } from "./principal.js";
import { driveStops, issueStory, spentFacts, taskGiven, taskStops, taskStory } from "./sentences/agent.js";
import { askWords, keyedTitle, workTitle } from "./sentences/agents.js";
import { follows, me } from "./state.js";
import { subjectLine } from "./subjectline.js";
import { dangerButton, link, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, cardBody, cardFootnote, emptyCard, failure, listOf, listRow, noticeWith } from "./ui/containers.js";
import { messageBody } from "./ui/conversation.js";
import { lineOfStops } from "./ui/data.js";
import { statusIcon } from "./ui/status.js";

const endedCount = 4; // how many of its last tasks the page lists

// inSentence draw whom and which issue a sentence of the page names.
const inSentence = (org) => ({ who: (principal) => principalParts(principal).name, key: (issue) => link(h("code", {}, issue.identifier), issueHref(org, issue), { inSentence: true, "data-nav": "" }) });

// nowPart draws the part of page, which lib/agentpage.js read.
export async function nowPart(page) {
  const { org, agent, tasks, issues, standing, kept } = page, { task, state } = standing;
  const issue = task ? issues.find((held) => held.number === task.issue?.number && task.kind !== "issue_chat") ?? null : standing.issue;
  const drive = issue && await api("GET", issuePathOf(org, issue) + "/drive").catch(() => null);
  const deeds = task && task.state !== "queued" && !hiddenTask(task) ? (kept.deeds?.number === task.number ? kept.deeds : deedsOfTask(org, task)) : null;
  if (!deeds) follows(null, "own");
  kept.deeds = deeds;
  deeds?.redraw(task);
  const waiting = tasks.filter((t) => t.state === "queued" && t !== task).sort((a, b) => a.number - b.number), ended = tasks.filter((t) => !activeTask(t)).slice(0, endedCount);
  const on = task || issue ? workCard(page, issue, drive, deeds) : emptyCard(...(state === "retired" ? ["archive", "It takes no task", "What it did stays under Tasks."]
    : agent.model ? ["sparkles", "Nothing right now", "Give " + agent.name + " a task, or assign it an issue, and what it does shows here."]
      : ["brain", "It needs a model first", "Until it has one, it can\u2019t take a task.", secondaryButton("Open its setup", { size: "m", href: agentPage(org, agent.id) + "/setup", "data-nav": "" })]));
  const aside = [await notesCard(org, issue, drive), listed("Next", waiting, (t) => taskLine(org, t, "clock", "neutral")), listed("Lately", ended, (t) => taskLine(org, t, ...eventGlyphs[t.state]))].filter(Boolean);
  const body = [on, deeds?.el, issue ? whereToWrite(org, agent, issue) : null];
  return aside.length ? h("div", { class: "agent-columns" }, h("div", { class: "agent-column" }, body), h("div", { class: "agent-column" }, aside)) : h("div", { class: "agent-column" }, body);
}

const issuePathOf = (org, issue) => "/orgs/" + org.slug + "/issues/" + issue.number;

// workCard is what an agent is on: its task, or the issue it stands still on, whose it is, how far it is, what it came to and
// what the viewer may do about it.
function workCard(page, issue, drive, deeds) {
  const { org, agent, standing, viewer } = page, { task, waiting } = standing, words = inSentence(org), { el: refused, fail } = failure();
  const title = task ? (hiddenTask(task) ? workTitle(task) : link(subjectLine(workTitle(task)), taskPage(org, task), { "data-nav": "" })) : link(h("span", {}, h("code", {}, issue.identifier), " ", subjectLine(issue.title)), issueHref(org, issue), { "data-nav": "" });
  const story = task ? (hiddenTask(task) ? ["Somebody asked it in a private conversation, which nobody else reads."] : taskStory(task, issue, drive, words)) : issueStory(issue, drive, words);
  const place = task && !hiddenTask(task) ? [task.repositorySlug, task.branchNumber ? "#" + task.branchNumber : task.branch].filter(Boolean).join(" ") : "";
  const facts = spentFacts(task && !hiddenTask(task) ? task : null, drive).map(([before, amount, after]) => h("span", {}, before, h("strong", {}, amount), after));
  const answer = !task && viewer.directs && waiting === issue ? secondaryButton(askWords(issue), { size: "m", href: issueHref(org, issue), "data-nav": "" }) : null;
  const actions = [answer, ...issueActions(page, issue, drive, fail), endAction(page, task)].filter(Boolean);
  return card({ large: true }, cardBody([
    h("div", { class: "agent-work-head" }, h("div", { class: "agent-work-words" }, h("h2", {}, title, place ? [" ", h("code", {}, place)] : null), story.length ? h("p", {}, story) : null), actions.length ? h("div", { class: "agent-work-actions" }, actions) : null),
    refused, hiddenTask(task ?? {}) ? null : lineOfStops("How far it is", drive ? driveStops(drive, task) : task ? taskStops(task) : [], {}),
    h("p", { class: "agent-work-facts" }, facts, deeds?.turn, h("span", {}, "On ", h("code", {}, agent.model || "no model")))].filter(Boolean)));
}

// issueActions are what a viewer who directs agents may do about the work on an issue: pause it, or let it go on, and take
// the issue over.
function issueActions({ org, agent, viewer, refresh }, issue, drive, fail) {
  if (!drive || !viewer.directs || drive.state === "ended") return [];
  const isHeld = agentStateOf(drive) === "paused" || drive.needs === "resume";
  const button = secondaryButton(isHeld ? "Let it go on" : "Pause", { size: "m", glyph: isHeld ? "play" : "pause", onclick: () => {
    showBusy(button);
    api("POST", issuePathOf(org, issue) + "/drive/" + (isHeld ? "resume" : "pause")).then(refresh).catch((err) => { showReady(button); fail(err); });
  } });
  const take = secondaryButton("Assign to me", { size: "m", onclick: () => openDialog({ title: "Take " + issue.identifier + " from " + agent.name + "?", action: "Assign to me",
    body: h("p", {}, agent.name + "\u2019s work on it ends, and so does the task it is on. What it pushed stays on its branches."),
    submit: async () => { await api("PATCH", issuePathOf(org, issue), { assigneeID: me.id }, { "If-Match": `"${issue.version}"` }); refresh(); } }) });
  return [button, take];
}

// endAction ends the task that an agent is on, once asked, for whoever gave it and whoever manages the agents.
const endAction = ({ org, can, agent, refresh }, task) => (task && !hiddenTask(task) && mayCancel(task, can) ? dangerButton("End this task", { size: "m", onclick: () => ask("End this task?", agent.name + " stops where it is. What it pushed stays on its branch.", "End the task",
  async () => { await api("POST", "/orgs/" + org.slug + "/tasks/" + task.number + "/cancel", undefined, { "If-Match": `"${task.version}"` }); refresh(); }) }) : null);

// notesCard is the newest of the notes that the agent keeps on the issue, for a viewer who reads them.
async function notesCard(org, issue, drive) {
  if (!drive?.notes) return null;
  const path = "/orgs/" + org.slug + "/artifacts/" + drive.notes.artifactID;
  const notes = await api("GET", path).then(async (artifact) => ({ artifact, version: await api("GET", path + "/versions/" + artifact.head) })).catch(() => null);
  if (!notes) return null;
  return card({ title: link("Its notes on " + issue.identifier, artifactHref(org, notes.artifact), { "data-nav": "" }), meta: ago(notes.version.createdAt) },
    cardBody(messageBody(messageNodes(notes.version.html), { small: true })), cardFootnote("It rewrites this page before a task of the issue ends, and its next one starts from it."));
}

// listed is a few tasks under name, each drawn by row, or nothing where there are none.
const listed = (name, tasks, row) => (tasks.length ? h("section", { class: "agent-listed" }, h("h2", {}, name), listOf(tasks.map(row), { flush: true })) : null);
// taskLine is a task in a line of those: what it is, whose, and when it was given or ended.
const taskLine = (org, t, glyph, tone) => listRow({ lead: statusIcon(tone, glyph), title: subjectLine(keyedTitle(t)), meta: separated([taskGiven(t).map((part) => part.displayName ?? part).join(""), ago(t.endedAt ?? t.createdAt)]),
  ...(hiddenTask(t) ? {} : { href: taskPage(org, t), whole: true }) });

// whereToWrite says that the work isn't talked to here, and leads to where it is.
const whereToWrite = (org, agent, issue) => noticeWith({ tone: "neutral", lead: icon("message-square"), text: "This page shows the work, and isn\u2019t a place to write. " + agent.name + " answers where it is named: in a comment on " + issue.identifier + ", or on a branch." },
  secondaryButton("Comment on " + issue.identifier, { size: "s", href: issueHref(org, issue), "data-nav": "" }));
