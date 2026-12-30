// What the Console says on a delivery's own page (lib/delivery.js): the sentence that is its title, what brought it and how
// long it took, what its line of roots says, and what stands where it has no root or no log to show.

import { plainText } from "../ansi.js";
import { deliveryLeft, ended, tries, wouldChange } from "../deliveries.js";
import { isPruned, rootRanks } from "../deliverystops.js";
import { awaitedRoots, waitReason } from "../deliverywaits.js";
import { andList, cantStart, capitalized, doing, plural, shortSHA, spelledUnits, startProblemText } from "../format.js";
import { clock, duration } from "../runs.js";
import { environmentName } from "./environments.js";
import { countOf, inFigures, inWords, opening, sentence } from "./words.js";

// spaced are parts of a sentence, each a text or an array of them, those that say something, with a space between them.
const spaced = (...parts) => parts.filter((part) => part && part.length).flatMap((part, i) => [i ? " " : null, part].flat()).filter(Boolean);
// saidLength is how long a server's reason may be to stand in the page's title: a longer one stands under it.
const saidLength = 160;

// rootName is a root's name as the page says it: a delivery to a target that lists no roots has one, named *. rootSubject is what the
// sentence of its card is about: that one's is the delivery.
export const rootName = (r) => (r.name === "*" ? "All roots" : r.name);
export const rootSubject = (r) => (r.name === "*" ? "The delivery" : r.name);

// named are up to three of names, and how many more there are.
const named = (names) => (names.length > 3 ? names.slice(0, 2).join(", ") + " and " + inWords(names.length - 2) + " more" : andList(names));

const runs = (r) => r.state === "running" || r.state === "applying";

// rootsRan says how many roots ran and in what order, and how many the delivery pruned without running them. It says nothing of
// a root alone.
function rootsRan(d, roots) {
  const pruned = roots.filter((r) => isPruned(d, r)), own = roots.filter((r) => !isPruned(d, r) && r.startedAt), ranks = rootRanks(d, own);
  if (!own.length || (own.length === 1 && !pruned.length)) return "";
  const how = own.length === 1 ? "" : d.kind === "teardown" || ranks.length === own.length ? ", one after another" : ranks.length === 1 ? " side by side" : ", in " + countOf(ranks.length, "step");
  return opening(own.length, "root") + " ran" + how + (pruned.length ? ", and " + inWords(pruned.length) + " more " + (pruned.length === 1 ? "was" : "were") + " pruned" : "") + ".";
}

// goesOn says what delivery d, under way, does now: the roots that run, or that can't start yet, or what it does before any
// does; and how long it has left.
function goesOn(d, roots) {
  const stalled = roots.filter(cantStart), now = roots.filter((r) => runs(r) && !cantStart(r)).map(rootName);
  return [now.length ? named(now) + (now.length === 1 && now[0] !== "All roots" ? " runs" : " run") + " now." : "",
    stalled.length ? named(stalled.map(rootName)) + " can\u2019t start yet." : "",
    now.length || stalled.length ? "" : doing(d) ? "It is " + doing(d) + "." : roots.length || d.state === "applying" ? "" : "It works out what to run.", sentence(deliveryLeft(d))].filter(Boolean).join(" ");
}

// waitsFor is what queued delivery d waits for: the runs of its commit's jobs, or the delivery of its environment ahead of it, each
// to link, or whatever else the server says.
function waitsFor(d, { runs: awaited, busy }) {
  const reason = waitReason(d), left = sentence(deliveryLeft(d)), it = "Delivery " + d.number;
  if (reason && awaited.length) {
    const linked = awaited.flatMap((run, i) => [i ? (i === awaited.length - 1 ? " and " : ", ") : null, { run }]).filter(Boolean);
    return { now: [it + " waits for ", ...linked, "."], rest: spaced("It starts once " + (awaited.length === 1 ? "it succeeds." : "they succeed."), left) };
  }
  if (busy) return { now: [it + " waits for ", { delivery: busy.number, words: "delivery " + busy.number }, " to finish."], rest: spaced("An environment takes one delivery at a time.", left) };
  return { now: [it + " waits its turn."], rest: spaced(reason && sentence((/^waits /.test(reason) ? "It " : "") + reason), left) };
}

