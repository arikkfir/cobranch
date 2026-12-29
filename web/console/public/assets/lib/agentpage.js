// An agent's page (Agent), at /<organization>/agents/<agent ID> (pages/org/agents.js): what it works on, its queue and its
// latest tasks, each as a row, what it runs on, what it spent this month, and what happened to its tasks.

import { activeTask, agentItem, agentWord, declaredIn, dollars, editorPage, events, eventText, eventParts, eventVerbs, hiddenTask, lasted, mayEdit, micros, providerName, retiredWord,
  spendReport, taskPage, taskTitle, taskWord, usd, workingTask } from "./agent.js";
import { assignTask } from "./agentdialogs.js";
import { api } from "./api.js";
import { messageNodes } from "./chat.js";
import { h } from "./dom.js";
import { ago, plural, separated, shownTask, whenExactly } from "./format.js";
import { nameCrumb } from "./layout.js";
import { drawAgain, followLists, readTagged } from "./live.js";
import { principal, principalFace } from "./principal.js";
import { remember } from "./sections.js";
import { aiButton, secondaryButton } from "./ui/actions.js";
import { card, emptyCard, emptyState, eventRow, eventsOf, fact, factsOf, listOf, listRow, notice, pageHeader, rowAside } from "./ui/containers.js";
import { messageBody } from "./ui/conversation.js";
import { agentAvatar, agentPill } from "./ui/people.js";
import { statusWord } from "./ui/status.js";

// place is where a task works: its repository and branch, or anywhere.
const place = (t) => t.repositorySlug ? [t.repositorySlug, t.branch].filter(Boolean).join(" · ") : "Anywhere";

// spendOf is what a task spent, against its cap while it may still spend (the cap fails it), and a dash while queued.
function spendOf(t) {
  if (t.state === "queued") return "–";
  return t.cap && activeTask(t) ? dollars(t.spentUSD) + " of " + dollars(t.cap) : dollars(t.spentUSD);
}

// momentOf is when a task row says it happened: how long ago it was queued, for how long it has run, or how long ago it
// ended and how long it took.
function momentOf(t) {
  if (t.state === "queued" || !t.startedAt) return ago(t.createdAt);
  if (!t.endedAt) return "for " + lasted(t.startedAt, new Date());
  return ago(t.endedAt) + " · " + lasted(t.startedAt, t.endedAt);
}

// taskRow is one of an agent's tasks as its page lists it: its number, title and where it works, its state, what it
// spent against its cap, when, and who assigned it; it opens the task, unless it was asked in another's private
// conversation.
const taskRow = (org, t) => listRow({ title: taskTitle(t), meta: [h("code", {}, "#" + t.number), " · ", place(t)], ...(hiddenTask(t) ? {} : { href: taskPage(org, t), whole: true }) },
  taskWord(t.state), rowAside(spendOf(t), { code: true, class: "agent-task-spend" }), rowAside(momentOf(t), { class: "agent-task-when" }),
  t.assignedBy ? principalFace(t.assignedBy, { nested: !hiddenTask(t) }) : h("span", { class: "agent-task-nobody" }));

