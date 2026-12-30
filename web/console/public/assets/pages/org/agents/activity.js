import { micros } from "../../../lib/agent.js";
import { directsAgents } from "../../../lib/agentatwork.js";
import { dayMillis, heldIssues, recentTasks, taskEvent, waitingEvent, whosePicker } from "../../../lib/agentfeed.js";
import { eventsSince, needCounts, startOfDay, waitingIssues } from "../../../lib/agentstanding.js";
import { h } from "../../../lib/dom.js";
import { plural } from "../../../lib/format.js";
import { drawAgain, followLists } from "../../../lib/live.js";
import { lastDay } from "../../../lib/sentences/agents.js";
import { eventsOf, hero } from "../../../lib/ui/containers.js";
import { searchField } from "../../../lib/ui/forms.js";

export const tab = { label: "The last 24 hours", order: 10 };
export const view = "organization.agents-activity";

// namedAgentCount is how many agents the page offers to pick by name, those that did the most: the field finds any other.
const namedAgentCount = 4;

// The last 24 hours, at agents/activity: all that happened to the organization's tasks, newest first, by day, each given,
// started or ended, with what the agent said of it or why it stopped, and what it spent. The field and the choices beside it
// keep some of them, whose words or whose agent they name. It follows the newest tasks while it shows. picked is what the
// viewer picked in it, which outlives a draw.
export default async function show({ org, main, can }, picked = { did: "" }) {
  const [{ tasks, follow }, issues] = await Promise.all([recentTasks(org), heldIssues(org, can)]);
  const directs = directsAgents(can), happened = eventsSince(tasks, issues, Date.now() - dayMillis), again = () => show({ org, main, can }, picked);
  const ended = happened.filter(({ at, task }) => at === task.endedAt);
  const [now, rest, waits] = lastDay({ eventCount: happened.length, endedCount: ended.length, failedCount: ended.filter(({ kind }) => kind === "failed").length,
    spentUSD: ended.reduce((sum, { task }) => sum + micros(task.spentUSD), 0) / 1e6 }, directs ? needCounts(issues) : null);
  main.replaceChildren(h("div", { class: "agents" }, hero(now, rest, { waits }), happened.length ? listing(org, happened, directs ? waitingIssues(issues) : [], directs, picked) : null));
  const drawn = main.firstElementChild, still = () => drawn.isConnected;
  followLists([follow], still, () => drawAgain(again, still));
}

// listing is happened, by day, under what picks among it, and how many of it show. waiting are the issues that wait for the
// viewer: one that waits since none of what happened, such as while its task still asks, shows once they pick those.
function listing(org, happened, waiting, directs, picked) {
  const today = startOfDay(), rows = happened.map((event) => ({ event, row: taskEvent(org, event, { directs, whole: true }) }));
  const days = [["Today", (at) => at >= today], ["Yesterday", (at) => at < today]].map(([name, holds]) => {
    const own = rows.filter(({ event }) => holds(new Date(event.at).getTime()));
    return { own, el: h("section", { "aria-label": name }, h("h2", { class: "agents-day-name" }, name), eventsOf(own.map(({ row }) => row), { onLine: true })) };
  });
  const others = waiting.filter((issue) => !happened.some((event) => event.waiting === issue)).map((issue) => ({ event: null, row: waitingEvent(org, issue) }));
  const sections = others.length ? [{ own: others, el: h("section", { "aria-label": "Waiting for you" }, eventsOf(others.map(({ row }) => row), { onLine: true })) }, ...days] : days;
  const count = h("span", { class: "filters-count agents-count", role: "status" }), none = h("p", { class: "agents-nothing" }, "No event matches.");
  let typed = "";
  const keep = () => {
    const isPicked = (event) => (picked.did === "waiting" ? !event || event.waiting : event && (!picked.did || event.task.agent.id === picked.did));
    for (const { event, row } of [...others, ...rows]) row.hidden = !row.dataset.filter.includes(typed) || !isPicked(event);
    for (const { own, el } of sections) el.hidden = own.every(({ row }) => row.hidden);
    const shownCount = [...others, ...rows].filter(({ row }) => !row.hidden).length;
    none.hidden = shownCount > 0;
    count.textContent = picked.did === "waiting" ? plural(shownCount, "issue") + " waiting" : shownCount === rows.length ? plural(rows.length, "event") : shownCount + " of " + plural(rows.length, "event");
  };
  const whose = whosePicker(happened, namedAgentCount, directs, picked, keep);
  keep();
  return [h("div", { class: "filters" }, searchField("Filter what they did", (words) => { typed = words.toLowerCase(); keep(); }, { class: "agents-find" }),
    whose && h("div", { class: "agents-whose" }, whose), count), sections.map(({ el }) => el), none];
}
