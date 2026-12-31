// A run's page (Repository · Jobs · Run; Figma "A run"): a sentence on how the run stands, which is its title, with what
// can be done about it; its steps, as the stops of a line; the log of the step that matters or that its viewer picks
// (lib/logreader.js); and beside that what ran, what the step runs in, how the job's last runs went and what this one left
// (lib/runside.js).

import { activeTask } from "./agent.js";
import { startChat } from "./agentchat.js";
import { api, apiPage } from "./api.js";
import { h } from "./dom.js";
import { definedContainers, jobYAML } from "./jobdefinition.js";
import { replaceKeeping } from "./keepstate.js";
import { pause, untilShown } from "./live.js";
import { logReader, showsTimes } from "./logreader.js";
import { addLogLines, streamedLog, wholeLog } from "./logview.js";
import { candidateFor } from "./mergequeue.js";
import { logFindingsNotice, logFindingsPath } from "./publication.js";
import { render, unlessLeft } from "./router.js";
import { runActions } from "./runs.js";
import { lastRunCount, lastRuns, stepContainer, whatItLeft, whatRan } from "./runside.js";
import { pickedShower, reveal, viewport } from "./scroll.js";
import { active, noLog, nothingYet, queuedStop, runLead, stepStop, stepWords } from "./sentences/run.js";
import { base, config, follows } from "./state.js";
import { followStream } from "./stream.js";
import { transcriptCard } from "./transcript.js";
import { ghostButton, iconButton, link, secondaryButton } from "./ui/actions.js";
import { codeLines } from "./ui/code.js";
import { card, emptyCard, hero, notice } from "./ui/containers.js";
import { lineOfStops } from "./ui/data.js";

// keptTimeout is how long after a run ended, in milliseconds, its page looks for what its pod left: the sweep, which keeps that of a
// cancelled run, comes within minutes.
const keptTimeout = 30 * 60 * 1000;
// failedLineCount is how many lines of a failed step's log show at first, its last: what failed it stands there.
const failedLineCount = 40;
// followedPath is the path of the run whose stream a page followed last: whoever watched its log grow keeps all of it.
let followedPath = null;

