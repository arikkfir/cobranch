// An issue's page while an agent has it (Figma "What the journey shows", docs/cobranch/designs/issues.mdx, "Agents"): the agent's
// row in the card that says where the issue is, and under that card what the agent needs, what it does or what it left. The
// words are lib/sentences/journey.js's, a plan's card lib/plancard.js's and that of an issue that nobody has lib/giveagent.js's.

import { agentPage, taskPage } from "./agent.js";
import { directsAgents, pauseButton, readNotes, takeButton } from "./agentatwork.js";
import { api } from "./api.js";
import { artifactHref } from "./artifacts.js";
import { messageNodes } from "./chat.js";
import { openMessage, openThread } from "./conversationhost.js";
import { deedsOfTask } from "./deeds.js";
import { h } from "./dom.js";
import { atWhen, capitalized, money } from "./format.js";
import { giveAgainCard, giveCard } from "./giveagent.js";
import { icon } from "./icons.js";
import { agentStateOf } from "./issueviews.js";
import { mentionMenu } from "./mentionmenu.js";
import { planCard, requestNotice } from "./plancard.js";
import { agentBranches, numberOf } from "./sentences/issue.js";
import { agentLine, broughtFigures, isQueued, isStranded, keptUntil, planOf, planStates, stoppedSays, tasksOf, waitingPlan } from "./sentences/journey.js";
import { agents, follows } from "./state.js";
import { ghostButton, link, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, cardBody, failure, listOf, listRow, noticeWith, rowAside } from "./ui/containers.js";
import { answeringDots, messageBody } from "./ui/conversation.js";
import { figure } from "./ui/data.js";
import { textArea } from "./ui/forms.js";
import { agentAvatar } from "./ui/people.js";

// readJourney reads an agent's work on the issue at path in the API, drive, or once it ended, the work that the issue closed on:
// that drive, the task it is on or was on last, its notes, and message, its plan that waits or its question. It is null
// where no agent has the issue. What the viewer may not read is null.
export async function readJourney(org, issue, path, drive) {
  const its = drive ?? (agents.has(issue.assignee?.id) && issue.kind !== "epic" ? await api("GET", path + "/drive").catch((err) => (err.status === 404 ? null : Promise.reject(err))) : null);
  if (!its || its.agent.id !== issue.assignee?.id) return null;
  const read = (part) => api("GET", part).catch((err) => ([403, 404].includes(err.status) ? null : Promise.reject(err)));
  const plan = waitingPlan(its), thread = path + "/chat/threads/" + (plan?.threadID ?? its.threadID);
  const [task, notes, message] = await Promise.all([its.task ? read("/orgs/" + org.slug + "/tasks/" + its.task.number) : null, readNotes(org, its),
    plan ? (plan.body ? read(thread + "/messages/" + plan.messageID) : null) : its.needs === "answer" && its.threadID ? read(thread).then((t) => t?.messages.findLast((m) => m.author?.id === its.agent.id && !m.deletedAt) ?? null) : null]);
  return { drive: its, task, notes, message };
}

