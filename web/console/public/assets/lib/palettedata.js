// What the palette finds by name, in which order, and what it says of what it doesn't show (lib/palette.js). It is asked
// for names alone: no code, message or log is searched.
//
// A thing to jump to is { kind, key, name, aliases, href, isHere, visitRank }, with what else its row draws: kind is one of
// kindNames, aliases are the other names it goes by, isHere is whether it is what the page on screen is in, and visitRank
// is its place among those the viewer opened last, 0 the last, or undefined.
//
// An agent to give work to is such a thing too, of kind work, with isBusy, whether a task of its is queued, runs or waits,
// where that is known, cap, the most that a task of its may spend, if it has one, repositoryID, the one repository that it
// works in, if it is a repository's, and title, the title of the task that its row gives it, or "".
//
// It draws nothing, so its tests run in Node (web/console/tests/palettedata.test.js).

import { opening } from "./sentences/words.js";

// kindNames are the kinds of what can be jumped to, each by the word that says it, and kindOrder the order that breaks a tie
// between those found by name alone.
export const kindNames = { branch: "Branch", repository: "Repository", view: "View", agent: "Agent", artifact: "Artifact", issue: "Issue", epic: "Epic" };
const kindOrder = ["branch", "repository", "view", "agent", "artifact"];

// rowCount is how many rows show at most, kindRowCount how many of one kind while another has some too, and sureRowCount how
// many of the names show before the issues have come, which go under them: no row moves as they come.
const rowCount = 8, kindRowCount = 4, sureRowCount = 5;
const workRowCount = 3; // how many agents to give work to show at most

// wordsOf are the words typed, as they are looked for: in lower case.
export const wordsOf = (typed) => typed.toLowerCase().split(/\s+/).filter(Boolean);

// keyOf tells a thing from every other, of its kind or of another.
export const keyOf = ({ kind, key }) => kind + " " + key;

// isIdentifier is whether what is typed is the identifier of an issue, whole: ACME-42, where issueKey is ACME. A visitor,
// who isn't told the organization's key, may mean any.
export const isIdentifier = (typed, issueKey = "[a-z][a-z0-9]{0,9}") => new RegExp(`^${issueKey}-[1-9][0-9]*$`, "i").test(typed.trim());

// startsWord is whether a word of name starts with word.
function startsWord(name, word) {
  for (let at = name.indexOf(word); at >= 0; at = name.indexOf(word, at + 1)) if (at === 0 || !/[\p{L}\p{N}]/u.test(name[at - 1])) return true;
  return false;
}

// distanceOf is how far a thing's names are from words, all of those typed: 0 for a name typed whole, 1 for one that starts
// with them, 2 where each starts a word of its names, 3 where its names only hold them, and null where one is in none.
export function distanceOf({ name, aliases = [] }, words) {
  const names = [name, ...aliases].map((one) => one.toLowerCase()), typed = words.join(" ");
  if (!words.every((word) => names.some((one) => one.includes(word)))) return null;
  if (names.includes(typed)) return 0;
  if (names.some((one) => one.startsWith(typed))) return 1;
  return words.every((word) => names.some((one) => startsWord(one, word))) ? 2 : 3;
}

// isMeant is whether thing is what an Enter pressed before it came can have meant: its names hold every word typed, and an
// identifier typed whole is one of them, so that no other issue that only mentions it will do. Nor will anything but an
// issue or an epic, where the organization's key is known.
export function isMeant(thing, typed, issueKey) {
  const distance = distanceOf(thing, wordsOf(typed));
  return isIdentifier(typed, issueKey) ? distance === 0 && (!issueKey || ["issue", "epic"].includes(thing.kind)) : distance !== null;
}

// visitRank is a thing's place among those opened last, after all of them for one that wasn't.
const visitRank = (thing) => thing.visitRank ?? Infinity;

// nearest are those of things whose names hold every word typed, the nearest first: among as near ones what the page on screen
// is in, then what the viewer opened last, then by kind, and then as they were given.
function nearest(things, words) {
  return things.map((thing) => ({ thing, distance: distanceOf(thing, words) })).filter(({ distance }) => distance !== null).sort((a, b) =>
    a.distance - b.distance || Number(!!b.thing.isHere) - Number(!!a.thing.isHere) || (visitRank(a.thing) - visitRank(b.thing) || 0)
    || kindOrder.indexOf(a.thing.kind) - kindOrder.indexOf(b.thing.kind)).map(({ thing }) => thing);
}

// capped are the first of things, at most kindRowCount of a kind where there are others to show, as hasOthers says or
// they do themselves.
function capped(things, hasOthers) {
  const counts = new Map(), isMixed = hasOthers || new Set(things.map(({ kind }) => kind)).size > 1;
  return things.filter(({ kind }) => {
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    return !isMixed || counts.get(kind) <= kindRowCount;
  }).slice(0, rowCount);
}

// nearestIssues are the issues that the API found, those whose identifier or title holds what is typed first: it looks in
// their descriptions too. One whose identifier is typed whole comes before all.
function nearestIssues(issues, words) {
  const near = nearest(issues, words);
  return [...near, ...issues.filter((issue) => !near.includes(issue))];
}

