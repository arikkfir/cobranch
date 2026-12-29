// What the pages that list artifacts open with (lib/ui/containers.js hero): each function answers the sentence that says
// how things stand, then the rest of it.

import { capitalized, fromNow } from "../format.js";
import { inWords, opening } from "./words.js";

const week = 7 * 24 * 60 * 60 * 1000;

// writers says who wrote artifacts, people, agents or both. One that the viewer may only list doesn't say its writer, nor
// does one whose writer is gone, so with one of those it says nothing, unless the others already have both.
function writers(artifacts) {
  const byAgent = artifacts.some((a) => a.agent), byPerson = artifacts.some((a) => !a.agent && a.createdBy);
  if (byAgent && byPerson) return " by people and agents";
  if (!artifacts.every((a) => a.agent || a.createdBy)) return "";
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
