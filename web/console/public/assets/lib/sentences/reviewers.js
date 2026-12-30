// What a list of reviewers says of each, an organization's (pages/org/settings/reviewers.js) or a repository's
// (pages/repo/settings/reviewers.js): the pushes it reviews, in which repositories, and what it is told, in a line, and what
// stops when it goes. The API reads patterns as jobs' branches are: * within a name, **
// across them, and a pattern that starts with ! leaves out what the rest of it matches.

import { andList } from "../format.js";
import { takesEverything } from "../reviewerdata.js";
import { firstLine } from "./agents.js";
import { firstOf } from "./words.js";

const orList = (names) => andList(names, " or ");
// takenAndLeft parts patterns in those that name what is taken, none where everything is, and those that name what is left out.
function takenAndLeft(patterns) {
  const all = patterns ?? [], left = all.filter((p) => p.startsWith("!")).map((p) => p.slice(1));
  return { taken: all.includes("**") ? [] : all.filter((p) => !p.startsWith("!")), left };
}

// narrowed says what patterns keep, after word, and what they leave out: any is what they keep where they only leave out.
function narrowed(word, any, patterns) {
  const { taken, left } = takenAndLeft(patterns);
  if (!taken.length) return left.length ? word + " " + any + " but " + orList(left) : "";
  return word + " " + orList(taken) + (left.length ? ", but not " + orList(left) : "");
}

// pushesSaid says which pushes a reviewer of these branches and paths reviews.
function pushesSaid({ branches, paths }) {
  const to = narrowed("to", "any branch", branches), touching = narrowed("that touch", "anything", paths);
  return to || touching ? "Pushes " + [to, touching].filter(Boolean).join(to.includes(", but not ") ? ", " : " ") : "Every push";
}

// named names the repositories that patterns take today, the first few of many.
const named = (slugs) => andList(firstOf(slugs));

// placesSaid says in which repositories a reviewer reviews, by its patterns, and where those don't name them by themselves,
// which they take today, for a viewer who sees them all.
function placesSaid({ repositories, takes }, seesAll) {
  const { taken, left } = takenAndLeft(repositories);
  const places = taken.length ? "in " + andList(taken) + (left.length ? ", but not " + orList(left) : "") : "in every repository" + (left.length ? " but " + andList(left) : "");
  const isNamed = ![...taken, ...left].some((p) => /[*?]/.test(p)) && taken.every((slug) => takes.includes(slug));
  return places + (isNamed || !seesAll ? "" : takes.length ? ", which is " + named(takes) + " today" : ", which is no repository today");
}

// usualLineCount is the most lines of a change that a reviewer reads unless it is told another count, and toldLength how much
// of what it is told a row has room for.
const usualLineCount = 5000, toldLength = 140;
const told = (r) => {
  const line = firstLine(r.instructions);
  return line ? "“" + (line.length > toldLength ? line.slice(0, toldLength).trimEnd() + "…" : line) + "”" : "no instructions beyond its own";
};

// lineOf says which pushes reviewer r reviews, as reviewed has it, and what it is told.
const lineOf = (r, reviewed) => [reviewed, told(r), r.include.length ? "also reads " + andList(r.include) + " of main" : null,
  r.maxDiffLines === usualLineCount ? null : "a change of up to " + r.maxDiffLines.toLocaleString("en") + (r.maxDiffLines === 1 ? " line" : " lines")].filter(Boolean).join(" · ");
// reviewerLine says all that of reviewer r of an organization. seesAll is whether the viewer sees every repository of it: the
// API names, among those that r takes today, only the ones that they read. reviewerHereLine says it of a reviewer in the list
// of one repository, whose own it may be.
export const reviewerLine = (r, seesAll) => lineOf(r, pushesSaid(r) + ", " + placesSaid(r, seesAll));
export const reviewerHereLine = (r) => lineOf(r, pushesSaid(r));

// goneWords says what stops once reviewer r goes, and what stays, with seesAll as reviewerLine takes it.
export function goneWords(r, seesAll) {
  const where = takesEverything(r.repositories) ? "every repository" : seesAll ? named(r.takes) : "the repositories that its patterns take";
  return (seesAll && !r.takes.length ? r.agent.displayName + " reviews nothing today, as its patterns take no repository."
    : r.agent.displayName + " stops reviewing the pushes of " + where + (r.required ? ", and no merge there waits for it" : "") + ".") + " Its reviews so far stay, and so does the agent.";
}
