// What the Access of a repository's settings says of who holds a role that reaches it (pages/repo/settings/access.js), as the
// API answers one: its kind, and its grants, each a role, how it reaches the repository and since when.

import { andList, sinceDay } from "../format.js";

// givenHere is whether a grant is one on the repository itself, rather than a role at its organization, which reaches every
// repository of it.
export const givenHere = (grant) => grant.through === "repository";

// kindWords are what a holder of each kind is, but a person, who needs no saying. An agent is said by whose it is.
const kindWords = { api_key: "an API key", job: "a job of this repository", target: "a delivery target of this repository", mirror: "a mirror of this repository" };

const namesOf = (grants) => andList(grants.map((grant) => grant.role.name));
// firstOf is since when the oldest of grants is held.
const firstOf = (grants) => grants.map((grant) => grant.since).toSorted((a, b) => new Date(a) - new Date(b))[0];
const monthOf = (at) => new Date(at).toLocaleDateString(undefined, { month: "short", year: "numeric" });

// accessWords says since when who holds a role here, what they are where that isn't a person, and what they hold at the
// organization called orgName, or that this is all they hold: "Since Dec 12 · Developer at Acme too", "Through Acme: Owner,
// since Sep 2026". isOwnAgent is whether the repository's own file declares them.
export function accessWords({ kind, grants }, orgName, isOwnAgent, now) {
  const [here, there] = [grants.filter(givenHere), grants.filter((grant) => !givenHere(grant))];
  const what = kind === "agent" ? "an agent of " + (isOwnAgent ? "this repository" : orgName) : kindWords[kind];
  const said = here.length ? ["Since " + sinceDay(firstOf(here), now), what, there.length ? namesOf(there) + " at " + orgName + " too" : null]
    : ["Through " + orgName + ": " + namesOf(there) + ", since " + monthOf(firstOf(there)), what];
  return said.filter(Boolean).join(" · ");
}
