// What the Console says of a repository's runs: how they stand together, what each says of itself, and why none shows.

import { plainText } from "../ansi.js";
import { cantStart, capitalized } from "../format.js";
import { inWords, opening } from "./words.js";

const manyFrom = 11;

// ended says how the runs that ended in the last day did, by their counts: "In the last day 41 ran: 38 passed and 3
// failed." Beside a count too large for words, the others are figures too.
function ended({ succeededCount, failedCount, cancelledCount }) {
  const count = succeededCount + failedCount + cancelledCount;
  if (!count) return "No run ended in the last day.";
  const said = (n) => (count < manyFrom ? inWords(n) : n.toLocaleString());
  const outcomes = [[succeededCount, "passed"], [failedCount, "failed"], [cancelledCount, cancelledCount === 1 ? "was cancelled" : "were cancelled"]].filter(([n]) => n);
  if (outcomes.length === 1) {
    const [[, outcome]] = outcomes;
    return "In the last day " + said(count) + (count === 1 ? " ran, and it " : count === 2 ? " ran, and both " : " ran, and all ") + outcome + ".";
  }
  const parts = outcomes.map(([n, outcome]) => said(n) + " " + outcome);
  return "In the last day " + said(count) + " ran: " + parts.slice(0, -1).join(", ") + " and " + parts.at(-1) + ".";
}

// repositoryRuns is what a repository's Jobs open with, for the counts of its runs that their first page answers: what
// goes on now, then what waits for a member and how the last day went. It is null without counts.
export function repositoryRuns(counts) {
  if (!counts) return null;
  const { waitingCount, queuedCount, runningCount } = counts;
  const wait = queuedCount === 1 ? " waits its turn" : " wait their turn";
  const lead = !runningCount ? (queuedCount ? opening(queuedCount, "run") + wait : "Nothing is running")
    : opening(runningCount, "run") + (runningCount === 1 ? " is going" : " are going") + (queuedCount ? ", and " + inWords(queuedCount) + wait : "");
  const waiting = waitingCount ? capitalized(inWords(waitingCount)) + (waitingCount === 1 ? " waits for a member to start it. " : " wait for a member to start them. ") : "";
  return [lead + ".", waiting + ended(counts)];
}

// annotated are what a status of an annotation that triggered a run says of it.
const annotated = { pending: " was queued", in_progress: " started", successful: " passed", failed: " failed" };
const reviewed = { approved: "approved it", changes_requested: "asked for changes" };

// causeWords says what queued run r, and who: "Dan Cohen pushed", "After ci/build passed". Whoever started a run, or ran
// it again, is its cause in place of what triggered it.
export function causeWords(r) {
  const { kind, name, state } = r.trigger;
  const by = (did) => (r.causedBy ? r.causedBy.displayName : "Someone since gone") + " " + did;
  if (r.attempt > 1) return by("ran it again");
  if (r.startedBy || kind === "manual") return by("started it");
  switch (kind) {
    case "push": return by("pushed");
    case "tag": return by("pushed the tag");
    case "annotation": return "After " + name + (annotated[state] || " was set");
    case "review": return by(reviewed[state] || "reviewed it");
    case "event": return by("posted " + name);
    case "schedule": return "On its schedule";
    default: return capitalized(kind);
  }
}

// reasonOf is why run r is in its state, as the server says it, but for Error after how a container exited, which is all
// that Kubernetes says of any exit code.
export const reasonOf = (r) => plainText(r.reason || "").replace(/(?<=exited \d+): Error$/, "");

// runWords is what run r says of itself in a line: why it can't start or what it waits for, what its job said it did, why
// it failed or who cancelled it; and for one that says nothing, what caused it.
export function runWords(r) {
  if (cantStart(r)) return capitalized(plainText(r.startProblem.reason));
  if (r.state === "waiting") return "Waits for a member to start it";
  const reason = capitalized(reasonOf(r));
  if (r.state === "cancelled") return !reason ? "Cancelled" : reason.startsWith("Cancelled") ? reason : "Cancelled: " + reason.charAt(0).toLowerCase() + reason.slice(1);
  return reason && reason !== "Succeeded" ? reason : causeWords(r);
}

// asked are what a status that the filters name says of the run they look for.
const asked = { pending: "waits or is queued", in_progress: "is running", successful: "has passed", failed: "has failed" };

// noRunMatches says what the filters of a list of runs look for, when it leaves none: the text words, a job, a branch and
// a status.
export function noRunMatches({ words, job, branch, status }) {
  const run = "No run" + (job ? " of " + job : "") + (branch ? " on " + branch : "");
  const matching = "\u201c" + words + "\u201d";
  if (asked[status]) return run + " " + asked[status] + (words ? ", matching " + matching : "") + ".";
  return run + (words ? " matches " + matching : " is here") + ".";
}

// noRuns is what a repository's Jobs open with before any ran: what name, the repository's, lacks for a push to start one,
// or, once it has a /cobranch.yaml, what starts one.
export const noRuns = (name, configured) => ["No runs yet.", configured ? "A job runs once what it names under on happens, such as a push."
  : name + " has no cobranch.yaml, so a push starts nothing."];
