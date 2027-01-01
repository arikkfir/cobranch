// What the Console says on a run's own page (lib/run.js): the sentence that is its title, what each of its steps says of
// itself, how its job's last runs went, and what stands where it has no log to show.

import { plainText } from "../ansi.js";
import { cantStart, capitalized, fromNow, spelledUnits, startProblemText } from "../format.js";
import { candidateFor, candidateWords } from "../mergequeue.js";
import { began, duration, ran, runLeft, waited } from "../runs.js";
import { reasonOf } from "./runs.js";
import { inWords, sentence, sentences, unstopped } from "./words.js";

// active are the states of a run that hasn't ended.
export const active = ["waiting", "queued", "running"];

// lastPass says when the job of failed run r last passed on main: pass is its newest run that did.
function lastPass(r, pass) {
  if (!pass) return "";
  const passed = fromNow(pass.endedAt || pass.queuedAt) + ".";
  if (r.ref !== "refs/heads/main") return "The same job passed on main " + passed;
  return (pass.number > r.number ? "It passed since, " : "It last passed ") + passed;
}

// lostWords says how often r lost its pod to the pod's machine and started again, unless its reason does.
function lostWords(r) {
  if (!r.lostPodCount || /^its machine went away/.test(r.reason)) return "";
  const again = r.state === "queued" ? ", so it starts again." : ", so it started again.";
  return "Its machine went away" + (r.lostPodCount === 1 ? "" : r.lostPodCount === 2 ? " twice" : " " + inWords(r.lostPodCount) + " times") + again;
}