// repositoryRun is the page of a run. While the run hasn't ended, the page follows its stream: its steps, and its logs'
// lines as they are written (followRun); an agent's follows its task's transcript (followAgentRun). It draws again once the
// run's state changes. How the job's last runs went is said again in place as they change, and a run that ended before what it
// left was kept draws again once it is (awaitKept).
export async function repositoryRun(ctx) {
  const { path, at, rest, can, fail, recrumb, root, repo } = ctx, runPath = path + "/runs/" + encodeURIComponent(rest[0]);
  let r;
  try {
    r = await unlessLeft(api("GET", runPath));
  } catch (err) {
    if (err.status !== 404 && err.status !== 400) throw err;
    return [emptyCard("search", "No run #" + rest[0], "This repository has no run with that number.", secondaryButton("All its runs", { href: at.runs(), "data-nav": "" }), { titleTag: "h1" })];
  }
  const streamed = r.definition.kind !== "agent" && active.includes(r.state);
  const read = await unlessLeft(readOf(ctx, r, runPath, streamed));
  const name = r.job.displayName + " #" + r.number;
  recrumb([{ label: repo.slug, href: root, code: true }, refCrumb(at, r, read.branch), { label: name, code: true, windowTitle: name }]);
  const view = { ...read, r, live: streamed ? new Map() : null, card: null, picked: undefined };
  const mayStart = can("jobs.run"), title = h("div"), line = h("div"), main = h("div", { class: "run-main" }), side = h("div", { class: "run-side" });
  const showPicked = pickedShower(line);
  const leadOf = () => leadHero(at, view, mayStart, runActions(path, at, view.r, can, fail));
  title.append(leadOf());
  // drawLine says how the run and its steps stand again, in place: whoever is on a step's stop stays there.
  const drawLine = () => {
    const shown = title.querySelector("h1"), now = leadOf().querySelector("h1");
    if (shown.textContent !== now.textContent) shown.replaceChildren(...now.childNodes);
    replaceKeeping(line, [stepsCard(view, mayStart, select)]);
    showPicked();
  };
  const draw = () => {
    view.picked = shownStep(view);
    drawLine();
    main.replaceChildren(...mainPart(ctx, view, select));
    side.replaceChildren(...sidePart(ctx, view, select));
  };
  // refresh says how things stand again while the stream fills the logs. The log stays as it is, and so do its reader's
  // place in it and what they look for, until the step that shows is another, as when the next one starts.
  const refresh = () => {
    const picked = shownStep(view);
    if (picked?.name !== view.picked?.name) return draw();
    view.picked = picked;
    drawLine();
    view.card?.say(cardWords(view));
    if (view.task && !showsDefinition()) view.task.transcript.redraw(view.task.t);
  };
  // select shows a step's log, or the definition for null, and names it in the address, so that a reload or a link keeps it.
  // The definition's top shows, however far down the page the link to it was, and the focus returns there from Close.
  const select = (step) => (e) => {
    e?.preventDefault();
    history.replaceState(history.state, "", location.pathname + (step === null ? "?definition" : step ? "?step=" + encodeURIComponent(step) : ""));
    draw();
    if (step === null && main.getBoundingClientRect().top < viewport().top) reveal(main, "start");
    if (document.activeElement === document.body) side.querySelector('[href="?definition"]').focus({ preventScroll: step === null });
  };
  // sayRuns says how the job's last runs, now runs, went, beside the log, which stays as it is, and so does its reader's place in it.
  // Once the job ran again, no agent is offered for r.
  const sayRuns = ({ runs }) => {
    view.runs = runs;
    replaceKeeping(side, sidePart(ctx, view, select));
    if (view.offer && !isFixable(ctx, view)) view.offer.remove();
    return true;
  };
  draw();
  ctx.follow(view.runsPath, view.runsTag, sayRuns);
  if (streamed) await followRun(runPath, view, refresh);
  else if (active.includes(r.state)) followAgentRun(runPath, view, refresh);
  else if (view.hasPod && r.startedAt && !stepsOf(view).length) awaitKept(runPath, r.endedAt);
  showPicked();
  return [h("div", { class: "run-page" }, title, line, h("div", { class: "run-parts" }, main, side))];
}

// readOf reads what the page of r says beside r itself, all at once. What can't be read is left out: a commit's subject; the
// steps, but those that the logs name; the artifacts; the job's last runs; whether it passed on main; its newest run on the branch; the branch's number; and
// the findings in its logs, for someone who may decide them. Logs that can't be read are the error, which says why in their
// place. The steps and the logs of a run whose stream the page follows come from there.
async function readOf({ org, repo, path, can }, r, runPath, streamed) {
  const hasPod = r.definition.kind !== "webhook" && r.definition.kind !== "agent", kept = hasPod && Boolean(r.startedAt) && !streamed;
  const findings = kept && !active.includes(r.state) && repo.visibility === "public" && can("repo.manage");
  const branch = r.ref.startsWith("refs/heads/") ? r.ref.slice("refs/heads/".length) : null, isCandidate = Boolean(candidateFor(r.candidate, branch));
  const read = (address, of, otherwise) => api("GET", address).then(of, () => otherwise);
  const job = new URLSearchParams({ job: r.job.displayName }), runsPath = path + "/runs?" + job + "&limit=" + lastRunCount;
  const [commit, steps, logs, found, artifacts, last, pass, newest, live, task] = await Promise.all([
    read(path + "/commits/" + r.sha, (c) => c, null),
    kept ? read(runPath + "/steps", (d) => d.steps, []) : [],
    kept ? api("GET", runPath + "/logs").then((d) => d.logs, (err) => err) : [],
    findings ? read(logFindingsPath(org, repo) + "?run=" + r.number, (d) => d.findings.filter((f) => !f.decision), []) : [],
    kept ? read(runPath + "/artifacts", (d) => d.artifacts, []) : [],
    apiPage(runsPath).catch(() => ({ data: { runs: [] }, tag: null })),
    r.state === "failed" ? read(path + "/runs?" + job + "&branch=main&state=succeeded&limit=1", (d) => d.runs[0] || null, null) : null,
    r.state === "failed" && branch && !isCandidate ? read(path + "/runs?" + job + "&" + new URLSearchParams({ branch, limit: "1" }), (d) => d.runs[0] || null, null) : null,
    branch && !isCandidate ? read(path + "/branches/" + encodeURIComponent(branch), (b) => b, null) : null,
    runTask(org, r),
  ]);
  return { hasPod, commit, steps, logs, found, artifacts, runs: last.data.runs, runsPath, runsTag: last.tag, pass, newest, branch: live, task, isWhole: followedPath === runPath };
}

