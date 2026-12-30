// What an issue's page says of the agent that has it (lib/journey.js), beside what it says of the issue (issue.js): where the
// agent stands, what it waits for and what it left. The API calls its work on the issue the issue's drive, and task is the task
// of it that it is on or was on last, null for a viewer who doesn't read the issue's repository.

import { ago, atWhen, capitalized, money, onDay, sinceWhen } from "../format.js";
import { agentStateOf, agentStates } from "../issueviews.js";
import { agentBranches, atWork, leads, numberOf } from "./issue.js";
import { countOf, unstopped } from "./words.js";

const closedAs = ["canceled", "duplicate", "delivered"], gone = "someone since gone";
const nameOf = (principal) => principal?.displayName ?? gone;
export const isQueued = (drive) => drive.task?.state === "queued";
// planOf is the plan that drive's agent works by or waits with: its newest.
export const planOf = (drive) => drive.plans.at(-1) ?? null;
// waitingPlan is the plan that waits for a yes, null without one.
export const waitingPlan = (drive) => (drive.state !== "ended" && planOf(drive)?.state === "waiting" ? planOf(drive) : null);
// isStranded is whether nobody's rights carry drive's work any more: whoever assigned the issue is gone.
export const isStranded = (drive) => !drive.assignedBy;

// keptWords say what became of what an agent pushed, given the branches of its issue.
const keptWords = (branches) => (branches.length ? "What it pushed is kept." : "It pushed nothing.");

// needSays is what an issue's page says while its agent needs a person.
function needSays(drive, name, branches) {
  if (drive.needs === "answer") return [name + " has a question, and waits for an answer.", keptWords(branches)];
  if (drive.needs === "resume") return [name + " stopped before the work was done.", keptWords(branches)];
  return [name + " has it, and its plan waits for a yes.", branches.length ? "It pushes nothing more before that." : "It read the issue and the code, and pushed nothing."];
}

// planningSays is what it says while its agent writes a plan, its first or another.
function planningSays(drive, name) {
  const plan = planOf(drive);
  if (plan?.state === "changes_asked") return [name + " writes plan " + (plan.number + 1) + ",", "with the changes that " + nameOf(plan.answeredBy) + " asked for. It pushes nothing before a yes."];
  return isQueued(drive) ? [name + " has it, and starts soon.", "It plans first, and pushes nothing before a yes."] : [name + " has it, and writes its plan.", "It reads the issue and the code, and pushes nothing before a yes."];
}

// workingSays is what it says while its agent works.
function workingSays(issue, drive, name, branches) {
  const plan = drive.plans.findLast(({ state }) => state === "approved"), pushed = agentBranches(branches, drive);
  return ["In progress.", name + (plan ? " does what plan " + plan.number + " says" : " works on it"), ...(pushed.length ? [", and pushed ", numberOf(issue, pushed.at(-1)), ...(pushed.at(-1).stops?.push.pushedAt ? [" " + ago(pushed.at(-1).stops.push.pushedAt)] : [])] : []), "."];
}

// journeySentence is what issue's page says of how far the issue is while an agent has it, as issueSentence answers it, or null
// where the issue's own sentence says more: once the work is reviewed, blocked or done.
export function journeySentence(issue, drive, branches) {
  const says = (tone, [lead, ...rest]) => ({ tone, lead: [lead], rest }), name = drive.agent.displayName, state = agentStateOf(drive);
  if (state === null) return closedAs.includes(issue.status) || atWork(branches).length || !leads[issue.status] ? null
    : says("neutral", [leads[issue.status] + ". " + name + " has it, and does nothing about it.", "Its work ended when the issue closed, and starts over with a plan."]);
  if (state === "needs_you") return says("warning", needSays(drive, name, branches));
  if (issue.status !== "in_progress" || issue.blockedBy?.length) return null;
  if (state === "planning") return says("ai", planningSays(drive, name));
  if (state === "working") return says("ai", workingSays(issue, drive, name, branches));
  if (state === "asleep") return says("neutral", ["In progress, and " + name + " is done for now.", "It did what its plan says. Asleep it costs nothing."]);
  return says("neutral", waitingPlan(drive) ? [name + " is paused, and its plan waits for a yes.", "A yes counts, and its work starts once someone resumes it."]
    : ["In progress, and paused.", name + " stopped where it was. " + (branches.length ? "What it pushed is kept, and it goes on" : "It goes on") + " once someone resumes it."]);
}

// endedSays is what a closed issue's sentence says after its own words, of the agent whose work closed with it.
export const endedSays = (issue, drive, branches) => (!closedAs.includes(issue.status) ? "" : issue.status === "delivered" ? " " + drive.agent.displayName + "\u2019s work on it ended." : " " + drive.agent.displayName + "\u2019s work on it ended too. " + keptWords(branches));

