import { runStates } from "./runs.js";
import { pill } from "./ui/status.js";

// The task states, drawn as the run states are: a waiting task waits for an answer in its thread.
export const taskStates = { ...runStates, waiting: { word: "Waiting for an answer", icon: "circle-pause", tone: "neutral" } };
export function taskBadge(state) {
  const s = taskStates[state];
  return pill(s.tone, s.icon, s.word);
}
