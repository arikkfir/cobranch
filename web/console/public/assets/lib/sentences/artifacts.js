// What the pages of artifacts say: what a list opens with (lib/ui/containers.js hero), where each function answers the
// sentence that says how things stand, then the rest of it, and what one's own page says of its versions.

import { andList, capitalized, fromNow, plural, whenExactly } from "../format.js";
import { shownPrincipal } from "../principaldata.js";
import { countOf, inWords, opening } from "./words.js";

const week = 7 * 24 * 60 * 60 * 1000;

// writers says who wrote artifacts: people, agents or both. It says nothing where one of them is by neither, such as an
// API key's, or doesn't say its writer: one that the viewer may only list, or whose writer is gone.
function writers(artifacts) {
  const kinds = new Set(artifacts.map((a) => (a.agent ? "agent" : a.createdBy && shownPrincipal(a.createdBy).kind)));
  const byAgent = kinds.delete("agent"), byPerson = kinds.delete("person");
  if (kinds.size) return "";
  if (byAgent && byPerson) return " by people and agents";
  if (artifacts.length === 1) return byAgent ? " by an agent" : " by a person";
  return byAgent ? " by agents" : " by people";
}

// news says how many of artifacts are new this week, or else when the last of them changed. Those that the viewer may
// only list say neither.
function news(artifacts) {
  const dated = artifacts.filter((a) => a.createdAt);
  if (!dated.length) return artifacts.length === 1 ? "You may see that it exists, not open it." : "You may see that they exist, not open them.";
  const newCount = dated.filter((a) => Date.now() - Date.parse(a.createdAt) < week).length;
  if (artifacts.length === 1) return newCount ? "It is new this week." : "It last changed " + fromNow(artifacts[0].updatedAt) + ".";
  if (newCount === artifacts.length) return "All are new this week.";
  if (newCount) return capitalized(inWords(newCount)) + (newCount === 1 ? " is" : " are") + " new this week.";
  return "The last change was " + fromNow(dated.map((a) => a.updatedAt).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1)) + ".";
}

// organizationArtifacts is what an organization's Artifacts opens with, for artifacts, every one of them that the viewer
// may list. A visitor lists the public ones alone.
export function organizationArtifacts(artifacts, { visitor = false } = {}) {
  if (!artifacts.length) {
    return visitor ? ["No public artifacts.", "What people and agents write shows here once it is made public."]
      : ["No artifacts yet.", "Ask an agent in a conversation for a document, a diagram, a report or a page, and it shows here."];
  }
  return [opening(artifacts.length, visitor ? "public artifact" : "artifact") + writers(artifacts) + ".", news(artifacts)];
}

// repositoryArtifacts is what a repository's Artifacts opens with, for the count of them that the viewer may list.
export function repositoryArtifacts(count, { visitor = false } = {}) {
  if (!count) {
    return visitor ? ["No public artifacts live with this repository.", "What people and agents write about it shows here once it is made public."]
      : ["No artifacts live with this repository yet.", "Ask an agent for a document, a diagram, a report or a page about it, and it shows here."];
  }
  return [opening(count, visitor ? "public artifact" : "artifact") + (count === 1 ? " lives" : " live") + " with this repository.",
    count === 1 ? "It keeps each of its versions." : "People and agents write them, and each keeps its versions."];
}

// reads are what noMatch says of who reads what a filter looks for, by the audience that the filter names.
const reads = { public: " that everyone reads", organization: " that the organization reads", repository: " that its repository\u2019s readers read", private: " kept to you or shared with you" };

// noMatch is what a list of artifacts says when its filters leave none: what they look for, such as a report (kind), by an
// agent, of the viewer's own, in a repository, with the audience that reads it, and the words it holds.
export function noMatch({ kind = "artifact", byAgents, mine, repositoryName, audience, words }) {
  const sought = kind + (mine ? " of yours" : "") + (byAgents ? " by an agent" : "") + (repositoryName ? " in " + repositoryName : words ? "" : " here") + (reads[audience] || "");
  return words ? "No " + sought + " says \u201c" + words + "\u201d." : "There is no " + sought + ".";
}

// readerCounts says how many people and agents read an artifact, "6 people and 4 agents", and nothing of none.
export const readerCounts = (personCount, agentCount) => andList([personCount ? personCount + (personCount === 1 ? " person" : " people") : null, agentCount ? plural(agentCount, "agent") : null].filter(Boolean));

// versionName is what a version of an artifact is called: why it was written, where that was said, or its number.
export const versionName = (v) => v.note || "Version " + v.number;

// olderVersion is what an artifact's page says over a version of it that isn't its newest, of number head.
export const olderVersion = (v, head) => "This is version " + v.number + ", written " + (v.author ? "by " + v.author.displayName + " " : "") + "on " + whenExactly(v.createdAt) + ". The artifact shows version " + head + ".";

// deletion is what goes with an artifact that has versionCount versions.
export const deletion = (versionCount) => (versionCount === 1 ? "It goes" : "Its " + countOf(versionCount, "version") + " go") + " for everyone it is shared with, and links to it stop working. This can\u2019t be undone.";
