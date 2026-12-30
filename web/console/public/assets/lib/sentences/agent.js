// What an agent's page says (lib/agentpage.js): the sentence it opens with, what its Tiles say under their names, and what
// its parts say of its work now, its issues, its tasks and each thing it does. Where an agent stands is
// lib/agentstanding.js's. who and key draw a principal and an issue's key in a sentence, and are their names by default.

import { hiddenTask, lasted, micros } from "../agent.js";
import { andList, capitalized, clock, money, separated } from "../format.js";
import { agentStateOf } from "../issueviews.js";
import { callLine } from "../terminal.js";
import { firstLine, planTask } from "./agents.js";
import { countOf, inWords } from "./words.js";

const nameOf = (principal) => principal.displayName, keyOf = (issue) => issue.identifier;

// closed is words as a sentence ends.
const closed = (words) => (/[.!?\u2026]$/.test(words) ? words : words + ".");

// placeWords is where a task works, in a sentence: its branch by its number, its repository, or none.
const placeWords = ({ repositorySlug, branch, branchNumber }) => (branchNumber ? "#" + branchNumber + " of " + repositorySlug : repositorySlug ? (branch ? branch + " of " : "") + repositorySlug : "");

// taskWords say what an agent does as it works on t.
function taskWords(t) {
  if (hiddenTask(t)) return "is answering somebody in private";
  if (t.private) return "is answering in a private conversation";
  if (t.kind === "chat" || t.kind === "issue_chat") return "is answering" + (t.issue ? " on " + t.issue.identifier : placeWords(t) ? " on " + placeWords(t) : "");
  if (planTask(t)) return "is writing its plan for " + t.issue.identifier;
  if (t.kind === "job") return "is running a job" + (t.repositorySlug ? " of " + t.repositorySlug : "");
  return "is working" + (t.issue ? " on " + t.issue.identifier : placeWords(t) ? " on " + placeWords(t) : "");
}

// standWords say how an agent that is on nothing stands on issue, by its state.
const standWords = {
  approval: (issue) => "waits for a yes to its plan for " + issue.identifier, answer: (issue) => "waits for an answer on " + issue.identifier,
  resume: (issue) => "stopped on " + issue.identifier + " before it was done",
  paused: (issue) => "is paused on " + issue.identifier, asleep: (issue) => (issue.kind === "epic" ? "leads " + issue.identifier + ", and has nothing to do on it now" : "has nothing left to do on " + issue.identifier),
};

// agentNow is what an agent's page opens with, from where it stands.
export function agentNow({ agent, state, task, issue, queuedCount }) {
  if (state === "retired") return agent.name + " is retired.";
  if (task) return agent.name + " " + (state === "queued" ? (queuedCount === 1 ? "has a task that waits to start" : "has " + inWords(queuedCount) + " tasks that wait to start")
    : task.state === "waiting" ? "asked a question" + (task.issue ? " on " + task.issue.identifier : "") + ", and waits for the answer" : taskWords(task)) + ".";
  if (issue) return agent.name + " " + standWords[state === "needs_you" ? issue.drive.needs : state](issue) + ".";
  return agent.name + (agent.model ? " is free." : " has no model yet.");
}

// waitClauses say of issues that wait for somebody what they wait for, each kind with their keys, three at most.
const waitClauses = {
  approval: ["One of its plans waits for a yes: ", (count) => capitalized(inWords(count)) + " of its plans wait for a yes: "],
  answer: ["It waits for an answer on ", () => "It waits for answers on "], resume: ["It stopped, and waits to go on, with ", () => "It stopped, and waits to go on, with "],
};
const mostKeys = 3;

// agentMore is what else an agent's page says at its top, in parts: what the agent is for, how many issues it holds, and
// those that wait for somebody, waiting, by what each needs, each a link of key's, unless that is only the issue that agentNow
// names: the one it stands still on, or the one that its task asked a question on. A retired agent says why it is.
export function agentMore({ agent, heldCount, issue, task }, waiting, key = keyOf) {
  if (agent.retiredAt) return ["The file /cobranch.yaml on main of " + agent.repositorySlug + " no longer declares it, so it takes no new task. Declared there again under its name, it comes back."];
  const parts = [[agent.description && closed(agent.description), heldCount ? "It holds " + countOf(heldCount, "issue") + "." : "", agent.model ? "" : "It can\u2019t take a task without one."].filter(Boolean).join(" ")];
  for (const [needs, [one, more]] of Object.entries(waitClauses)) {
    const issues = waiting.filter((of) => of.drive.needs === needs), shown = issues.slice(0, mostKeys);
    const named = issue ?? (needs === "answer" && task?.state === "waiting" ? task.issue : null);
    if (!issues.length || (issues.length === 1 && issues[0].identifier === named?.identifier)) continue;
    parts.push(" " + (issues.length === 1 ? one : more(issues.length)), ...shown.flatMap((of, i) => [i ? (i === issues.length - 1 ? " and " : ", ") : "", key(of)]),
      issues.length > mostKeys ? " and " + inWords(issues.length - mostKeys) + " more." : ".");
  }
  return parts.filter(Boolean);
}

