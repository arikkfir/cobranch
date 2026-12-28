import { api } from "../../../lib/api.js";
import { agentCell, spendReport, statusBadge, taskLink, taskTitle, workingTask } from "../../../lib/agent.js";
import { h } from "../../../lib/dom.js";
import { plural, shownTask } from "../../../lib/format.js";
import { icon } from "../../../lib/icons.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { recount } from "../../../lib/tabs.js";
import { emptyState } from "../../../lib/ui/containers.js";
import { cell, cellNothing, codeCell, numberCell, table, tableBody, tableRow } from "../../../lib/ui/data.js";

export const tab = { label: "Agents", order: 0 };
export const count = ({ org }) => api("GET", "/orgs/" + org.slug + "/agents").then((d) => d.agents.filter((a) => !a.retiredAt).length);
export const view = "organization.agents";
export default ({ org, main }) => showAgents(org, main);

// showAgents lists the organization's agents (Agents): what each is for, the model it runs on, whether it works and on
// what, and how many tasks it was given this month, filtered by name or what it is for; it follows the agents and
// their tasks at work while it shows.
async function showAgents(org, main) {
  const paths = ["/orgs/" + org.slug + "/agents", "/orgs/" + org.slug + "/tasks?" + new URLSearchParams([["state", "running"], ["state", "waiting"], ["limit", "100"]])];
  const [answers, report] = await Promise.all([Promise.all([readTagged(paths[0]), readTagged(paths[1]).catch(() => null)]), spendReport(org).catch(() => null)]);
  const agents = answers[0].data.agents.filter((a) => !a.retiredAt), working = answers[1] ? answers[1].data.tasks.map((t) => shownTask(t)).filter(workingTask) : [];
  const follow = () => {
    const drawn = main.firstElementChild;
    const still = () => drawn.isConnected;
    followLists(paths.map((path, i) => [path, answers[i]?.tag]), still, () => drawAgain(() => showAgents(org, main), still));
  };
  recount("", agents.length);
  // on is the task each agent works on now, the newest when it works on more than one.
  const on = new Map();
  working.forEach((t) => { if (!on.has(t.agent.id)) on.set(t.agent.id, t); });
  const monthly = new Map((report ? report.agents : []).map((s) => [s.agent.id, s.tasks]));
  const row = (a) => {
    const t = on.get(a.id);
    return tableRow([
      agentCell(org, a, a.description, { avatarSize: 32, wide: true }),
      a.model ? codeCell(a.model) : cell(cellNothing("Not set")),
      cell(statusBadge(!!t)),
      cell(t ? taskLink(org, t, "", "#" + t.number + " " + taskTitle(t)) : cellNothing()),
      numberCell(report ? String(monthly.get(a.id) || 0) : cellNothing(), { title: "Tasks it was given this month" })],
    { "data-filter": (a.name + " " + a.description).toLowerCase() });
  };
  if (!agents.length) {
    main.replaceChildren(h("div", { class: "card" }, emptyState("bot", "No agents yet", "An agent takes the tasks it is given. Make one with New agent.")));
    return follow();
  }
  const rows = agents.map(row);
  const listing = table("Agents", ["Agent", "Model", "Status", "Working on", { name: "Tasks", number: true }], tableBody(rows), { fixed: true, class: "agents-table" });
  const none = h("p", { class: "filters-count", hidden: true }, "No agent matches.");
  const filter = h("input", { type: "search", "aria-label": "Filter agents", placeholder: "Filter agents", oninput: () => {
    const q = filter.value.trim().toLowerCase();
    const visibleCount = rows.filter((r) => { r.hidden = !!q && !r.dataset.filter.includes(q); return !r.hidden; }).length;
    listing.hidden = !visibleCount;
    none.hidden = !!visibleCount;
  } });
  main.replaceChildren(h("div", { class: "filters" }, h("div", { class: "input" }, icon("search"), filter),
    h("span", { class: "filters-count" }, plural(agents.length, "agent") + " · " + on.size + " working")),
  listing, none);
  follow();
}
