// Artifacts as the Console reads them, wherever it shows them, and what it says of one: its kind, its format and who reads
// it, as the design system names them. Their lists are drawn by lib/artifactlist.js, and one's own page by lib/artifact.js.

import { api } from "./api.js";
import { plural } from "./format.js";
import { readTagged } from "./live.js";
import { base, me } from "./state.js";

// titles are the titles of the artifacts this browser read, by ID, as the last read of each has them.
const titles = new Map();
const keepTitle = (a) => titles.set(a.id, a.title);
// titleOf is the title of the artifact of id, which the breadcrumbs of its page say before the page has read it.
export const titleOf = (id) => titles.get(id) || "Artifact";

// readArtifacts reads the list of artifacts at path in the API as readTagged does, and keeps their titles. Whoever shows
// artifacts reads them with it, or one of them with readArtifact, so that each opens under its title.
export async function readArtifacts(path) {
  const list = await readTagged(path);
  list.data.artifacts.forEach(keepTitle);
  return list;
}

// readArtifact reads the artifact of id in the organization whose slug is orgSlug, and keeps its title.
export async function readArtifact(orgSlug, id) {
  const artifact = await api("GET", "/orgs/" + orgSlug + "/artifacts/" + encodeURIComponent(id));
  keepTitle(artifact);
  return artifact;
}

// kinds are what an artifact is for, each with its word, the word for several, the icon its row leads with and its tone.
export const kinds = {
  document: { word: "Document", many: "Documents", icon: "file", tone: "info" },
  diagram: { word: "Diagram", many: "Diagrams", icon: "git-fork", tone: "warning" },
  report: { word: "Report", many: "Reports", icon: "activity", tone: "success" },
  page: { word: "Page", many: "Pages", icon: "globe", tone: "neutral" },
  file: { word: "File", many: "Files", icon: "file", tone: "neutral" },
};

// formats name the media types a version is written in.
export const formats = { "text/markdown": "Markdown", "image/svg+xml": "SVG", "text/html": "HTML" };

// privateAudience is how a Status word says who reads an artifact that nobody reads past those it is shared with: a private
// one is its owner's alone, until they share it with others.
export const privateAudience = (a) => !isMine(a) ? ["neutral", "users", "Shared with you"]
  : a.grantCount > 1 ? ["neutral", "users", "You and " + plural(a.grantCount - 1, "other")] : ["neutral", "user", "Only you"];

// isMine is whether an artifact is the viewer's own.
export const isMine = (a) => !!me && !!a.owner && a.owner.id === me.id;

// listedOnly is whether the viewer may list an artifact but not open it: such an item holds only its ID, title, kind
// and owner.
export const listedOnly = (a) => !a.permissions || !a.permissions.includes("artifacts.read");

// artifactHref is the Console's page of an artifact, at its version n when given.
export const artifactHref = (org, a, n) => base + org.slug + "/artifacts/" + a.id + (n ? "?version=" + n : "");

// isPublic is whether everyone reads an artifact, signed in or not: its public audience can view it, and repository, the
// repository it is attached to as the viewer read it, is public. A public audience counts for nothing until then.
export const isPublic = (a, repository) => a.publicAccess === "view" && !!repository && repository.visibility === "public";

// updatedLabel is how long ago a moment was, as a list of artifacts says it: 14 minutes ago, yesterday, last week.
export function updatedLabel(at) {
  const words = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const seconds = (new Date(at).getTime() - Date.now()) / 1000;
  const units = [[60, "second"], [60, "minute"], [24, "hour"], [7, "day"], [4.35, "week"], [12, "month"]];
  let n = seconds;
  for (const [size, unit] of units) {
    if (Math.abs(n) < size) return unit === "second" ? "just now" : words.format(Math.round(n), unit);
    n /= size;
  }
  return words.format(Math.round(n), "year");
}

// holdsWords says whether an artifact's title or summary holds words, in either case, as the search of a list asks.
export const holdsWords = (a, words) => [a.title, a.summary || ""].some((text) => text.toLowerCase().includes(words.toLowerCase()));
