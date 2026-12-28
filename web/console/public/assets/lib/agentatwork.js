// The agent an issue is assigned to, while it works on the issue (Figma "Pattern/Agent at work", docs/cobranch/designs/issues.mdx,
// "Agents"): its card beside the issue, with Pause and Resume, and the banner that says it waits for a person. The API
// calls its work on the issue the issue's drive. Its plan is answered in the conversation (lib/plan.js).

import { taskPage } from "./agent.js";
import { api } from "./api.js";
import { h } from "./dom.js";
import { capitalized, since, whenExactly } from "./format.js";
import { factRow } from "./issue.js";
import { agentStateBadge } from "./issues.js";
import { agentStateOf, agentStates } from "./issueviews.js";
import { openMessage, openThread } from "./pane.js";
import { principal, principalParts } from "./principal.js";
import { ghostButton, link, showBusy, showReady } from "./ui/actions.js";
import { banner } from "./ui/containers.js";

// planWords say what became of an issue's newest plan, after its version, on the agent's card.
const planWords = { waiting: "waits for a yes", approved: "approved", changes_asked: "changes asked" };

// directsAgents is whether the viewer, who may do what can answers, may answer the agent of an issue, pause it and let it
// go on: whoever may assign the issue to one.
const directsAgents = (can) => can("issues.write") && can("agents.assign");

// waitsForResume is whether the work of drive starts again only once a person says so: it is paused, or its task stopped
// before it was done.
const waitsForResume = (drive) => Boolean(drive.pausedAt) || drive.needs === "resume";

// messageLink is a link in a sentence to a message of the page's conversation, which opens the pane at it.
const messageLink = (id, words) => link(words, "#message-" + id, { inSentence: true, onclick: (e) => { e.preventDefault(); openMessage(id); } });

// agentAtWork is an issue's Agent at work card, from page, its issueContext, and drive, its agent's work on it: where it
// stands, its newest plan, which opens the message that holds it, its newest task, who assigned it and who paused it. Its
// button pauses the agent, or lets it go on, for a viewer who directs agents. Null without a drive.
export function agentAtWork({ org, can, path, refresh, fail }, drive) {
  if (!drive) return null;
  const moment = (label, at, who) => factRow(label, h("span", { title: whenExactly(at) }, capitalized(since(at))), " by ", who ? principal(who) : "someone since gone");
  const state = agentStateOf(drive);
  const { avatar, name } = principalParts(drive.agent, { agent: true, size: 24, state: agentStates[state].avatarState });
  const [act, glyph, word] = waitsForResume(drive) ? ["resume", "play", "Resume"] : ["pause", "pause", "Pause"];
  const button = !directsAgents(can) ? null : ghostButton(word, { size: "xs", glyph, onclick: () => {
    showBusy(button);
    api("POST", path + "/drive/" + act).then(() => refresh()).catch((err) => { showReady(button); fail(err); });
  } });
  const plan = drive.plans.at(-1);
  return h("section", { class: "card agent-at-work" }, h("header", { class: "card-header" }, avatar, h("h2", { class: "card-title" }, name), button),
    h("div", { class: "facts" },
      factRow("State", agentStateBadge(state)),
      factRow("Plan", plan ? h("span", {}, messageLink(plan.messageID, "Version " + plan.number), ", " + planWords[plan.state]) : waitsForResume(drive) ? "None yet" : "Being written"),
      drive.task ? factRow("Task", link("#" + drive.task.number, taskPage(org, drive.task, drive.agent.id), { "data-nav": "" })) : null,
      moment("Assigned", drive.createdAt, drive.assignedBy),
      drive.pausedAt ? moment("Paused", drive.pausedAt, drive.pausedBy) : null));
}

// needsYouBanner says, over an issue's description, what the agent of drive waits for, and leads there: to its plan, to
// its question or to the task that stopped. Null unless it waits for the viewer, who then directs agents; a paused agent
// waits for nobody.
export function needsYouBanner({ org, can }, drive) {
  if (!drive || agentStateOf(drive) !== "needs_you" || !directsAgents(can)) return null;
  const show = (words, onclick) => ghostButton(words, { size: "xs", onclick });
  const says = (text, action) => banner("warning", drive.agent.displayName + " needs you", text, action);
  switch (drive.needs) {
    case "approval": return says("Nothing starts until its plan gets a yes.", show("Read the plan", () => openMessage(drive.plans.at(-1).messageID)));
    case "answer": return says("It asked a question, and waits for the answer.", drive.threadID ? show("Read the question", () => openThread(drive.threadID)) : null);
  }
  return says("Its task ended before the work was done. Resume starts another.",
    drive.task ? ghostButton("See the task", { size: "xs", href: taskPage(org, drive.task, drive.agent.id), "data-nav": "" }) : null);
}