// whyFailed says which roots of failed delivery d failed, and which didn't run for it, or, without a root to blame, the server's
// reason, unless it is too long for a title (failureText); then whether e, its environment, tries again.
function whyFailed(d, roots, e) {
  const failed = roots.filter((r) => r.state === "failed").map(rootName), skipped = roots.filter((r) => r.state === "skipped").map(rootName);
  const why = failed.length ? (failed[0] === "All roots" ? "" : named(failed) + " failed" + (skipped.length ? ", so " + named(skipped) + " didn\u2019t run" : "") + ".") : failureText(d, roots) ? "" : sentence(d.reason);
  if (e?.latestDelivery?.number !== d.number) return why;
  const minuteCount = tries(e);
  return [why, e.state === "error" ? "Nothing tries it again: deliver again, or push a fix." : minuteCount === null ? "" : environmentName(e) + " tries again " + (minuteCount < 1 ? "now" : "in " + plural(minuteCount, "minute")) + "."].filter(Boolean).join(" ");
}

// failureText is why delivery d failed, in the server's words, where its title doesn't say it: no root of it failed, and it is
// more than a title holds.
export const failureText = (d, roots) => (d.state === "failed" && d.reason && !roots.some((r) => r.state === "failed") && plainText(d.reason).length > saidLength ? sentence(d.reason) : "");

// foundText is what a dry run found that would change, or what had drifted that a delivery put back, where it is more than a title
// holds, with its title.
export function foundText(d) {
  const text = d.state === "succeeded" ? found(d) : "";
  return text.length > saidLength ? { title: d.dryRun ? "What would change" : "What had drifted", text } : null;
}
const found = (d) => (!d.reason ? "" : d.dryRun ? sentence(wouldChange(d)) : /^drift: /.test(d.reason) ? sentence(d.reason.replace(/^drift: /, "")) : "");
const foundInTitle = (d) => (found(d).length > saidLength ? "" : found(d));

// went says how delivery d that succeeded went: what it put live, put back or took down, in how long, and the roots it ran.
function went(d, roots) {
  const it = "Delivery " + d.number, what = d.tag || (d.sha ? shortSHA(d.sha) : null), took = d.startedAt ? " in " + clock(d.startedAt, d.endedAt, spelledUnits) : "";
  if (d.dryRun) return { now: ["A dry run ", ...(what ? ["of ", { code: what }] : []), " changed nothing."], rest: found(d) ? foundInTitle(d) : "Nothing would change." };
  if (d.kind === "teardown") return { now: [it + " took its environment down" + took + "."], rest: rootsRan(d, roots) };
  if (d.kind === "resync") return { now: [it + " put back what had drifted" + took + "."], rest: foundInTitle(d) };
  return { now: [it + " put ", { code: what || "its commit" }, " live" + took + "."], rest: rootsRan(d, roots) };
}

