// How far a delivery is, as the stops that every delivery goes through, for a row of an environment's page
// (lib/environmentpage.js).

import { ended } from "./deliveries.js";

// stages are the stops between the push and the end, each with the kinds of the roots that it counts.
const stages = { Images: ["image"], Infrastructure: ["terraform"], Workloads: ["kubernetes", "helm", "bucket"] };
// deliveryStopNames are the names of the stops that deliveryStops answers.
export const deliveryStopNames = ["Merged or pushed", ...Object.keys(stages), "Healthy"];

const absent = { state: "next", glyph: "minus", says: "Not part of it" };

// stageState is the state of the stop of a stage that roots, one at least, belong to, in delivery d.
function stageState(d, roots) {
  const states = roots.map((r) => r.state);
  if (states.includes("failed")) return "failed";
  if (states.every((state) => state === "succeeded")) return "done";
  return !ended(d) && states.some((state) => ["running", "applying", "succeeded"].includes(state)) ? "now" : "next";
}

// healthStates are the states of the last stop of a delivery that succeeded, by the health of what it brought.
const healthStates = { healthy: { state: "live" }, progressing: { state: "now", says: "Starting" }, degraded: { state: "failed", says: "Degraded" }, missing: { state: "failed", says: "Missing" } };

// deliveryStops are the stops of delivery d, whose roots are roots, to an environment of health, as a Line of stops takes them:
// the push, its images, its infrastructure, its workloads, and whether what it brought is healthy. A stage that none of its
// roots belong to isn't part of it. A resync has the roots alone that it looks at, once a delivery brought all of them, so
// that the others' stages are done. Without its roots, as before it planned them, or when nobody kept them, a delivery that
// succeeded did it all, and any other has it ahead. One that failed with no root to blame failed at the first stop ahead.
export function deliveryStops(d, roots, health) {
  const succeeded = d.state === "succeeded";
  const held = Object.values(stages).map((kinds) => roots.filter((r) => kinds.includes(r.kind)));
  const stops = [d.state === "waiting" ? { state: "needs-you", says: "Waits for a member" } : { state: "done" },
    ...held.map((own) => (own.length ? { state: stageState(d, own) } : d.kind === "resync" || (succeeded && !roots.length) ? { state: "done" } : roots.length ? absent : { state: "next" })),
    !succeeded ? { state: "next" } : d.dryRun ? absent : healthStates[health] || (held.at(-1).length ? { state: "next", says: "Not known yet" } : { state: "live" })];
  if (d.state === "failed" && !stops.some(({ state }) => state === "failed")) stops[stops.findIndex((stop) => stop.state === "next" && stop !== absent)] = { state: "failed" };
  return stops.map((stop, i) => ({ word: deliveryStopNames[i], ...stop }));
}

// endedRoots are roots, of delivery d, once it ended: one that still ran is stopped, though the API says that it runs for good.
export const endedRoots = (d, roots) => roots.map((r) => (["running", "applying"].includes(r.state) ? { ...r, state: "stopped", endedAt: d.endedAt } : r));

// isPruned is whether root r of delivery d is one that d didn't run: its commit no longer has the root, so d only deleted what
// the root had applied.
export const isPruned = (d, r) => d.kind !== "teardown" && r.kind === "kubernetes" && r.state === "succeeded" && !r.startedAt;

// mostStops is how many roots go in one line, each a stop.
const mostStops = 8;

// rootRanks are the roots of delivery d in the order that they start, those that start together in one rank: a root runs once
// those it depends on succeeded. A teardown takes its roots apart one after another, of which more than a line holds are one rank.
export function rootRanks(d, roots) {
  if (!roots.length) return [];
  if (d.kind === "teardown") return roots.length > mostStops ? [roots] : roots.map((r) => [r]);
  const known = new Map(roots.map((r) => [r.name, r])), ranks = new Map();
  const rankOf = (r) => {
    if (!ranks.has(r.name)) {
      ranks.set(r.name, 0);
      ranks.set(r.name, Math.max(-1, ...(r.dependsOn || []).filter((name) => known.has(name)).map((name) => rankOf(known.get(name)))) + 1);
    }
    return ranks.get(r.name);
  };
  const byRank = Map.groupBy(roots, rankOf);
  return [...byRank.keys()].sort((a, b) => a - b).map((rank) => byRank.get(rank));
}

// isLine is whether ranks, of a delivery's roots, go in one line: several, one after another, that a line holds.
export const isLine = (ranks) => ranks.length > 1 && ranks.length <= mostStops && ranks.every((rank) => rank.length === 1);
