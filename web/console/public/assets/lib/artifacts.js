// Artifacts as the Console reads them, wherever it shows them, and as it draws them on the organization's Artifacts
// page, a repository's Artifacts tab and an artifact's own page (pages/org/artifacts.js, pages/repo/artifacts.js): their
// kinds, formats and audiences as the design system names them, the cells of their tables, and the menus that filter
// those.

import { api } from "./api.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { readTagged } from "./live.js";
import { popover } from "./menu.js";
import { principalParts } from "./principal.js";
import { visibilityPill } from "./organization.js";
import { base, me } from "./state.js";
import { secondaryButton } from "./ui/actions.js";
import { cell, cellLed, cellLines, cellNothing } from "./ui/data.js";
import { statusWord } from "./ui/status.js";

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

// kinds are what an artifact is for, each with its word and the icon its row leads with (Figma "Repository ·
// Artifacts").
export const kinds = {
  document: { word: "Document", icon: "file" },
  diagram: { word: "Diagram", icon: "git-fork" },
  report: { word: "Report", icon: "activity" },
  page: { word: "Page", icon: "globe" },
  file: { word: "File", icon: "file" },
};

// formats name the media types a version is written in.
export const formats = { "text/markdown": "Markdown", "image/svg+xml": "SVG", "text/html": "HTML" };

// audiences are an artifact's widest audience, the organization's readers or its repository's, as the Status word of its
// list's Access column says it.
const audiences = { organization: ["success", "building-2", "Organization"], repository: ["info", "folder-git-2", "Repository"] };
// privateAudience is how the Status word says it of an artifact that nobody reads past those it is shared with: a private
// one is its owner's alone.
export const privateAudience = (a) => a.audience === "private" && me && a.owner && a.owner.id === me.id ? ["neutral", "user", "Only you"] : ["neutral", "users", "Shared with you"];

// listedOnly is whether the viewer may list an artifact but not open it: such an item holds only its ID, title, kind
// and owner.
export const listedOnly = (a) => !a.permissions || !a.permissions.includes("artifacts.read");

// artifactHref is the Console's page of an artifact, at its version n when given.
export const artifactHref = (org, a, n) => base + org.slug + "/artifacts/" + a.id + (n ? "?version=" + n : "");

// audienceWord is an artifact's widest audience as a Status word.
function audienceWord(a) {
  if (listedOnly(a)) return statusWord("neutral", "lock", "Listed", { title: "You may see that it exists, not open it" });
  return statusWord(...(audiences[a.audience] || privateAudience(a)));
}

// isPublic is whether everyone reads an artifact, signed in or not: its public audience can view it, and repository, the
// repository it is attached to as the viewer read it, is public. A public audience counts for nothing until then.
export const isPublic = (a, repository) => a.publicAccess === "view" && !!repository && repository.visibility === "public";

// accessCell is an artifact's row's Access cell: its widest audience, then the Public pill while
// everyone reads it (isPublic); a visitor, who lists only what everyone reads, sees the pill alone.
export const accessCell = (a, repository, visitor) => cell(h("div", { class: "artifact-access" }, visitor ? null : audienceWord(a),
  visitor || isPublic(a, repository) ? visibilityPill("public") : null));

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

// whence is where an agent wrote an artifact: its task's number and the branch it came from, such as "#16 on
// feature/push-worker"; empty when it names neither.
export const whence = (a) => [a.taskNumber ? "#" + a.taskNumber : null, a.branch ? "on " + a.branch : null].filter(Boolean).join(" ");

// producer is who wrote an artifact, as its row's Generated by says it (Principal): the agent, linking to its page in
// org, or the person, over where it was written; for one the viewer may only list, whose writer it doesn't
// hold, its owner.
export function producer(org, a) {
  const by = a.agent || a.createdBy || (listedOnly(a) ? a.owner : null);
  if (!by) return cellNothing(listedOnly(a) ? undefined : "Someone since gone");
  const who = principalParts(by, { agent: !!a.agent, org });
  return cellLed(who.avatar, cellLines(who.name, whence(a)));
}

// nameCell is an artifact's row's first cell: the icon it leads with, its title, which opens it unless the viewer may
// only list it, and the line under it.
export function nameCell(org, a, glyph, under) {
  const title = listedOnly(a) ? h("span", {}, a.title) : h("a", { href: artifactHref(org, a), "data-nav": "" }, a.title);
  return cell(cellLed(icon(glyph), cellLines(title, listedOnly(a) ? "Shared for listing only" : under)));
}

// choice is one of a filter menu's items: its word, checked when it is the one chosen.
const choice = (word, checked, pick, lead = null) => h("button", { class: "menu-item", type: "button", role: "menuitemradio", "aria-checked": String(checked), onclick: pick },
  lead, h("span", {}, word));

// filterMenu is a filter of a list as a button, led by glyph's icon when given, that opens a menu of its options
// ({ value, word, lead }), the one the page's query names under name checked: the button says label until one is
// chosen, then the option's word, and picking one opens the list again at go(query).
export function filterMenu(name, glyph, label, options, go) {
  const query = new URLSearchParams(location.search);
  const current = query.get(name) || "";
  const chosen = options.find((o) => o.value === current);
  const button = secondaryButton(chosen && current ? chosen.word : label, { glyph, menu: true });
  button.addEventListener("click", () => popover(button, "start", (close) => options.map((o) => o.divider ? h("hr", { class: "menu-divider" })
    : choice(o.word, o.value === current, () => {
      close();
      if (o.value) query.set(name, o.value);
      else query.delete(name);
      go(query);
    }, o.lead))));
  return button;
}

// kindOptions are the kinds as a filter's options, after any kind.
export const kindOptions = (any) => [{ value: "", word: any }, ...Object.entries(kinds).map(([value, k]) => ({ value, word: k.word, lead: icon(k.icon) }))];

// holdsWords says whether an artifact's title or summary holds words, in either case, as the search of a list asks.
export const holdsWords = (a, words) => [a.title, a.summary || ""].some((text) => text.toLowerCase().includes(words.toLowerCase()));
