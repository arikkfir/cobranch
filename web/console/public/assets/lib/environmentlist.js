// A repository's environments as its Delivery lists them (pages/repo/environments.js), a row each.

import { copyBranchName, copyTagName } from "./code.js";
import { dryRunWord, ended } from "./deliveries.js";
import { h } from "./dom.js";
import { addressLink } from "./environments.js";
import { cantStart, shortSHA, since, timeLeft, whenExactly } from "./format.js";
import { candidateFor } from "./mergequeue.js";
import { clock, keptCurrent } from "./runs.js";
import { environmentName, environmentStanding, environmentWords } from "./sentences/environments.js";
import { link } from "./ui/actions.js";
import { listOf, listRow, rowAside } from "./ui/containers.js";
import { statusDisc, statusIcon, statusWord } from "./ui/status.js";

// environmentList lists envs, in their order.
export const environmentList = (at, envs) => listOf(envs.map((e) => environmentRow(at, e)), { onPage: true, stacks: true });

// environmentRow is e's row: how it stands; its name, linking to its page, over its branch or tag and the commit it runs;
// its address, over why it failed or what it waits for; and its newest delivery's times, kept current until that ends.
function environmentRow(at, e) {
  const standing = environmentStanding(e), address = addressLink(e), said = environmentWords(e), d = e.latestDelivery;
  const note = said ? { words: said, tone: standing.word === "Failed" ? "danger" : null } : address || !d || !d.subject ? null : { words: d.subject };
  return listRow({ lead: statusDisc(standing.tone, standing.icon), title: environmentName(e), href: at.environment(e.id), mark: e.dryRun ? dryRunWord() : null, meta: whatRuns(at, e), words: address, note },
    rowAside(statusWord(standing.tone, null, standing.word, { title: standing.full }), { width: "word" }),
    d ? rowAside([keptCurrent(() => runs(d), !ended(d)), h("span", {}, link("#" + d.number, at.delivery(e.id, d.number), { "data-nav": "" }), d.endedAt ? " \u00b7 " + since(d.endedAt) : null)], { width: "times", title: timesOf(d) }) : null);
}

// whatRuns says what e runs: its branch, linking to its Environment, with Copy branch name, or its tag; for a merge queue
// candidate's, the queued branch, or the merge queue for a visitor, who may not read which it tests; then the commit.
function whatRuns(at, e) {
  const candidate = candidateFor(e.candidate, e.branch), branch = candidate ? candidate.branch : e.branch;
  const ref = branch ? [at.branchIcon({ name: branch }, { size: 14 }), " ", link(branch, at.branchPage(branch, "environment"), { "data-nav": "" }), candidate ? null : copyBranchName(branch)]
    : candidate ? "merge queue" : e.tag ? [statusIcon("neutral", "tag", "Tag", { size: 14 }), " ", link(e.tag, at.history(e.tag), { "data-nav": "" }), copyTagName(e.tag)] : null;
  const commit = !e.revision ? null : at.commit ? link(shortSHA(e.revision), at.commit(e.revision), { "data-nav": "", title: e.revision }) : shortSHA(e.revision);
  return [ref, ref && commit ? " \u00b7 " : null, commit];
}

// runs says how long delivery d ran, once it started, and has left, "41s \u00b7 about 20s left", or how long it waits.
const runs = (d) => [d.startedAt ? clock(d.startedAt, d.endedAt) : (d.endedAt ? "waited " : "waiting ") + clock(d.queuedAt, d.endedAt),
  ended(d) || cantStart(d) ? null : timeLeft(d.estimate, d.queuedAt, d.startedAt, ["s", "m", "h"])].filter(Boolean).join(" \u00b7 ");

// timesOf is the tooltip of delivery d's times: what it did and when, or when it started or was queued, and its wait.
const did = { deliver: "Delivered ", resync: "Resynced ", teardown: "Torn down " };
const timesOf = (d) => (d.state === "succeeded" ? (d.dryRun ? "Dry run " : did[d.kind]) + whenExactly(d.endedAt) : d.startedAt ? "Started " + whenExactly(d.startedAt) : "Queued " + whenExactly(d.queuedAt))
  + (d.startedAt ? ", waited " + clock(d.queuedAt, d.startedAt) : "");