// The notes under the names of an agent's Tiles: what it is on, what it holds, what became of its tasks this month, whose
// counts outcomes are (null where the month wasn't read), and what it runs on.
export function nowNote({ state, task, issue, queuedCount }, directs) {
  if (state === "working") return task.issue && !hiddenTask(task) ? "On " + task.issue.identifier : placeWords(task) ? "On " + placeWords(task) : "At work";
  if (state === "needs_you") return directs ? "Waits for you" : "Waits for an answer";
  if (state === "queued") return capitalized(countOf(queuedCount, "task")) + (queuedCount === 1 ? " waits" : " wait");
  return { paused: "Paused on " + issue?.identifier, asleep: "Nothing left to do", retired: "Takes no task" }[state] ?? "Nothing right now";
}
export const issuesNote = (heldCount) => (heldCount ? heldCount.toLocaleString("en") + " that it holds" : "None now");
export function tasksNote(month) {
  if (!month) return "What it did";
  if (!month.tasks) return "None this month";
  return month.tasks.toLocaleString("en") + " this month" + (month.outcomes?.succeededCount ? ", " + month.outcomes.succeededCount.toLocaleString("en") + " succeeded" : "");
}
export const setupNote = ({ model, cap, retiredAt }) => (model ? separated([model, cap ? money(cap) + " a task" : "no cap"]).join("") : retiredAt ? "As it was" : "No model yet");

const ordinals = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
// nth is the place of a count in words up to the tenth, and in figures past it: 11th, 21st.
export function nth(n) {
  if (ordinals[n - 1]) return ordinals[n - 1];
  const last = n % 100 > 10 && n % 100 < 14 ? 0 : n % 10;
  return n.toLocaleString("en") + (["th", "st", "nd", "rd"][last] ?? "th");
}

// taskStory says, in parts, whose task t is and what it may do: for an issue the agent holds, whose work on it is drive,
// which of the issue's tasks it is and who assigned the issue, in the epic if it is in one.
export function taskStory(t, issue, drive, { who = nameOf, key = keyOf } = {}) {
  const giver = drive?.assignedBy ?? t.assignedBy, may = giver ? [" It may do no more than ", who(giver), " may."] : [];
  if (t.kind === "job") return ["The task of " + (t.run ? "run #" + t.run : "a run that is gone") + (t.assignedBy ? ", which the job " : "."), ...(t.assignedBy ? [who(t.assignedBy), " started."] : [])];
  if (t.issue && t.kind !== "issue_chat" && drive) {
    return ["Its " + nth(t.issue.taskIndex) + " task on ", key(t.issue), ...(giver ? [", which ", who(giver), " assigned it"] : []), ...(issue?.epic ? [" in epic ", key(issue.epic)] : []), ".", ...may];
  }
  const asked = t.kind === "chat" || t.kind === "issue_chat" ? "asked for it" : "gave it this task";
  return t.assignedBy ? [who(t.assignedBy), " " + asked, ...(t.issue ? [" on ", key(t.issue)] : []), ". It may do no more than they may."] : [];
}

// issueStory says, in parts, how an agent stands on an issue that it is on no task for: what it waits for, who paused it,
// or that nothing is left to do.
export function issueStory(issue, drive, { who = nameOf, key = keyOf } = {}) {
  const assigned = drive?.assignedBy ? [who(drive.assignedBy), " assigned it", ...(issue.epic ? [" in epic ", key(issue.epic)] : []), ". "] : [];
  if (agentStateOf(issue.drive) === "paused") return [...assigned, ...(drive?.pausedBy ? [who(drive.pausedBy), " paused it, and it"] : ["It is paused, and"]), " starts nothing until somebody lets it go on."];
  if (issue.drive.state === "needs_you") return [...assigned, { approval: "Nothing starts until its plan gets a yes.", answer: "It asked a question, and goes on once somebody answers it.", resume: "Its task ended before the work was done. It goes on once somebody lets it." }[issue.drive.needs]];
  return [...assigned, "It ended its last task with nothing left to do."];
}

