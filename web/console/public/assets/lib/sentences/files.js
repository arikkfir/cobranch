// What a file's page says (pages/repo/blob.js): what it opens with (lib/ui/containers.js hero), what its Tiles say under
// their names, how its commits came in, and the lines that its reader picked.

import { fromNow, plural, subject } from "../format.js";

// summaryOf is what commit's title says it does, without the type and the scope that Conventional Commits puts before it.
export const summaryOf = ({ message }) => subject(message).replace(/^[a-z]+(\([^)]*\))?!?:\s+(?=\S)/, "");

// closed is words as a sentence ends.
export const closed = (words) => (/[.!?…]$/.test(words) ? words : words + ".");

// fileKind is what a file is, in a few words: how many lines of its language, or what stands in their place. lineCount is
// none for a file whose lines don't show, language is its name, and size how large the file is.
export function fileKind({ lineCount, language, size, isPicture = false, isLink = false }) {
  if (isLink) return "A link to another file";
  if (isPicture) return "A picture, " + size;
  if (lineCount === undefined) return size + (language ? " of " + language : "");
  return lineCount ? plural(lineCount, "line") + (language ? " of " + language : "") : "Empty";
}

// fileChanged is what the page of the file called name opens with: when it changed last, then who did that and what
// their commit says; or its name and what it is, as fileKind says it, where its commits aren't known.
export function fileChanged(name, commit, kind) {
  if (!commit) return [closed(name), closed(kind)];
  const { author } = commit;
  return [name + " changed " + closed(fromNow(author.at)), closed((author.principal?.displayName ?? author.name) + ": " + summaryOf(commit))];
}

// commitNote is what follows the branch that brought a commit, or stands alone for a commit that no branch did: whether
// the file began with it, and whether other commits replaced each of its lines since.
export function commitNote({ isFirst = false, isReplaced = false }, isOfBranch) {
  const began = !isFirst ? "" : isOfBranch ? ", where the file began" : "Where the file began";
  if (!isReplaced) return began;
  return began + (began || isOfBranch ? ". " : "") + "Its lines were replaced since";
}

// lineRange names the lines from one to another: line 13, or lines 13 to 15.
export const lineRange = ([from, to]) => (from === to ? "line " + from : "lines " + from + " to " + to);

// linesLeft says how many of a file's lines the commit its reader picked brought, of those that are still there.
export const linesLeft = (count) => (count ? plural(count, "line") + " came with it" : "None of its lines are left");
