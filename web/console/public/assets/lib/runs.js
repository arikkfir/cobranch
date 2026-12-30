import { annotationStatuses } from "./annotations.js";
import { plainText } from "./ansi.js";
import { api, apiPage } from "./api.js";
import { ask } from "./dialog.js";
import { h } from "./dom.js";
import { cantStart, capitalized, commitLink, plural, since, timeLeft, whenExactly } from "./format.js";
import { go, render } from "./router.js";
import { newestRuns } from "./mergequeue.js";
import { reasonOf, runWords } from "./sentences/runs.js";
import { inFigures } from "./sentences/words.js";
import { follows } from "./state.js";
import { dangerButton, ghostButton, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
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
export const stateWords = (r) => r.state === "cancelled" ? runWords(r) : runStates[r.state].word + (r.reason && r.reason !== runStates[r.state].word ? ": " + capitalized(reasonOf(r)) : "");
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
    follows(kept.stop, "words");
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

// branchJobs is the Jobs tab of an archived branch b: its pushes, newest first by when their first run was queued (pushOf), of
// which the two newest show, and a line opens the rest, a hundred runs at a time. A request that fails says so and draws none.
// It follows the runs it read with follow(path, tag), until the viewer opens earlier pushes, which a page drawn again would
// close.
export async function branchJobs(path, at, b, fail, follow) {
  try {
    const page = await branchRuns(path, b);
    follow(page.path, page.tag);
    if (!page.runs.length) return [emptyCard("play", "No runs on this branch", "No job ran on it while it lived.")];
    const shown = [b.head, ...pushesIn(page.runs, new Set([b.head]))].slice(0, 2), seen = new Set(shown), draw = (sha) => pushOf(path, at, b, sha);
    const earlier = pushesIn(page.runs, seen);
    const rest = earlier.length ? openedLine(earlierWords(earlier.length), async () => [...await pushesOf(earlier, seen, draw), olderPushes(page.next, seen, draw, fail)], fail) : olderPushes(page.next, seen, draw, fail);
    return [...await pushesOf(shown, seen, draw), rest].filter(Boolean);
  } catch (err) {
    fail(err);
    return [];
  }
}

// branchRuns reads the hundred latest runs of b: them, the path that a page follows them at, with its tag, and next, the path
// of the hundred before, if any.
export async function branchRuns(path, b) {
  const runsPath = path + "/runs?" + new URLSearchParams({ ...runsOf(b), limit: "100" }), page = await apiPage(runsPath);
  return { path: runsPath, tag: page.tag, runs: page.data.runs, next: page.next };
}

// earlierWords call what opens count pushes of a branch.
export const earlierWords = (count) => inFigures(count, "earlier push", "earlier pushes");

// pushesOf draws the pushes of shas, each with draw, and once all are drawn has seen name them: one that can't be read is so
// read again when its line is tried again.
export async function pushesOf(shas, seen, draw) {
  const drawn = await Promise.all(shas.map(draw));
  for (const sha of shas) seen.add(sha);
  return drawn;
}

// olderPushes is the line that opens the pushes that the runs from next on name and seen lacks, each drawn with draw, and
// stands again under them as long as there are more; null without a next.
export const olderPushes = (next, seen, draw, fail) => (!next ? null : openedLine("Older pushes", async () => {
  for (let from = next; from;) {
    const page = await apiPage(from), shas = pushesIn(page.data.runs, seen);
    if (shas.length || !page.next) return [...await pushesOf(shas, seen, draw), olderPushes(page.next, seen, draw, fail)];
    from = page.next;
  }
}, fail));

// openedLine is a button, called words, whose place what load answers takes. The page then follows nothing any more: drawn
// again, it would close what its viewer opened.
function openedLine(words, load, fail) {
  const button = ghostButton(words, { glyph: "chevron-down", onclick: async () => {
    follows(null);
    showBusy(button);
    try {
      line.replaceWith(...(await load()).filter(Boolean));
    } catch (err) {
      showReady(button);
      fail(err);
    }
  } });
  const line = h("div", {}, button);
  return line;
}

// runsOf is the query that keeps b's runs: a live branch's by its name, an archived one's by its ID.
const runsOf = (b) => (b.archivedAt ? { branchID: b.id } : { branch: b.name });

// pushesIn are the commits runs ran at that seen lacks, newest push first: by when their first run of those was
// queued.
export function pushesIn(runs, seen) {
  const first = new Map();
  for (const r of runs) if (!seen.has(r.sha) && (!first.has(r.sha) || r.queuedAt < first.get(r.sha))) first.set(r.sha, r.queuedAt);
  return [...first].sort(([, x], [, y]) => y.localeCompare(x)).map(([sha]) => sha);
}

// pushOf is one push of b, the one of commit sha: when its first run was queued, how long its runs took in all (tookInAll),
// and a card of the latest run of each of its jobs, by name, each with what its job's annotation found there.
export async function pushOf(path, at, b, sha) {
  // A commit that can't be read leaves its rows without what their annotations found.
  const [list, found] = await Promise.all([api("GET", pushRuns(path, b, sha)),
    api("GET", path + "/commits/" + sha).then((c) => new Map(c.annotations.map((a) => [a.name, plainText(a.summary)])), () => new Map())]);
  const runs = [...newestRuns(list.runs).values()].sort((x, y) => x.job.displayName.localeCompare(y.job.displayName));
  // The head of an archived branch may have none, and says when the branch was archived.
  const when = list.runs.reduce((first, r) => (!first || r.queuedAt < first ? r.queuedAt : first), null) || b.archivedAt;
  const notes = [when ? h("span", { title: whenExactly(when) }, since(when)) : null, tookInAllKept(list.runs), runs.length ? plural(runs.length, "job") : "no jobs"].filter(Boolean);
  return h("section", { class: "push" }, h("header", { class: "push-head" }, h("h3", { class: "push-title" }, commitLink(at, sha)), h("p", { class: "push-note" }, notes.flatMap((part, i) => (i ? [" · ", part] : [part])))),
    card({}, runs.length ? listOf(runs.map((r) => checkRow(at, r, found.get(r.job.displayName)))) : cardNote(h("span", {}, "No jobs ran on this push: nothing in ", h("code", {}, "/cobranch.yaml"), " names it."))));
}

// checkRow is a run as a check of a commit, a row of a card's list: its status, its job's name, linking to its page, what
// it waits for, or found, the words of its job's annotation, or its own reason; and how long it ran and has left, or how
// long it waits until it begins, kept current until it ends. isRequired says that a merge asks for it.
export function checkRow(at, r, found, { isRequired = false } = {}) {
  const s = annotationStatusOf(r);
  const said = [found, reasonOf(r)].find((words) => words && words !== runStates[r.state].word);
  const why = r.state === "waiting" ? "Waits for a member to start it" : cantStart(r) ? "Can’t start yet: " + r.startProblem.reason : said ? capitalized(said) : null;
  const times = () => (began(r) ? [ran(r), runLeft(r)] : [waitsOrWaited(r), runLeft(r)]).filter(Boolean).join(" \u00b7 ");
  return listRow({ lead: statusIcon(s.tone, s.icon, stateWords(r)), line: true, wrapped: true, code: true, meta: [isRequired ? "Required" : null, why].filter(Boolean).join(" · ") || null, title: h("span", { title: r.job.displayName + " #" + r.number }, r.job.displayName), href: at.run(r.number) },
    rowAside(keptCurrent(times, !r.endedAt), { title: timesTitle(r) }));
}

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