// needsSince is since when drive's agent waits for a person.
const needsSince = (drive, task) => (drive.needs === "approval" ? planOf(drive)?.postedAt : drive.needs === "resume" ? task?.endedAt : null) ?? drive.updatedAt;

// journeyStop is what the agent changes of the stop that issue is at (issueStops): its state, its icon and its note.
export function journeyStop(issue, drive, task, now = new Date()) {
  const state = agentStateOf(drive), name = drive.agent.displayName;
  if (state === "needs_you") return { state: "needs-you", glyph: undefined, says: agentStates.needs_you.says, note: { approval: "Plan posted ", answer: "Asked ", resume: "Stopped " }[drive.needs] + (drive.needs === "approval" ? sinceWhen : atWhen)(needsSince(drive, task), now) };
  if (state === null || issue.status !== "in_progress") return {};
  const { icon: glyph, says } = agentStates[state];
  if (state === "paused") return { state: "agent", glyph, says, note: "Paused " + atWhen(drive.pausedAt, now) };
  if (state === "asleep") return { state: "agent", glyph, says };
  if (state === "planning" && isQueued(drive)) return { state: "agent", glyph: "bot", says: "Its agent starts soon", note: "Since " + sinceWhen(drive.createdAt, now) };
  return { state: "agent", glyph: "bot", says, note: name + (state === "working" ? " works" : planOf(drive) ? " plans again" : " plans") };
}

// planStates say where a plan stands, after its number.
export const planStates = { waiting: "waits for a yes", approved: "approved", changes_asked: "changes asked", replaced: "replaced by a newer one", closed: "never answered" };

// standsSince is since when an agent stands as it does, or what it is about to do.
function standsSince(issue, drive, task, directs, now) {
  const state = agentStateOf(drive), plan = planOf(drive);
  if (state === null) return capitalized(atWhen(drive.endedAt, now)) + (closedAs.includes(issue.status) ? ", with the issue" : ", when the issue closed");
  if (state === "paused") return "By " + nameOf(drive.pausedBy) + (drive.pausedBy ? " " : ", ") + atWhen(drive.pausedAt, now);
  if (state === "needs_you") {
    const at = needsSince(drive, task);
    if (drive.needs === "resume" && task && !isStranded(drive)) return "Its task " + (task.capReached ? "reached its limit " : task.state === "cancelled" ? "was cancelled " : "failed ") + atWhen(at, now);
    return (directs ? "Waits since " : "Since ") + sinceWhen(at, now);
  }
  if (isQueued(drive)) return "Waits for its turn";
  if (state === "planning" && !plan) return "No plan yet";
  return (state === "planning" ? "It started again " + atWhen(task?.startedAt ?? drive.updatedAt, now) : "Since " + sinceWhen((state === "asleep" ? task?.endedAt : task?.startedAt) ?? drive.updatedAt, now));
}

// agentLine is what the row of an issue's agent says: word, where it stands, in tone, since when, and who gave it the issue.
// directs is whether the viewer may answer it: to anyone else it waits for a person.
export function agentLine(issue, drive, task, directs, now = new Date()) {
  const state = agentStateOf(drive), known = agentStates[state] ?? { word: "Ended", tone: "neutral" };
  return { word: state === "needs_you" && !directs ? "Waits for a person" : known.word, tone: known.tone, since: standsSince(issue, drive, task, directs, now),
    given: "Assigned by " + nameOf(drive.assignedBy) + (drive.assignedBy ? " " : ", ") + atWhen(drive.createdAt, now) };
}

// noBranchSays is what an issue's page says in place of its branches while its agent has pushed none: a viewer who reads no task
// of the agent's may have one kept from them.
export const noBranchSays = (drive) => (!drive.task ? "No branch that you may see." : drive.plans.some(({ state }) => state === "approved") ? "No branch yet. " + drive.agent.displayName + " pushes one as it works." : "No branch yet. It pushes one once its plan has a yes.");

// stoppedSays is why drive's agent stopped before it was done, from the task that ended, and what starts it again.
export function stoppedSays(drive, task) {
  const name = drive.agent.displayName, resumes = "Resume starts another task, with its files and its conversation as they were.";
  if (isStranded(drive)) return { title: name + " can\u2019t go on", text: "It works within the rights of whoever assigned it, and they are gone or may no longer give agents work. Take the issue yourself, then give it to " + name + " again.", foot: "It starts over with a plan. Its branch and its notes stay." };
  if (!task) return { title: name + "\u2019s task ended before the work was done", text: "", foot: resumes };
  const reason = task.reason && task.reason.toLowerCase() !== task.state ? task.reason : "";
  if (task.capReached) return { title: name + "\u2019s task reached " + (task.cap ? money(task.cap) : "its limit"), text: "That is the most that one of its tasks may spend. Resume gives the next one as much again.", foot: resumes };
  if (task.state === "cancelled") return { title: capitalized(nameOf(task.cancelledBy)) + " cancelled " + name + "\u2019s task", text: reason && "\u201c" + reason + "\u201d", foot: resumes };
  if (task.state === "failed") return { title: name + "\u2019s task failed", text: reason && unstopped(reason) + ".", foot: resumes };
  return { title: name + "\u2019s task ended before the work was done", text: "", foot: resumes };
}