// showAgent draws one of the organization's agents (Agent): what it works on, its queue and its latest tasks, what it
// runs on and what it spent this month, and what happened to its tasks; Edit opens it in Settings · Agents and Assign a
// task gives it one, once it runs on a model. A repository's agent (Agent · Repository) opens its lines of main's
// /cobranch.yaml instead of Edit; a retired one (Agent · Retired) says so and shows its history alone. Any other goes
// first among the agents the viewer opened last. It follows the agent's tasks while it shows.
export async function showAgent(org, main, can, id) {
  let a;
  try {
    a = await api("GET", "/orgs/" + org.slug + "/agents/" + encodeURIComponent(id));
  } catch (err) {
    if (err.status !== 404 && err.status !== 400) throw err;
    return main.replaceChildren(emptyCard("bot", "No such agent", "There is no such agent in " + org.name + ", or you may not see it."));
  }
  const queue = "/orgs/" + org.slug + "/tasks?" + new URLSearchParams({ agent: a.id, limit: "100" });
  const [{ data, tag }, report, providers] = await Promise.all([
    readTagged(queue),
    spendReport(org).catch(() => null),
    api("GET", "/orgs/" + org.slug + "/model-providers").then((d) => d.modelProviders, () => []),
  ]);
  const tasks = data.tasks.map((t) => shownTask(t));
  nameCrumb(main, { label: a.name });
  if (!a.retiredAt) remember(org, "agents", agentItem(org, a));
  const refresh = () => showAgent(org, main, can, id);
  const working = tasks.filter(workingTask);
  main.replaceChildren(agentHeader(org, a, can, tasks, refresh),
    a.retiredAt ? notice("warning", "Retired", "Main's /cobranch.yaml no longer declares " + a.name + ", so it takes no new task and holds nothing on " +
      a.repositorySlug + ". Declared there again under its name, it comes back.") : "",
    a.model || a.retiredAt ? "" : notice("warning", "No model yet", "Pick a model in Settings · Agents. Until then " + a.name + " can't take a task.",
      mayEdit(a, can) ? secondaryButton("Open Settings · Agents", { href: editorPage(org, a), "data-nav": "" }) : ""),
    h("div", { class: "agent-columns" },
      h("div", { class: "agent-column" }, ...taskCards(org, a, can, tasks, working, refresh)),
      h("div", { class: "agent-column" }, factsCard(a, providers, report), activityCard(a, tasks))));
  const drawn = main.firstElementChild;
  const still = () => drawn.isConnected;
  followLists([[queue, tag]], still, () => drawAgain(refresh, still));
}

// agentHeader is the top of an agent's page: its avatar, name, Agent pill and status, what it runs on, who made it, or
// the file that declares it, and what it is for, then Edit, or a repository's agent's lines of its file, and Assign a
// task for a viewer who may.
function agentHeader(org, a, can, tasks, refresh) {
  const origin = a.retiredAt ? "retired " + ago(a.retiredAt) + " from " + a.repositorySlug + "'s main /cobranch.yaml"
    : a.repositoryID ? "declared in " + a.repositorySlug + "'s main /cobranch.yaml"
      : a.builtIn ? "built in" : a.createdBy ? ["created " + ago(a.createdAt) + " by ", principal(a.createdBy)] : "";
  const meta = separated([a.provider ? providerName(a.provider) : "", a.model || (a.retiredAt ? "" : "no model yet"), origin,
    a.description || (tasks.length ? "" : "no tasks")]);
  const assign = can("agents.assign") && !a.retiredAt ? aiButton("Assign a task", { size: "m", glyph: "plus", disabled: !a.model, title: a.model ? "" : a.name + " needs a model first", onclick: () => assignTask(org, [a], a, refresh) }) : "";
  const working = tasks.some(workingTask);
  return pageHeader({ lead: agentAvatar(a.name, { size: 40, state: working ? "working" : "free" }), title: a.name, mark: [agentPill(), retiredWord(a) || agentWord(working)], description: meta, cut: true,
    actions: [a.repositoryID ? secondaryButton("Open /cobranch.yaml", { size: "m", glyph: "file", href: declaredIn(org, a), "data-nav": "" })
      : mayEdit(a, can) ? secondaryButton("Edit", { size: "m", glyph: "pencil", href: editorPage(org, a), "data-nav": "" }) : "", assign] });
}

