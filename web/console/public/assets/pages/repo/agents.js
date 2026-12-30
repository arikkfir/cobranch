import { spendReport } from "../../lib/agent.js";
import { directsAgents } from "../../lib/agentatwork.js";
import { cardOf, retiredCardOf, smallCardsUnder } from "../../lib/agentcards.js";
import { heldIssues, recentTasks } from "../../lib/agentfeed.js";
import { readAgents } from "../../lib/agents.js";
import { needCounts, standingOf, startOfDay } from "../../lib/agentstanding.js";
import { api } from "../../lib/api.js";
import { h } from "../../lib/dom.js";
import { shownTask } from "../../lib/format.js";
import { declaredLimit, declaredNow, declaredRetired } from "../../lib/sentences/agents.js";
import { agentsCaption } from "../../lib/sentences/repository.js";
import { base } from "../../lib/state.js";
import { secondaryButton } from "../../lib/ui/actions.js";
import { emptyCard, leadSentence } from "../../lib/ui/containers.js";

// nav makes Agents one of a repository's tabs, after Issues; count counts the agents main's /cobranch.yaml declares, and
// told is what the tab says of so many.
export const nav = { label: "Agents", order: 50 };
// allowed keeps the agents, and their spend, to members.
export const allowed = (can, orgCan) => orgCan("org.read");
export const accepts = (rest) => !rest.length;
export const crumbs = ({ root }) => [{ label: "Agents", href: root + "/agents" }];
export const count = ({ org, repo }) => api("GET", "/orgs/" + org.slug + "/agents").then((d) => d.agents.filter((a) => a.repositoryID === repo.id && !a.retiredAt).length);
export const told = (count) => ({ note: agentsCaption(count) });

// The agents that main's /cobranch.yaml declares for the repository alone (Figma "Agents of a repository"): a sentence on how
// they stand, a card for each in the file's order, what it is on and what the file gives it, then those it no longer declares.
// Nothing here changes one: a push to main does. A viewer holds the issues' permissions on the repository, and what lets them
// give an agent work at the organization. It follows the organization's agents and their newest tasks with follow(path, tag, same).
export default async function show({ org, repo, can, orgCan, follow, again }) {
  const { agents, follow: agentsRead } = await readAgents(org, again);
  const own = agents.filter((a) => a.repositoryID === repo.id).sort((x, y) => (x.line ?? 0) - (y.line ?? 0) || x.name.localeCompare(y.name)), ownIDs = own.map((a) => a.id);
  follow(...agentsRead);
  const open = (size) => secondaryButton("Open /cobranch.yaml", { size, glyph: "file", href: base + org.slug + "/" + repo.slug + "/blob/main/cobranch.yaml", "data-nav": "" });
  if (!own.length) return [noneDeclared(false, open)];
  const [recent, issues, spend] = await Promise.all([recentTasks(org), heldIssues(org, can, ...ownIDs), spendReport(org).catch(() => null)]);
  const statesOf = (tasks) => tasks.filter((t) => ownIDs.includes(t.agent.id)).map((t) => t.number + shownTask(t).state), known = statesOf(recent.tasks);
  follow(...recent.follow, ({ tasks }) => statesOf(tasks).every((state) => known.includes(state)));
  const viewer = { directs: directsAgents((p) => can(p) || orgCan(p)), gives: orgCan("agents.assign") }, dayStart = startOfDay();
  const standings = own.map((agent) => standingOf(agent, { tasks: recent.tasks, issues, spend }, dayStart));
  const retired = standings.filter(({ state }) => state === "retired"), declared = standings.filter(({ state }) => state !== "retired");
  const counts = { agentCount: declared.length, workingCount: declared.filter(({ state }) => state === "working").length };
  return [h("section", { class: "repo-agents" },
    declared.length ? [h("div", { class: "repo-agents-head" }, leadSentence(...declaredNow(counts, viewer.directs ? needCounts(issues) : null, h("code", {}, "/cobranch.yaml")), { tag: "h2" }), open("m")),
      // The page follows their tasks, so one that the viewer gives shows by itself.
      h("div", { class: "repo-agents-cards" }, declared.map((standing) => cardOf(org, standing, viewer, () => {}))), h("p", { class: "repo-agents-limit" }, declaredLimit(declared.length))] : noneDeclared(true, open),
    retired.length ? smallCardsUnder("Retired agents", ...declaredRetired(retired.length), retired.map((standing) => retiredCardOf(org, standing))) : null)];
}

// noneDeclared says how a repository declares an agent of its own, before it has one, or once it has only had some (hadSome).
const noneDeclared = (hadSome, open) => emptyCard("bot", "No agents of its own " + (hadSome ? "now" : "yet"),
  ["Declare one under ", h("code", {}, "agents"), " in ", h("code", {}, "/cobranch.yaml"), " on main, and it shows here once main has it. It works for this repository alone."], open("m"));
