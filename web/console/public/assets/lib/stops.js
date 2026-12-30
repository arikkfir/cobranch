// A branch's six stops, from its push to where its merge runs, as a Line of stops: BranchStops, which a branch carries
// wherever the API answers it (docs/cobranch/designs/branch-status.mdx, "The six stops").

import { issueStopNotes, stopNotes, stopsLine } from "./sentences/stops.js";
import { lineOfStops } from "./ui/data.js";

const stopWords = { push: "Push", checks: "Checks", preview: "Preview", review: "Review", queue: "Queue", live: "Live" };

// shownState is the state of a Line stop that a stop of a branch shows: a stop it waits at waits for whoever may act on
// it, which at the queue is all that is left to do, one it doesn't go through is a minus, and the review that runs is an
// agent's.
const shownState = (name, state) => ({
  done: { state: name === "live" ? "live" : "done" }, running: { state: name === "review" ? "agent" : "now" },
  waiting: name === "queue" ? { state: "ready" } : { state: "needs-you", says: "Waits for a person" },
  failed: { state: "failed" }, not_started: { state: "next" }, skipped: { state: "next", glyph: "minus", says: "Skipped" } }[state]);

// branchStopStates are a branch's stops as a Row of stops takes them, each its word and its state alone.
export const branchStopStates = (stops) => Object.entries(stopWords).map(([name, word]) => ({ word, ...shownState(name, stops[name]?.state ?? "not_started") }));

// branchStops is the line of a branch's stops, which label names, such as its number: dots for a row of a list, unless
// size is another of lineOfStops, whose stops say more under their words, or in a slim one the stop it stands at alone.
// linkOf is each stop's link by its name, none for a line that leads nowhere, and selected the name of the one its page
// shows. It is null for a branch without stops.
export function branchStops(label, stops, { size = "mini", linkOf = () => ({}), selected, now, class: layoutClass } = {}) {
  if (!stops) return null;
  const notes = stopNotes(stops, now);
  return lineOfStops(label, Object.entries(stopWords).map(([name, word]) => ({ word, note: size === "slim" && name !== stops.at ? null : notes[name], selected: name === selected, ...shownState(name, stops[name]?.state ?? "not_started"), ...linkOf(name) })), { size, class: layoutClass });
}

// issueStopWords are the stops of an issue that go to its end, by its status, and what an issue that is blocked stands at.
const issueStopWords = { backlog: "Backlog", todo: "Todo", in_progress: "In progress", in_review: "In review", merged: "Merged", delivered: "Delivered" };
const issueStopOf = (status) => (status === "blocked" ? "in_progress" : status);

// issueStops is the slim line of issue's stops, from the backlog to its delivery: at the one it stands at, what its agent waits
// for a person for. It is null for an issue that went another way, as a duplicate does.
export function issueStops(issue, { class: layoutClass } = {}) {
  const names = Object.keys(issueStopWords), at = names.indexOf(issueStopOf(issue.status));
  if (at < 0) return null;
  const waits = issueStopNotes[issue.drive?.needs];
  return lineOfStops(issue.identifier, names.map((name, i) => ({ word: issueStopWords[name], ...(i < at ? { state: "done" } : i > at ? { state: "next" }
    : waits ? { state: "agent", glyph: "message-square", says: "Its agent waits for a person", note: waits } : { state: name === "delivered" ? "live" : "now" }) })), { size: "slim", class: layoutClass });
}

// standings are the tone and the icon of a branch by the state of the stop it stands at.
const standings = { running: ["info", "loader-circle"], waiting: ["warning", "user"], failed: ["danger", "octagon-alert"], done: ["success", "circle-check"] };

// branchStanding is how far a branch got, in words: its tone and its icon, those of the stop it stands at, and stopsLine. One
// that merged where nothing follows main is as far as it goes.
export function branchStanding(stops, now) {
  const { at } = stops, state = stops[at]?.state;
  const [tone, glyph] = at === "review" && state === "running" ? ["ai", "bot"] : standings[state] ?? (at === "live" ? standings.done : ["neutral", "circle"]);
  return { tone, glyph, words: stopsLine(stops, now) };
}