// taskCards are an agent's tasks by where they stand: what it works on now, its queue, oldest first as it takes them,
// and the latest ten it ended; a retired agent's, which works on nothing, the latest ten alone.
function taskCards(org, a, can, tasks, working, refresh) {
  const rows = (tasks) => listOf(tasks.map((t) => taskRow(org, t)));
  const queuedTasks = tasks.filter((t) => t.state === "queued").sort((x, y) => x.number - y.number);
  const endedTasks = tasks.filter((t) => !activeTask(t)).slice(0, 10);
  const history = card({ title: "History", meta: endedTasks.length ? "latest " + endedTasks.length : "" },
    endedTasks.length ? rows(endedTasks) : emptyState("circle-check", "Nothing ended yet", "The tasks " + a.name + " finished, failed or had cancelled show here."));
  if (a.retiredAt) return [history];
  const give = can("agents.assign") && a.model ? aiButton("Give it work", { size: "m", onclick: () => assignTask(org, [a], a, refresh) }) : null;
  return [
    card({ title: "Working on", meta: working.length && working[0].startedAt ? "started " + ago(working[0].startedAt) : "" },
      working.length ? rows(working) : emptyState("sparkles", "Nothing right now", "Give " + a.name + " a task, and it shows here while " + a.name + " works on it.", give)),
    card({ title: "Queue", meta: queuedTasks.length ? plural(queuedTasks.length, "task") : "" },
      queuedTasks.length ? rows(queuedTasks) : emptyState("clock", "No tasks queued", "Tasks wait here until " + a.name + " starts them.")),
    history,
  ];
}

// factsCard is what agent a runs on and as: a repository's agent's repository, its model, a repository's agent's image
// and the permissions it declares, the secret its provider's key is in, the secrets its tasks receive, its standing
// instructions, whom it acts as, its cap, and what it spent this month.
function factsCard(a, providers, report) {
  const provider = providers.find((p) => p.name === a.provider);
  const key = !provider ? "–" : provider.broken ? statusWord("danger", "circle-alert", "Its key is gone") : provider.secretName || "A secret you don't manage";
  const secrets = Object.keys(a.secrets);
  const month = report && report.agents.find((s) => s.agent.id === a.id);
  const spentNow = month ? micros(month.spentUSD) : 0;
  const thisMonth = usd(spentNow) + (month && month.tasks ? " over " + plural(month.tasks, "task") : " · no tasks");
  const declared = a.repositoryID ? [fact("Image", a.image || "The installation's", { code: !!a.image }),
    fact("Permissions", a.permissions.length ? a.permissions.join(", ") : "None", { code: a.permissions.length > 0 })] : [];
  return card({ title: "Agent" }, factsOf(a.repositoryID ? fact("Repository", a.repositorySlug, { code: true }) : null,
    fact("Model", a.model || (a.retiredAt ? "None while retired" : "Not set"), { code: !!a.model }), ...declared, fact("Provider key", key, { code: !!provider && !provider.broken && !!provider.secretName }),
    fact("Secrets", secrets.length ? secrets.join(", ") : "None", { code: secrets.length > 0 }), fact("Instructions", h("div", { class: "agent-instructions" }, a.instructions || "None")),
    fact("Acts as", "Whoever assigned the task; never more than them."),
    fact("Spend cap", a.cap ? dollars(a.cap) + " a task" : a.model || a.retiredAt ? "None" : "None until a model is set"),
    fact("This month", report ? thisMonth : "–")));
}

// activityCard is what happened to agent a's latest tasks, the newest five events, each cut to three lines, with the
// whole of it on hover; a finished task's summary is its Markdown rendered, run into one paragraph, and its text on hover.
function activityCard(a, tasks) {
  const latest = events(tasks).slice(0, 5);
  const rendered = (e) => e.kind === "succeeded" && e.task.summaryHTML;
  const parts = (e) => rendered(e) ? [eventVerbs[e.kind] + " #" + e.task.number + ": ", ...messageNodes(e.task.summaryHTML)]
    : eventParts(e, true, principal);
  const said = (html) => new DOMParser().parseFromString(html, "text/html").body.textContent.replace(/\s+/g, " ").trim();
  const title = (e) => rendered(e) ? eventVerbs[e.kind] + " #" + e.task.number + ": " + said(e.task.summaryHTML) : eventText(e, true);
  const event = (e) => messageBody(parts(e), { small: true, class: "agent-event", title: title(e) });
  return card({ title: "Activity" }, latest.length ? eventsOf(latest.map((e) => eventRow({ when: { at: e.at, words: ago(e.at), exactly: whenExactly(e.at) } }, event(e))))
    : emptyState("activity", "No activity yet", a.name + " has not run a task."));
}
