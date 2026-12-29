// A task's own page (Agent · Task), at its agent's /<organization>/agents/<agent ID>/tasks/<number>
// (pages/org/agents.js): what it was asked and where it stands, what its agent did step by step (lib/transcript.js), its
// facts, and what it spent against its agent's cap. While the task hasn't ended the page follows it through its
// transcript's stream, and Cancel task stops it for its assigner and for a viewer holding org.principals.manage.

import { activeTask, agentCrumbs, dollars, micros, taskWord } from "./agent.js";
import { api } from "./api.js";
import { messageNodes } from "./chat.js";
import { copyBranchName } from "./code.js";
import { ask } from "./dialog.js";
import { h } from "./dom.js";
import { ago, cantStart, cantStartText, capitalized, separated, shownTask, whenExactly } from "./format.js";
import { recrumb } from "./layout.js";
import { principal } from "./principal.js";
import { repoLinks } from "./repository.js";
import { redirect } from "./router.js";
import { base, follows, me } from "./state.js";
import { placeParts, transcriptCard, turnsOf } from "./transcript.js";
import { dangerButton, link, secondaryButton } from "./ui/actions.js";
import { card, emptyCard, fact, factsOf, notice, pageHeader } from "./ui/containers.js";
import { messageBody } from "./ui/conversation.js";
import { limitTone, meter } from "./ui/data.js";
import { statusWord } from "./ui/status.js";

// mayCancel is whether the viewer may cancel t: its assigner may, and so may whoever manages the organization's
// principals, while it hasn't ended.
const mayCancel = (t, can) => activeTask(t) && ((t.assignedBy && t.assignedBy.id === me.id) || can("org.principals.manage"));
// kindOf is what t is for, as its facts name it.
const kindOf = (t) => t.private ? "Private conversation" : { assigned: "Assigned", chat: "Chat", issue_chat: "Issue chat", job: "Job run" }[t.kind] || capitalized(t.kind);
// origins are where a task the agent was asked for in a conversation came from, as the page's header says it.
const origins = { chat: "from a chat", issue_chat: "from an issue's chat" };
// originOf is where t came from, as the page's header says it: a conversation, or the run of a job, which assigned it.
const originOf = (t) => t.private ? "from a private conversation"
  : t.kind === "job" && t.run ? ["for run #" + t.run, t.assignedBy ? [" of ", assigner(t)] : null] : origins[t.kind];
// assigner is who assigned t (Principal): a person, an agent, or for a job's run its job.
const assigner = (t) => principal(t.assignedBy);
// runOf is the address of the run whose task t is, or nothing for a task no run started.
const runOf = (org, t) => t.kind === "job" && t.run && t.repositorySlug ? repoLinks(org, { slug: t.repositorySlug }).run(t.run) : null;
// ends are what the header says a task that ended did.
const ends = { succeeded: "finished", failed: "failed", cancelled: "cancelled" };
// whenOf is when t started, or was queued, and by whom, then when it ended.
const whenOf = (t) => [[t.startedAt ? "started " + ago(t.startedAt) : "queued " + ago(t.createdAt), t.assignedBy ? [" by ", assigner(t)] : null],
  t.endedAt ? (ends[t.state] || "ended") + " " + ago(t.endedAt) : ""];
// waitsOf is what t's pod waits for, said in its header beside when it was queued, until it is stalled, which its notice says.
const waitsOf = (t) => t.startProblem && !cantStart(t) ? t.startProblem.reason : "";
// stateWord is t's state; a task's page says a task that succeeded finished.
const stateWord = (t) => t.state === "succeeded" ? statusWord("success", "circle-check", "Finished") : taskWord(t.state);

// showTask draws task number of the agent whose ID is agentID: its header, an outcome once it ended, its transcript,
// its facts and its spend. It follows the task until it ends or the viewer leaves the page: the page draws again each
// time the task changes, and the transcript adds each new step in place. Another agent's task number sends the viewer
// to that agent's page of it; a task the viewer may not see, another's private one among them, is none.
export async function showTask(org, main, can, agentID, number) {
  const path = "/orgs/" + org.slug + "/tasks/" + encodeURIComponent(number);
  let t;
  try {
    t = await api("GET", path);
  } catch (err) {
    if (err.status !== 404 && err.status !== 400) throw err;
    return main.replaceChildren(emptyCard("sparkles", "No such task", "There is no task #" + number + " in " + org.name + ", or you may not see it."));
  }
  if (t.agent.id !== agentID) return redirect("/" + org.slug + "/agents/" + t.agent.id + "/tasks/" + t.number);
  // The agent may be one that the organization's agents, as this viewer reads them, don't name.
  recrumb(main, [{ label: org.name, href: base + org.slug }, ...agentCrumbs(org, t.agent.id, t.agent.displayName), { label: "#" + t.number, windowTitle: "#" + t.number + " " + t.title }]);
  const transcript = transcriptCard(t, org);
  const head = h("div", { class: "task-head" });
  const side = h("div", { class: "agent-column" });
  const draw = () => {
    const shown = shownTask(t, transcript.stepCount());
    head.replaceChildren(taskHeader(org, shown, can, transcript.turns(), cancel), outcome(shown));
    side.replaceChildren(factsCard(org, shown), spendCard(t, transcript.turns(), transcript.calls()));
    transcript.redraw(t);
  };
  const cancel = () => ask("Cancel #" + t.number + "?", t.agent.displayName + " stops where it is. What it pushed stays on its branch.", "Cancel task", async () => {
    t = await api("POST", path + "/cancel", undefined, { "If-Match": `"${t.version}"` });
    draw();
  });
  main.replaceChildren(head, h("div", { class: "agent-columns" }, h("div", { class: "agent-column" }, transcript.el), side));
  draw();
  await transcript.read(path);
  draw();
  // The viewer may have left the page while it read the transcript.
  if (!activeTask(t) || !head.isConnected) return;
  const stop = new AbortController();
  follows(stop, "own");
  transcript.follow(path, (task) => { t = task; draw(); }, stop.signal)
    .catch(() => {}); // the API refused the stream for good, as for a task the viewer may no longer see: the page stays as it was
}

