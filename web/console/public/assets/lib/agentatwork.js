// The agent an issue is assigned to, while it works on the issue (Figma "Agent on an issue", docs/cobranch/designs/issues.mdx,
// "Agents"), as the issue's page and the side panel say it. The API calls its work on the issue the issue's drive. Its
// plan is answered in the conversation (lib/plan.js).

import { taskPage } from "./agent.js";
import { api } from "./api.js";
import { openMessage, openThread } from "./conversationhost.js";
import { h } from "./dom.js";
import { since, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { agentStateOf, agentStates } from "./issueviews.js";
import { ghostButton, link, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { noticeWith } from "./ui/containers.js";

// directsAgents is whether the viewer, who may do what can answers, may answer the agent of an issue, pause it and let it
// go on: whoever may assign the issue to one.
export const directsAgents = (can) => can("issues.write") && can("agents.assign");

// waitsForResume is whether the work of drive starts again only once a person says so: it is paused, or its task stopped
// before it was done.
const waitsForResume = (drive) => Boolean(drive.pausedAt) || drive.needs === "resume";

// messageLink is a link in a sentence to a message of the page's conversation, which opens it there.
const messageLink = (id, words) => link(words, "#message-" + id, { inSentence: true, onclick: (e) => { e.preventDefault(); openMessage(id); } });

// pauseButton pauses the agent whose work on the issue is drive, or lets it go on, for a viewer who directs agents, and is
// null for anyone else.
function pauseButton({ can, path, refresh, fail }, drive) {
  if (!directsAgents(can)) return null;
  const [act, word, build] = waitsForResume(drive) ? ["resume", "Resume", secondaryButton] : ["pause", "Pause", ghostButton];
  const button = build(word, { size: "xs", onclick: () => {
    showBusy(button);
    api("POST", path + "/drive/" + act).then(() => refresh()).catch((err) => { showReady(button); fail(err); });
  } });
  return button;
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
    case "asleep": return "Nothing wakes it by itself. To have it do more, ask it in the comments.";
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
  const says = state === "needs_you" && !directsAgents(page.can) ? "waits for a person" : stateWords[state];
  const buttons = [action, pauseButton(page, drive)].filter(Boolean);
  return noticeWith({ tone, lead: icon(glyph), title: drive.agent.displayName + " " + says, text, beneath: buttons.length ? buttons : null });
}
