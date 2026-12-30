// The sentence that says how a list of issues stands, over a view of them (lib/viewbar.js): how many are open, then how
// many are being built, wait in review, are blocked and wait for a person. A part of it that stands for some of the
// open issues narrows the list to them. On a phone the sentence is brief, and quick choices beside it narrow the list
// instead. This module draws nothing, so its tests run in Node (web/console/tests/issuesentences.test.js).

import { capitalized, since } from "../format.js";
import { closedStatuses } from "../issues.js";
import { agentStateOf, agentStates } from "../issueviews.js";
import { issueStatuses } from "../statusicons.js";
import { inWords, opening } from "./words.js";

// standingGroups are the properties that the counts behind the sentence group by. A visitor reads no agent's work.
export const standingGroups = (visits) => (visits ? ["status"] : ["status", "agent"]);

// standingOf is how the issues of a list stand, from the API's counts of them by standingGroups: how many there are
// (issueCount), are open (openCount) and aren't begun (unbegunCount), and how many are open in each status and with an
// agent in each state (counts).
export function standingOf({ count: issueCount, groups }) {
  const open = groups.filter(({ value }) => !closedStatuses.includes(value));
  const sum = (list) => list.reduce((total, { count }) => total + count, 0);
  const counts = { status: Object.fromEntries(open.map(({ value, count }) => [value, count])), agent: {} };
  for (const { value, count } of open.flatMap((g) => g.groups ?? [])) counts.agent[value] = (counts.agent[value] ?? 0) + count;
  return { issueCount, openCount: sum(open), unbegunCount: sum(open.filter(({ value }) => ["backlog", "todo"].includes(value))), counts };
}

// partsOf are the parts of the sentence on a list of kind, in its order: the property and the value that a part's issues
// share, and what is so of one of them and of several.
const partsOf = (kind) => [
  { property: "status", value: "in_progress", one: kind === "epic" ? "is under way" : "is being built", several: kind === "epic" ? "are under way" : "are being built" },
  { property: "status", value: "in_review", one: "waits in review", several: "wait in review" },
  { property: "status", value: "blocked", one: "is blocked", several: "are blocked" },
  { property: "agent", value: "needs_you", one: "waits for a person", several: "wait for a person" },
];

// openPart says one of partsOf, of count of the openCount issues that are open: its words, and what narrows the list to
// them (narrowsTo) where they aren't all of it. key names the one issue that is blocked, where it is known.
function openPart({ property, value, one, several }, count, openCount, key) {
  const waits = value === "needs_you" ? { waits: true } : {};
  if (count === openCount) return [{ words: (count === 1 ? "it " + one : (count === 2 ? "both " : "all " + inWords(count) + " ") + several), ...waits }];
  if (value === "blocked" && count === 1 && key) return [{ key }, { words: " " + one }];
  return [{ words: inWords(count) + " " + (count === 1 ? one : several), narrowsTo: { property, value }, ...waits }];
}

// nothingBegun says that none of the openCount open issues is begun.
const nothingBegun = (openCount) => (openCount === 1 ? "It hasn’t started." : openCount === 2 ? "Neither has started." : "None has started.");

// listSentence is what the sentence says of standing, on a list of kind (lib/issueviews.js listedKind): lead, what is true
// first, and rest, the parts after it, each { words } with narrowsTo and waits, or the { key } of an issue. isHere says that
// the list is of one repository, and isBrief that only what waits for a person follows the lead. key is the key of the one
// issue that is blocked, once the page has read it.
export function listSentence({ issueCount, openCount, unbegunCount, counts }, { kind = "issue", isHere = false, isBrief = false, key = null } = {}) {
  const here = isHere ? " here" : "";
  if (!openCount) return { lead: "No " + kind + " is open" + here + ".", rest: [{ words: capitalized(inWords(issueCount)) + (issueCount === 1 ? " is" : " are") + " closed." }] };
  const lead = opening(openCount, kind) + (openCount === 1 ? " is" : " are") + " open" + here + ".";
  const said = partsOf(kind).filter(({ property, value }) => counts[property][value] && (!isBrief || value === "needs_you"))
    .map((part) => openPart(part, counts[part.property][part.value], openCount, key));
  if (!said.length) return { lead, rest: unbegunCount === openCount && !isBrief ? [{ words: nothingBegun(openCount) }] : [] };
  const [first] = said[0];
  if (first.words) first.words = capitalized(first.words);
  const comma = (n) => (n === 0 ? [] : [{ words: n === said.length - 1 ? ", and " : ", " }]);
  return { lead, rest: [...said.flatMap((parts, n) => [...comma(n), ...parts]), { words: "." }] };
}

