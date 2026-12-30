// The rows of a list of repositories, an organization's (pages/org/repos.js) and the home's (pages/home.js): each repository
// with its branches on their way to main, a dot each (docs/cobranch/designs/homepage.mdx, "A repository's row"). A list draws
// them from what it read of one: { organization, repository, standing, pushedAt }, with summary in an organization's.

import { h } from "./dom.js";
import { since } from "./format.js";
import { icon } from "./icons.js";
import { branchHref } from "./issues.js";
import { visibilities, visibilityIcon } from "./organization.js";
import { principalFace } from "./principal.js";
import { branchStanding } from "./sentences/person.js";
import { branchCounts, mainStanding, moreBranches, movement } from "./sentences/repositories.js";
import { stopsLine } from "./sentences/stops.js";
import { base } from "./state.js";
import { rail, railRow } from "./ui/data.js";
import { avatarStack } from "./ui/people.js";

// stages are the stops of a branch before main, in their order, each with its word.
const stages = [["push", "Push"], ["checks", "Checks"], ["preview", "Preview"], ["review", "Review"], ["queue", "Queue"]];

// stageNames are the names over an organization's list, main's last.
export const stageNames = () => [...stages.map(([, word]) => word), h("code", {}, "main")];

// stageDotCount is how many dots a stage has room for, and faceCount how many faces the end of a row has.
const stageDotCount = 4, faceCount = 4;

// tileTones are the tones of the repositories' tiles. A repository keeps its own, which its slug picks, so that the eye finds
// it again wherever the list moves it.
const tileTones = ["info", "success", "warning", "ai"];
const tileTone = (slug) => tileTones[[...slug].reduce((sum, letter) => sum + letter.codePointAt(0), 0) % tileTones.length];

// railOf is the Rail of a repository: each branch of its standing that moves, at the stop where it waits, round for a person
// and square for an agent, with why it is there. A stage with more of them than it has room for ends with a link to the rest.
function railOf({ organization, repository, standing }, main, size) {
  const { moving, branches } = standing, branchesHref = base + organization.slug + "/" + repository.slug + "/branches";
  const dotOf = (b) => ({ name: "#" + b.number + " " + b.name, reason: stopsLine(b.stops), tone: branchStanding(b).tone, agent: b.author?.kind === "agent", href: branchHref(organization, repository.slug, b.name), "data-nav": "" });
  const stageOf = ([stop, word]) => {
    const at = moving.filter((b) => b.stops?.at === stop), shownCount = at.length > stageDotCount ? stageDotCount - 1 : at.length, restCount = at.length - shownCount;
    return { name: word, branches: at.slice(0, shownCount).map(dotOf), more: restCount ? { words: "+" + restCount, says: moreBranches(restCount, word, branches.movingCount > moving.length), href: branchesHref } : null };
  };
  return rail("Branches of " + repository.slug + " on their way to main", stages.map(stageOf), main, { size });
}

// markOf is who may read a repository, for a list that has more than the public ones.
const markOf = ({ visibility }) => icon(visibilityIcon(visibility), visibilities[visibility].name);

// partsOf is what the row of a listed repository says wherever it stands.
function partsOf({ organization, repository, standing, summary, pushedAt }, withVisibility) {
  return { glyph: summary?.icon || "folder-git-2", tone: tileTone(repository.slug), title: repository.slug, href: base + organization.slug + "/" + repository.slug,
    mark: withVisibility ? markOf(repository) : null, meta: repository.description, state: mainStanding(standing, summary?.mainStatus), ...movement(standing, pushedAt), "data-key": organization.slug + "/" + repository.slug };
}

// organizationRow is the row of a repository in its organization's list, which main ends: how it stands, how much of it
// moves, and who works on it. A list of public ones alone goes without withVisibility.
export function organizationRow(listed, { withVisibility = true } = {}) {
  const parts = partsOf(listed, withVisibility), { organization, repository, standing, summary, pushedAt } = listed;
  const people = [...standing.people].sort((a, b) => (a.kind === "agent") - (b.kind === "agent")).slice(0, faceCount);
  return railRow({ ...parts, rail: railOf(listed, parts.state, "large"), movingTitle: branchCounts(standing, summary?.readyBranches, pushedAt),
    faces: people.length ? avatarStack("Who works on " + repository.slug, people.map((p) => principalFace(p, { size: 24, org: organization }))) : null });
}

// homeRow is the row of a repository on the home, after its organization's slug, with when it was last pushed to.
export function homeRow(listed, { withVisibility = true } = {}) {
  const { organization, pushedAt } = listed;
  return railRow({ ...partsOf(listed, withVisibility), owner: { words: organization.slug, href: base + organization.slug, title: organization.name }, rail: railOf(listed, null, "small"),
    note: pushedAt ? "Pushed " + since(pushedAt) : null });
}
