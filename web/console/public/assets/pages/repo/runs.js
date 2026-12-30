import { api } from "../../lib/api.js";
import { branchSubject } from "../../lib/chat.js";
import { copyIcon } from "../../lib/code.js";
import { h } from "../../lib/dom.js";
import { shortSHA } from "../../lib/format.js";
import { candidateFor } from "../../lib/mergequeue.js";
import { repositoryRun } from "../../lib/run.js";
import { go } from "../../lib/router.js";
import { compose } from "../../lib/conversationhost.js";
import { runList } from "../../lib/runlist.js";
import { runStatuses } from "../../lib/runs.js";
import { runsCaption } from "../../lib/sentences/repository.js";
import { noRunMatches, noRuns, repositoryRuns } from "../../lib/sentences/runs.js";
import { base, follows } from "../../lib/state.js";
import { aiButton, secondaryButton } from "../../lib/ui/actions.js";
import { card, cardBody, emptyCard, emptyState, leadSentence, showLead, well } from "../../lib/ui/containers.js";
import { searchField } from "../../lib/ui/forms.js";
import { menuButton, menuDivider, menuItem } from "../../lib/ui/overlay.js";

export const nav = { label: "Jobs", order: 20 };
// A run's page has a title of its own, how the run stands, so the repository's heading stays out of it.
export const heading = (rest) => !rest.length;
export const hint = "Ask why a job failed, or what it does";
export const told = (standing) => ({ note: runsCaption(standing), count: standing.runningRunCount || null });
export const accepts = (rest) => rest.length <= 1;
// crumbs name the Jobs list, or a run by its number until its page reads its job's name.
export const crumbs = ({ rest }) => [{ label: rest.length ? "#" + rest[0] : "Jobs" }];
// subject is a run's branch's conversation, on the run's page; a tag's run has none. A merge queue candidate's run
// shows the queued branch's conversation. It opens over the page.
export const placement = "over";
export const subject = ({ org, repo, path, at, rest, can }) => rest.length ? api("GET", path + "/runs/" + encodeURIComponent(rest[0]))
  .then((r) => {
    // A visitor's candidate names no queued branch, so its run shows no conversation.
    const ref = r.ref.startsWith("refs/heads/") ? r.ref.slice("refs/heads/".length) : null;
    const candidate = candidateFor(r.candidate, ref);
    const branch = candidate ? candidate.branch : ref;
    return branch ? branchSubject(org, repo, path, at, branch, can) : null;
  }) : null;
export default async (ctx) => ctx.rest.length ? repositoryRun(ctx) : [await jobsList(ctx)];

// filterNames are the Jobs list's filters, which the address names: a text, a job, a branch and a status.
const filterNames = ["q", "job", "branch", "status"];
// listPath is the list's path under the Console's root with the filters the address names now, each of changes set to
// its value, or dropped for none.
function listPath(changes) {
  const p = new URLSearchParams(location.search);
  for (const [name, value] of Object.entries(changes)) if (value) p.set(name, value); else p.delete(name);
  return "/" + location.pathname.slice(base.length) + (p.toString() ? "?" + p : "");
}
// apiQuery is the API's query for the runs the filters params name keep: a status asks for each state it reads.
function apiQuery(params) {
  const query = new URLSearchParams();
  for (const name of ["q", "job", "branch"]) if (params.get(name)) query.set(name, params.get(name));
  for (const state of runStatuses[params.get("status")]?.states || []) query.append("state", state);
  return query;
}

// jobsList is the repository's runs (Figma "Jobs of a repository"): how they stand together, whatever the filters keep; the
// filters, Filter jobs, which keeps the runs whose job's name or branch holds its text, or whose commit starts with it, as
// it is typed, and Any job, Any branch and Any status, whose choices reload the page; how many runs they keep; and those
// runs. A link to the runs at a commit names its short name as the text, and one of an earlier release's, sha=, is read as
// one. It follows the first page it shows with follow(path, tag), until the viewer reads older runs, which a page drawn
// again would drop.
async function jobsList({ repo, path, at, orgCan, fail, follow }) {
  const legacy = new URLSearchParams(location.search).get("sha");
  if (legacy) history.replaceState(history.state, "", base + listPath({ sha: "", q: shortSHA(legacy) }).slice(1) + location.hash);
  const params = new URLSearchParams(location.search);
  const { list, more, load } = runList(at, fail);
  more.addEventListener("click", () => follows(null));
  const lead = leadSentence("", [], { tag: "h2" });
  const count = h("span", { class: "filters-count" });
  const none = h("div", { hidden: true });
  let typing = 0;
  const text = searchField("Filter jobs", (words) => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      history.replaceState(history.state, "", base + listPath({ q: words }).slice(1));
      show();
    }, 250);
  }, { size: "m", value: params.get("q") || "", class: "filters-search" });
  const filters = h("div", { class: "filters runs-filters" }, text, ...jobFilters(path), count);
  // show draws the runs the address's filters keep, and counts them, of every run once they keep fewer. A later show
  // overtakes it: what it reads after one started draws nothing.
  let loadCount = 0;
  async function show() {
    const generation = ++loadCount;
    const now = new URLSearchParams(location.search);
    const filtered = filterNames.some((n) => now.get(n));
    const first = path + "/runs?" + apiQuery(now);
    const [page, all] = await Promise.all([load(first, false),
      filtered ? api("GET", path + "/runs?limit=1").then((d) => d.total, () => undefined) : undefined]);
    if (!page || generation !== loadCount) return;
    const n = page.data.total;
    const isEmpty = !page.data.runs.length, hasNoRuns = isEmpty && !filtered;
    const shown = !isEmpty ? [] : filtered ? [noneShown(now)] : await firstRun(repo, path, orgCan);
    if (generation !== loadCount) return;
    follow(first, page.tag);
    const runs = (k) => k.toLocaleString() + (k === 1 ? " run" : " runs");
    count.textContent = n === undefined ? "" : all === undefined ? runs(n) : n.toLocaleString() + " of " + runs(all);
    const sentence = hasNoRuns ? shown.shift() : repositoryRuns(page.data.counts);
    lead.hidden = !sentence;
    if (sentence) showLead(lead, sentence[0], [sentence[1]]);
    filters.hidden = hasNoRuns;
    list.hidden = isEmpty;
    none.hidden = !shown.length;
    none.replaceChildren(...shown);
  }
  await show();
  return h("div", { class: "runs-page" }, lead, filters, list, none, more);
}

