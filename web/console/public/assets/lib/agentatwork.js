// The agent an issue is assigned to, while it works on the issue (Figma "Agent on an issue", docs/cobranch/designs/issues.mdx,
// "Agents"), as the side panel says it, and what a person who directs it does, here and on the issue's page (lib/journey.js). The
// API calls its work on the issue the issue's drive. Its plan is answered in the conversation (lib/plan.js) and on the page.

import { taskPage } from "./agent.js";
import { api } from "./api.js";
import { openMessage, openThread } from "./conversationhost.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { since, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { agentStateOf, agentStates, answerPermission } from "./issueviews.js";
import { me } from "./state.js";
import { ghostButton, link, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { noticeWith } from "./ui/containers.js";

// directsAgents is whether the viewer, who may do what can answers, may assign an issue to an agent, pause it and let it go
// on, or, given drive, its work on the issue, have it go on from what it waits for.
export const directsAgents = (can, drive = null) => can("agents.assign") && can(answerPermission(drive));

// waitsForResume is whether the work of drive starts again only once a person says so: it is paused, or its task stopped
// before it was done.
export const waitsForResume = (drive) => Boolean(drive.pausedAt) || drive.needs === "resume";

// messageLink is a link in a sentence to a message of the page's conversation, which opens it there.
export const messageLink = (id, words) => link(words, "#message-" + id, { inSentence: true, onclick: (e) => { e.preventDefault(); openMessage(id); } });

// pauseButton pauses the agent whose work on the issue is drive, or lets it go on, for a viewer who directs agents, and is
// null for anyone else. buildOf, size and glyphs, whether it
// has an icon, draw it where it isn't the panel's.
export function pauseButton({ can, path, refresh, fail }, drive, { buildOf = waitsForResume(drive) ? secondaryButton : ghostButton, size = "xs", glyphs } = {}) {
  if (!directsAgents(can)) return null;
  const [act, word] = waitsForResume(drive) ? ["resume", "Resume"] : ["pause", "Pause"];
  const button = buildOf(word, { size, glyph: glyphs && (act === "resume" ? "play" : "circle-pause"), onclick: () => {
    showBusy(button);
    api("POST", path + "/drive/" + act).then(() => refresh()).catch((err) => { showReady(button); fail(err); });
  } });
  return button;
}

// takeButton is Assign to me, for a viewer who may assign issue: it asks first, since the work of the agent called name ends with
// it, and refresh then draws the page again.
export const takeButton = (org, issue, name, refresh, { buildOf = secondaryButton, size = "m" } = {}) => buildOf("Assign to me", { size, onclick: () => openDialog({ title: "Take " + issue.identifier + " from " + name + "?", action: "Assign to me",
  body: h("p", {}, name + "\u2019s work on it ends, and so does the task it is on. What it pushed stays on its branches."),
  submit: async () => { await api("PATCH", "/orgs/" + org.slug + "/issues/" + issue.number, { assigneeID: me.id }, { "If-Match": `"${issue.version}"` }); refresh(); } }) });

// readNotes reads what drive's agent last wrote of its work: the artifact and its newest version, null without any or for a viewer
// who may not read them.
export async function readNotes(org, drive) {
  if (!drive?.notes) return null;
  const path = "/orgs/" + org.slug + "/artifacts/" + drive.notes.artifactID;
  return api("GET", path).then(async (artifact) => ({ artifact, version: await api("GET", path + "/versions/" + artifact.head) })).catch(() => null);
}

// needOf is what the agent of drive, which needs a person, waits for, in a sentence, and a button that leads there:
// to its plan, to its question or to the task that stopped.
function needOf(org, drive) {
  const show = (words, onclick) => secondaryButton(words, { size: "xs", onclick });
  switch (drive.needs) {
    case "approval": return ["Nothing starts until its plan gets a yes.", show("Read the plan", () => openMessage(drive.plans.at(-1).messageID))];
    case "answer": return ["It asked a question, and waits for the answer.", drive.threadID ? show("Read the question", () => openThread(drive.threadID)) : null];
  }
  return ["Its task ended before the work was done. Resume starts another.",
    drive.task ? secondaryButton("See the task", { size: "xs", href: taskPage(org, drive.task, drive.agent.id), "data-nav": "" }) : null];
}

// stateWords say of an agent, after its name, where it stands (agentStates).
const stateWords = { needs_you: "needs you", planning: "is planning", working: "is working", asleep: "is asleep", paused: "is paused" };

// doingOf is what the agent of drive does now, or why it does nothing, in a sentence whose plan and task lead to theirs.
function doingOf(org, drive, state) {
  const plan = drive.plans.at(-1), planLink = plan ? messageLink(plan.messageID, "plan " + plan.number) : null;
  const task = drive.task ? link("Task #" + drive.task.number, taskPage(org, drive.task, drive.agent.id), { inSentence: true, "data-nav": "" }) : null;
  switch (state) {
    case "planning": return plan?.state === "changes_asked" ? ["It writes another plan, with the changes asked for to ", planLink, "."] : "Nothing starts until its plan gets a yes.";
    case "working": return [task || "It", planLink ? [" does what ", planLink, " says."] : " works on the issue."];
    case "asleep": return "Nothing wakes it by itself. To have it do more, ask it in the activity.";
  }
  return [drive.pausedBy ? drive.pausedBy.displayName : "Someone since gone", " paused it ", h("span", { title: whenExactly(drive.pausedAt) }, since(drive.pausedAt)), "."];
}

// agentNotice is an issue's Agent on an issue, from page, its issueContext, and drive, its agent's work on it: where the
// agent stands, in the tone of its state, over what it does or waits for, which leads there, and Pause or Resume for a
// viewer who directs agents. Null without a drive.
export function agentNotice(page, drive) {
  if (!drive) return null;
  const state = agentStateOf(drive), { tone, icon: glyph } = agentStates[state];
  const [text, action = null] = state === "needs_you" ? needOf(page.org, drive) : [doingOf(page.org, drive, state)];
  const says = state === "needs_you" && !directsAgents(page.can, drive) ? "waits for a person" : stateWords[state];
  const buttons = [action, pauseButton(page, drive)].filter(Boolean);
  return noticeWith({ tone, lead: icon(glyph), title: drive.agent.displayName + " " + says, text, beneath: buttons.length ? buttons : null });
}
