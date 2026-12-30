import { runStates } from "./runs.js";
import { pill } from "./ui/status.js";

// badgeOf is a value as a pill, as table says it: its word, its icon and its tone.
export const badgeOf = (table, value) => pill(table[value].word, { tone: table[value].tone, glyph: table[value].icon });

// The task states, drawn as the run states are: a waiting task waits for an answer in its thread.
export const taskStates = { ...runStates, waiting: { word: "Waiting for an answer", icon: "circle-pause", tone: "neutral" } };
export const taskBadge = (state) => badgeOf(taskStates, state);