// stillFound are those of issues, found for words typed before, that what is typed now finds by their names too: they stay
// while the API looks again.
export const stillFound = (issues, typed) => issues.filter((issue) => distanceOf(issue, wordsOf(typed)) !== null);

// inPlace are rows with those that show already (shown) where they are, each as it is by now, and the others under them, as
// far as there is room, for count of them: no row moves under a hand as others come.
export function inPlace(rows, shown, count = rowCount) {
  const byKey = new Map(rows.map((row) => [keyOf(row), row])), shownKeys = new Set(shown.map(keyOf));
  return [...shown.map((row) => byKey.get(keyOf(row)) ?? row), ...rows.filter((row) => !shownKeys.has(keyOf(row)))].slice(0, count);
}

// jumpRows are the rows for what is typed: of things by their names, then the issues that the API found, or found so far
// while it is still looking (isSearching). Those that show for it already (shown) stay where they are. An issue whose
// identifier is typed whole comes first of all, unless the viewer moved among the rows already (isMoved).
export function jumpRows(things, typed, { issueKey, issues = [], isSearching = false, isMoved = false, shown = [] } = {}) {
  const words = wordsOf(typed), named = capped(nearest(things, words), isSearching || issues.length > 0), found = nearestIssues(issues, words);
  const sure = Math.min(named.length, sureRowCount), shownIssues = found.slice(0, sure ? Math.min(kindRowCount, rowCount - sure) : rowCount);
  const rows = inPlace([...named.slice(0, isSearching ? sure : rowCount - shownIssues.length), ...shownIssues], shown);
  const meant = isIdentifier(typed, issueKey) && !isMoved && shownIssues.find((issue) => isMeant(issue, typed, issueKey));
  return meant ? [meant, ...rows.filter((row) => row !== meant)].slice(0, rowCount) : rows;
}

// latelyRows are the rows before a word is typed: the branches that changed last of the repository on screen, but main,
// then the issues, the agents and the artifacts that the viewer opened or that changed last, without the page at pathname,
// which they are on; or else the repositories. Each list is in its own order.
export function latelyRows({ branches = [], issues = [], agents = [], artifacts = [], repositories = [] }, pathname) {
  const others = (list, count) => list.filter(({ href }) => href !== pathname).slice(0, count);
  const changed = branches.filter(({ name }) => name !== "main").toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const rows = [...others(changed, 3), ...others(issues, 2), ...others(agents, 2), ...others(artifacts, 2)].slice(0, rowCount);
  return rows.length ? rows : others(repositories, rowCount);
}

// workRows are the rows of Give work for what is typed, of agents, those that can take a task. One whose name is typed is
// given a task of no title yet, and so are the first before a word is typed. What names nothing (hasNames), once the
// issues have come, is a task's title, as more words than one always are, but for an issue's identifier. The first are
// those that are free, then those that the viewer opened last, without those that work in another repository than that
// of repositoryID, on whose pages the viewer is. Those that show for it already (shown) stay where they are.
export function workRows(agents, typed, { issueKey, repositoryID, hasNames = false, isSearching = false, shown = [] } = {}) {
  const words = wordsOf(typed), rowsOf = (list, title) => inPlace(list.slice(0, workRowCount).map((agent) => ({ ...agent, kind: "work", title })), shown, workRowCount);
  const named = words.length ? nearest(agents, words).filter((agent) => distanceOf(agent, words) < 3) : [];
  if (named.length) return rowsOf(named, "");
  if (isIdentifier(typed, issueKey) || (words.length === 1 && (hasNames || isSearching))) return rowsOf([], "");
  const free = agents.filter((agent) => !agent.repositoryID || !repositoryID || agent.repositoryID === repositoryID)
    .toSorted((a, b) => Number(!!a.isBusy) - Number(!!b.isBusy) || visitRank(a) - visitRank(b) || 0);
  return rowsOf(free, typed.trim());
}

// inOneList says names as a sentence does: "the agents, the artifacts and the views".
const inOneList = (names) => [names.slice(0, -1).join(", "), names.at(-1)].filter(Boolean).join(" and ");

// notesOf are what the palette says under its rows: of the lists it couldn't read (unread, by their names), and that it is
// still reading, that the issues are still on their way, or that nothing has the name typed, never before it knows.
export function notesOf({ typed, hasRows, unread = [], isReading, isSearching }) {
  const failed = unread.length ? "Couldn’t read " + inOneList(unread.map((name) => "the " + name)) + "." : null;
  const nothing = typed.trim() ? `Nothing here is called “${typed.trim()}”. Jump to finds names, not code, messages or logs.` : "Nothing here yet. Type a name to jump to it.";
  return [failed, isReading && !hasRows ? "Reading…" : isSearching ? "Searching issues…" : hasRows || isReading ? null : nothing].filter(Boolean);
}

// saidOf is what a screen reader hears once the typing rests: how many rows there are, the notes under them, and how many
// agents there are to give work to.
export function saidOf(count, notes, agentCount = 0) {
  const parts = [count && opening(count, "result"), ...notes, agentCount && opening(agentCount, "agent") + " to give work to"].filter(Boolean);
  return parts.map((part, i) => (i < parts.length - 1 && /\w$/.test(part) ? part + "." : part)).join(" ");
}
