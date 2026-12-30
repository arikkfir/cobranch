import { agentPage, micros, spendReport, usd } from "../../../lib/agent.js";
import { directsAgents } from "../../../lib/agentatwork.js";
import { cardOf, smallCardOf } from "../../../lib/agentcards.js";
import { newAgent } from "../../../lib/agentdialogs.js";
import { heldIssues, recentTasks, taskEvent, waitingEvent, whosePicker } from "../../../lib/agentfeed.js";
import { readAgents } from "../../../lib/agents.js";
import { eventsSince, latestOfEach, needCounts, standingOf, startOfDay, waitingIssues } from "../../../lib/agentstanding.js";
import { h } from "../../../lib/dom.js";
import { dayLabel, money, plural } from "../../../lib/format.js";
import { icon } from "../../../lib/icons.js";
import { drawAgain, followLists } from "../../../lib/live.js";
import { monthOf, readMonth } from "../../../lib/month.js";
import { agentShare, agentsNow, modelShare, ofRepositories, retiredOnes } from "../../../lib/sentences/agents.js";
import { base } from "../../../lib/state.js";
import { aiButton, link, primaryButton, secondaryButton, segmentedControl } from "../../../lib/ui/actions.js";
import { card, cardBody, cardFootnote, emptyState, eventsOf, hero, noticeWith, waysForward } from "../../../lib/ui/containers.js";
import { bars, figure, meter } from "../../../lib/ui/data.js";
import { clearSearch, searchField } from "../../../lib/ui/forms.js";

export const tab = { label: "Agents", order: 0 };
export const view = "organization.agents";

// filteredFrom is how many agents a page of them offers to filter, and shownEventCount how many of the things they did today
// it lists.
const filteredFrom = 9, shownEventCount = 8;

// The agents, at agents: a sentence on how they stand, a card for each of the organization's own, the repositories' in a
// line each and the retired ones after them, then what they did today and what the month came to. It follows the agents and their newest tasks while it
// shows. picked is what the viewer picked in it, which outlives a draw.
export default async function show({ org, main, can }, picked = { did: "", spent: "day" }) {
  const [{ agents, follow }, recent, issues, spend] = await Promise.all([readAgents(org, true), recentTasks(org), heldIssues(org, can), spendReport(org).catch(() => null), readMonth(org, true)]);
  const viewer = { directs: directsAgents(can), gives: can("agents.assign"), makes: can("agents.create") };
  const again = () => show({ org, main, can }, picked), dayStart = startOfDay();
  const standings = agents.map((agent) => standingOf(agent, { tasks: recent.tasks, issues, spend }, dayStart));
  const retired = standings.filter(({ state }) => state === "retired"), own = standings.filter(({ agent }) => !agent.repositoryID), declared = standings.filter(({ agent, state }) => agent.repositoryID && state !== "retired");
  const counted = own.length ? own : declared, smallCards = (list) => list.map((standing) => smallCardOf(org, standing, viewer));
  const [now, rest, waits] = agentsNow({ agentCount: counted.length, workingCount: counted.filter(({ state }) => state === "working").length, retiredCount: retired.length }, viewer.directs ? needCounts(issues) : null);
  const { field, none, parts } = listing(own.map((standing) => cardOf(org, standing, viewer, again)), smallCards(declared), smallCards(retired));
  const make = viewer.makes ? primaryButton("New agent", { size: "l", glyph: "plus", onclick: () => newAgent(org, can) }) : null;
  const top = hero(now, rest, { waits, end: field || (make && counted.length) ? h("div", { class: "agents-ends" }, field, make) : null });
  main.replaceChildren(h("div", { class: "agents" }, top, counted.length ? null : firstAgent(org, can, viewer),
    agents.length ? [parts, none, h("div", { class: "agents-day" }, didToday(org, eventsSince(recent.tasks, issues, dayStart), issues, viewer, picked), spendCard(org, spend, picked))] : null));
  const drawn = main.firstElementChild, still = () => drawn.isConnected;
  followLists([follow, recent.follow], still, () => drawAgain(again, still));
}

