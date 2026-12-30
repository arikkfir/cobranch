// Settings · Agents of an organization (Figma "Settings", Agents): what each agent thinks with, what a task of it may cost and
// what it may touch, and which of them can't work; then those that its repositories declare, which only their files change.
// How an agent is set up is on its page (lib/agentsetup.js), which its row leads to.

import { agentPage, declaredIn, mayEdit, setupPage, spendReport } from "../../../lib/agent.js";
import { deleteAgent } from "../../../lib/agentchanges.js";
import { newAgent } from "../../../lib/agentdialogs.js";
import { api } from "../../../lib/api.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { principalParts } from "../../../lib/principal.js";
import { redirect } from "../../../lib/router.js";
import { filteredList } from "../../../lib/rowsearch.js";
import { agentLine, repositoryAgentLine, tasksWords, thinking } from "../../../lib/sentences/agentlist.js";
import { primaryButton } from "../../../lib/ui/actions.js";
import { failure, listRow, rowAside, settingsCard, statusSentence } from "../../../lib/ui/containers.js";
import { menuItem, moreButton } from "../../../lib/ui/overlay.js";
import { statusWord } from "../../../lib/ui/status.js";

export const tab = { label: "Agents", order: 55, glyph: "bot" };
export const allowed = (can) => can("agents.create") || can("org.principals.manage");
export const view = "organization.settings";
// An address with ?agent=<id> opened that agent's editor here, which its own page's Setup is now.
export default ({ org, main, can }) => {
  const id = new URLSearchParams(location.search).get("agent");
  return id ? redirect("/" + org.slug + "/agents/" + encodeURIComponent(id) + "/setup", "agent") : showAgents(org, main, can);
};

// showAgents draws the page from the agents, the models and their providers, which it follows while it shows, and again once
// one changes, here or elsewhere. The month's tasks are read once: they change with each task that somebody gives.
async function showAgents(org, main, can) {
  const inOrg = "/orgs/" + org.slug, error = failure(), refresh = () => showAgents(org, main, can);
  const lists = [inOrg + "/agents", inOrg + "/models", inOrg + "/model-providers"];
  const [agentList, modelList, providerList, report] = await Promise.all([...lists.map((list, i) => (i ? readTagged(list).catch(() => null) : readTagged(list))), spendReport(org).catch(() => null)]);
  const own = agentList.data.agents.filter((a) => !a.repositoryID), declared = agentList.data.agents.filter((a) => a.repositoryID && !a.retiredAt);
  const labels = declared.some((a) => a.permissions?.length) ? await api("GET", "/permissions?scope=organization").then((d) => d.labels, () => []) : [];
  const counts = report && new Map(report.agents.map((spent) => [spent.agent.id, spent.tasks]));
  const drawn = { org, can, refresh, counts, labels, models: modelList?.data.models ?? null, providers: providerList?.data.modelProviders ?? null };

  const rows = own.map((a) => agentRow(a, agentLine(a, drawn), drawn));
  const { listing, search } = filteredList(rows, "Filter agents", "No agent matches.", "Look for another name, a model, a role or a repository.");
  main.replaceChildren(error.el, settingsCard({ title: "Agents", about: "What each agent thinks with, what a task of it may cost and what it may touch.",
    actions: [search, can("agents.create") ? primaryButton("New agent", { size: "l", glyph: "plus", onclick: () => newAgent(org, can).catch(error.fail) }) : null],
    foot: rows.length ? "The rest of an agent is on its page. A repository declares its own agents in cobranch.yaml." : null },
  ...(rows.length ? listing : [statusSentence("neutral", "bot", "No agents yet.", "An agent takes the tasks it is given, and does no more than whoever gave them may.")])),
  ...(declared.length ? [repositoryAgents(declared, drawn)] : []));
  const still = () => error.el.isConnected, tags = [agentList, modelList, providerList].map((list) => list?.tag);
  followLists(lists.map((list, i) => [list, tags[i]]).filter(([, tag]) => tag), still, () => drawAgain(refresh, still));
}

// repositoryAgents is the card of the agents that the organization's repositories declare.
function repositoryAgents(declared, drawn) {
  const { listing, search } = filteredList(declared.map((a) => agentRow(a, repositoryAgentLine(a, drawn), drawn)), "Filter agents of repositories", "No agent matches.", "Look for another name, a model or a repository.");
  return settingsCard({ title: "Agents of repositories", about: "Each is declared in its repository’s cobranch.yaml, works there alone, and changes only by a push to main.", actions: search }, ...listing);
}

// agentRow is an agent, line saying the most of it, with what stops it from working, or else its tasks this month, and what
// can be done with it. Its filter finds it by the names of its secrets too, which its page alone lists.
function agentRow(a, line, { org, can, refresh, counts, models, providers }) {
  const { avatar, name } = principalParts(a, { agent: true, org, size: 32 }), { stop } = thinking(a, models, providers);
  return listRow({ lead: avatar, title: name, meta: line, wrapped: true, "data-filter": [a.name, a.username, a.description, line, ...Object.keys(a.secrets)].filter(Boolean).join(" ").toLowerCase() },
    stop ? statusWord("warning", "triangle-alert", stop) : counts ? rowAside(tasksWords(counts.get(a.id) ?? 0)) : null,
    moreButton("More for " + a.name, () => [
      menuItem("Open its page", { glyph: "bot", href: agentPage(org, a.id), "data-nav": "" }),
      mayEdit(a, can) ? menuItem("Change it", { glyph: "pencil", href: setupPage(org, a.id), "data-nav": "" }) : null,
      a.repositoryID ? menuItem("Open its lines in cobranch.yaml", { glyph: "file", href: declaredIn(org, a), "data-nav": "" }) : null,
      !a.repositoryID && can("org.principals.manage") ? menuItem("Delete it", { glyph: "trash-2", danger: true, why: a.builtIn ? "It is built in. Without a model it takes no tasks." : null, onclick: () => deleteAgent(org, a, refresh) }) : null]));
}