// deliveryLead is the sentence that d's page opens with: how d stands, now, in tone, and the rest, what it does, waits for or
// left, or why it failed. Each is made of texts, and of what the page draws otherwise: { code }, a commit or a tag, { run }, a
// run that it waits for, and { delivery, words }, the number of another delivery of e, its environment. roots are its roots as far as the page has
// them, awaited is what it waits for (lib/delivery.js, waitsOn), and mayStart says that its viewer may start it.
export function deliveryLead(d, roots = [], { e = null, awaited = { runs: [], busy: null }, mayStart = false } = {}) {
  const it = "Delivery " + d.number, ranFor = d.startedAt ? clock(d.startedAt, d.endedAt, spelledUnits) : null;
  const after = (verb) => [it + " " + verb + (ranFor ? " after " + ranFor : " before it started") + "."];
  if (cantStart(d)) return leadOf([it + " can\u2019t start."], capitalized(startProblemText(d.startProblem)), "warning");
  if (d.state === "waiting") return leadOf([it + " waits for " + (mayStart ? "you" : "a member") + " to start it."], "It was pushed from outside the organization, so a member looks at it first.", "warning");
  if (d.state === "queued") {
    const { now, rest } = waitsFor(d, awaited);
    return leadOf(now, rest, "info");
  }
  if (d.state === "succeeded") {
    const { now, rest } = went(d, roots);
    return leadOf(now, rest, d.dryRun ? undefined : "success");
  }
  if (d.state === "failed") return leadOf(after("failed"), whyFailed(d, roots, e), "danger");
  if (d.state === "cancelled") {
    const newer = Number(/^superseded by #(\d+)$/.exec(d.reason || "")?.[1]) || null;
    return leadOf(after("was cancelled"), newer ? [{ delivery: newer, words: "Delivery " + newer }, " took its place."] : sentence(d.reason));
  }
  if (d.kind === "teardown") return leadOf([it + " takes its environment down."], spaced(ranFor && "It has run for " + ranFor + ".", goesOn(d, roots)), "info");
  return leadOf([it + (ranFor ? " has run for " + ranFor : " is starting") + "."], spaced(d.dryRun ? "It is a dry run, so it changes nothing." : "", goesOn(d, roots)), "info");
}
const leadOf = (now, rest, tone) => ({ now, rest: [rest].flat().filter(Boolean), tone });

// deliveryCause says what brought delivery d, after the name of whoever did where someone did: "Dan Cohen delivered it again".
export function deliveryCause(d) {
  const by = (did) => (d.startedBy ? d.startedBy.displayName : "Someone since gone") + " " + did;
  switch (d.trigger) {
    case "push": return d.startedBy ? by(d.tag ? "pushed the tag" : "pushed") : d.tag ? "Tagged" : "Pushed";
    case "redeliver": return by("delivered it again");
    case "resume": return by("resumed the environment");
    case "drift": return "Cobranch saw it drift";
    case "retry": return "Cobranch tried it again";
    case "schedule": return "Cobranch dropped it";
    default: return capitalized(d.trigger);
  }
}

// waitedWords say how long delivery d waited before it ran, and how long it ran.
export function waitedWords(d) {
  const waited = clock(d.queuedAt, d.startedAt || d.endedAt, spelledUnits);
  if (!d.startedAt) return ended(d) ? "Waited " + waited + ", and never ran" : "Waiting for " + waited;
  return "Waited " + waited + (ended(d) ? ", then ran " : ", runs for ") + clock(d.startedAt, d.endedAt, spelledUnits);
}

// rootKinds are the kinds of roots, as a root's stop says what runs it.
export const rootKinds = { terraform: "Terraform", kubernetes: "Kubernetes", helm: "Helm", image: "Image", bucket: "Bucket" };

// rootStates are how a root's state shows at its stop, and what it says there.
const rootStates = {
  waiting: { state: "next", says: "Not started" },
  running: { state: "now", says: "Running" },
  applying: { state: "now", says: "Applying" },
  succeeded: { state: "done", says: "Succeeded" },
  failed: { state: "failed", says: "Failed" },
  skipped: { state: "next", says: "Skipped", glyph: "minus" },
  stopped: { state: "next", says: "Stopped", glyph: "ban" },
};

// rootStop is how root r of delivery d shows as a stop: its name, how it stands, which says why it failed, what runs it, and
// how long it ran.
export function rootStop(d, r) {
  const standing = cantStart(r) ? { state: "needs-you", glyph: "triangle-alert", says: "It can\u2019t start" } : d.dryRun && r.state === "succeeded" ? { state: "dry" } : rootStates[r.state] || { state: "next", says: capitalized(r.state) };
  const kind = rootKinds[r.kind] || capitalized(r.kind);
  return { ...standing, ...(r.reason ? { says: (standing.says || "Only compared") + ": " + plainText(r.reason) } : {}), word: rootName(r),
    note: r.startedAt ? kind + " \u00b7 " + duration(r, spelledUnits) : r.state === "skipped" ? "Skipped" : cantStart(r) ? "Can\u2019t start" : ended(d) ? "Never started" : kind };
}

// rootWaits says what root r of delivery d, which hasn't started, waits for: roots that it depends on, or room.
export function rootWaits(r, roots) {
  const names = awaitedRoots(r, roots);
  return names.length ? "waits for " + named(names) + "." : "waits its turn.";
}

// noRoots is what stands in place of the roots of delivery d while it has none: its icon, its title and its words. It has yet to
// work them out, or it ended first, or before deliveries kept their roots.
export function noRoots(d) {
  if (!ended(d)) return { glyph: "clock", title: "No roots yet", text: "What it runs shows here once it starts, with what each root changes." };
  return { glyph: "ban", title: "No roots", text: d.startedAt ? "It ended without running a root." : "It ended before it started." };
}
// noVisitors is what a visitor sees in their place.
export const noVisitors = { glyph: "eye", title: "Roots and logs are the members\u2019", text: "The organization\u2019s members read a delivery\u2019s roots and their logs." };

// logWords say what a root's log is, after its name over it, and how long it is: count lines of the root's own container, or
// of the setup that ran before it, when that is all there is.
export const logWords = (count, isSetup) => (isSetup ? "its setup\u2019s log" : "its log") + (count ? " \u00b7 " + inFigures(count, "line") : "");

// noRootLog says why root r, which started, has no line to show: logs is every log that its delivery kept, or the error in reading
// them, and log is r's.
export function noRootLog(r, logs, log) {
  if (logs instanceof Error) return "The logs couldn\u2019t be read: " + logs.message;
  if (log ? log.live : runs(r)) return "Nothing logged yet.";
  return log ? "It logged nothing." : "No log was kept for this root.";
}
