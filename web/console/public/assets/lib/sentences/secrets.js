// What a secret's row and its dialogs say of who reads it. A reader is as the API answers one: its kind, its displayName
// and, for one that belongs to a repository (a job, a delivery target, a mirror, some agents), the slug of its repository.

import { andList } from "../format.js";

// namedCount is how many of a repository's jobs are named before they are counted.
const namedCount = 3;

const jobs = (names) => (names.length > namedCount ? names.length + " jobs" : (names.length === 1 ? "Job " : "Jobs ") + andList(names));

// kindWords are what a reader of each kind that always belongs to a repository is, given its names there and of, which says the
// repository: "Jobs build and release of website", "Deliveries of website to production".
const kindWords = {
  job: (names, of) => jobs(names) + of,
  target: (names, of) => "Deliveries" + of + " to " + andList(names),
  mirror: (names, of) => "Mirror" + (names.length === 1 ? "" : "s") + of + " to " + andList(names),
};
// readerKinds are the kinds, in the order that readers are said in.
const readerKinds = [...Object.keys(kindWords), "agent", "user", "api_key"];

// inOrder are readers, kind by kind.
export const inOrder = (readers) => readers.toSorted((a, b) => readerKinds.indexOf(a.kind) - readerKinds.indexOf(b.kind));

// readerWords says who readers are, those of one repository together, whose slug is left out for the one the page is of:
// "Job release of website · Builder". Nobody is no words.
export function readerWords(readers, pageRepository = null) {
  const together = Map.groupBy(inOrder(readers), (r) => (kindWords[r.kind] ? r.kind + " " + (r.repository ?? "") : r));
  return [...together.values()].map((group) => {
    const [{ kind, repository, displayName }] = group, of = repository && repository !== pageRepository ? " of " + repository : "";
    return kindWords[kind] ? kindWords[kind](group.map((r) => r.displayName), of) : displayName + of;
  }).join(" · ");
}

const kindHeadings = { job: "Jobs", target: "Deliveries", mirror: "Mirrors", agent: "Agents", user: "Members", api_key: "API keys" };

// readerHeading is what a reader stands under among all those who may be picked: its kind and, since two repositories may
// name a job, a delivery target or an agent alike, its repository.
export const readerHeading = ({ kind, repository }) => kindHeadings[kind] + (repository ? " of " + repository : "");
