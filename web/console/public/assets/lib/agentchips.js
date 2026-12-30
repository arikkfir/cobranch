// How an organization's agents stand, on Today (pages/org/index.js): an Agent chip for each, in a line, those at work first,
// and in its Popover what it is on, up close (lib/ui/people.js). Where each stands is lib/agentstanding.js's to work out, and
// the words are lib/sentences/today.js's and lib/sentences/agents.js's.

import { agentPage, hiddenTask, taskPage } from "./agent.js";
import { stands } from "./agentcards.js";
import { issueHref } from "./agentfeed.js";
import { plural } from "./format.js";
import { nowOf } from "./sentences/agents.js";
import { besidesWords, chipWords, moreAgents, spentWords } from "./sentences/today.js";
import { base } from "./state.js";
import { subjectLine } from "./subjectline.js";
import { ghostButton, link } from "./ui/actions.js";
import { shareMeter } from "./ui/data.js";
import { popoverButton } from "./ui/overlay.js";
import { agentAvatar, agentChip, agentChips, agentGlance } from "./ui/people.js";

// chipCount is how many agents have a chip: the others are a press away.
const chipCount = 6;
// order is the states of agents, those that say most of now first; a retired one has no chip.
const order = ["working", "needs_you", "queued", "paused", "asleep", "free"];

// chipsOf are the Agent chips of standings, where each agent of org stands, or null where it has none; readsPushes is
// whether an agent, by its ID, reads pushes by itself.
export function chipsOf(org, standings, readsPushes) {
  const shown = standings.filter(({ state }) => order.includes(state)).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
  if (!shown.length) return null;
  const more = shown.length - chipCount;
  return agentChips(plural(shown.length, "agent"), shown.slice(0, chipCount).map((standing) => chipOf(org, standing, readsPushes(standing.agent.id))),
    more > 0 ? ghostButton(moreAgents(more), { size: "l", href: base + org.slug + "/agents", "data-nav": "" }) : null);
}

function chipOf(org, standing, reviews) {
  const { agent, state } = standing;
  return popoverButton(agentChip({ avatar: agentAvatar(agent.name, { size: 28, state: stands[state].avatarState }), name: agent.name, words: chipWords(standing, reviews), "data-key": agent.id }), () => glanceOf(org, standing), { name: agent.name });
}

// glanceOf is what an agent is on, up close, with the way to it: its task's page, or the issue it stands still on, and its own.
function glanceOf(org, standing) {
  const { agent, task, issue } = standing, { title } = nowOf(standing), shown = task && !hiddenTask(task) ? task : null;
  const href = shown ? taskPage(org, shown) : issue ? issueHref(org, issue) : null;
  return agentGlance({ title: subjectLine(title), spent: shown ? spentWords(shown) : null, track: shown?.cap ? shareMeter("Spent of its cap", Number(shown.spentUSD) / Number(shown.cap), null, { tone: "ai", fill: true }) : null, besides: besidesWords(standing),
    links: [href ? link(shown ? "Watch it work" : "Open " + issue.identifier, href, { "data-nav": "" }) : null, link("Its page", agentPage(org, agent.id), { "data-nav": "" })].filter(Boolean) });
}
