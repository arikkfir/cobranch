// How an agent is set up (lib/agentpage.js), at /<organization>/agents/<agent ID>/setup: what it runs on and as, what it may
// spend, its instructions, and who made it or which file declares it, with the way to change it.

import { declaredIn, dollars, editorPage, mayEdit, providerName } from "./agent.js";
import { api } from "./api.js";
import { h } from "./dom.js";
import { ago } from "./format.js";
import { inCatalog } from "./modeldata.js";
import { principal } from "./principal.js";
import { link, secondaryButton } from "./ui/actions.js";
import { card, fact, factsOf, notice } from "./ui/containers.js";
import { statusWord } from "./ui/status.js";

// setupPart draws the part of page, which lib/agentpage.js read, with the providers and the models of the organization.
export async function setupPart({ org, can, agent }) {
  const [providers, models] = await Promise.all([api("GET", "/orgs/" + org.slug + "/model-providers").then((d) => d.modelProviders, () => []), api("GET", "/orgs/" + org.slug + "/models").then((d) => d.models, () => null)]);
  const change = agent.repositoryID ? secondaryButton("Open /cobranch.yaml", { size: "m", glyph: "file", href: declaredIn(org, agent), "data-nav": "" })
    : mayEdit(agent, can) ? secondaryButton("Edit", { size: "m", glyph: "pencil", href: editorPage(org, agent), "data-nav": "" }) : null;
  return h("div", { class: "agent-column" }, inCatalog(models, agent) ? null : notice("warning", "Its model is gone", "The installation\u2019s catalog no longer has " + agent.model + ", so its tasks fail until it has another."),
    card({ title: "How " + agent.name + " is set up", actions: change }, factsOf(factsAbout(org, agent, providers))));
}

// factsAbout are what agent runs on and as.
function factsAbout(org, agent, providers) {
  const provider = providers.find((p) => p.name === agent.provider), secrets = Object.keys(agent.secrets ?? {});
  const key = !provider ? null : provider.broken ? statusWord("danger", "circle-alert", "Its key is gone") : provider.secretName || "A secret you don\u2019t manage";
  const origin = agent.retiredAt ? ["The file no longer declares it, since ", ago(agent.retiredAt)] : agent.repositoryID ? ["Declared by ", link("/cobranch.yaml", declaredIn(org, agent), { "data-nav": "" }), " on main of " + agent.repositorySlug]
    : agent.builtIn ? "Built in" : agent.createdBy ? [principal(agent.createdBy), " " + ago(agent.createdAt)] : null;
  return [fact("Model", agent.model || (agent.retiredAt ? "None while retired" : "Not set"), { code: !!agent.model }), agent.provider ? fact("Provider", providerName(agent.provider)) : null,
    key ? fact("Provider key", key, { code: !provider.broken && !!provider.secretName }) : null, agent.image || agent.repositoryID ? fact("Image", agent.image || "The installation\u2019s", { code: !!agent.image }) : null,
    agent.permissions ? fact("Permissions", agent.permissions.length ? agent.permissions.join(", ") : "None", { code: agent.permissions.length > 0 }) : null, fact("Secrets", secrets.length ? secrets.join(", ") : "None", { code: secrets.length > 0 }),
    fact("Spend cap", agent.cap ? dollars(agent.cap) + " a task" : "None"), fact("Acts as", "Whoever gave it the task, and never more than they may"), fact("Instructions", h("div", { class: "agent-instructions" }, agent.instructions || "None")), origin ? fact("Made by", origin) : null];
}