// agentRow is the row of the agent that has page's issue: where it stands, what it works by, whose work it is, what that came to,
// and Pause or Resume and Assign to me for a viewer who directs agents. It is null once its work delivered the issue, which the
// cards under it tell (broughtCards).
export function agentRow(page, { drive, task }) {
  if (agentStateOf(drive) === null && page.issue.status === "delivered") return null;
  const { org, issue, refresh } = page, name = drive.agent.displayName, state = agentStateOf(drive), directs = directsAgents(page.can), plan = planOf(drive);
  const { word, tone, since, given } = agentLine(issue, drive, task, directsAgents(page.can, drive)), isClosed = state === null && ["canceled", "duplicate", "delivered"].includes(issue.status);
  const stopped = drive.needs === "resume" && state === "needs_you", isActive = ["planning", "working"].includes(state) && !isQueued(drive);
  const works = [plan ? h("span", {}, planLink(plan), ", " + planStates[plan.state]) : null, drive.task ? link("Task #" + drive.task.number, taskPage(org, drive.task, drive.agent.id), { "data-nav": "" }) : null].filter(Boolean);
  const actions = !directs || isClosed || (stopped && isStranded(drive)) ? [] : [state === null || stopped ? null : pauseButton(page, drive, { buildOf: secondaryButton, size: "m", glyphs: true }), takeButton(org, issue, name, refresh)].filter(Boolean);
  return h("section", { class: "issue-agent", "aria-label": name + "\u2019s work" },
    agentAvatar(name, { size: 32, state: isActive ? "working" : state === null ? "retired" : ["asleep", "paused"].includes(state) ? "free" : "present", ...({ asleep: { glyph: "moon" }, paused: { glyph: "circle-pause" } }[state]) }),
    h("div", { class: "issue-agent-words" }, h("p", { class: "issue-agent-standing issue-agent-standing-" + tone }, link(name, agentPage(org, drive.agent.id), { class: "issue-agent-name", "data-nav": "" }), " \u00b7 " + word, isActive ? answeringDots() : null),
      h("p", {}, since), works.length ? h("p", { class: "issue-agent-works" }, works) : null, h("p", {}, given)),
    Number(drive.spentUSD) ? h("p", { class: "issue-agent-spent" }, h("span", {}, "Spent here "), h("strong", {}, money(drive.spentUSD))) : null,
    actions.length ? h("div", { class: "issue-agent-actions" }, actions) : null);
}

// planLink names plan, and opens its message in the activity.
const planLink = (plan) => link("Plan " + plan.number, "#message-" + plan.messageID, { onclick: (e) => { e.preventDefault(); openMessage(plan.messageID); } });

// journeyParts are what stands under where page's issue is, given journey (readJourney), null where no agent has it, the issue's
// branches and when it was delivered: els, and on a phone the actions at the page's foot, none where the page has its own. kept
// is what lasts from one draw of the page to the next: the steps that it follows, and check, which hears that the issue changed.
export function journeyParts(page, journey, { branches, deliveredAt }, kept) {
  kept.check = null;
  const parts = !journey ? { els: [giveCard(page, branches)] } : partsOf(page, journey, { branches, deliveredAt }, kept);
  if (!parts.isFollowing) {
    if (kept.deeds) follows(null, "own");
    kept.deeds = null;
  }
  return { els: parts.els.filter(Boolean), actions: parts.actions ?? null };
}

function partsOf(page, journey, { branches, deliveredAt }, kept) {
  const { drive, task, notes, message } = journey, { issue } = page, state = agentStateOf(drive), name = drive.agent.displayName, plan = planOf(drive);
  if (state === null) return { els: deliveredAt ? broughtCards(page, journey, deliveredAt) : issue.status === "canceled" || issue.status === "duplicate" ? [notesCard(page, journey)] : [giveAgainCard(page, drive.agent)] };
  if (waitingPlan(drive)) return planCard(page, drive, message, kept);
  if (state === "needs_you") return { els: [drive.needs === "answer" ? questionCard(page, drive, message) : stoppedCard(page, drive, task)] };
  const asked = plan?.state === "changes_asked" ? requestNotice(plan) : null;
  if (state === "asleep") return { els: [notes ? notesCard(page, journey) : null, aside("Nothing wakes it by itself. To have it do more, ask it in the activity" + andOnBranch(issue, agentBranches(branches, drive)) + ".")] };
  if (!task || isQueued(drive)) return { els: [asked] };
  const isPaused = state === "paused", mark = task.number + state;
  if (kept.deeds?.mark !== mark) kept.deeds = { mark, ...deedsOfTask(page.org, task, { stepCount: 3, isTimed: true, all: "Watch every step",
    ...(isPaused ? { title: "What " + name + " did", note: "It stopped " + atWhen(drive.pausedAt) + "." } : { title: "What " + name + " is doing", note: "Nothing needs you." }) }) };
  else kept.deeds.redraw(task);
  return { els: [asked, kept.deeds.el, isPaused ? null : aside("Ask it something in the activity. It answers there, and goes on here.")], isFollowing: true };
}

// andOnBranch names the last of the branches that an agent pushed, where it answers too.
const andOnBranch = (issue, pushed) => (pushed.length ? ", or in the comments of " + numberOf(issue, pushed.at(-1)).words : "");

// aside says where to write to an agent, under what it does.
const aside = (words) => noticeWith({ tone: "neutral", lead: icon("message-square"), text: words });