// jobFilters are the list's Any job, Any branch and Any status buttons, each opening a Menu of its choices, the one the
// address names checked, and reading as it once one is. Jobs are those that ever queued a run, read when the menu first
// opens, and branches the live ones, main first.
function jobFilters(path) {
  const params = new URLSearchParams(location.search);
  const pick = (name, any, glyph, choices, word = (value) => value) => {
    const current = params.get(name) || "";
    const item = ([value, label]) => menuItem(label, { checked: value === current, onclick: () => go(listPath({ [name]: value }), true) });
    let choicesRead = null;
    return menuButton(secondaryButton(current ? word(current) : any, { size: "m", glyph, menu: true }), async () => {
      choicesRead ||= choices().catch((err) => { choicesRead = null; throw err; });
      // A list that fails to arrive leaves Any alone in the menu, and the next click asks again.
      const options = await choicesRead.catch(() => []);
      return [item(["", any]), options.length ? menuDivider() : null, options.map(item)];
    }, { name: any.replace("Any ", "") });
  };
  const named = (list) => list.map((n) => [n, n]);
  return [
    pick("job", "Any job", "bot", () => api("GET", path + "/jobs").then((d) => named(d.jobs.map((j) => j.displayName).sort()))),
    pick("branch", "Any branch", "git-branch", () => api("GET", path + "/branches").then((d) => named(d.branches.map((b) => b.name)))),
    pick("status", "Any status", "circle-check", async () => Object.entries(runStatuses).map(([value, s]) => [value, s.word]), (value) => runStatuses[value]?.word || value),
  ];
}

// noneShown is what the list shows when the filters params name leave no run: what they ask for, and the way to clear them.
const noneShown = (params) => emptyCard("list-filter", "No run matches", noRunMatches({ words: params.get("q"), job: params.get("job"), branch: params.get("branch"), status: params.get("status") }) + " Clear the filters to see every run.",
  secondaryButton("Clear filters", { size: "m", href: base + listPath({ q: "", job: "", branch: "", status: "" }).slice(1), "data-nav": "" }));

// firstJob is a /cobranch.yaml to start from: a job that tests each branch, which main then requires.
const firstJob = `branches:
  main:
    requires: {annotations: [test]}
jobs:
  test:
    on: {push: {branches: ["**", "!main"]}}
    pod:
      containers:
        - name: test
          image: golang:1.27.1
          command: [go, test, ./...]`;

// firstRun is what the list says of a repository that ran nothing: its sentence, then, while main has no /cobranch.yaml,
// the two ways to one: a first to copy, and an agent to ask, for a viewer who may ask the organization's.
async function firstRun(repo, path, orgCan) {
  // A main without commits has no directory to read, and one that can't be read now says nothing of the file.
  const isConfigured = await api("GET", path + "/tree?ref=main").then((d) => d.entries.some((e) => e.name === "cobranch.yaml"), (err) => err.code !== "ref.not_found");
  const sentence = noRuns(repo.slug, isConfigured);
  if (isConfigured) return [sentence];
  const ask = () => compose("Write a cobranch.yaml with the jobs this repository needs, and get them green on a branch.", true);
  return [sentence, h("div", { class: "runs-first" }, card({ title: ["A first ", h("code", {}, "cobranch.yaml")], actions: copyIcon(firstJob, "Copy it") }, cardBody(well(firstJob, { code: true }))),
    orgCan("agents.assign") ? card({}, emptyState("bot", "Or let an agent write it", "It reads the code, writes the jobs it needs, and gets them green on a branch before it asks you to look.", aiButton("Ask an agent for it", { glyph: "sparkles", onclick: ask }), { tone: "ai" })) : null)];
}
