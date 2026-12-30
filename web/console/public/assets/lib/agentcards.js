// The cards that a page of agents shows, one for each: where it stands, what it is on, what it came to, and the way to give
// it work (lib/ui/people.js agentCard and smallAgentCard). Where it stands is lib/agentstanding.js's to work out, and the
// words are lib/sentences/agents.js's.

import { agentPage, declaredIn, hiddenTask, taskPage } from "./agent.js";
import { assignTask } from "./agentdialogs.js";
import { issueHref } from "./agentfeed.js";
import { h } from "./dom.js";
import { fromNow } from "./format.js";
import { askWords, doneWords, holdsWords, monthWords, nowOf } from "./sentences/agents.js";
import { subjectLine } from "./subjectline.js";
import { aiButton, link, secondaryButton } from "./ui/actions.js";
import { agentAvatar, agentCard, smallAgentCard } from "./ui/people.js";
import { pill } from "./ui/status.js";

// stands are the Pills that say where an agent stands, by its state, each a word, a tone and an icon, and the state its
// avatar shows.
export const stands = {
  working: { word: "Working", tone: "ai", avatarState: "working" }, needs_you: { word: "Needs you", tone: "warning", avatarState: "free" }, queued: { word: "Queued", glyph: "clock", avatarState: "free" },
  paused: { word: "Paused", tone: "warning", avatarState: "free" }, asleep: { word: "Asleep", glyph: "moon", avatarState: "free" }, free: { word: "Free", avatarState: "free" }, retired: { word: "Retired", avatarState: "retired" },
};
// standsPill is the Pill of a state. What waits for somebody needs a viewer only where they may direct agents.
export const standsPill = (state, directs) => pill(state === "needs_you" && !directs ? "Waits" : stands[state].word, { tone: stands[state].tone, glyph: stands[state].glyph });

// askOf is the link from an agent's card to what waits for the viewer because of it: an issue's page, or a task's.
const askOf = (org, { state, task, waiting }) => (waiting ? { words: askWords(waiting), href: issueHref(org, waiting) }
  : state === "needs_you" && !hiddenTask(task) ? { words: askWords(task.issue), href: task.issue ? issueHref(org, task.issue) : taskPage(org, task) } : null);

// monthFacts are what an agent's tasks of the month came to, where it is known, and the model it runs on.
const monthFacts = ({ agent, month }) => [...(month ? [["This month", monthWords(month)]] : []), agent.model ? ["Runs on", h("code", { title: agent.model }, agent.model)] : ["Runs on", "No model yet", true]];
// declaredFacts are what its repository's /cobranch.yaml gives an agent, and the line that does: its image by its last name,
// the secrets its tasks receive by the names they come under, and what it may do.
const declaredFacts = (org, agent) => [["Image", agent.image ? h("code", { title: agent.image }, agent.image.split("/").at(-1)) : "The installation\u2019s"],
  ["Receives", Object.keys(agent.secrets).length ? Object.keys(agent.secrets) : "No secrets"], ["May", agent.permissions.length ? agent.permissions : "Nothing"],
  ["Declared at", link(h("code", {}, (agent.line ? "line " + agent.line + " of " : "") + "/cobranch.yaml"), declaredIn(org, agent), { "data-nav": "" })]];

// cardOf is the Agent card of standing, where an agent of org stands, which says what its file gives it for a repository's.
// viewer says whether they direct agents (directs) and give them tasks (gives); done follows a task they give it.
export function cardOf(org, standing, { directs, gives }, done) {
  const { agent, state, task, issue } = standing, { title, line } = nowOf(standing);
  const on = task && !hiddenTask(task) ? taskPage(org, task) : issue ? issueHref(org, issue) : null, href = agentPage(org, agent.id);
  return agentCard({ avatar: agentAvatar(agent.name, { size: 40, state: stands[state].avatarState }), name: agent.name, href, about: agent.description, stands: standsPill(state, directs),
    now: { title: subjectLine(title), line: subjectLine(line), href: on, working: state === "working", ask: directs ? askOf(org, standing) : null },
    facts: agent.repositoryID ? [...monthFacts(standing), ...declaredFacts(org, agent)] : [[holdsWords(standing), doneWords(standing)], ...monthFacts(standing)],
    actions: [gives ? aiButton("Give it work", { size: "m", glyph: "sparkles", disabled: !agent.model, title: agent.model ? "" : agent.name + " needs a model first", onclick: () => assignTask(org, [agent], agent, done) }) : null,
      secondaryButton("Open", { size: "m", href, "data-nav": "", "aria-label": "Open " + agent.name })].filter(Boolean), "data-filter": filterOf(agent) });
}

// smallCardOf is the small Agent card of a repository's agent, by where it stands.
export const smallCardOf = (org, { agent, state }, { directs }) => smallAgentCard({ avatar: agentAvatar(agent.name, { size: 32, state: stands[state].avatarState }), name: agent.name, place: agent.repositorySlug,
  about: agent.retiredAt ? "Its file no longer declares it, so only its history is left" : [agent.model || "No model yet", agent.description].filter(Boolean).join(" \u00b7 "), stands: standsPill(state, directs),
  href: agentPage(org, agent.id), "data-filter": filterOf(agent) });

// retiredCardOf is the small Agent card of a retired agent on its repository's page, which says when it was.
export const retiredCardOf = (org, { agent }) => smallAgentCard({ avatar: agentAvatar(agent.name, { size: 32, state: "retired" }), name: agent.name, about: "Retired " + fromNow(agent.retiredAt),
  stands: standsPill("retired"), href: agentPage(org, agent.id) });

// smallCardsUnder sets out the small cards of agents under what said and more say of them.
export const smallCardsUnder = (label, said, more, cards) => h("section", { class: "agents-declared", "aria-label": label }, h("p", { class: "agents-declared-head" }, h("strong", {}, said), " ", h("span", {}, more)), h("div", { class: "agents-declared-cards" }, cards));

// filterOf is what a filter of agents finds one by.
const filterOf = (agent) => [agent.name, agent.description, agent.repositorySlug].filter(Boolean).join(" ").toLowerCase();