// smallCardsUnder sets out the small cards of agents under what said and more say of them.
const smallCardsUnder = (label, said, more, cards) => h("section", { class: "agents-declared", "aria-label": label }, h("p", { class: "agents-declared-head" }, h("strong", {}, said), " ", h("span", {}, more)), h("div", { class: "agents-declared-cards" }, cards));

// listing sets out the agents' cards, the organization's own, the repositories' then the retired ones, with a field that
// filters them all by name or by what they are for, once there are many, and what shows in place of them while none matches.
function listing(own, declared, retired) {
  const parts = [[own.length ? h("div", { class: "agents-cards" }, own) : null, own],
    [declared.length ? smallCardsUnder("Agents of a repository", ofRepositories(declared.length, own.length > 0), ["Its ", h("code", {}, "/cobranch.yaml"), " on main declares " + (declared.length === 1 ? "it, so it changes" : "them, so they change") + " through a branch."], declared) : null, declared],
    [retired.length ? smallCardsUnder("Retired agents", retiredOnes(retired.length), retired.length === 1 ? "It takes no new task." : "They take no new task.", retired) : null, retired]].filter(([part]) => part);
  if (own.length + declared.length + retired.length < filteredFrom) return { parts: parts.map(([part]) => part) };
  const none = h("div", { hidden: true });
  const field = searchField("Filter agents", (words) => {
    for (const [part, rows] of parts) {
      for (const row of rows) row.hidden = !row.dataset.filter.includes(words.toLowerCase());
      part.hidden = rows.every((row) => row.hidden);
    }
    none.hidden = parts.some(([part]) => !part.hidden);
    none.replaceChildren(...(none.hidden ? [] : [emptyState("search", "No agent matches \u201c" + words + "\u201d", "The field looks at their names, what they are for and their repositories.", secondaryButton("Clear the filter", { size: "m", onclick: () => clearSearch(field) }))]));
  }, { size: "m", class: "agents-filter" });
  return { field, none, parts: parts.map(([part]) => part) };
}

// didToday lists the newest things that agents did today, a task to a line, or, as the viewer picks, those that wait for
// them or one agent's, over the way to all of the last 24 hours.
function didToday(org, happened, issues, { directs }, picked) {
  const latest = latestOfEach(happened), waiting = directs ? waitingIssues(issues) : [];
  const rowsOf = () => (picked.did === "waiting" ? waiting.map((issue) => latest.find((e) => e.waiting === issue) ?? issue)
    : latest.filter(({ task }) => !picked.did || task.agent.id === picked.did)).slice(0, shownEventCount).map((e) => (e.task ? taskEvent(org, e, { directs }) : waitingEvent(org, e)));
  const list = h("div", {});
  const draw = () => {
    const rows = rowsOf();
    list.replaceChildren(rows.length ? eventsOf(rows, { onLine: true }) : h("p", { class: "agents-nothing" }, picked.did === "waiting" ? "Nothing waits for you." : "Nothing yet today."));
  };
  const whose = whosePicker(latest, 2, directs, picked, draw);
  draw();
  return h("section", { class: "agents-did", "aria-labelledby": "agents-did-title" }, h("header", { class: "agents-did-head" }, h("h2", { id: "agents-did-title" }, "What they did today"), whose),
  list, h("p", { class: "agents-did-more" }, link("All they did in the last 24 hours", base + org.slug + "/agents/activity", { "data-nav": "" })));
}

