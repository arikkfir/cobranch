// A task's own page (Agent · Task), at its agent's /<organization>/agents/<agent ID>/tasks/<number>
// (pages/org/agents.js): what it was asked and how it stands, where it came from, what it waits for or how it ended, what
// its agent did step by step (lib/transcript.js), its facts, and what it spent against its agent's cap. While the task
// hasn't ended the page follows it through its transcript's stream, and End this task stops it for its assigner and for a
// viewer holding org.principals.manage. Its words are lib/sentences/task.js's.

import { activeTask, agentCrumbs, dollars, mayCancel, micros } from "./agent.js";
import { endTask } from "./agentdialogs.js";
import { issueHref } from "./agentfeed.js";
import { api } from "./api.js";
import { messageNodes } from "./chat.js";
import { copyBranchName } from "./code.js";
import { h } from "./dom.js";
import { ago, shortSHA, shownTask, whenExactly } from "./format.js";
import { recrumb } from "./layout.js";
import { principal, principalParts } from "./principal.js";
import { repoLinks } from "./repository.js";
import { redirect, unlessLeft } from "./router.js";
import { workTitle } from "./sentences/agents.js";
import { startsItself, taskNotice, taskOrigin, taskStands, taskTime } from "./sentences/task.js";
import { base, follows } from "./state.js";
import { subjectLine } from "./subjectline.js";
import { transcriptCard } from "./transcript.js";
import { dangerButton, link, secondaryButton } from "./ui/actions.js";
import { emptyCard, fact, factsOf, figuresOf, notice, pageHeader, sideCard } from "./ui/containers.js";
import { messageBody } from "./ui/conversation.js";
import { limitTone, shareMeter } from "./ui/data.js";
import { pill } from "./ui/status.js";

// placeOf are the links of the repository that t works in, or nothing for a task that works in none.
const placeOf = (org, t) => (t.repositorySlug ? repoLinks(org, { slug: t.repositorySlug }) : null);
const named = (words, href, attrs) => link(h("code", {}, words), href, { "data-nav": "", ...attrs });
// branchLink names the branch that t works on by its number, or by its name once it has none, as one that is archived.
const branchLink = (org, t, attrs) => named(t.branchNumber ? "#" + t.branchNumber : t.branch, placeOf(org, t).branchPage(t.branch), { title: t.repositorySlug + " " + t.branch, ...attrs });

// inSentence draw whom and what a sentence of the page names.
const inSentence = (org) => ({
  who: (person) => principalParts(person).name, key: (issue) => named(issue.identifier, issueHref(org, issue), { inSentence: true }), branch: (t) => branchLink(org, t, { inSentence: true }),
  run: (t) => named("#" + t.run, placeOf(org, t).run(t.run), { inSentence: true }), job: (job) => h("code", {}, job.displayName), commit: (t) => named(shortSHA(t.sha), placeOf(org, t).commit(t.sha), { inSentence: true, title: t.sha }),
});

// mayAnswer is whether the viewer, who may do what can answers at the organization, may answer what t asks before it ends: they
// give agents work, and write where t talks, in its issue's chat or its branch's, which a role on the repository alone may let
// them do. What t asks in private is theirs to answer, since nobody else reads it.
async function mayAnswer(org, t, can) {
  if (!activeTask(t) || !can("agents.assign")) return false;
  const permission = t.issue ? "issues.write" : "messages.post", path = t.issue ? "/issues/" + t.issue.number : t.repositorySlug ? "/repos/" + t.repositorySlug : null;
  if (t.private || can(permission)) return true;
  // An issue or a repository that the viewer doesn't read is none.
  return Boolean(path) && api("GET", "/orgs/" + org.slug + path).then(({ viewerPermissions }) => viewerPermissions.includes(permission), () => false);
}

