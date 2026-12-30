// What Settings · Models says (pages/org/settings/models.js): of a provider, the key it is on, how many models it brings and
// what goes with it, of a model, who thinks with it and what a million of its tokens cost, and of written overviews, where the
// code goes.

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

// overviewsWords says of the overviews that Cobranch writes, on or not, for the organization of that name: rest, what follows
// the word that turns them on or off; sent, what stands before the provider's name, between it and the default model's, and
// after that; and foot, what is never sent and where the cost shows.
export function overviewsWords(isOn, orgName) {
  const sent = [(isOn ? "It sends" : "Turned on, it sends") + " parts of their code to ", ", whose ", " is your default model."];
  return isOn ? { rest: " an overview for each repository without a README.", sent, foot: "A file that seems to hold a secret is never sent. What the writing costs shows in the month in numbers, as " + orgName + "’s own." }
    : { rest: " overviews. A repository without a README opens on its files.", sent, foot: "Nothing is sent while it is off." };
}

// stopWords says what turning written overviews off does, given the default model, if any.
export const stopWords = (model) => "Cobranch sends no more code" + (model ? " to " + providerName(model.provider) : "") + ", and deletes the overviews it wrote. Those repositories open on their files.";
