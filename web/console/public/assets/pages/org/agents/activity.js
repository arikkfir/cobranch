import { micros } from "../../../lib/agent.js";
import { directsAgents } from "../../../lib/agentatwork.js";
import { dayMillis, heldIssues, recentTasks, taskEvent, waitingEvent, whosePicker } from "../../../lib/agentfeed.js";
import { eventsSince, needCounts, waitingIssues } from "../../../lib/agentstanding.js";
import { h } from "../../../lib/dom.js";
import { byDay, feed } from "../../../lib/feed.js";
import { plural } from "../../../lib/format.js";
import { drawAgain, followLists } from "../../../lib/live.js";
import { lastDay } from "../../../lib/sentences/agents.js";
import { hero } from "../../../lib/ui/containers.js";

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
  const entries = happened.map((event) => ({ event, row: taskEvent(org, event, { directs, whole: true }) }));
  const others = waiting.filter((issue) => !happened.some((event) => event.waiting === issue)).map((issue) => ({ event: null, row: waitingEvent(org, issue) }));
  const all = plural(entries.length, "event");
  return feed([...(others.length ? [{ name: "Waiting for you", entries: others, untitled: true }] : []), ...byDay(entries)], { find: "Filter what they did",
    picks: (event) => (picked.did === "waiting" ? !event || event.waiting : event && (!picked.did || event.task.agent.id === picked.did)),
    pickerOf: (keep) => whosePicker(happened, namedAgentCount, directs, picked, keep),
    countWords: (shownCount) => (picked.did === "waiting" ? plural(shownCount, "issue") + " waiting" : shownCount === entries.length ? all : shownCount + " of " + all) });
}