// tookTime is how long something took, as a tile's figure says it: 2 h 33 min.
export function tookTime(from, to) {
  const minutes = Math.max(1, Math.round((new Date(to) - new Date(from)) / 60000)), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  if (days) return days + (days === 1 ? " day" : " days") + (hours % 24 ? " " + (hours % 24) + " h" : "");
  return hours ? hours + " h" + (minutes % 60 ? " " + (minutes % 60) + " min" : "") : minutes + " min";
}

// broughtFigures are the figures of an issue that an agent's work delivered at deliveredAt, each a value over what it counts.
export function broughtFigures(drive, task, deliveredAt) {
  const plan = planOf(drive), taskCount = task?.issue?.taskIndex, planCount = drive.plans.length, ordinals = ["", "the first", "the second", "the third", "the fourth", "the fifth"];
  return [{ value: tookTime(drive.createdAt, deliveredAt), says: "from the assignment to Delivered" },
    { value: money(drive.spentUSD), says: taskCount ? "in " + (taskCount === 1 ? "one task" : taskCount + " tasks") + (plan && taskCount > 1 ? ", the plan\u2019s among them" : "") : "by all of its tasks" },
    plan ? { value: planCount + (planCount === 1 ? " plan" : " plans"), says: (planCount === 1 ? "" : (ordinals[plan.number] ?? "plan " + plan.number) + " ") + (planStates[plan.state]) + (plan.state === "approved" ? " by " + nameOf(plan.answeredBy) : "") } : null].filter(Boolean);
}

// keptUntil is the day that the checkouts and caches of a drive that ended go: two weeks later.
export const keptUntil = (drive, now = new Date()) => onDay(new Date(new Date(drive.endedAt).getTime() + 14 * 24 * 3600 * 1000).toISOString(), now);

// tasksOf names the tasks of an agent's work on an issue, by how many there were where the viewer reads it.
export const tasksOf = (task) => (task?.issue?.taskIndex > 1 ? "Its " + task.issue.taskIndex + " tasks" : "Its task") + ", step by step";

// askedFor is who asked for changes to plan, and when.
export const askedFor = (plan, now = new Date()) => capitalized(nameOf(plan.answeredBy)) + " asked for changes to plan " + plan.number + " " + atWhen(plan.answeredAt, now);

// answeredFirst is what stands over an issue once a yes to plan came after somebody else's answer, plan as it now is.
export const answeredFirst = (drive, plan) => (plan.state === "changes_asked"
  ? { title: capitalized(nameOf(plan.answeredBy)) + " asked for changes first", text: "Your yes didn\u2019t count. " + drive.agent.displayName + " writes plan " + (plan.number + 1) + " with what " + nameOf(plan.answeredBy) + " asked for." }
  : { title: "Plan " + plan.number + " doesn\u2019t wait any more", text: plan.state === "replaced" ? "A newer plan took its place, so your yes didn\u2019t count." : "The agent\u2019s work ended, so your yes didn\u2019t count." });

// answeredMeanwhile is what became of plan while the viewer wrote what should change in it.
export function answeredMeanwhile(drive, plan) {
  const name = drive.agent.displayName, who = capitalized(nameOf(plan.answeredBy)), left = " What you wrote is still here. Post it as a comment under the plan, or let it go.";
  if (plan.state === "approved") return { title: who + " approved plan " + plan.number + " while you wrote", text: name + " works on it now." + left };
  if (plan.state === "changes_asked") return { title: who + " asked for changes to plan " + plan.number + " while you wrote", text: name + " writes another plan now." + left };
  return { title: "Plan " + plan.number + (plan.state === "replaced" ? " was replaced" : " was closed") + " while you wrote", text: (plan.state === "replaced" ? "A newer plan waits." : name + "\u2019s work on the issue ended.") + left };
}

// refusedSays is why the API refused an answer to a plan of an agent called name, and hasWords whether the viewer wrote one.
export const refusedSays = (name, err, hasWords) => (err.code === "drive.assigner_gone" ? { title: name + " can\u2019t start on it", text: "It works within the rights of whoever assigned it, and they may no longer give agents work." }
  : { title: "Your answer didn\u2019t get through", text: (err.status ? unstopped(err.message) + "." : "Cobranch didn\u2019t answer.") + " The plan still waits" + (hasWords ? ", and what you wrote is still here." : ".") });

// busySays is what an agent is on, before what it is for, given how many issues it works on.
export const busySays = (count, description) => (count ? "Works on " + countOf(count, "issue") + " now." : "Free now.") + (description ? " " + unstopped(description.split("\n")[0]) : "");