// notesCard is what the agent last wrote of its work, null where the viewer reads none.
function notesCard({ org }, { drive, notes }) {
  if (!notes) return null;
  return card({ large: true, lead: icon("notebook"), title: "Its notes", meta: "Written " + atWhen(notes.version.createdAt) + (drive.notes.taskNumber ? ", by task #" + drive.notes.taskNumber : ""),
    actions: link("Open them", artifactHref(org, notes.artifact), { "data-nav": "" }) }, cardBody(messageBody(messageNodes(notes.version.html), { class: "issue-journey-reading" })));
}

// questionCard is the question of drive's agent, the words of message, with an answer to write where the viewer may.
function questionCard(page, drive, message) {
  const name = drive.agent.displayName, lead = agentAvatar(name, { size: 24 }), opens = ghostButton("Open it in the activity", { size: "m", onclick: () => openThread(drive.threadID) });
  const head = { large: true, lead, title: name + " asks", meta: message ? capitalized(atWhen(message.createdAt)) : null };
  const says = message ? messageBody(messageNodes(message.html), { class: "issue-journey-reading" }) : h("p", { class: "issue-journey-foot" }, "Its question is in the activity.");
  if (!directsAgents(page.can, drive)) return card(head, cardBody([says, h("div", { class: "issue-journey-actions" }, opens)], { class: "issue-journey" }));
  const text = mentionMenu(textArea({ required: true, maxlength: 20000, rows: 3, placeholder: "Your answer", "aria-label": "Your answer" })), refused = failure(), answer = primaryButton("Answer", { size: "m", type: "submit" });
  return card({ ...head, onsubmit: (e) => {
    e.preventDefault();
    showBusy(answer);
    api("POST", page.path + "/chat/threads/" + drive.threadID + "/messages", { body: text.value }).then(() => page.refresh()).catch((err) => { showReady(answer); refused.fail(err); });
  } }, cardBody([says, refused.el, text, h("div", { class: "issue-journey-actions" }, answer, opens), h("p", { class: "issue-journey-foot" }, "Your answer is a comment in its thread. " + name + " goes on once it has it.")], { class: "issue-journey" }));
}

// stoppedCard is why drive's agent stopped before it was done, with what starts it again for a viewer who directs agents.
function stoppedCard(page, drive, task) {
  const { org, issue, refresh } = page, name = drive.agent.displayName, { title, text, foot } = stoppedSays(drive, task), directs = directsAgents(page.can);
  const again = !directs ? null : isStranded(drive) ? takeButton(org, issue, name, refresh, { buildOf: primaryButton }) : pauseButton(page, drive, { buildOf: primaryButton, size: "m", glyphs: true });
  const actions = [again, drive.task ? secondaryButton("See the task", { size: "m", href: taskPage(org, drive.task, drive.agent.id), "data-nav": "" }) : null].filter(Boolean);
  return card({ large: true, lead: agentAvatar(name, { size: 24 }), title }, cardBody([text ? h("p", { class: "issue-journey-says" }, text) : null, actions.length ? h("div", { class: "issue-journey-actions" }, actions) : null,
    directs ? h("p", { class: "issue-journey-foot" }, foot) : null].filter(Boolean), { class: "issue-journey" }));
}

// broughtCards are what a delivered issue took its agent, in figures, and what is left of its work.
function broughtCards({ org }, { drive, task, notes }, deliveredAt) {
  const name = drive.agent.displayName, tasks = agentPage(org, drive.agent.id) + "/tasks";
  const left = [notes ? listRow({ glyph: "notebook", title: "Its notes", href: artifactHref(org, notes.artifact), whole: true }, rowAside("Written " + atWhen(notes.version.createdAt))) : null,
    task ? listRow({ glyph: "history", title: tasksOf(task), href: tasks, whole: true }, rowAside("Kept")) : null, listRow({ glyph: "trash-2", title: "Its checkouts and caches" }, rowAside("Deleted " + keptUntil(drive)))].filter(Boolean);
  return [h("div", { class: "issue-figures" }, broughtFigures(drive, task, deliveredAt).map(({ value, says }) => card({}, cardBody([figure("", value), h("p", { class: "issue-journey-foot" }, says)])))), card({ title: "What " + name + " left" }, listOf(left))];
}