// dayAndTime is when something happened, short: its time today, or its day.
const dayAndTime = (at, now = Date.now()) => (new Date(at).toDateString() === new Date(now).toDateString() ? clock(at) : new Date(at).toLocaleDateString("en", { day: "numeric", month: "short" }));

// taskStops are the stops of t, a task of its own: it was given, it works, and it ends (lib/ui/data.js lineOfStops).
export function taskStops(t, now = Date.now()) {
  const given = { state: "done", word: t.kind === "job" ? "Started" : t.private || /chat$/.test(t.kind) ? "Asked" : "Given", note: dayAndTime(t.createdAt, now) + (t.assignedBy ? ", by " + t.assignedBy.displayName : "") };
  const works = t.state === "queued" ? { state: "next", word: "Waits to start", note: "Its turn comes" } : t.state === "waiting" ? { state: "needs-you", word: "Asks", note: "Waits for the answer" }
    : { state: "agent", word: "Works", note: "for " + lasted(t.startedAt, now) };
  return [given, works, { state: "next", word: "Ends", note: "and says what it did" }];
}

// driveStops are the stops of an agent's work on an issue, which drive is, with the task t it is on, if any: it was
// assigned, it plans, it works to that plan, and nothing is left to do.
export function driveStops(drive, t, now = Date.now()) {
  const plan = drive.plans.at(-1), state = agentStateOf(drive), planned = plan?.state === "approved", done = drive.state === "asleep", version = plan ? "Version " + plan.number : "";
  const held = state === "paused" ? { state: "needs-you", note: "Paused" } : drive.needs === "answer" ? { state: "needs-you", note: "Waits for an answer" } : drive.needs === "resume" ? { state: "failed", note: "Stopped before it was done" } : null;
  const at = t && t.state === "running" ? { state: "agent", note: "for " + lasted(t.startedAt, now) } : { state: "agent", note: "Waits to start" };
  return [{ state: "done", word: "Assigned", note: dayAndTime(drive.createdAt, now) + (drive.assignedBy ? ", by " + drive.assignedBy.displayName : "") },
    { word: "Plans", ...(planned || done ? { state: "done", note: planned ? version + ", approved" : "" } : plan?.state === "waiting" && !drive.pausedAt ? { state: "needs-you", note: version + " waits for a yes" } : held ?? at) },
    { word: "Works", ...(done ? { state: "done", note: "" } : planned ? held ?? at : { state: "next", note: "Once its plan has a yes" }) },
    { word: "Done", ...(done ? { state: "done", note: "Nothing left to do" } : { state: "next", note: "" }) }].map(({ note, ...stop }) => (note ? { ...stop, note } : stop));
}

// spentFacts are what the work on now came to, each an amount among words, [before, amount, after]: this task against its
// cap, and the issue, over all of its tasks.
export const spentFacts = (t, drive) => [t && t.state !== "queued" ? ["This task ", money(t.spentUSD), t.cap ? " of " + money(t.cap) : ""] : null, drive && micros(drive.spentUSD) ? [t?.issue || !t ? "The issue " : "", money(drive.spentUSD), ""] : null].filter(Boolean);

// The verbs of the tools an agent has: OpenCode's own by their names, then Cobranch's by how theirs start.
const toolDeeds = {
  shell: ["Ran", "Running", "square-terminal"], read: ["Read", "Reading", "file-text"], grep: ["Searched for", "Searching for", "search"], glob: ["Looked for", "Looking for", "search"],
  write: ["Wrote", "Writing", "pencil"], edit: ["Edited", "Editing", "pencil"], apply_patch: ["Edited", "Editing", "pencil"], subagent: ["Sent a helper to", "A helper is on", "bot"],
  ask: ["Asked", "Asking", "message-square"], post_message: ["Said", "Saying", "message-square"], finish: ["Finished", "Finishing", "circle-check"],
};
const toolStarts = [[/^(read|get|list|find|search|blame)_/, ["Read", "Reading", "file-text"]], [/^(post|start|submit)_/, ["Sent", "Sending", "message-square"]], [/^(write|update|set|edit|add|save|create)_/, ["Wrote", "Writing", "pencil"]]];

