// What the Console says of a delivery wherever it shows one, in the list of environments (lib/environments.js), on its
// environment's page (lib/environment.js) and on its own (lib/delivery.js): its state, its commit or tag, and how long
// it waited, ran and has left.

import { plainText } from "./ansi.js";
import { copyTagName } from "./code.js";
import { queuedNote } from "./deliverywaits.js";
import { h } from "./dom.js";
import { cantStart, commitLink, doingOrState, fromNow, shortSHA, spelledUnits, timeLeft } from "./format.js";
import { link } from "./ui/actions.js";
import { statusWord } from "./ui/status.js";

// dryRunWord marks an environment in dry mode, and a delivery that ran in it: it observed its roots and applied nothing.
export const dryRunWord = () => statusWord("info", "eye", "Dry run", { title: "Plans and compares, and applies nothing" });

// wouldChange is what a dry delivery that succeeded found: what would change, or that nothing would.
export const wouldChange = (d) => (d.reason ? plainText(d.reason).replace(/^dry run: /i, "") : "nothing would change");

// tries is when the controller tries e again after a failed delivery, in minutes from now, or null when it doesn't.
export const tries = (e) => (e.state === "drift" && e.retryAt ? Math.ceil((new Date(e.retryAt) - Date.now()) / 60000) : null);

// glyphs are each delivery state's icon and tone in a Delivery row.
export const deliveryGlyphs = {
  waiting: ["clock", "neutral", "Waiting"],
  queued: ["circle-dashed", "neutral", "Queued"],
  rendering: ["loader-circle", "info", "Rendering"],
  applying: ["loader-circle", "info", "Applying"],
  deleting: ["loader-circle", "info", "Deleting"],
  succeeded: ["circle-check", "success", "Succeeded"],
  failed: ["circle-x", "danger", "Failed"],
  cancelled: ["ban", "neutral", "Cancelled"],
};
export const ended = (d) => ["succeeded", "failed", "cancelled"].includes(d.state);
// isTornDown reports whether d is a teardown that has yet to end, which deletes what its environment holds.
export const isTornDown = (d) => Boolean(d && d.kind === "teardown" && !ended(d));
export const running = (d) => ["rendering", "applying", "deleting"].includes(d.state);

// took is how long from one moment to another, or to now, as a delivery's line says it: 48 s, 3 min, 2 h.
export function took(from, to) {
  const s = Math.max(0, Math.round(((to ? new Date(to) : new Date()) - new Date(from)) / 1000));
  return s < 60 ? s + " s" : s < 3600 ? Math.floor(s / 60) + " min" : Math.floor(s / 3600) + " h";
}

// deliveryLeft says how long a delivery has until it ends, if it goes as its target's deliveries usually do
// (timeLeft): "about 20 s left". It is null once the delivery ended, while it can't start, and without an estimate.
export const deliveryLeft = (d) => (ended(d) || cantStart(d) ? null : timeLeft(d.estimate, d.queuedAt, d.startedAt, spelledUnits));

// deliveryWaitedThenRan says how long a delivery waited before it started, how long it ran once it did, and how long
// it has left while it hasn't ended: "waited 1 min · ran 31 s · about 20 s left". A delivery waits in its queue: for
// its commit's jobs, for the delivery before it, or for a member. It waits until now while it waits, and until it
// ended if it never started.
export const deliveryWaitedThenRan = (d) =>
  ["waited " + took(d.queuedAt, d.startedAt || d.endedAt), d.startedAt ? "ran " + took(d.startedAt, d.endedAt) : null, deliveryLeft(d)].filter(Boolean).join(" · ");

// sha links a commit, in Code small/Regular; with no at.commit, for a viewer who can't read the commits it would link, it shows
// the SHA alone.
export const sha = (at, commit) => at.commit ? link(shortSHA(commit), at.commit(commit), { class: "environment-sha", "data-nav": "" })
  : h("span", { class: "environment-sha environment-sha-plain" }, shortSHA(commit));

// standing says how a delivery stands, as an environment's status line says it after its number, in parts: its
// commit links its page through at.commit. It also says whether it says a failure.
export function standing(at, d) {
  const reason = d.reason ? ": " + plainText(d.reason) : "";
  if (d.state === "failed") return [["failed " + fromNow(d.endedAt || d.queuedAt) + reason], true];
  if (d.state === "cancelled") return [["cancelled " + fromNow(d.endedAt || d.queuedAt) + reason], false];
  if (d.state === "waiting") return [[plainText(d.reason) || "waits to start"], false];
  if (cantStart(d)) return [["queued " + fromNow(d.queuedAt) + " · " + plainText(d.reason)], false];
  if (d.state === "queued") return [["queued", d.sha ? [" for ", commitLink(at, d.sha)] : "", queuedNote(d, false), andLeft(d)], false];
  if (running(d)) return [[doingOrState(d), d.sha ? [" ", commitLink(at, d.sha)] : "", " · " + deliveryWaitedThenRan(d)], false];
  if (d.dryRun) return [["dry run " + fromNow(d.endedAt) + " · " + deliveryWaitedThenRan(d)], false];
  return [[(d.kind === "resync" ? "resynced " : "delivered ") + fromNow(d.endedAt) + " · " + deliveryWaitedThenRan(d)], false];
}

// andLeft is deliveryLeft after a dot, where a line says it after other words; nothing when deliveryLeft is null.
export const andLeft = (d) => (deliveryLeft(d) ? " · " + deliveryLeft(d) : "");

// tagLink is the tag an environment or a delivery runs, linking to its history, then Copy tag name.
export const tagLink = (at, tag) => [link(tag, at.history(tag), { class: "environment-branch", "data-nav": "", title: "Tag " + tag }), copyTagName(tag)];
