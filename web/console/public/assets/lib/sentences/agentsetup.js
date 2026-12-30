// What an agent's Setup says of it (lib/agentsetup.js), in parts where its page draws words of its own among them: what its
// roles let it do and where, what a repository's agent may do there, and the secrets its tasks receive. Each function takes
// what draws such a word, and answers it as it is by default.

import { andList } from "../format.js";

const same = (words) => words;

// listed is names as a sentence lists them, as andList does, each a part of its own.
const listed = (names) => names.flatMap((name, i) => (i ? [i === names.length - 1 ? " and " : ", ", name] : [name]));

// rolesSaid says what grants, the roles that an agent holds, let it do, a role at a time: those on repositories first, each
// with the repositories it holds it on, then those in the whole organization.
export function rolesSaid(grants, { role = same, place = same } = {}) {
  const inOrder = [...grants.filter((g) => g.repositorySlug), ...grants.filter((g) => !g.repositorySlug)];
  const byRole = [...Map.groupBy(inOrder, (g) => g.roleName)];
  return byRole.flatMap(([name, held], i) => [i ? (i === byRole.length - 1 ? ", and " : ", ") : "", /^[aeiou]/i.test(name) ? "an " : "a ", role(name), i ? " in " : " may in ",
    ...listed(held.map((g) => (g.repositorySlug ? place(g.repositorySlug) : "the whole organization")))]).filter(Boolean);
}

// permissionsSaid is what permissions, of labels, let an agent do, as people read them, in one clause.
export const permissionsSaid = (permissions, labels) => andList(permissions.map((id) => {
  const label = labels.find((p) => p.id === id)?.label;
  return label ? label.charAt(0).toLowerCase() + label.slice(1) : id;
}));

// secretsSaid says which secrets an agent's tasks receive, by the variables they go in.
export const secretsSaid = (names, secret = same) => (names.length ? [names.length === 1 ? "the secret " : "the secrets ", ...listed(names.map(secret)), names.length === 1 ? ", and no other" : ", and no others"] : [secret("no secrets")]);