// isWidened is whether one more condition would widen filter: an issue meets any of its conditions, hasSearch the search among
// them. asked is the condition that asks for value of property.
const isWidened = (filter, hasSearch) => filter.match === "any" && filter.conditions.length + (hasSearch ? 1 : 0) > 1;
const asked = ({ property, value }) => ({ property, operator: "is", values: [value] });

// narrowedFilter is filter once it asks for value of property too, as a part of the sentence does: in place of what it asked
// of that property, which the issues counted there met already. It is null for a filter that one more condition widens.
export function narrowedFilter(filter, { property, value }, hasSearch = false) {
  if (isWidened(filter, hasSearch)) return null;
  const at = filter.conditions.findIndex((c) => c.property === property);
  const others = filter.conditions.filter((c) => c.property !== property);
  return { match: "all", conditions: others.toSpliced(at < 0 ? others.length : filter.conditions.slice(0, at).filter((c) => c.property !== property).length, 0, asked({ property, value })) };
}

// quickChoices are what a phone narrows a list to with one press: the issues that wait for a person, the viewer's own and
// those an agent works on.
export const quickChoices = [
  { id: "needs-you", words: "Needs you", property: "agent", value: "needs_you" },
  { id: "mine", words: "Mine", property: "assignee", value: "me" },
  { id: "working", words: "Working", property: "agent", value: "working" },
];

// offeredChoices are the quick choices that a view saved with filter leaves to make: those that it doesn't ask for itself.
export const offeredChoices = (filter) => quickChoices.filter(({ property, value }) => !filter.conditions.some((c) => c.property === property && c.operator === "is" && c.values.length === 1 && c.values[0] === value));

// chosenFilter is what a list asks for once a quick choice is made over filter: the choice beside what filter asks, of the
// same property too, so that it leaves none of the issues that filter leaves out. It is null for a filter whose issues meet
// any of its conditions, which nothing narrows.
export const chosenFilter = ({ match, conditions }, choice) => (match === "any" && conditions.length ? null : { match: "all", conditions: [...conditions, asked(choice)] });

// agentNeeds are what a person is asked for by the agent of an issue that waits for one, by what its work says it needs.
const agentNeeds = { approval: "’s plan waits for a yes", answer: " asks a question", resume: " stopped" };

// issueStanding is what a phone's list says of issue beside its identifier, and its tone: what holds it, else what its
// agent does or waits for, else when it last changed, or on its epic's page (isInEpic), where a plan that waits has a line of its own,
// its status.
export function issueStanding({ status, blockedBy, drive, assignee, updatedAt }, { isInEpic = false } = {}) {
  const [first, ...others] = blockedBy || [];
  if (first) return { words: "Blocked by " + first + (others.length ? " +" + others.length : ""), tone: "danger" };
  const state = agentStateOf(drive);
  if (!state) return { words: isInEpic ? issueStatuses[status].word : since(updatedAt), tone: "neutral" };
  if (isInEpic && state === "needs_you" && drive.needs === "approval") return { words: "Its plan waits", tone: agentStates[state].tone };
  const name = assignee?.displayName ?? "Its agent";
  return { words: name + (state === "needs_you" ? agentNeeds[drive.needs] ?? " waits for a person" : " is " + agentStates[state].word.toLowerCase()), tone: agentStates[state].tone };
}

// movedWords are what dragging a card to another column or lane of a board changes of its issue, by the board's grouping.
const movedWords = { status: "its status", priority: "its priority", estimate: "its size", assignee: "whom it is assigned to", labels: "its label", epic: "its epic", repository: "its repository" };

// dragSentence says what dragging a card of a board does, by the board's groupings: its columns' and its lanes', if any. A
// lane that no drag changes says whose it is instead. isOrdered says that a drag down a column places the card too, as on an epic's
// page.
export function dragSentence([column, lane], isOrdered = false) {
  const changes = "change " + movedWords[column];
  if (isOrdered && !lane) return "Drag a card down its column to place it, or to another to " + changes + ".";
  switch (lane) {
    case undefined: return "Drag a card to " + changes + "." + (column === "status" ? " The branches move it too: a card slides right by itself as its branch is reviewed, merged and delivered." : "");
    case "agent": return "Drag a card along its lane to " + changes + ". Its lane is its agent’s state, which only the agent’s work changes.";
    case "creator": return "Drag a card along its lane to " + changes + ". Its lane is who created it, which nothing changes.";
  }
  return "Drag a card to " + changes + ", or to another lane to change " + movedWords[lane] + ".";
}
