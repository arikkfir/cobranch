// What happened to a delivery, in sentences, as its activity says it (lib/deliveryevents.js). A sentence is its parts in their
// order: words, { strong } for what leads it, { root } for the name of a root, { sha } and { tag } for what it delivers,
// { principal } for who did it, { branch } for the branch that merged, by its number, { delivery } for another delivery's
// number, and { environment } for the name of where it goes.

import { isPruned } from "../deliverystops.js";
import { plural, spelledUnits } from "../format.js";
import { clock } from "../runs.js";
import { inWords } from "./words.js";

// facts are what the events of a delivery don't say themselves: d, the delivery; environment, the name of where it goes; roots,
// its roots as far as they are known; mergedBranch, the branch whose merge brought its commit; previousNumber, the number of
// the delivery that it waited behind; and isLatest, whether its environment has had none since.

// eventParts are what entry, an event of the delivery that facts are of, says.
export function eventParts(entry, facts) {
  const says = eventWords[entry.event.kind];
  return says ? says(entry, facts) : [entry.event.kind];
}

const eventWords = {
  "delivery.queued": asked,
  "delivery.approved": ({ actor }) => [who(actor), " let it start"],
  "delivery.started": ({ at }, { d, previousNumber }) => [{ strong: "It started" }, ...(waitedSeconds(d, at) < 1 ? [] : [" after " + clock(d.queuedAt, at, spelledUnits), ...(previousNumber ? [" behind ", { delivery: previousNumber }] : [])])],
  "delivery.root_ended": rootEnded,
  "delivery.ended": deliveryEnded,
  "delivery.retry_due": ({ at, event }, { environment, isLatest }) => {
    const minutesFrom = (from) => Math.ceil((new Date(event.retryAt) - new Date(from)) / 60000), isAhead = isLatest && minutesFrom(Date.now()) > 0;
    return [{ environment }, isAhead ? " tries again in " + plural(minutesFrom(Date.now()), "minute") : " was to try again after " + plural(Math.max(1, minutesFrom(at)), "minute")];
  },
};

const waitedSeconds = (d, at) => (new Date(at) - new Date(d.queuedAt)) / 1000;
const who = (principal) => (principal ? { principal } : "Someone since gone");
const whatOf = (d) => (d.tag ? { tag: d.tag } : d.sha ? { sha: d.sha } : null);

// asked says what asked for the delivery. A person is named only where they did: the entry of one that waited for a member names
// its target.
function asked({ actor }, { d, mergedBranch }) {
  const what = whatOf(d), person = actor && d.startedBy?.id === actor.id ? actor : null;
  switch (d.trigger) {
    case "push":
      if (mergedBranch) return [{ branch: mergedBranch }, " merged as ", what, ", which asked for it"];
      if (!what) return ["A push asked for it"];
      return person ? [who(person), d.tag ? " pushed tag " : " pushed ", what, ", which asked for it"] : [...(d.tag ? ["Tag "] : []), what, " was pushed, which asked for it"];
    case "redeliver": return [who(person), " asked to deliver ", what ?? "it", " again"];
    case "resume": return [who(person), " resumed the environment, which asked for it"];
    case "drift": return ["Cobranch saw the environment drift, and asked for it"];
    case "retry": return ["Cobranch asked for it, to try ", what ?? "it", " again"];
    case "schedule": return ["Cobranch asked for it, since what the environment follows is gone"];
    default: return ["It was asked for"];
  }
}

// rootEnded says how one of its roots ended, and which didn't run for it. The root named * is all that a target without roots
// runs.
function rootEnded({ at, event: { root } }, { d, roots }) {
  const isAlone = root.name === "*", name = isAlone ? "All of it" : { root: root.name };
  if (root.state === "failed") {
    const kept = keptBack(root.name, roots);
    return [name, " failed", ...(kept.length ? [", so ", ...listed(kept), " didn\u2019t run"] : [])];
  }
  if (root.state === "skipped") return [name, " didn\u2019t run"];
  if (root.state !== "succeeded") return [name, " ended: " + root.state];
  if (isDropped(d, root, roots)) return [name, " was dropped by this commit"];
  const did = d.dryRun ? " was compared" : d.kind === "teardown" ? " was taken down" : d.kind === "resync" ? " was put back" : " was delivered";
  return [name, did, ...(root.startedAt ? [" in " + clock(root.startedAt, at, spelledUnits)] : [])];
}

// isDropped is whether delivery d only deleted what root, as an event has it, had applied. Its kind is among roots.
const isDropped = (d, root, roots) => { const known = roots.find((r) => r.name === root.name); return Boolean(known) && isPruned(d, known); };

// keptBack are the names of those of roots that didn't run because the one called name failed: they depend on it, or on another
// that it kept from running.
function keptBack(name, roots) {
  const skipped = new Map(roots.filter((r) => r.state === "skipped").map((r) => [r.name, r]));
  const waitsOn = (r) => (r.dependsOn ?? []).some((other) => other === name || (skipped.has(other) && waitsOn(skipped.get(other))));
  return [...skipped.values()].filter(waitsOn).map((r) => r.name);
}
// listed are up to three of names, of roots, and how many more there are.
function listed(names) {
  const shown = names.length > 3 ? names.slice(0, 2) : names, more = names.length - shown.length;
  return [...shown.flatMap((name, i) => [i ? (i === shown.length - 1 && !more ? " and " : ", ") : null, { root: name }]).filter(Boolean), ...(more ? [" and " + inWords(more) + " more"] : [])];
}

// deliveryEnded says how the delivery ended, and after how long.
function deliveryEnded({ at, event: { delivery } }, { d }) {
  const took = d.startedAt ? clock(d.startedAt, at, spelledUnits) : null, after = took ? " after " + took : " before it started", within = took ? " in " + took : "";
  if (delivery.state === "failed") return [{ strong: "It failed" }, after];
  if (delivery.state === "cancelled") return [{ strong: "It was cancelled" }, after];
  if (delivery.dryRun) return [{ strong: "It changed nothing" }, ", as a dry run" + within];
  if (delivery.kind === "teardown") return [{ strong: "It took its environment down" }, within];
  if (delivery.kind === "resync") return [{ strong: "It put back what had drifted" }, within];
  return [{ strong: "It put " }, whatOf(d) ?? "its commit", { strong: " live" }, within];
}

// eventMark is the icon of entry, and its tone, if it has one.
export function eventMark({ event }, { d, roots, mergedBranch }) {
  const { kind } = event, state = (event.root ?? event.delivery)?.state;
  if (kind === "delivery.queued") return { glyph: d.trigger !== "push" ? { drift: "activity", schedule: "trash-2" }[d.trigger] ?? "refresh-cw" : mergedBranch ? "git-merge" : d.tag ? "tag" : "git-commit-horizontal" };
  if (state === "failed") return { glyph: "circle-x", tone: "danger" };
  if (state === "skipped") return { glyph: "minus" };
  if (state === "cancelled") return { glyph: "ban" };
  if (kind === "delivery.root_ended" && isDropped(d, event.root, roots)) return { glyph: "trash-2" };
  if (state === "succeeded") return { glyph: "check", tone: "success" };
  return { glyph: { "delivery.approved": "check", "delivery.started": "play", "delivery.retry_due": "history" }[kind] ?? "activity" };
}