// deedOf says what a step of a transcript (lib/transcript.js stepsOf) that thinks, says or calls a tool did: a verb, while
// it runs or since, what to, whether that is code, and the icon.
export function deedOf({ kind, text, call }, running) {
  if (kind === "think") return { verb: "Thought", what: firstLine(text), glyph: "brain" };
  if (kind === "say") return { verb: "Said", what: firstLine(text), glyph: "sparkles" };
  // Cobranch's other tools are called through one of them, which names the tool.
  const wrapped = call.name === "cobranch" && call.arguments?.tool, name = String(wrapped || call.name || "a tool"), args = wrapped ? call.arguments.input : call.arguments;
  const [did, doing, glyph] = toolDeeds[name] ?? toolStarts.find(([start]) => start.test(name))?.[1] ?? ["Called", "Calling", "wrench"], verb = running ? doing : did;
  if (name === "subagent") return { verb, what: args?.description || "look into something", glyph };
  if (name === "finish") return { verb, what: "", glyph };
  const own = toolDeeds[name], subject = name === "shell" ? args?.command : own ? args?.pattern ?? args?.filePath ?? args?.path ?? args?.question ?? args?.body : null;
  if (typeof subject === "string") return { verb, what: name === "shell" ? subject.replace(/\s+/g, " ") : /^(ask|post_message)$/.test(name) ? firstLine(subject) : subject, isCode: !/^(ask|post_message)$/.test(name), glyph };
  const { line } = callLine(args);
  return { verb, what: [own ? "" : name.replace(/_/g, " ").replace(/^(read|get|list|find|search|blame|post|start|submit|write|update|set|edit|add|save|create) /, ""), line].filter(Boolean).join(" "), glyph };
}

// issueStands says how an agent stands on one of its issues, in a few words, and with drive, its work on it, who holds it
// up.
export function issueStands(issue, task) {
  const state = agentStateOf(issue.drive);
  if (state === "needs_you") return { approval: "Its plan waits for a yes", answer: "It asked a question", resume: "It stopped before it was done" }[issue.drive.needs];
  if (state === "paused") return "Starts nothing until it goes on";
  if (state === "asleep") return "Nothing left to do on it now";
  if (state === "planning") return task?.state === "running" ? "Writing its plan, for " + lasted(task.startedAt, Date.now()) : "Its plan is next";
  return task?.state === "running" ? "At work, for " + lasted(task.startedAt, Date.now()) : task?.state === "waiting" ? "Waits for an answer" : "Its next task waits to start";
}
// placedBy says, in parts, why an agent holds an issue: the epic it is in, or who assigned it.
export const placedBy = (issue, drive, { who = nameOf, key = keyOf } = {}) => (issue.epic ? ["In epic ", key(issue.epic)] : drive?.assignedBy ? ["Assigned by ", who(drive.assignedBy)] : []);

// taskGiven says, in parts, how a task of an agent's list came to it: who gave it or asked, or which run it is.
export function taskGiven(t, { who = nameOf } = {}) {
  if (hiddenTask(t)) return ["Asked in private"];
  if (t.kind === "job") return t.assignedBy ? [who(t.assignedBy), t.run ? " #" + t.run : ""] : [t.run ? "Run #" + t.run : "A job"];
  return t.assignedBy ? [t.private ? "Asked by " : /chat$/.test(t.kind) ? "Asked by " : "From ", who(t.assignedBy)] : [];
}
// taskEnded is what a task's list says of how it stands: at its cap for one that spent it all.
export const taskEnded = ({ state, capReached }, word) => (state === "failed" && capReached ? "Ended at its cap" : word);

// monthOutcomes says what became of an agent's tasks of the month: how many succeeded, failed, were cancelled or go on.
export function monthOutcomes({ tasks, outcomes }) {
  if (!tasks) return "No task this month.";
  const { succeededCount, failedCount, cappedCount, cancelledCount, activeCount } = outcomes ?? {};
  const clauses = [succeededCount && succeededCount.toLocaleString("en") + " succeeded", failedCount && failedCount.toLocaleString("en") + " failed" + (!cappedCount ? "" : (cappedCount === failedCount ? "" : ", " + cappedCount.toLocaleString("en") + " of them") + " at the cap"),
    cancelledCount && cancelledCount.toLocaleString("en") + (cancelledCount === 1 ? " was cancelled" : " were cancelled"), activeCount && activeCount.toLocaleString("en") + (activeCount === 1 ? " goes on" : " go on")].filter(Boolean);
  return tasks.toLocaleString("en") + (tasks === 1 ? " task" : " tasks") + " this month" + (clauses.length ? ": " + andList(clauses) : "") + ".";
}