// showTask draws task number of the agent whose ID is agentID: its header, what it waits for or how it ended, its
// transcript, its facts and its spend. It follows the task until it ends or the viewer leaves the page: the page draws again each
// time the task changes, and the transcript adds each new step in place. Another agent's task number sends the viewer
// to that agent's page of it; a task the viewer may not see, another's private one among them, is none.
export async function showTask(org, main, can, agentID, number) {
  const path = "/orgs/" + org.slug + "/tasks/" + encodeURIComponent(number);
  let t;
  try {
    t = await unlessLeft(api("GET", path));
  } catch (err) {
    if (err.status !== 404 && err.status !== 400) throw err;
    return main.replaceChildren(emptyCard("sparkles", "No such task", "There is no task #" + number + " in " + org.name + ", or you may not see it."));
  }
  if (t.agent.id !== agentID) return redirect("/" + org.slug + "/agents/" + t.agent.id + "/tasks/" + t.number);
  // The agent may be one that the organization's agents, as this viewer reads them, don't name.
  recrumb(main, [{ label: org.name, href: base + org.slug }, ...agentCrumbs(org, t.agent.id, t.agent.displayName), { label: "Task #" + t.number, windowTitle: "#" + t.number + " " + t.title }]);
  const transcript = transcriptCard(t, org), directs = await mayAnswer(org, t, can);
  const head = h("div", { class: "task-head" });
  const side = h("div", { class: "agent-column task-side" });
  const draw = () => {
    const shown = shownTask(t, transcript.stepCount());
    head.replaceChildren(...[taskHeader(org, shown, { can, directs }, end), taskSays(org, shown, directs)].filter(Boolean));
    side.replaceChildren(factsCard(org, shown), spendCard(t, transcript.turns(), transcript.calls()));
    transcript.redraw(t);
  };
  const end = () => endTask(org, t, (ended) => { t = ended; draw(); });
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

// taskHeader is the top of t's page: what it was asked, how it stands, and where it came from and how long it worked, with
// Open run for a job's run, or Open branch, and, for a viewer who may, End this task.
function taskHeader(org, t, { can, directs }, end) {
  const draw = inSentence(org), { word, tone } = taskStands(t, directs), at = placeOf(org, t);
  const opens = t.kind === "job" && t.run ? secondaryButton("Open run", { size: "l", glyph: "play", href: at.run(t.run), "data-nav": "" })
    : t.branch ? secondaryButton("Open branch", { size: "l", glyph: "git-branch", href: at.branchPage(t.branch), "data-nav": "" }) : null;
  return pageHeader({ title: subjectLine(workTitle(t)), mark: pill(word, { tone }), story: [...taskOrigin(t, draw), " ", ...taskTime(t, draw)],
    actions: [opens, mayCancel(t, can) ? dangerButton("End this task", { size: "l", onclick: end }) : null].filter(Boolean) });
}

// taskSays is the Notice of what t waits for, or of how it ended (sentences/task.js taskNotice), if there is anything to
// say. A question leads a viewer who may answer to the thread that t asked it in, but for their private conversation, which t
// doesn't name.
function taskSays(org, t, directs) {
  const says = taskNotice(t, inSentence(org));
  if (!says) return null;
  const chat = t.private ? null : t.issue ? issueHref(org, t.issue) : t.branch ? placeOf(org, t).branchPage(t.branch) : null;
  return notice(says.tone, says.title, t.state === "succeeded" && t.summaryHTML ? messageBody(messageNodes(t.summaryHTML)) : says.text,
    says.asked && chat && directs ? secondaryButton("Answer it", { size: "s", href: chat + (t.threadID ? "#thread-" + t.threadID : ""), "data-nav": "" }) : null);
}

// kindOf is what t is for, as its facts name it: the issue that it works on or answers about, or what started it.
function kindOf(org, t) {
  const issue = t.issue && named(t.issue.identifier, issueHref(org, t.issue), { title: t.issue.title });
  if (t.private) return "Private conversation";
  if (t.kind === "issue_chat") return issue ? ["Chat of ", issue] : "Chat of an issue";
  return { chat: "Chat", job: "Job run", review: "Review" }[t.kind] ?? (issue ? ["Issue ", issue] : "Assigned");
}

// factsCard is what t is (Task #231, which a phone, without the crumbs, says here alone): its agent and its kind, the run
// whose task it is and its commit, the repository and the branch it works on, who gave it, and when it started, or was
// queued, and ended. Copy branch name follows the branch.
function factsCard(org, t) {
  const moment = (at) => h("span", { title: whenExactly(at) }, ago(at)), at = placeOf(org, t), isJob = t.kind === "job";
  const giver = startsItself(t) ? "Cobranch" : t.assignedBy ? principal(t.assignedBy) : "Someone since gone";
  return sideCard("Task #" + t.number, null, factsOf(...[
    fact("Agent", principal(t.agent, { agent: true, org })), fact("Kind", kindOf(org, t)),
    isJob && t.run && at ? fact("Run", named((t.assignedBy ? t.assignedBy.displayName + " " : "") + "#" + t.run, at.run(t.run))) : null,
    at ? fact("Repository", named(t.repositorySlug, base + org.slug + "/" + t.repositorySlug)) : null,
    !isJob && at && t.branch ? fact("Branch", [at.branchIcon({ name: t.branch }), branchLink(org, t), copyBranchName(t.branch)]) : null,
    at && t.sha ? fact("Commit", named(shortSHA(t.sha), at.commit(t.sha), { title: t.sha })) : null,
    fact(isJob || startsItself(t) ? "Started by" : /chat$/.test(t.kind) ? "Asked by" : "Assigned by", giver),
    t.startedAt ? fact("Started", moment(t.startedAt)) : fact("Queued", moment(t.createdAt)), t.endedAt ? fact("Ended", moment(t.endedAt)) : null].filter(Boolean)));
}

// spendCard is what t spent (Spend): against its agent's cap on a Meter, warning from 80% of it and danger once
// reached, which fails the task; then the tokens its model read, those of them it read from and wrote to its provider's
// cache, and those it wrote, and the tools it called and the turns it took, which only its transcript's readers know.
export function spendCard(t, turns, calls) {
  const share = t.cap ? micros(t.spentUSD) / micros(t.cap) : null, count = (n) => (n === null ? "\u2013" : n.toLocaleString("en-US"));
  return sideCard("Spend", [h("strong", {}, dollars(t.spentUSD)), t.cap ? " of " + dollars(t.cap) : ", without a cap"],
    share === null ? null : shareMeter("Spent of its cap", share, null, { tone: limitTone(share, "ai"), fill: true }),
    figuresOf(fact("Input tokens", count(t.inputTokens)), fact("Read from the cache", count(t.cacheReadTokens)), fact("Written to the cache", count(t.cacheWriteTokens)),
      fact("Output tokens", count(t.outputTokens)), fact("Tool calls", count(calls)), fact("Turns", count(turns))));
}
