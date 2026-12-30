import { agentCell, declaredIn, heldCell, mayEdit, setupPage, spendReport } from "../../../lib/agent.js";
import { deleteAgent } from "../../../lib/agentchanges.js";
import { newAgent } from "../../../lib/agentdialogs.js";
import { h } from "../../../lib/dom.js";
import { followLists, readTagged } from "../../../lib/live.js";
import { inCatalog } from "../../../lib/modeldata.js";
import { go, redirect } from "../../../lib/router.js";
import { base } from "../../../lib/state.js";
import { primaryButton } from "../../../lib/ui/actions.js";
import { emptyCard, failure, sectionHeader } from "../../../lib/ui/containers.js";
import { actionsCell, actionsColumn, cell, cellNothing, numberCell, table, tableBody, tableRow } from "../../../lib/ui/data.js";
import { menuItem, moreButton } from "../../../lib/ui/overlay.js";
import { pill } from "../../../lib/ui/status.js";

export const tab = { label: "Agents", order: 55, glyph: "bot" };
export const allowed = (can) => can("agents.create") || can("org.principals.manage");
export const view = "organization.settings";
// An address with ?agent=<id> opened that agent's editor here, which its own page's Setup is now.
export default ({ org, main, can }) => {
  const id = new URLSearchParams(location.search).get("agent");
  return id ? redirect("/" + org.slug + "/agents/" + encodeURIComponent(id) + "/setup", "agent") : showAgents(org, main, can);
};

// grantName names a grant as a list of them does: the role, and the repository it holds it on.
const grantName = (g) => g.repositorySlug ? g.repositorySlug + " · " + g.roleName : g.roleName;
// showAgents lists the organization's agents (Settings · Agents): the model each runs on, marked when the installation's
// catalog lacks it, its cap, the secrets its tasks receive, its grants and its tasks this month, each with a menu, then
// its repositories' agents, which only their files change. It follows the agents and the models while they show, and draws
// itself again once they change, here or elsewhere.
async function showAgents(org, main, can) {
  const path = "/orgs/" + org.slug + "/agents";
  const modelsPath = "/orgs/" + org.slug + "/models";
  const [list, modelList, report] = await Promise.all([readTagged(path), readTagged(modelsPath).catch(() => null), spendReport(org).catch(() => null)]);
  const models = modelList ? modelList.data.models : null;
  const agents = list.data.agents.filter((a) => !a.repositoryID);
  const declared = list.data.agents.filter((a) => a.repositoryID && !a.retiredAt);
  const monthly = new Map((report ? report.agents : []).map((s) => [s.agent.id, s.tasks]));
  const error = failure();
  const row = (a) => tableRow([
    agentCell(org, a, a.description),
    modelCell(models, a),
    numberCell(a.cap ? "$" + a.cap : cellNothing()),
    heldCell(Object.keys(a.secrets).join(", ")),
    cell(a.grants.map(grantName).join(", ") || cellNothing("None")),
    numberCell(report ? String(monthly.get(a.id) || 0) : cellNothing()),
    actionsCell(rowMenu(org, a, can))]);
  const listing = agents.length ? table("Agents", ["Agent", "Model", { name: "Cap per task", number: true }, "Secrets", "Grants", { name: "Tasks", number: true }, actionsColumn], tableBody(agents.map(row)))
    : emptyCard("bot", "No agents yet", "An agent takes the tasks it is given. Make one with New agent.");
  main.replaceChildren(error.el,
    sectionHeader("Agents", "Each agent runs on one model with its own instructions, the secrets it may use, an optional cap, and the grants that say what it may touch.",
      can("agents.create") ? primaryButton("New agent", { glyph: "plus", onclick: () => newAgent(org, can).catch(error.fail) }) : ""),
    listing, ...(declared.length ? repositoryAgents(org, declared, models, report, monthly) : []));
  followLists([[path, list.tag], ...(modelList ? [[modelsPath, modelList.tag]] : [])], () => error.el.isConnected, () => showAgents(org, main, can).catch(error.fail));
}

// modelCell is the model agent a runs on, as a list of agents shows it: Not set without one, and beside a mark when the
// organization's models, which the installation's catalog brings, lack it, as its tasks fail until it gets another.
const modelCell = (models, a) => !a.model ? cell(h("span", { class: "settings-agents-unset" }, "Not set"))
  : inCatalog(models, a) ? heldCell(a.model)
    : heldCell(h("span", { class: "settings-agents-model" }, h("span", {}, a.model), pill("Not in the catalog", { tone: "warning", glyph: "triangle-alert" })));

// repositoryAgents lists the agents the organization's repositories declare (Settings · Agents, Repository agents),
// read-only: the repository of each, linking to it, the model it runs on, marked when models lack it, its image, the
// permissions it declares and its tasks this month, each with a menu.
function repositoryAgents(org, declared, models, report, monthly) {
  const row = (a) => tableRow([
    agentCell(org, a, a.description),
    cell(h("a", { href: base + org.slug + "/" + a.repositorySlug, "data-nav": "" }, a.repositorySlug)),
    a.model ? modelCell(models, a) : heldCell("", "Not set"),
    heldCell(a.image, "The installation's"),
    heldCell(a.permissions.join(", "), "None"),
    numberCell(report ? String(monthly.get(a.id) || 0) : cellNothing()),
    actionsCell(rowMenu(org, a, () => false))]);
  return [sectionHeader("Repository agents", "Declared in each repository's main /cobranch.yaml, and changed only by a push to its main. Each works in its repository alone."),
    table("Repository agents", ["Agent", "Repository", "Model", "Image", "Permissions", { name: "Tasks", number: true }, actionsColumn], tableBody(declared.map(row)))];
}

// rowMenu is an agent's menu: how it is set up, for a viewer who may change it, its page, and Delete, for one who manages
// the organization's principals, unless Cobranch made it; a repository's agent's opens its lines of main's /cobranch.yaml
// instead.
const rowMenu = (org, a, can) => moreButton("More for " + a.name, () => [
  mayEdit(a, can) ? menuItem("Change how it is set up", { glyph: "pencil", href: setupPage(org, a.id), "data-nav": "" }) : null,
  menuItem("Open its page", { glyph: "bot", href: base + org.slug + "/agents/" + a.id, "data-nav": "" }),
  a.repositoryID ? menuItem("Open its lines", { glyph: "file", href: declaredIn(org, a), "data-nav": "" }) : null,
  can("org.principals.manage") && !a.builtIn && !a.repositoryID ? menuItem("Delete " + a.name, { glyph: "trash-2", danger: true, onclick: () => deleteAgent(org, a, () => go("/" + org.slug + "/settings/agents", true)) }) : null]);
