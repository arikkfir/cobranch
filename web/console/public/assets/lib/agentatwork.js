// The agent an issue is assigned to, while it works on the issue (Figma "Agent on an issue", docs/cobranch/designs/issues.mdx,
// "Agents"): on the issue's page its card beside the issue, with Pause and Resume, and the notice that says it waits for a
// person; in the side panel one notice that says all of that. The API calls its work on the issue the issue's drive. Its
// plan is answered in the conversation (lib/plan.js).

import { taskPage } from "./agent.js";
import { api } from "./api.js";
import { openMessage, openThread } from "./conversationhost.js";
import { h } from "./dom.js";
import { capitalized, since, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { agentStateWord } from "./issues.js";
import { agentStateOf, agentStates } from "./issueviews.js";
import { principal, principalParts } from "./principal.js";
import { ghostButton, link, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, fact, factsOf, notice, noticeWith } from "./ui/containers.js";

// planWords say what became of an issue's newest plan, after its version, on the agent's card.
const planWords = { waiting: "waits for a yes", approved: "approved", changes_asked: "changes asked" };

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
function pauseButton({ can, path, refresh, fail }, drive, { build = ghostButton, hasIcon = true } = {}) {
  if (!directsAgents(can)) return null;
  const [act, word] = waitsForResume(drive) ? ["resume", "Resume"] : ["pause", "Pause"];
  const button = build(word, { size: "xs", glyph: hasIcon ? { pause: "pause", resume: "play" }[act] : null, onclick: () => {
    showBusy(button);
    api("POST", path + "/drive/" + act).then(() => refresh()).catch((err) => { showReady(button); fail(err); });
  } });
  return button;
}

// agentAtWork is an issue's Agent at work card, from page, its issueContext, and drive, its agent's work on it: where it
// stands, its newest plan, which opens the message that holds it, its newest task, who assigned it and who paused it. Its
// button pauses the agent, or lets it go on, for a viewer who directs agents. Null without a drive.
export function agentAtWork({ org, can, path, refresh, fail }, drive) {
  if (!drive) return null;
  const moment = (label, at, who) => fact(label, [h("span", { title: whenExactly(at) }, capitalized(since(at))), " by ", who ? principal(who) : "someone since gone"]);
  const state = agentStateOf(drive);
  const { avatar, name } = principalParts(drive.agent, { agent: true, size: 24, state: agentStates[state].avatarState });
  const plan = drive.plans.at(-1);
  return card({ lead: avatar, title: name, actions: pauseButton({ can, path, refresh, fail }, drive), class: "agent-at-work" }, factsOf(
      fact("State", agentStateWord(state)),
      fact("Plan", plan ? h("span", {}, messageLink(plan.messageID, "Version " + plan.number), ", " + planWords[plan.state]) : waitsForResume(drive) ? "None yet" : "Being written"),
      drive.task ? fact("Task", link("#" + drive.task.number, taskPage(org, drive.task, drive.agent.id), { "data-nav": "" })) : null,
      moment("Assigned", drive.createdAt, drive.assignedBy),
      drive.pausedAt ? moment("Paused", drive.pausedAt, drive.pausedBy) : null));
}

// needOf is what the agent of drive, which needs a person, waits for, in a sentence, and a button of size that leads there:
// to its plan, to its question or to the task that stopped.
function needOf(org, drive, size) {
  const show = (words, onclick) => secondaryButton(words, { size, onclick });
  switch (drive.needs) {
    case "approval": return ["Nothing starts until its plan gets a yes.", show("Read the plan", () => openMessage(drive.plans.at(-1).messageID))];
    case "answer": return ["It asked a question, and waits for the answer.", drive.threadID ? show("Read the question", () => openThread(drive.threadID)) : null];
  }
  return ["Its task ended before the work was done. Resume starts another.",
    drive.task ? secondaryButton("See the task", { size, href: taskPage(org, drive.task, drive.agent.id), "data-nav": "" }) : null];
}

// needsYouNotice says, over an issue's description, what the agent of drive waits for (needOf). Null unless it waits for
// the viewer, who then directs agents; a paused agent waits for nobody.
export function needsYouNotice({ org, can }, drive) {
  if (!drive || agentStateOf(drive) !== "needs_you" || !directsAgents(can)) return null;
  return notice("warning", drive.agent.displayName + " needs you", ...needOf(org, drive));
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
    case "asleep": return "It wakes for what happens on the issue’s branches.";
  }
  return [drive.pausedBy ? drive.pausedBy.displayName : "Someone since gone", " paused it ", h("span", { title: whenExactly(drive.pausedAt) }, since(drive.pausedAt)), "."];
}

// agentNotice is an issue's Agent on an issue, from page, its issueContext, and drive, its agent's work on it: where the
// agent stands, in the tone of its state, over what it does or waits for, which leads there, and Pause or Resume for a
// viewer who directs agents. Null without a drive.
export function agentNotice(page, drive) {
  if (!drive) return null;
  const state = agentStateOf(drive), { tone, icon: glyph } = agentStates[state], isStopped = waitsForResume(drive);
  const [text, action = null] = state === "needs_you" ? needOf(page.org, drive, "xs") : [doingOf(page.org, drive, state)];
  const says = state === "needs_you" && !directsAgents(page.can) ? "waits for a person" : stateWords[state];
  const buttons = [action, pauseButton(page, drive, { build: isStopped ? secondaryButton : ghostButton, hasIcon: false })].filter(Boolean);
  return noticeWith({ tone, lead: icon(glyph), title: drive.agent.displayName + " " + says, text, beneath: buttons.length ? buttons : null });
}
