// What a list of agents says of each (pages/org/settings/agents.js): what it thinks with, what a task of it may cost, what it
// may touch and what it receives, and how it stands, in a line. How each is set up is on its own page
// (lib/sentences/agentsetup.js).

import { andList, capitalized } from "../format.js";
import { dollars, inCatalog } from "../modeldata.js";
import { permissionsSaid } from "./agentsetup.js";
import { inFigures } from "./words.js";

// thinking says what agent a thinks with, and what stops it, if anything does: it has no model, the catalog lost the one it
// has, or that one's provider lost the key it pays with. models and providers are the organization's, null where they couldn't
// be read, which stops nothing.
export function thinking(a, models, providers) {
  if (!a.model) return { words: "no model, so it can’t take a task", stop: "No model yet" };
  if (!inCatalog(models, a)) return { words: a.model + " isn’t in the catalog any more, so its tasks fail", stop: "Its model is gone" };
  if (providers?.some((p) => p.name === a.provider && p.broken)) return { words: a.model + " has lost the key it pays with, so its tasks fail", stop: "Its key is gone" };
  return { words: a.model, stop: null };
}

// rolesHeld are the roles that an agent holds, each with where it holds it.
const rolesHeld = (grants) => [...Map.groupBy(grants, (g) => g.roleName)].map(([name, held]) =>
  name + " in " + andList([...held.filter((g) => !g.repositorySlug).map(() => "the organization"), ...held.filter((g) => g.repositorySlug).map((g) => g.repositorySlug)]));

// costs is what one task of agent a may cost, left out for one that takes none and has no cap.
const costs = (a) => (a.cap ? dollars(a.cap) + " a task" : a.model ? "no cap" : null);

// agentLine says all that of one of the organization's agents, and repositoryAgentLine of one that a repository declares, whose
// permissions, named by labels, its file gives it there alone.
export function agentLine(a, { models, providers }) {
  const secretCount = Object.keys(a.secrets).length, { words } = thinking(a, models, providers);
  return [a.model ? words : capitalized(words), costs(a), ...(a.grants.length ? rolesHeld(a.grants) : ["no role, so its tasks may touch nothing"]),
    secretCount ? inFigures(secretCount, "secret") : null].filter(Boolean).join(" · ");
}
export const repositoryAgentLine = (a, { models, providers, labels }) => [a.repositorySlug, thinking(a, models, providers).words, a.image ? "in the image " + a.image : null,
  a.permissions?.length ? "may " + permissionsSaid(a.permissions, labels) : "may do nothing there"].filter(Boolean).join(" · ");

// tasksWords says how many tasks an agent was given this month.
export const tasksWords = (count) => (count ? inFigures(count, "task") : "No tasks") + " this month";