// refCrumb is the crumb between the repository and r: the branch it ran for, by its number too while b, that branch, lives,
// the branch whose merge its queue's candidate tests, or its tag.
function refCrumb(at, r, b) {
  const isTag = r.ref.startsWith("refs/tags/"), ref = r.ref.replace(/^refs\/(heads|tags)\//, ""), candidate = candidateFor(r.candidate, isTag ? null : ref);
  if (isTag) return { label: ref, href: at.tree(ref), code: true };
  if (candidate) return candidate.branch ? { label: candidate.branch, href: at.branchPage(candidate.branch), code: true } : { label: "Merge queue" };
  return b ? { label: (b.number ? "#" + b.number + " " : "") + ref, href: at.branchPage(ref), code: true } : { label: ref, code: true };
}

// leadHero is the sentence that the page opens with (sentences/run.js runLead), beside actions. A run that it names is a
// link, and main is in code type.
function leadHero(at, { r, steps, pass }, mayStart, actions) {
  const { now, rest, tone, runNumber } = runLead(r, steps, { mayStart, pass });
  const named = runNumber ? new RegExp("(#" + runNumber + ")\\b") : /(?<=The same job passed on )(main)/;
  const words = (rest || "").split(named).filter(Boolean).map((part) => (part === "#" + runNumber ? link(part, at.run(runNumber), { inSentence: true, "data-nav": "" }) : part === "main" ? h("code", {}, part) : part));
  return hero(now, words.length ? words : null, { size: "m", leadTone: tone, end: actions?.some(Boolean) ? h("div", { class: "run-actions" }, actions) : null });
}

const showsDefinition = () => new URLSearchParams(location.search).has("definition");

// restoreStep and saveStep are the containers that Cobranch adds to a run's pod for its artifacts, and cloudStep the one that
// keeps the run signed in to its clouds, beside its job's own.
const restoreStep = "cobranch-artifacts-restore", saveStep = "cobranch-artifacts", cloudStep = "cobranch-cloud";

// stepsOf are the steps of view's run as its page shows them: those that its job declares, and restoring and saving
// artifacts, which can take a while. Of the other containers that Cobranch adds, it shows only the one that failed the run.
// A run that ended before runs kept their steps has the containers of its logs.
export function stepsOf({ r, steps, logs }) {
  const containers = definedContainers(r.definition), declared = containers.map(({ name }) => name), isShown = ({ name }) => declared.includes(name) || name === restoreStep;
  if (steps.length) {
    const save = steps.find(({ name }) => name === saveStep);
    // The run's end can stop cloudStep, which counts as a failure of its own, but never fails the run.
    const shown = steps.filter((s) => isShown(s) || (r.state === "failed" && s.state === "failed" && s.name !== saveStep && s.name !== cloudStep));
    // The cluster stops the job's own sidecars after saveStep, so saving doesn't wait for them.
    const own = containers.filter((c) => c.restartPolicy !== "Always").map(({ name }) => name);
    return save ? [...shown, savingOf(r, save, steps.filter(({ name }) => own.includes(name)))] : shown;
  }
  if (Array.isArray(logs) && logs.length) return logs.map((l) => ({ name: l.container, state: "unknown", exitCode: 0, reason: "" })).filter((s) => isShown(s) || s.name === saveStep);
  return r.startedAt && !active.includes(r.state) ? [] : declared.map((name) => ({ name, state: "waiting", exitCode: 0, reason: "" }));
}

// savingOf is saveStep of r as its page shows it. Its container starts before own, the job's steps but its sidecars, and
// saves only once they ended: until then it waits, and its time counts from there.
function savingOf(r, save, own) {
  const ends = own.map(({ endedAt }) => endedAt);
  if (ends.every(Boolean)) return save.startedAt ? { ...save, startedAt: ends.toSorted().at(-1) } : save;
  return r.state === "failed" && save.state === "failed" ? save : { ...save, state: "waiting", startedAt: undefined, endedAt: undefined };
}

// pick is the step whose log view's page shows unless the address names one: the first that failed, else the one running,
// else the last that started of those that the job declares, or of those for its artifacts, else the first.
function pick(r, steps) {
  const own = definedContainers(r.definition).map(({ name }) => name), started = steps.filter((s) => s.startedAt);
  return steps.find((s) => s.state === "failed") || steps.find((s) => s.state === "running") || started.findLast((s) => own.includes(s.name)) || started.at(-1) || steps[0];
}

// shownStep is the step whose log view's page shows: the one that the address names, or pick's; and none while the page shows the
// definition, or before a step of the run is known.
function shownStep({ r, steps, logs }) {
  const known = steps.length || logs.length ? stepsOf({ r, steps, logs }) : [];
  return showsDefinition() || !known.length ? null : known.find((s) => s.name === new URLSearchParams(location.search).get("step")) || pick(r, known);
}

// stepsCard is the line of view's run: its wait, then each of its steps, a link to its log; the host that a webhook's posted
// to; or an agent's task. A run that passed ends in the colour of that.
export function stepsCard(view, mayStart, select) {
  const { r, picked, task } = view;
  const stops = r.definition.kind === "webhook" ? [stepStop(r, workOf(r, new URL(r.definition.webhook.url).host))] : r.definition.kind === "agent" ? [agentStop(r, task, select)]
    : stepsOf(view).map((s) => ({ ...stepStop(r, s), ...(s.state === "waiting" && !view.steps.length ? {} : { selected: s.name === picked?.name, href: "?step=" + encodeURIComponent(s.name), onclick: select(s.name) }) }));
  if (r.state === "succeeded" && stops.at(-1)?.state === "done") stops.at(-1).state = "live";
  return card({ class: "run-steps" }, lineOfStops("Steps", [queuedStop(r, view.steps, mayStart), ...stops], { size: "medium" }));
}

// workOf is the one step, name, of a run that Cobranch itself does nothing for: it went as r did.
const workOf = (r, name) => ({ name, startedAt: r.startedAt, endedAt: r.endedAt, exitCode: 0, reason: "", state: { waiting: "waiting", queued: "waiting", cancelled: r.startedAt ? "failed" : "waiting" }[r.state] || r.state });

// taskSteps are how a task's state draws as its run's one step: a cancelled task failed the run, and one that waits for an
// answer still runs.
const taskSteps = { queued: "waiting", running: "running", waiting: "running", succeeded: "succeeded", failed: "failed", cancelled: "failed" };

// agentStop is the stop of what an agent's run r does: its task, a link to its transcript here, or the agent alone while it
// has none that the viewer may see.
function agentStop(r, task, select) {
  if (!task) return stepStop(r, workOf(r, "Its agent"));
  const { t } = task, stop = stepStop(r, { ...workOf(r, t.agent.displayName + " #" + t.number), state: taskSteps[t.state] || "waiting", startedAt: t.startedAt, endedAt: t.endedAt });
  return { ...stop, state: stop.state === "now" ? "agent" : stop.state, selected: !showsDefinition(), href: "?", onclick: select("") };
}

// mainPart is what the page of view's run holds beside its side: what its logs' findings ask for, that an agent can fix it, and
// the log of the step that is picked, the transcript of its agent's task, its job's definition, or why there is none of them.
function mainPart(ctx, view, select) {
  const { org, path, root } = ctx, { r, picked, task, found } = view;
  view.card = view.offer = null;
  if (showsDefinition()) return [definitionCard(r, select)];
  if (task) return [taskTranscript(org, task)];
  if (!picked) {
    const { glyph, title, text } = nothingYet(r);
    return [emptyCard(glyph, title, text)];
  }
  const url = config.restURL + "/v1" + path + "/runs/" + r.number + "/logs/" + encodeURIComponent(picked.name);
  view.card = logReader({ name: picked.name, log: logOf(view), rawURL: url });
  view.card.say(cardWords(view));
  view.offer = isFixable(ctx, view) ? fixNotice(ctx, view) : null;
  return [logFindingsNotice(found, root + "/settings/publication"), view.offer, view.card.el].filter(Boolean);
}

// logOf is the log of the step that is picked, or null for one without: the one that the stream fills, or the one that was
// read, whose end alone shows at first when the step failed.
function logOf({ picked, logs, live, isWhole }) {
  if (live) return liveLog(live, picked.name);
  const log = Array.isArray(logs) ? logs.find((l) => l.container === picked.name) : null;
  return log?.text ? wholeLog(log.text, log.times, { startedAt: picked.startedAt, timed: showsTimes.on(), shownCount: picked.state === "failed" && !isWhole ? failedLineCount : Infinity }) : null;
}

// cardWords are what the card of the log of the step that is picked says of it now (logReader's say). The stream sends every
// line of a run that the page follows, so a step without one there has logged nothing.
function cardWords({ r, picked, logs, live }) {
  const isRunning = picked.state === "running", log = live ? { live: isRunning } : Array.isArray(logs) ? logs.find((l) => l.container === picked.name) : null;
  return { meta: stepWords(picked), live: isRunning && Boolean(log?.live), note: noLog(r, picked, logs, log) };
}

// isFixable is whether an agent is offered for what failed, to someone who may ask one: a run of a job of its own on a branch that
// lives, which the job hasn't run for again.
const isFixable = ({ orgCan }, { r, branch, newest, runs }) => r.state === "failed" && Boolean(branch) && orgCan("agents.assign") && ![newest, ...runs].some((o) => o?.ref === r.ref && o.number > r.number);

// fixNotice offers an agent for what failed in a run of repo, in a chat that names it.
function fixNotice({ repo }, { r, branch }) {
  const job = r.job.displayName, isMain = branch.name === "main";
  return notice("ai", "An agent can fix it", "It reads this log, and works on " + (isMain ? "a branch of its own" : branch.name) + " until " + job + " passes.",
    secondaryButton("Have an agent fix it", { size: "s", onclick: () => startChat("Read why " + job + " failed in run #" + r.number + " of repository " + repo.slug + ", and fix it on " + (isMain ? "a branch of its own." : "branch " + branch.name + ".")) }));
}

// taskTranscript is the transcript of an agent's run's task, with what opens the task's own page.
function taskTranscript(org, { t, transcript }) {
  transcript.redraw(t);
  const actions = transcript.el.querySelector(".card-actions");
  if (!actions.querySelector("[data-open-task]")) actions.append(ghostButton("Open task", { size: "xs", "data-open-task": "", "data-nav": "", href: base + org.slug + "/agents/" + t.agent.id + "/tasks/" + t.number }));
  return transcript.el;
}

// definitionCard is r's job as /cobranch.yaml declared it when r was queued, its lines numbered, until it is closed.
const definitionCard = (r, select) => card({ title: h("code", {}, r.definition.name), meta: "As cobranch.yaml declared it for this run", actions: iconButton("x", "Close", { onclick: select("") }) }, codeLines(jobYAML(r.definition)).el);

// sidePart is what stands beside the log (lib/runside.js).
function sidePart({ path, at, fail }, { r, commit, runs, artifacts, logs, live, picked }, select) {
  const hasLogs = live ? Boolean(picked) : Array.isArray(logs) && logs.length > 0;
  return [whatRan(at, r, commit, select(null)), picked ? stepContainer(r.definition, picked.name) : null, lastRuns(at, r, runs), whatItLeft(path, r, artifacts, hasLogs, fail)].filter(Boolean);
}

// runTask is the task an agent's run started, as {t, path, transcript}, its transcript read; null for another run, one
// that started none, or a task the viewer may not see.
async function runTask(org, r) {
  if (r.definition.kind !== "agent" || !r.taskNumber) return null;
  const path = "/orgs/" + org.slug + "/tasks/" + r.taskNumber;
  const t = await api("GET", path).catch(() => null);
  if (!t) return null;
  const transcript = transcriptCard(t, org);
  await transcript.read(path).catch(() => false);
  return { t, path, transcript };
}

// liveLog is the log of a container that the run's stream fills, kept in live by container. It makes the log when live
// holds none yet.
function liveLog(live, container) {
  if (!live.has(container)) live.set(container, streamedLog(showsTimes.on()));
  return live.get(container);
}

// addLines adds the new lines of a container's log, as the stream sends them, to the log that view keeps of it.
export function addLines(view, lines) {
  const step = stepsOf(view).find((s) => s.name === lines.container);
  addLogLines(liveLog(view.live, lines.container), lines, step && step.startedAt);
}

// followRun follows a run that hasn't ended through its stream (lib/stream.js), while its page shows. The page draws
// again whole once the run's state changes or it ends. How the run and its steps stand is said again in place (refresh)
// when its steps change, when its log's first lines come, and every five seconds for their durations, without a read. Each
// log's new lines are added to its end. followRun answers once the page can draw: at once, or for a running run once its
// steps came, within a second and a half.
function followRun(runPath, view, refresh) {
  followedPath = runPath;
  const stop = new AbortController();
  follows(stop, "own");
  const ticks = setInterval(() => { if (!document.hidden) refresh(); }, 5000);
  stop.signal.addEventListener("abort", () => clearInterval(ticks), { once: true });
  let ready;
  const drawable = new Promise((resolve) => { ready = resolve; });
  const onEvent = (kind, data) => {
    if (kind === "end" || (kind === "state" && data.state !== view.r.state)) {
      ready();
      // After the page that waited for its steps has drawn, if it did.
      setTimeout(() => { if (!stop.signal.aborted) render(); });
      return true;
    }
    if (kind === "state") {
      view.r = data;
      refresh();
    } else if (kind === "steps") {
      view.steps = data.steps;
      ready();
      refresh();
    } else if (kind === "lines") {
      const wasEmpty = !view.live.get(data.container)?.count;
      addLines(view, data);
      if (wasEmpty) refresh();
    }
    return false;
  };
  followStream(runPath + "/log-stream", onEvent, stop.signal)
    .catch(() => {}) // the API refused the stream for good, as for a run the viewer may no longer read: the page stays as it was
    .finally(ready);
  // A webhook's run has no pod, so no steps come.
  if (view.r.state !== "running" || view.r.definition.kind === "webhook") ready();
  return Promise.race([drawable, new Promise((resolve) => setTimeout(resolve, 1500))]);
}

// awaitKept draws the page again once what its run, which ended at endedAt, left is kept, the steps last. Nothing announces that, so
// it reads them again and again, less often each time, while the page shows and they may still come.
async function awaitKept(runPath, endedAt) {
  const stop = new AbortController();
  follows(stop, "own");
  let delay = 5000;
  while (Date.now() - Date.parse(endedAt) < keptTimeout) {
    delay = await pause(delay, stop.signal);
    await untilShown(stop.signal);
    if (stop.signal.aborted) return;
    const steps = await api("GET", runPath + "/steps").then((d) => d.steps, () => []);
    if (stop.signal.aborted) return;
    if (steps.length) return render();
  }
}

// followAgentRun follows an agent's run that hasn't ended while its page shows. While the run's task works, it follows
// the task's transcript stream (lib/transcript.js): how the task stands is said again in place each time it changes, and the
// transcript adds each new step. Before the task starts and after it ends, it follows the run's own stream, which sends
// only the run's state, since an agent's run has no pod. The page draws again whole once the run's state changes or
// the run ends. Its durations are said again every five seconds, without a read.
function followAgentRun(runPath, view, refresh) {
  const stop = new AbortController();
  follows(stop, "own");
  const ticks = setInterval(() => { if (!document.hidden) refresh(); }, 5000);
  stop.signal.addEventListener("abort", () => clearInterval(ticks), { once: true });
  const followTask = view.task && activeTask(view.task.t)
    ? view.task.transcript.follow(view.task.path, (t) => { view.task.t = t; refresh(); }, stop.signal)
      .catch(() => {}) // the API refused the stream for good, as for a task the viewer may no longer see: the run's own stream is left
    : Promise.resolve();
  followTask.then(() => {
    if (stop.signal.aborted) return;
    return followStream(runPath + "/log-stream", (kind, data) => {
      if (kind !== "end" && (kind !== "state" || data.state === view.r.state)) return false;
      render();
      return true;
    }, stop.signal);
  }).catch(() => {}); // the API refused the stream for good, as for a run the viewer may no longer read: the page stays as it was
}
