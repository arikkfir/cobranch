import { api } from "../../lib/api.js";
import { agentCrumbs, agentItem, micros, usd, workingTask } from "../../lib/agent.js";
import { agentPartOf, showAgent } from "../../lib/agentpage.js";
import { readAgents } from "../../lib/agents.js";
import { tabPages } from "../../lib/assets.js";
import { agentSubject, linkedMessage, linkedThread } from "../../lib/chat.js";
import { conversationPageHeading } from "../../lib/conversationpage.js";
import { shownTask } from "../../lib/format.js";
import { icon } from "../../lib/icons.js";
import { leadsTo } from "../../lib/island.js";
import { readTagged } from "../../lib/live.js";
import { monthOf } from "../../lib/month.js";
import { redirect } from "../../lib/router.js";
import { agents } from "../../lib/state.js";
import { tabsOf } from "../../lib/tabs.js";
import { showTask } from "../../lib/task.js";
import { menuDivider, menuItem } from "../../lib/ui/overlay.js";
import { latestAgent } from "../../lib/ui/shell.js";

// Agents: pages that open with a sentence each, a module of pages/org/agents/ (lib/tabs.js): the agents (its index.js) at
// /<organization>/agents, what they did in the last 24 hours at agents/activity and what they spent this month at
// agents/quotas; one agent's page (lib/agentpage.js) at agents/<its ID>, its issues, its tasks and its setup under that, one
// of its tasks (lib/task.js) at agents/<its ID>/tasks/<number>, and the viewer's conversation with it at agents/<its
// ID>/conversation (Figma "An agent’s").
export const nav = { label: "Agents", order: 50, icon: "bot", items: readLatest, rows: agentRows, monthShown: true };
export const hint = "Give an agent work: \u201cFix the flaky test in push\u201d";
// allowed keeps the agents, their tasks and their spend to members.
export const allowed = (can) => can("org.read");

// agentID is whether a part of the route after agents/ names an agent, by its ID, rather than a tab.
const agentID = (part) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(part || "");
// tabOf is the tab module at a part of the route after agents/, whether or not the viewer may open it.
const tabOf = (part) => (tabPages.get("org/agents") || new Map()).get(part || "");

// taskOf is the number of the task the parts of the route after an agent's ID name (tasks/<number>), or null.
const taskOf = (rest) => rest && rest[0] === "tasks" && /^\d+$/.test(rest[1] || "") ? rest[1] : null;

const isConversation = (rest) => rest?.length === 1 && rest[0] === "conversation";

// agentView is the name of a view of an agent's page, of its conversation or of one of its tasks, by the route after its ID.
const agentView = (rest) => "organization.agent" + (taskOf(rest) ? "-task" : isConversation(rest) ? "-conversation" : agentPartOf(rest) ? "-" + rest[0] : "");

export const crumbs = ({ org, root, sub, rest }) => {
  if (!sub) return [{ label: "Agents" }];
  if (!agentID(sub)) return [{ label: "Agents", href: root + "/agents" }, { label: tabOf(sub)?.tab?.label || sub }];
  const id = sub.toLowerCase();
  return [...agentCrumbs(org, id, agents.get(id)?.name || "Agent"), ...(taskOf(rest) ? [{ label: "Task #" + taskOf(rest) }] : isConversation(rest) ? [{ label: "Conversation" }] : [])];
};
// list is the agents, for an agent's page, and the agent, for its tasks and its conversation.
export const list = ({ sub }) => agentID(sub) && "above";
export const view = (after) => agentID(after[0]) ? agentView(after.slice(1)) : tabOf(after[0])?.view || "organization.agents";
// subject is the viewer's conversation with an agent, on the agent's pages, one of which is its own; the other pages keep
// the organization's.
export const subject = ({ org, can, sub }) => agentID(sub) ? api("GET", "/orgs/" + org.slug + "/agents/" + encodeURIComponent(sub.toLowerCase())).then((a) => agentSubject(org, a, can), () => null) : null;
export const placement = ({ sub, rest }) => agentID(sub) && isConversation(rest) ? "page" : undefined;

// The part the route names draws, or a part of the page of the agent its ID names, or one of its tasks; anything else opens
// the agents, or that agent.
export default function show({ org, main, can, sub, rest }) {
  if (agentID(sub) && taskOf(rest)) return showTask(org, main, can, sub.toLowerCase(), taskOf(rest));
  // The API's links to what was said in the viewer's conversation with the agent name the agent alone.
  const agent = agentID(sub) && agents.get(sub.toLowerCase());
  if (agent && !rest.length && (linkedThread() || linkedMessage())) return redirect("/" + org.slug + "/agents/" + agent.id + "/conversation");
  if (agent && isConversation(rest)) return main.replaceChildren(conversationPageHeading(org, "agent", agent.name,
    "It knows its tasks and its queue. What it does for a branch or an issue is said there, not here."));
  if (agentID(sub)) return agentPartOf(rest) === null ? redirect("/" + org.slug + "/agents/" + sub.toLowerCase()) : showAgent(org, main, can, sub.toLowerCase(), agentPartOf(rest));
  const tab = tabsOf("org/agents", can).find(([p]) => p === (sub || ""));
  if (!tab) return redirect("/" + org.slug + "/agents");
  return tab[1].default({ org, main, can });
}

const activeTaskLimit = 100; // the most tasks that the API lists at once
// readLatest reads the organization's agents, but the retired, who keep their avatar where they acted, each with the task
// that it works on, if any, and whether it is busy: one of its tasks is queued, runs or waits. It follows those tasks, or
// the agents where it can't read them. isBusy is undefined where that isn't known: for want of the tasks, or of the rest
// of them, past those that the API lists at once.
async function readLatest({ org }) {
  const activePath = "/orgs/" + org.slug + "/tasks?state=queued&state=running&state=waiting&limit=" + activeTaskLimit;
  const [{ agents: all, follow }, active] = await Promise.all([readAgents(org, true), readTagged(activePath).catch(() => null)]);
  const tasks = active?.data.tasks ?? [], busy = new Set(tasks.map((t) => t.agent.id)), isWhole = active && tasks.length < activeTaskLimit;
  const numbers = new Map(tasks.map((t) => shownTask(t)).filter(workingTask).map((t) => [t.agent.id, t.number]));
  return { whole: true, follow: active ? [activePath, active.tag] : follow, items: all.filter((a) => !a.retiredAt).map((a) => ({ ...agentItem(org, a), taskNumber: numbers.get(a.id),
    hasModel: !!a.model, cap: a.cap, repositoryID: a.repositoryID, isBusy: busy.has(a.id) || (isWhole ? false : undefined) })) };
}
// agentRows are the rows of the island's Agents: every agent's page, the latest, and what they all did and spent.
function agentRows({ org, href, read, latest }) {
  const spent = monthOf(org)?.totals.spentUSD;
  return [
    menuItem("All agents", { glyph: "bot", tail: read?.items.length || null, ...leadsTo(href, { exact: true }) }),
    latest((a) => latestAgent(a.name, { works: a.taskNumber && "on task #" + a.taskNumber, ...leadsTo(a.href) }), { heading: "Lately", nothing: "No agent yet." }),
    read?.items.length ? [menuDivider(), menuItem("What the agents did today", { glyph: "activity", ...leadsTo(href + "/activity") }),
      menuItem("Spend this month", { glyph: "gauge", tail: spent == null ? null : usd(micros(spent)), ...leadsTo(href + "/quotas") })] : null];
}