// runLead is the sentence that r's page opens with: how r stands in tone, and the rest, what it waits for, how long it has
// left, what its job said or why it failed. steps are its steps as far as the page has them, mayStart says that its viewer may start it, and
// pass is the newest run of its job that passed on main. runNumber is another run that the rest names.
export function runLead(r, steps = [], { mayStart = false, pass } = {}) {
  const job = r.job.displayName, lost = lostWords(r), left = sentence(runLeft(r, steps, spelledUnits)), reason = r.reason === "Succeeded" ? "" : reasonOf(r);
  const after = (verb, how) => job + " " + verb + (began(r, steps) ? " " + how + " " + ran(r, steps, spelledUnits) : " before it started") + ".";
  if (cantStart(r)) return { now: job + " can't start.", rest: capitalized(startProblemText(r.startProblem)), tone: "warning" };
  const cancelledBy = /^cancelled by (.+)$/.exec(reason);
  const named = r.state === "queued" || r.state === "cancelled" ? Number(/#(\d+)/.exec(reason)?.[1]) || undefined : undefined;
  return { runNumber: named, ...{
    waiting: () => ({ now: job + " waits for " + (mayStart ? "you" : "a member") + " to start it.", rest: "It was pushed from outside the organization, so a member looks at it first.", tone: "warning" }),
    queued: () => ({ now: job + " waits its turn.", rest: sentences(sentence((/^waits /.test(reason) ? "It " : "") + reason), lost, left), tone: "info" }),
    running: () => ({ now: job + (began(r, steps) ? " has run for " + ran(r, steps, spelledUnits) : " is starting") + ".", rest: sentences(sentence(r.startProblem?.reason), lost, left), tone: "info" }),
    succeeded: () => ({ now: after("passed", "in"), rest: sentences(sentence(reason), lost), tone: "success" }),
    failed: () => ({ now: after("failed", "after"), rest: sentences(sentence(reason), lost, lastPass(r, pass)), tone: "danger" }),
    cancelled: () => ({ now: after("was cancelled", "after"), rest: cancelledBy ? sentence(cancelledBy[1] + " cancelled it") : sentence(reason) }),
  }[r.state]() };
}

// stepStates are how a step's state shows at its stop, and what it says there.
const stepStates = {
  succeeded: { state: "done", says: "Succeeded" },
  failed: { state: "failed", says: "Failed" },
  running: { state: "now", says: "Running" },
  waiting: { state: "next", says: "Not started", note: "Not started" },
  unknown: { state: "next", says: "Ran before runs kept their steps' states" },
};
const skipped = { state: "next", glyph: "minus", says: "Skipped", note: "Skipped" };

// stepStop is how step s of r shows as a stop of a line: its name, how it stands, which says why it failed, and how long it
// ran. A step that never started in a run that ended was skipped.
export function stepStop(r, s) {
  const standing = s.state === "waiting" && !active.includes(r.state) ? skipped : stepStates[s.state] || stepStates.unknown;
  return { ...standing, word: s.name, says: standing.says + (s.reason ? ": " + s.reason : ""), ...(s.startedAt ? { note: duration(s, spelledUnits) } : {}) };
}

// queuedStop is how r's wait shows as the first stop of its line: until r began, and how long it took.
export function queuedStop(r, steps, mayStart) {
  const over = began(r, steps) || r.endedAt, waits = (state, what) => ({ state, says: "Waits for " + what });
  return { word: "Queued", ...(over ? { state: "done", says: "Its wait is over" } : cantStart(r) ? { state: "needs-you", glyph: "triangle-alert", says: "It can't start" }
    : r.state === "waiting" ? waits(mayStart ? "needs-you" : "now", mayStart ? "you" : "a member") : waits("now", r.state === "running" ? "its pod" : "its turn")),
    note: (over ? "" : "for ") + waited(r, steps, spelledUnits) };
}

// stepWords say how step s went, after its name over its log: how long it ran, and how it ended, but for Error, which is all
// that Kubernetes says of any exit code. A step that its run's end stopped failed without one, which it doesn't say.
export function stepWords(s) {
  if (!s.startedAt) return "";
  const time = duration(s, spelledUnits);
  if (s.state === "running") return "Running for " + time;
  if (s.state !== "failed") return "Ran for " + time;
  return ["Failed after " + time, s.reason && s.reason !== "Error" ? plainText(s.reason) : null, s.exitCode ? "exited " + s.exitCode : null].filter(Boolean).join(" \u00b7 ");
}

// noLog says why step s of r has no line to show: logs is every log that r kept, or the error in reading them, and log is
// that of s.
export function noLog(r, s, logs, log) {
  if (logs instanceof Error) return "The logs couldn't be read: " + logs.message;
  if (s.state === "waiting") return active.includes(r.state) ? "It hasn't started yet." : "It never started.";
  if (log) return log.live ? "Nothing logged yet." : "It logged nothing.";
  if (s.state === "running") return "Nothing logged yet.";
  return logs.length ? "No log was kept for this step." : "This installation keeps no logs: it has no object store for them.";
}

// nothingYet is what stands in place of a log while r has none: its icon, its title and its words. A webhook's receiver keeps
// its own, and a run that ended before any step started has none.
export function nothingYet(r) {
  if (r.definition.kind === "webhook") return { glyph: "webhook", title: "Its log is not here", text: (r.startedAt ? "Cobranch posted this run to " : "Cobranch posts this run to ") + r.definition.webhook.url + ", which runs the job and keeps its own log." };
  if (r.definition.kind === "agent") return noTask(r);
  if (active.includes(r.state)) return { glyph: "clock", title: "Nothing to read yet", text: "The log of each step shows here once it starts." };
  if (r.startedAt) return { glyph: "clock", title: "Nothing to read yet", text: "Its steps and their logs show here once Cobranch kept them from its pod, which can take a few minutes." };
  return { glyph: "ban", title: "No log", text: "It ended before any of its steps started." };
}

// noTask is what stands in place of the task of an agent's run r that has none to show: it waits, it ended before it started
// one, or its task is one that the viewer may not see.
function noTask(r) {
  if (!r.taskNumber && active.includes(r.state)) return { glyph: "clock", title: "No task yet", text: "What its agent does shows here once the run starts." };
  if (r.taskNumber) return { glyph: "eye", title: "Not yours to read", text: "Its task's assigner, the organization's admins and whoever reads its repository see its task." };
  return { glyph: "ban", title: "No task", text: "The run ended before it started one." };
}

// lastRunsTitle heads the strip of a job's last runs, count of them, and lastRunsWords say how those that ended went: that
// those that failed are all of the branch that r ran for, or how many passed, failed and were cancelled.
export const lastRunsTitle = (count) => (count === 1 ? "This job\u2019s only run" : "This job\u2019s last " + count + " runs");
export function lastRunsWords(r, runs) {
  const ended = runs.filter(({ state }) => !active.includes(state)), own = ended.filter(({ ref }) => ref === r.ref), of = (state, among = ended) => among.filter((one) => one.state === state);
  if (!ended.length) return "None of them ended yet.";
  const ownFailedCount = of("failed", own).length;
  if (r.state === "failed" && r.ref.startsWith("refs/heads/") && ownFailedCount && ownFailedCount === of("failed").length && of("succeeded").length > of("succeeded", own).length) {
    return "It fails on this branch only: " + (ownFailedCount === own.length ? (own.length === 1 ? "its one run." : own.length === 2 ? "both of its runs." : "all " + inWords(own.length) + " of its runs.") : inWords(ownFailedCount) + " of its " + inWords(own.length) + " runs.");
  }
  const were = (count) => (count === 1 ? "was cancelled" : "were cancelled"), counts = [[of("succeeded").length, () => "passed"], [of("failed").length, () => "failed"], [of("cancelled").length, were]].filter(([count]) => count);
  if (counts.length === 1) return (ended.length === 1 ? "It " : "All of them ") + counts[0][1](ended.length) + ".";
  // Beside a count too large for words, the others are figures too.
  const parts = counts.map(([count, went]) => (counts.some(([one]) => one > 10) ? String(count) : inWords(count)) + " " + went(count));
  return capitalized(parts.slice(0, -1).join(", ") + " and " + parts.at(-1)) + ".";
}

// outcomeWords are all that one of a job's last runs says in their strip.
const outcomes = { waiting: "waits for a member", queued: "waits its turn", running: "runs", succeeded: "passed", failed: "failed", cancelled: "was cancelled" };
export function outcomeWords(r) {
  const branch = r.ref.startsWith("refs/heads/") ? r.ref.slice("refs/heads/".length) : null, candidate = candidateFor(r.candidate, branch);
  return "#" + r.number + " " + outcomes[r.state] + " " + (r.endedAt ? fromNow(r.endedAt) : "now") + (candidate ? ", for " + candidateWords(candidate) : branch ? ", on " + branch : "");
}

// attemptWords say which attempt at its job's work r is: first is the number of the run that it runs again.
export const attemptWords = (r) => (r.rerunOf ? "Attempt " + r.attempt + " of" : "First attempt");

// idTokenWords say how many ID tokens r was issued, for which audiences, which a visitor's r doesn't say.
export const idTokenWords = (r) => r.idTokensIssued + (r.idTokensIssued === 1 ? " ID token" : " ID tokens") + (r.idTokenAudiences?.length ? ", for " + r.idTokenAudiences.join(", ") : "");
