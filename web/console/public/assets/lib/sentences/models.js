// What Settings · Models says (pages/org/settings/models.js): of a provider, the key it is on, how many models it brings and
// what goes with it, and of a model, who thinks with it and what a million of its tokens cost.

import { andParts } from "../format.js";
import { dollars, providerName } from "../modeldata.js";
import { firstOf, inFigures, opening } from "./words.js";

// modelsOf are the models of provider p, and agentsOf the agents that think with any of models.
const modelsOf = (p, models) => models.filter((m) => m.provider === p.name);
const agentsOf = (models) => new Set(models.flatMap((m) => m.agents.map((a) => a.id)));

// providerLine says which key provider p is on, where the reader may know, and how many of models it brings; or, once its key
// is gone, whose tasks fail.
export function providerLine(p, models) {
  const its = modelsOf(p, models), agentCount = agentsOf(its).size;
  const key = p.broken ? "Its secret was deleted" + (agentCount ? ", so the tasks of " + inFigures(agentCount, "agent") + " fail" : "") : p.secretName ? "On the key " + p.secretName : "On a key you don’t manage";
  return key + " · " + inFigures(its.length, "model");
}

// kept is why provider p can't be removed, or null when it can: agents think with its models.
export function kept(p, models) {
  const { size: count } = agentsOf(modelsOf(p, models));
  return count ? opening(count, "agent") + (count === 1 ? " thinks with its models. Give it another first." : " think with its models. Give them another first.") : null;
}

// goneWords says what goes with provider p, and what stays.
export function goneWords(p, models) {
  const count = modelsOf(p, models).length;
  return (count ? "Its " + inFigures(count, "model") + (count === 1 ? " goes with it, and no agent can pick it." : " go with it, and no agent can pick them.") : "No agent thinks with its models.") + (p.broken ? "" : " The key stays among the organization’s secrets.");
}

// modelLine says of model m its provider, where withProvider asks for it, the agents that think with it, each as nameOf draws
// one, and what a million tokens read, read again from its provider's cache, and written cost. Its parts are words and what
// nameOf answers. A model that the catalog no longer lists stays only while an agent thinks with it.
export function modelLine(m, { withProvider = false, nameOf = (a) => a.displayName } = {}) {
  const agents = m.agents.length ? andParts(firstOf(m.agents.map(nameOf))) : ["No agent"];
  return [withProvider ? providerName(m.provider) + " · " : "", ...agents, m.listed ? "" : m.agents.length ? ", and no other agent can pick it" : " can pick it",
    " · " + dollars(m.inputPrice) + " in, " + dollars(m.cacheReadPrice) + " cached, " + dollars(m.outputPrice) + " out"].filter(Boolean);
}