// taskHeader is the top of t's page: its number, title and state, whose it is, where it came from, where it works,
// when and by whom, what its pod waits for, and, once it started, how many turns its model took; then Open run for a job's run, or Open branch,
// and, for a viewer who may, Cancel task. A job's run works at its commit, which the header names and links.
function taskHeader(org, t, can, turns, cancel) {
  const where = t.repositorySlug && ["on ", placeParts(repoLinks(org, { slug: t.repositorySlug }), t, " ")];
  const facts = separated([principal(t.agent, { agent: true, org }), originOf(t), where, ...whenOf(t), waitsOf(t), t.startedAt ? turnsOf(t, turns) : ""]);
  const run = runOf(org, t);
  const branch = run ? secondaryButton("Open run", { size: "m", glyph: "bot", href: run, "data-nav": "" })
    : t.repositorySlug && t.branch
      ? secondaryButton("Open branch", { size: "m", glyph: "git-branch", href: repoLinks(org, { slug: t.repositorySlug }).branchPage(t.branch), "data-nav": "" }) : "";
  return pageHeader({ number: t.number, title: t.title, mark: stateWord(t), description: facts,
    actions: [branch, mayCancel(t, can) ? dangerButton("Cancel task", { size: "m", glyph: "x", onclick: cancel }) : ""] });
}

// outcome is how t ended, that its pod can't start, or that it waits for an answer, as a Notice in its tone; nothing
// while it is queued or runs.
function outcome(t) {
  if (cantStart(t)) return notice("warning", null, cantStartText(t.startProblem));
  if (t.state === "succeeded") return notice("success", "Finished", t.summaryHTML ? messageBody(messageNodes(t.summaryHTML)) : t.summary);
  if (t.state === "failed") return notice("danger", "Failed", t.reason && capitalized(t.reason));
  // The Console's Cancel task gives no reason of its own, which the API records as "Cancelled".
  const why = t.reason && t.reason.toLowerCase() !== "cancelled" ? capitalized(t.reason) : "";
  if (t.state === "cancelled") return notice("info", ["Cancelled", t.cancelledBy ? [" by ", principal(t.cancelledBy)] : null], why);
  if (t.state === "waiting") return notice("warning", "Waiting for an answer", "It asked in its thread and carries on once someone answers.");
  return "";
}

// factsCard is what t is (Task): its agent and kind, the run whose task it is, the branch it works on, or its
// repository when it works on neither, who assigned it, and when it started, or was queued.
// Copy branch name follows the branch.
function factsCard(org, t) {
  const moment = (at) => h("span", { title: whenExactly(at) }, ago(at));
  const links = t.repositorySlug ? repoLinks(org, { slug: t.repositorySlug }) : null;
  const rows = [fact("Agent", principal(t.agent, { agent: true, org })), fact("Kind", kindOf(t))];
  const run = runOf(org, t);
  if (run) rows.push(fact("Run", link((t.assignedBy ? t.assignedBy.displayName + " " : "") + "#" + t.run, run, { "data-nav": "" }), { code: true }));
  else if (links && t.branch) rows.push(fact("Branch", [links.branchIcon({ name: t.branch }), link(t.branch, links.branchPage(t.branch), { "data-nav": "", title: t.repositorySlug + " " + t.branch }),
    copyBranchName(t.branch)], { code: true }));
  else if (links) rows.push(fact("Repository", link(t.repositorySlug, base + org.slug + "/" + t.repositorySlug, { "data-nav": "" }), { code: true }));
  rows.push(fact("Assigned by", t.assignedBy ? assigner(t) : "Someone since gone"));
  rows.push(t.startedAt ? fact("Started", moment(t.startedAt)) : fact("Queued", moment(t.createdAt)));
  return card({ title: "Task" }, factsOf(rows));
}

// spendCard is what t spent (Spend): against its agent's cap on a Meter, warning from 80% of it and danger once
// reached, which fails the task; then the tokens its model read, those of them it read from and wrote to its provider's
// cache, and those it wrote, and the tools it called and the turns it took, which only its transcript's readers know.
export function spendCard(t, turns, calls) {
  const share = t.cap ? micros(t.spentUSD) / micros(t.cap) : null;
  const count = (n) => n === null ? "–" : n.toLocaleString("en-US");
  return card({ title: "Spend" }, h("div", { class: "task-spend" }, meter("Spend", dollars(t.spentUSD), t.cap ? " of " + dollars(t.cap) : ", without a cap", share, { tone: limitTone(share, "ai") })),
    factsOf(fact("Input tokens", count(t.inputTokens), { code: true }), fact("Read from the cache", count(t.cacheReadTokens), { code: true }),
      fact("Written to the cache", count(t.cacheWriteTokens), { code: true }), fact("Output tokens", count(t.outputTokens), { code: true }),
      fact("Tool calls", count(calls), { code: true }), fact("Turns", count(turns), { code: true })));
}
