// What a person's page says of them, and of what they have moving (pages/person.js): its sentences call them by their first
// name, or you, the viewer, on their own page.

import { andList, capitalized, plural } from "../format.js";
import { isTakenOut, ordinal } from "../mergequeue.js";
import { stopsLine } from "./stops.js";
import { inWords } from "./words.js";

// namesOf are how the sentences name whoever goes by displayName, or the viewer: who they are, and whose a thing is.
function namesOf(displayName, isViewer) {
  const firstName = displayName.trim().split(/\s+/)[0];
  return isViewer ? { who: "you", whose: "yours" } : { who: firstName, whose: firstName + "\u2019s" };
}

// withArticle is a role as a sentence gives it to somebody: "a Developer", "an Owner".
const withArticle = (role) => (/^[aeiou]/i.test(role) ? "an " : "a ") + role;

// rolesHeld says what somebody is in organizations, each with the roles they hold there: "A Developer in Acme and an Owner in
// Orchard." It is empty for whoever is in none that the viewer reads.
export const rolesHeld = (organizations) => (organizations.length ? capitalized(andList(organizations.map(({ name, roles }) =>
  (roles.length ? andList(roles.map((role) => withArticle(role.name))) + " in " : "a member of ") + name))) + "." : "");

// ownPage is what the viewer's own page says of itself.
export const ownPage = "This is your page: others open it from your name.";

// waitingBranches says how many of somebody's branches wait for the viewer, count, and what for, where needs, why each of
// those that the page shows waits, are all alike.
export function waitingBranches(displayName, count, needs) {
  const { whose } = namesOf(displayName), isOne = count === 1, [need, ...others] = new Set(needs);
  const whatFor = others.length ? "for you" : { review: "for your review", merge: "for you to merge " + (isOne ? "it" : "them") }[need] ?? "for you";
  return (isOne ? "One branch of " + whose + " waits " : capitalized(inWords(count)) + " of " + whose + " branches wait ") + whatFor + ".";
}

// movingTitle, nothingMoving and readersNote are the title of what somebody has moving, what stands in its place where
// nothing moves, a title and a text, and the note under it on who reads it. The text says nothing of issues to a viewer who
// reads none.
export const movingTitle = (displayName, isViewer) => "What " + namesOf(displayName, isViewer).who + (isViewer ? " have" : " has") + " moving";
export function nothingMoving(displayName, isViewer, readsIssues) {
  const { who, whose } = namesOf(displayName, isViewer);
  return ["Nothing of " + whose + " is moving", "No branch of " + whose + " was pushed to in the last 7 days" + (readsIssues ? ", and no open issue is assigned to " + who : "") + "."];
}
export const readersNote = (isViewer) => (isViewer ? "Others see only what their own roles let them read, so a private repository shows to its readers alone."
  : "You see only what your own roles let you read. A private repository you cannot read does not show here.");

// stopLooks are the icon and the word of a branch at each of its stops, stateTones the tone of each state of a stop, and
// queueLooks the tone and the word of a branch that is ready to merge, by the state of its queue.
const stopLooks = { push: ["git-branch", "Push"], checks: ["list-checks", "Checks"], preview: ["globe", "Preview"], review: ["eye", "Review"], queue: ["git-merge"], live: ["git-merge", "Merged"] };
const stateTones = { not_started: "neutral", running: "info", waiting: "warning", failed: "danger", done: "success", skipped: "neutral" };
const queueLooks = { running: ["info", "In queue"], failed: ["danger", "Taken out"] };

// branchStanding is how a branch that moves stands, for a row of a list: its tone, its icon and a word, and in a few more
// what it waits for. need is why it waits for the viewer, if it does.
export function branchStanding({ stops, checks = [] }, need) {
  if (need === "review") return { tone: "warning", glyph: "eye", word: "Review", says: "asks for your review" };
  if (need === "merge" && !isTakenOut(stops)) return { tone: "warning", glyph: "git-merge", word: "Merge", says: "is ready for you to merge" };
  const { at } = stops, { state, position } = stops[at] ?? {}, [glyph, word] = stopLooks[at]; // a visitor doesn't read the queue
  if (at === "queue") {
    const [tone, queueWord] = queueLooks[state] ?? ["success", "Ready"];
    return { tone, glyph, word: queueWord, says: state === "running" ? placeInQueue(position) : withinLine(stops) };
  }
  const reviewer = at === "review" && state === "waiting" && checks.find((c) => c.kind === "reviewer" && !c.met);
  return { tone: at === "review" && state === "running" ? "ai" : stateTones[state], glyph, word, says: reviewer ? "waits for @" + reviewer.name + "\u2019s review" : withinLine(stops) };
}

// placeInQueue is a branch's place in the merge queue, from 1, or that it is about to have one.
const placeInQueue = (position) => (position ? (position === 1 ? "first" : ordinal(position)) + " in" : "joining") + " the merge queue";

// withinLine is stopsLine as a part of a longer line, which starts small unless with a name: a check's, or a reviewer's.
function withinLine(stops) {
  const line = stopsLine(stops), { at, checks, review } = stops;
  const isNamed = (at === "checks" && checks.state === "failed" && checks.failedNames.length === 1) || (at === "review" && review.state === "running" && review.by);
  return isNamed ? line : line.charAt(0).toLowerCase() + line.slice(1);
}

// commitsBrought is how many commits a branch brings, or nothing until Cobranch worked it out, and for one in the queue.
export const commitsBrought = ({ push, queue }) => (push.commitCount && queue?.state !== "running" ? plural(push.commitCount, "commit") : "");

// issueStanding is how an issue of somebody's stands, as branchStanding says it of a branch, by its status as every page
// shows it: a tone and a word.
export const issueStanding = ({ tone, word }, displayName, isViewer) => ({ tone, glyph: "circle-dot", word,
  says: "An issue of " + namesOf(displayName, isViewer).whose + ", " + ({ Backlog: "in the backlog", Todo: "to do" }[word] ?? word.toLowerCase()) });

// nobodyBy is what an address says where the viewer may see nobody: the same for a name that is free and for one that is held.
export const nobodyBy = (username) => [["No one goes by ", { code: "@" + username }, " here."], "Either the name is free, or it belongs to someone you share no organization with. Cobranch says the same for both."];
