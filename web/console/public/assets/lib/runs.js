import { annotationStatuses } from "./annotations.js";
import { plainText } from "./ansi.js";
import { api, apiPage } from "./api.js";
import { ask } from "./dialog.js";
import { h } from "./dom.js";
import { cantStart, capitalized, commitLink, plural, shortSHA, since, successRates, timeLeft, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { candidateWords } from "./mergequeue.js";
import { go, render } from "./router.js";
import { runWords } from "./sentences/runs.js";
import { follows } from "./state.js";
import { dangerButton, link, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, cardNote, emptyCard, listOf, listRow, rowAside } from "./ui/containers.js";
import { statusIcon } from "./ui/status.js";

// The run states, drawn as the annotation statuses are.
export const runStates = {
  waiting: { word: "Waiting", icon: "circle-pause", tone: "neutral" },
  queued: { word: "Queued", icon: "clock", tone: "neutral" },
  running: { word: "Running", icon: "loader-circle", tone: "info" },
  succeeded: { word: "Succeeded", icon: "circle-check", tone: "success" },
  failed: { word: "Failed", icon: "circle-x", tone: "danger" },
  cancelled: { word: "Cancelled", icon: "ban", tone: "neutral" },
};
// runStatuses are the statuses a list of runs is filtered by, each the states it takes: the annotations' that the jobs
// design maps runs onto, a cancellation reading Failed.
export const runStatuses = {
  pending: { word: "Waiting or queued", states: ["waiting", "queued"] },
  in_progress: { word: "Running", states: ["running"] },
  successful: { word: "Passed", states: ["succeeded"] },
  failed: { word: "Failed", states: ["failed", "cancelled"] },
};
// annotationStatusOf is the status r's state reads as (runStatuses), as its job's annotation draws it.
export const annotationStatusOf = (r) => annotationStatuses[Object.keys(runStatuses).find((status) => runStatuses[status].states.includes(r.state))];
// stateWords say r's own state, and why, as the tooltip of its status.
export const stateWords = (r) => r.state === "cancelled" ? runWords(r) : runStates[r.state].word + (r.reason && r.reason !== runStates[r.state].word ? ": " + capitalized(plainText(r.reason)) : "");
// runStanding is how r stands in a list of runs, its word, its icon and its tone: a cancelled one failed, and one that
// can't start warns.
export const runStanding = (r) => (cantStart(r) ? { word: "Can't start", icon: "triangle-alert", tone: "warning" }
  : r.state === "cancelled" ? runStates.failed : r.state === "succeeded" ? { ...runStates.succeeded, word: "Passed" } : runStates[r.state]);

// clock is how long from one moment to another, or to now, as a list of runs or of environments says it: 38s, 4m 12s,
// 1h 05m; or in other units, as a run's page does: 4 min 12 s.
export function clock(from, to, [second, minute, hour] = shortUnits) {
  const s = Math.max(0, Math.round(((to ? new Date(to) : new Date()) - new Date(from)) / 1000));
  const two = (n) => String(n).padStart(2, "0");
  return s < 60 ? s + second : s < 3600 ? Math.floor(s / 60) + minute + " " + two(s % 60) + second : Math.floor(s / 3600) + hour + " " + two(Math.floor(s / 60) % 60) + minute;
}
const shortUnits = ["s", "m", "h"];

// duration is how long a step, a root or a task ran: until now while it runs, and a dash before it starts.
export const duration = (x, units) => x.startedAt ? clock(x.startedAt, x.endedAt, units) : "—";

// began is when a run began to run. A run in a pod begins when its first step starts. The run says when once Cobranch
// kept it, and steps, as its page reads them, say it before then. A run of a webhook or an agent has no steps, so it
// begins when it starts. Until it begins, a run waits: in its queue, then for its pod.
export function began(r, steps = []) {
  if (r.definition.kind === "webhook" || r.definition.kind === "agent") return r.startedAt || null;
  const times = steps.filter((s) => s.startedAt).map((s) => new Date(s.startedAt).getTime());
  return r.stepsStartedAt || (times.length ? new Date(Math.min(...times)).toISOString() : null);
}

// waited is how long a run waited before it began: until now while it waits, and until it ended if it never began.
export const waited = (r, steps = [], units) => clock(r.queuedAt, began(r, steps) || r.endedAt, units);

// ran is how long a run ran once it began: until now while it runs, and a dash before it begins.
export function ran(r, steps = [], units) {
  const at = began(r, steps);
  return at ? clock(at, r.endedAt, units) : "—";
}

// runLeft says how long a run has until it ends, if it goes as its job's runs usually do (timeLeft): "about 3m left". It
// is null once the run ended, while it can't start, and without an estimate.
export const runLeft = (r, steps = [], units = shortUnits) => (r.endedAt || cantStart(r) ? null : timeLeft(r.estimate, r.queuedAt, began(r, steps), units));

// waitedThenRan says how long a run waited, how long it ran once it began, and how long it has left while it hasn't
// ended: "waited 35s · ran 2m 50s · about 1m left".
export const waitedThenRan = (r, steps = []) =>
  ["waited " + waited(r, steps), began(r, steps) ? "ran " + ran(r, steps) : null, runLeft(r, steps)].filter(Boolean).join(" · ");

// waitsOrWaited says how long a run waits, or waited: "waiting 48s", then "waited 12s" once it began or ended.
export const waitsOrWaited = (r) => (began(r) || r.endedAt ? "waited " : "waiting ") + waited(r);

// timesTitle is the tooltip of a run's times: when it started, how long it waited before, or since when it waits.
export const timesTitle = (r) => (r.startedAt ? "Started " + whenExactly(r.startedAt) + ", waited " + waited(r) : "Queued " + whenExactly(r.queuedAt));

// ratesLine is the line under a run's or a delivery's own line, which says how often its job's runs, or its target's
// deliveries, succeeded (successRates) over each span of performance; null when none ended in any. nouns name what
// it counts, one and many.
export const ratesLine = (performance, nouns) => (successRates(performance, nouns) ? h("p", { class: "run-meta" }, successRates(performance, nouns)) : null);

// current are the words that the page shown keeps current, each with what says it, and what stops them all.
let current = null;

// keptCurrent is a span that says what say answers. While live, it says it again every five seconds, as a run's page
// says its own times (lib/run.js followRun). That stops when the Console draws the page again or another page, or once
// the span was on the page and no longer is. A page may take more than five seconds to draw, so a span not yet on it
// keeps going, for a minute at most: a draw that another overtook never shows it.
export function keptCurrent(say, live, attrs = {}) {
  const span = h("span", attrs, say());
  if (!live) return span;
  if (!current || current.stop.signal.aborted) {
    const kept = current = { words: [], stop: new AbortController() };
    follows(kept.stop, "own");
    const ticks = setInterval(() => {
      kept.words = kept.words.filter((w) => {
        w.shown ||= w.span.isConnected;
        const going = w.shown ? w.span.isConnected : ++w.waitCount < 12;
        if (going && !document.hidden) w.span.textContent = w.say();
        return going;
      });
      if (!kept.words.length) kept.stop.abort();
    }, 5000);
    kept.stop.signal.addEventListener("abort", () => clearInterval(ticks), { once: true });
  }
  current.words.push({ span, say, shown: false, waitCount: 0 });
  return span;
}

// timesKept says how long each of runs waited and ran, as waitedThenRan does, in a span each, in their order. The words
// of a run that hasn't ended stay current (keptCurrent).
export const timesKept = (runs) => runs.map((r) => keptCurrent(() => waitedThenRan(r), !r.endedAt));

// tookInAll says how long runs took in all, from when the first of them was queued until the last ended: "took 4m 49s".
// While one of them hasn't ended, it says how long they have taken: "12m 04s so far". It is null without runs.
export function tookInAll(runs) {
  if (!runs.length) return null;
  const queuedAt = Math.min(...runs.map((r) => Date.parse(r.queuedAt)));
  if (runs.some((r) => !r.endedAt)) return clock(queuedAt) + " so far";
  return "took " + clock(queuedAt, Math.max(...runs.map((r) => Date.parse(r.endedAt))));
}

// pushRunCount is how many of a push's runs a page reads at most, the newest of them.
const pushRunCount = 100;

// pushRuns is the path of the runs at sha on b, under the repository's path: b's alone, so that those of another
// branch at that commit, or of the merge queue's candidate, stay out.
export const pushRuns = (path, b, sha) => path + "/runs?" + new URLSearchParams({ sha, ...runsOf(b), limit: String(pushRunCount) });

// tookInAllKept says tookInAll of runs, a push's as pushRuns reads them, in a span, kept current while one of them
// hasn't ended (keptCurrent). It is null without runs. It is null for as many as a page holds too: the push may have
// older runs, queued before these, so the time would come out too short.
export const tookInAllKept = (runs) =>
  (runs.length && runs.length < pushRunCount ? keptCurrent(() => tookInAll(runs), runs.some((r) => !r.endedAt)) : null);

// branchJobs is b's Jobs tab: its pushes, newest first by when their first run was queued, each a card of the runs
// of its jobs at that commit as Annotation rows, the latest attempt of each, with what its annotation found. The head's
// card leads even before any job ran there, with the jobs it starts by hand and, once each of its runs ended, Re-run
// all; the two newest pushes show, N earlier pushes opens the rest of those the branch's latest hundred runs name, and
// Older pushes those the hundred before name, as long as there are more. A request that fails says so and draws none.
// It follows the runs it read with follow(path, tag), until the viewer opens earlier pushes, which a page drawn again
// would close. An archived branch shows the runs it had, by its ID, which tells them from those of a later branch of
// its name.
export async function branchJobs(path, at, b, can, fail, follow) {
  try {
    const runs = path + "/runs?" + new URLSearchParams({ ...runsOf(b), limit: "100" });
    const page = await apiPage(runs);
    follow(runs, page.tag);
    if (!page.data.runs.length && !(b.manualJobs || []).length) {
      return [emptyCard("play", "No runs on this branch", b.archivedAt ? "No job ran on it while it lived."
        : ["Jobs run when a push to this branch matches what they name under ", h("code", {}, "on"), ". Manual jobs appear here with a Run button."])];
    }
    const pushes = [b.head, ...pushesIn(page.data.runs, new Set([b.head]))];
    const seen = new Set(pushes);
    const cards = (shas) => Promise.all(shas.map((sha) => pushCard(path, at, b, sha, can, fail)));
    const looking = (open) => () => { follows(null); return open(); };
    // older answers the cards of the pushes the runs from next on name first, and the line that opens those before.
    const older = async (next) => {
      for (let from = next; from;) {
        const p = await apiPage(from);
        const shas = pushesIn(p.data.runs, seen);
        if (shas.length || !p.next) {
          const pushCards = await cards(shas);
          // Only pushes shown are seen, so that a card that fails to load is read again when the line is retried.
          for (const sha of shas) seen.add(sha);
          return [...pushCards, ...(p.next ? [earlierLine("Older pushes", looking(() => older(p.next)), fail)] : [])];
        }
        from = p.next;
      }
      return [];
    };
    const earlier = pushes.slice(2);
    const line = earlier.length ? earlierLine(earlier.length + " earlier push" + (earlier.length === 1 ? "" : "es"),
      looking(async () => [...await cards(earlier), ...(page.next ? [earlierLine("Older pushes", () => older(page.next), fail)] : [])]), fail)
      : page.next ? earlierLine("Older pushes", looking(() => older(page.next)), fail) : null;
    return [...await cards(pushes.slice(0, 2)), line].filter(Boolean);
  } catch (err) {
    fail(err);
    return [];
  }
}

// runsOf is the query that keeps b's runs: a live branch's by its name, an archived one's by its ID.
const runsOf = (b) => (b.archivedAt ? { branchID: b.id } : { branch: b.name });

// pushesIn are the commits runs ran at that seen lacks, newest push first: by when their first run of those was
// queued.
function pushesIn(runs, seen) {
  const first = new Map();
  for (const r of runs) if (!seen.has(r.sha) && (!first.has(r.sha) || r.queuedAt < first.get(r.sha))) first.set(r.sha, r.queuedAt);
  return [...first].sort(([, x], [, y]) => y.localeCompare(x)).map(([sha]) => sha);
}

// earlierLine is the link under a branch's push cards that opens more of them: what load answers takes its place.
function earlierLine(label, load, fail) {
  const open = link(label, "#", { class: "earlier-pushes", role: "button" });
  const line = h("p", { class: "muted-paragraph" }, open);
  open.addEventListener("click", async (e) => {
    e.preventDefault();
    try {
      line.replaceWith(...await load());
    } catch (err) {
      fail(err);
    }
  });
  return line;
}

// pushCard is one push's card on a branch's Jobs tab: when it was pushed (b's last move for its head, else when its
// first run was queued), how long its runs took in all (tookInAll), the latest run of each job at sha on b, by their
// jobs' names, each with its job's annotation there, and, at b's head, the jobs it starts by hand that haven't run
// there, and Re-run all.
async function pushCard(path, at, b, sha, can, fail) {
  const head = sha === b.head;
  // A commit that can't be read leaves its rows without what their annotations found.
  const [list, found] = await Promise.all([api("GET", pushRuns(path, b, sha)),
    api("GET", path + "/commits/" + sha).then((c) => new Map(c.annotations.map((a) => [a.name, plainText(a.summary)])), () => new Map())]);
  const runs = [];
  for (const r of list.runs) if (!runs.some((o) => o.job.id === r.job.id)) runs.push(r);
  const queuedAt = list.runs.reduce((first, r) => (!first || r.queuedAt < first ? r.queuedAt : first), null);
  runs.sort((x, y) => x.job.displayName.localeCompare(y.job.displayName));
  const manual = head ? (b.manualJobs || []).filter((job) => !runs.some((r) => r.job.displayName === job)) : [];
  const ended = runs.length && runs.every((r) => !["waiting", "queued", "running"].includes(r.state));
  const rerun = head && ended && can("jobs.run") ? secondaryButton("Re-run all", { size: "xs", title: "Run each job again at " + shortSHA(sha) }) : null;
  rerun?.addEventListener("click", async () => {
    showBusy(rerun);
    try {
      for (const r of runs) await api("POST", path + "/runs/" + r.number + "/rerun");
      render();
    } catch (err) {
      showReady(rerun);
      fail(err);
    }
  });
  const rows = [...runs.map((r) => checkRow(at, r, found.get(r.job.displayName))), ...manual.map((job) => manualRow(path, at, b, job, can, fail))];
  // An archived branch keeps no time of its last move: its head's card says when its first run was queued, as the others.
  const when = (head && b.updatedAt) || queuedAt || b.archivedAt;
  const countLabel = [runs.length ? plural(runs.length, "job") : "no jobs", manual.length ? manual.length + " manual" : null].filter(Boolean).join(" · ");
  const meta = [since(when), tookInAllKept(list.runs), countLabel].filter(Boolean);
  return card({ title: ["On ", commitLink(at, sha)], meta: h("span", { title: whenExactly(when) }, meta.flatMap((part, i) => (i ? [" · ", part] : [part]))), actions: rerun },
    rows.length ? listOf(rows)
      : cardNote(h("span", {}, "No jobs ran on this push: nothing in ", h("code", {}, "/cobranch.yaml"), " names it.")));
}

// checkRow is a run as a check of a commit, a row of a card's list: its status, its job's name, linking to its page, what
// it waits for, or found, the words of its job's annotation, or its own reason; and how long it ran and has left, or how
// long it waits until it begins, kept current until it ends.
export function checkRow(at, r, found) {
  const s = annotationStatusOf(r);
  const said = [found, r.reason].find((words) => words && words !== runStates[r.state].word);
  const why = r.state === "waiting" ? "Waits for a member to start it" : cantStart(r) ? "Can't start yet: " + r.startProblem.reason : said ? capitalized(said) : null;
  const times = () => (began(r) ? [ran(r), runLeft(r)] : [waitsOrWaited(r), runLeft(r)]).filter(Boolean).join(" \u00b7 ");
  return listRow({ lead: statusIcon(s.tone, s.icon, stateWords(r)), line: true, code: true, meta: why, title: h("span", { title: r.job.displayName + " #" + r.number }, r.job.displayName), href: at.run(r.number) },
    rowAside(keptCurrent(times, !r.endedAt), { title: timesTitle(r) }));
}

// manualRow is a job b's head starts by hand, in its card: its name, and, for a viewer holding jobs.run, Run, which
// starts it at the head and opens its run.
function manualRow(path, at, b, job, can, fail) {
  const run = can("jobs.run") ? secondaryButton("Run", { size: "xs", glyph: "play", title: "Run " + job + " at " + shortSHA(b.head) }) : null;
  run?.addEventListener("click", () => {
    showBusy(run);
    api("POST", path + "/branches/" + encodeURIComponent(b.name) + "/jobs/" + encodeURIComponent(job) + "/runs")
      .then((r) => go(at.run(r.number))).catch((err) => { showReady(run); fail(err); });
  });
  return listRow({ lead: icon("play", "Manual"), title: job, line: true, meta: "Manual · runs when a member starts it" }, run);
}

// candidateParts show the branch that a merge queue candidate's run tests: the queued branch's live status icon and
// name, linking to its page, then which candidate it is. The candidate's own branch is hidden, so there is no Copy
// branch name.
// A visitor's candidate has no queued branch, so its parts name the merge queue instead, with no link.
export const candidateParts = (at, candidate) => [candidate.branch
  ? [at.branchIcon({ name: candidate.branch }), link(candidate.branch, at.branchPage(candidate.branch), { class: "run-meta-code", "data-nav": "" })] : h("span", {}, "merge queue"),
  h("span", { class: "candidate-tag" }, "· " + candidateWords(candidate))];

// runActions are, for a viewer holding jobs.run, Start it for a waiting run, Cancel for one that hasn't ended, which
// asks first, and Run it again for one that has, which opens the new run, and comes first once it failed.
export function runActions(path, at, r, can, fail) {
  if (!can("jobs.run")) return null;
  const act = (verb, button, then) => {
    showBusy(button);
    api("POST", path + "/runs/" + r.number + "/" + verb).then(then).catch((err) => { showReady(button); fail(err); });
  };
  const name = r.job.displayName + " #" + r.number;
  if (r.endedAt) {
    return [(r.state === "failed" ? primaryButton : secondaryButton)("Run it again", { size: "l", glyph: "refresh-cw", title: "Run " + name + "'s definition again at its commit", onclick: (e) => act("rerun", e.currentTarget, (n) => go(at.run(n.number))) })];
  }
  return [r.state === "waiting" ? primaryButton("Start it", { size: "l", glyph: "play", title: "Start " + name, onclick: (e) => act("start", e.currentTarget, render) }) : null,
    dangerButton("Cancel", { size: "l", title: "Cancel " + name, onclick: () => ask("Cancel " + name + "?", "It stops where it is, and its job's annotation reads Failed until the job runs again.", "Cancel run",
      () => api("POST", path + "/runs/" + r.number + "/cancel").then(render)) })];
}
