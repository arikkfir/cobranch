// A repository's runs as its Jobs list them (pages/repo/runs.js), a row each.

import { apiPage } from "./api.js";
import { copyBranchName } from "./code.js";
import { cantStart, shortSHA, since } from "./format.js";
import { candidateFor, candidateWords } from "./mergequeue.js";
import { principalFace } from "./principal.js";
import { began, keptCurrent, ran, runLeft, runStanding, runStates, stateWords, timesTitle, waitsOrWaited } from "./runs.js";
import { runWords } from "./sentences/runs.js";
import { link, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { listOf, listRow, rowAside } from "./ui/containers.js";
import * as people from "./ui/people.js";
import { statusDisc, statusIcon, statusWord } from "./ui/status.js";

// runList is a repository's runs, newest first, a page at a time, Older runs adding the next under those shown. load
// shows the page at from, in place of those shown unless adding, and answers it, or null when it failed or a later load
// overtook it.
export function runList(at, fail) {
  const list = listOf([], { onPage: true, stacks: true });
  const more = secondaryButton("Older runs", { size: "xs", hidden: true });
  let next = null;
  let loadCount = 0;
  async function load(from, adding) {
    const generation = ++loadCount;
    showBusy(more);
    try {
      const page = await apiPage(from);
      if (generation !== loadCount) return null;
      if (!adding) list.replaceChildren();
      list.append(...page.data.runs.map((r) => runRow(at, r)));
      next = page.next;
      more.hidden = !next;
      return page;
    } catch (err) {
      if (generation === loadCount) fail(err);
      return null;
    } finally {
      if (generation === loadCount) showReady(more);
    }
  }
  more.addEventListener("click", () => load(next, true));
  return { list, more, load };
}

// runRow is a run's row: how it stands; its job and number, linking to its page, over what it ran on; who caused it, with
// what it says of itself; and its times, kept current until it ends.
function runRow(at, r) {
  const standing = runStanding(r);
  const why = cantStart(r) ? runStates[r.state].word + ": " + r.startProblem.reason : stateWords(r);
  const live = !r.endedAt;
  return listRow({ lead: statusDisc(standing.tone, standing.icon), title: r.job.displayName, number: "#" + r.number, code: true, href: at.run(r.number), meta: ranOn(at, r), face: causer(r), words: runWords(r) },
    rowAside(statusWord(standing.tone, null, standing.word, { title: why }), { width: "word" }),
    rowAside([ranAndLeft(r) ? keptCurrent(() => ranAndLeft(r), live) : null, keptCurrent(() => waitedAndWhen(r), live)], { width: "times", title: timesTitle(r) }));
}

// ranOn says what a run ran on: its branch, linking to its page, with Copy branch name, or its tag; for a merge queue
// candidate's, the queued branch and which candidate it is, or the merge queue alone for a visitor, who may not read which
// branch it tests; then its commit.
function ranOn(at, r) {
  const ref = r.ref.replace(/^refs\/(heads|tags)\//, ""), isBranch = r.ref.startsWith("refs/heads/");
  const candidate = candidateFor(r.candidate, isBranch ? ref : null);
  const branch = candidate ? candidate.branch : isBranch ? ref : null;
  return [branch ? [at.branchIcon({ name: branch }, { size: 14 }), " ", link(branch, at.branchPage(branch), { "data-nav": "" }), candidate ? null : copyBranchName(branch)]
    : candidate ? "merge queue" : [statusIcon("neutral", "tag", "Tag", { size: 14 }), " ", ref],
  candidate ? " \u00b7 " + candidateWords(candidate) : null, " \u00b7 ", link(shortSHA(r.sha), at.commit(r.sha), { "data-nav": "", title: r.sha })];
}

// causer is the avatar of who caused a run, by its kind, opening its card: a person, an agent, a job or an API key; its
// job's for a schedule's run; or nobody's once whoever caused it is gone.
export const causer = (r) => (r.causedBy ? principalFace(r.causedBy, { size: 20 })
  : r.trigger.kind === "schedule" ? people.machineAvatar(r.job.displayName + ", on its schedule", { alone: true })
  : people.principalFace(people.unclaimedAvatar(), { role: "img", "aria-label": "Someone since gone", title: "Someone since gone" }));

// ranAndLeft says how long a run ran, once it began, and how long it has left: "1m 04s · about 2m left".
const ranAndLeft = (r) => [began(r) ? ran(r) : null, runLeft(r)].filter(Boolean).join(" \u00b7 ");

// waitedAndWhen says how long a run waited, and, once it ended, when it started: "waited 14s · 9 min ago".
const waitedAndWhen = (r) => waitsOrWaited(r) + (r.endedAt ? " \u00b7 " + since(r.startedAt || r.queuedAt) : "");