// spendCard is what the organization's agents spent this month, by day, by agent or by model, as the viewer picks: none
// where the month couldn't be read.
function spendCard(org, spend, picked) {
  const month = monthOf(org);
  if (!month) return null;
  const { totals, days } = month, body = h("div", {});
  const by = {
    day: () => bars("Spend by day", null, null, days.map((day) => ({ name: dayLabel(day.date), amount: Number(day.spentUSD), says: money(day.spentUSD) })), { tone: "ai", figured: false }),
    agent: () => shares(spend.agents, (a) => ({ name: a.agent.displayName, note: agentShare(a), href: agentPage(org, a.agent.id), "data-nav": "" })),
    model: () => shares(spend.models, (m) => ({ name: m.model, note: modelShare(m) })),
  };
  // What each agent and each model spent may not be read this time, where it was as the viewer picked it.
  const draw = () => body.replaceChildren(by[spend ? picked.spent : "day"]());
  draw();
  return card({ large: true, title: "Spend", actions: link("Spend this month", base + org.slug + "/agents/quotas", { "data-nav": "" }) }, cardBody([figure(null, money(totals.spentUSD), "this month, over " + plural(totals.tasks, "task"), { large: true }),
  spend ? h("div", {}, segmentedControl("Spend by", [{ value: "day", words: "By day" }, { value: "agent", words: "By agent" }, { value: "model", words: "By model" }], picked.spent, (value) => { picked.spent = value; draw(); }, { size: "s" })) : null, body]),
  cardFootnote("A task ends at its agent\u2019s cap, and what it pushed is kept. Nothing limits a month yet."));
}

// shares are what each of list spent, dearest first, beside the most that any of them did, over a note on it.
function shares(list, says) {
  const spent = list.filter((one) => micros(one.spentUSD)).sort((a, b) => micros(b.spentUSD) - micros(a.spentUSD));
  if (!spent.length) return h("p", { class: "agents-nothing" }, "Nothing spent yet.");
  return h("div", { class: "agents-shares" }, spent.map((one) => {
    const { name, note, ...attrs } = says(one);
    return h("div", {}, meter(name, usd(micros(one.spentUSD)), "", micros(one.spentUSD) / micros(spent[0].spentUSD), { tone: "ai", whole: "the most", ...attrs }), h("p", {}, note));
  }));
}

// templates are the agents that an organization without one is offered: what each does, and what New agent starts from.
const templates = [
  { glyph: "bot", title: "One that builds", says: "Takes an issue from its plan to Delivered: a branch, green checks, a review, the merge.", name: "Builder", description: "Works issues to Delivered",
    instructions: "Take the issue from its plan to Delivered. Keep each branch small, answer every comment of a review, and merge once the checks are green and the branch is approved." },
  { glyph: "eye", title: "One that reviews", says: "Reads every push within minutes, and its approval counts if you say so.", name: "Reviewer", description: "Reviews every push",
    instructions: "Read the whole change before you comment. Say what breaks, for whom and how to see it. Approve once nothing of that is left." },
  { glyph: "search", title: "One that looks things up", says: "Answers in conversations and writes reports. It reads, and pushes nothing.", name: "Researcher", description: "Reads, compares and reports",
    instructions: "Answer from the code and the documents, and link what you read. Say what you could not find. Push nothing." },
];

// firstAgent is what an organization without an agent shows: three to start from, for a viewer who may make one, and that
// an agent needs a model.
function firstAgent(org, can, { makes }) {
  return [waysForward(...templates.map(({ glyph, title, says, ...agent }, i) => emptyState(glyph, title, says,
    makes ? (i ? secondaryButton : aiButton)("Make " + agent.name, { size: "l", glyph: i ? undefined : "plus", onclick: () => newAgent(org, can, agent) }) : null, { tone: "ai" }))),
  noticeWith({ tone: "neutral", lead: icon("brain"), text: ["Agents think with a model you connect. ", can("org.manage") ? link("Connect one", base + org.slug + "/settings/models", { "data-nav": "", inSentence: true }) : "Whoever manages the organization connects one",
    " under Settings, Models: it takes one secret."] })];
}
