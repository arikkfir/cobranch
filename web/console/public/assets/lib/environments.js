import { copyBranchName } from "./code.js";
import { dryRunWord, isTornDown, tagLink } from "./deliveries.js";
import { h } from "./dom.js";
import { cantStart } from "./format.js";
import { icon } from "./icons.js";
import { candidateFor, candidateWords } from "./mergequeue.js";
import { targetDelivers } from "./sentences/environments.js";
import { link } from "./ui/actions.js";
import { card, cardFootnote } from "./ui/containers.js";
import { cell, cellLines, cellNothing, codeCell, table, tableBody, tableRow } from "./ui/data.js";
import { statusWord } from "./ui/status.js";

// The targets that a repository's main declares, and what the Console shows of an environment wherever it shows one: how it
// stands, its cluster, its branch or tag, and its address.

// states are each reconciliation state's Status word: Synced, Drift while the controller applies or waits to try
// again, Error once it gave up, and Paused.
const states = {
  sync: ["neutral", "circle-check", "Synced"],
  drift: ["warning", "triangle-alert", "Drift"],
  error: ["danger", "circle-x", "Error"],
  paused: ["warning", "circle-pause", "Paused"],
};
// environmentWords is how e stands; Can't start in its place while d, its delivery that hasn't ended, has failed to
// start for ten minutes.
export const environmentWords = (e, d) => [cantStart(d) ? statusWord("warning", "triangle-alert", "Can't start") : statusWord(...(states[e.state] || states.drift)), e.dryRun ? dryRunWord() : null];

// clusterName says which cluster a target delivers to: its secret's name, for a viewer who may see it, else that a
// secret holds it, or this installation's own.
export const clusterName = (t, own) => t.clusterName ? t.clusterName + " (secret)" : t.clusterSecretID ? h("span", { class: "environment-quiet", title: t.clusterSecretID }, "A secret")
  : h("span", { class: own ? null : "environment-quiet" }, own || "This installation");

// refIcon is the icon of the tag an environment delivers; none before its first tag, and none for a branch, whose link
// starts with its status icon (environmentBranch).
export const refIcon = (e) => (!e.branch && e.tag ? icon("tag") : null);

// environmentBranch is the branch an environment delivers, after its live status icon, linking to its page on tab,
// then Copy branch name. A merge queue candidate's environment shows the queued branch and the candidate instead. It
// has no Copy branch name, since the candidate's own branch is hidden. A visitor's candidate names the merge queue in
// place of the queued branch, after icon/git-branch, with no link. An environment of tags shows the tag it was last
// given.
export function environmentBranch(at, e, tab) {
  if (!e.branch) return e.tag ? tagLink(at, e.tag) : null;
  const candidate = candidateFor(e.candidate, e.branch);
  if (!candidate) return [at.branchIcon({ name: e.branch }), link(e.branch, at.branchPage(e.branch, tab), { class: "environment-branch", "data-nav": "" }), copyBranchName(e.branch)];
  if (!candidate.branch) return [icon("git-branch"), h("span", { class: "candidate-tag" }, "merge queue · " + candidateWords(candidate))];
  return [at.branchIcon({ name: candidate.branch }), link(candidate.branch, at.branchPage(candidate.branch, tab), { class: "environment-branch", "data-nav": "" }),
    h("span", { class: "candidate-tag" }, "· " + candidateWords(candidate))];
}

// addressLink is where an environment answers, opening apart from the Console, or null for one without an address, and once
// a teardown deletes what answered there.
export const addressLink = (e) => (e.url && !isTornDown(e.latestDelivery)
  ? link([e.url.replace(/^https?:\/\/|\/$/g, ""), " ", icon("external-link")], e.url, { target: "_blank", rel: "noopener", title: "Open " + e.url }) : null);

// targetsCard lists the targets main's /cobranch.yaml declares, their variables unexpanded: to a visitor, without
// their clusters, and without how to change them. Each says the branches it delivers, or its tags and the branch that
// must reach their commits.
export function targetsCard(at, targets, visitor) {
  const row = (t) => tableRow([cell(cellLines(t.name)), codeCell(targetDelivers(t)), visitor ? null : cell(clusterName(t)), codeCell(t.namespace), codeCell(t.url || cellNothing(), { title: t.url || null })]);
  return card({ title: "Targets", class: "targets-card" },
    table("Targets", ["Target", "Delivers", visitor ? null : "Cluster", "Namespace", "Address"], tableBody(targets.map(row)), { fixed: true, cut: true, class: "targets-table" + (visitor ? " targets-table-public" : "") }),
    cardFootnote(["Declared under ", h("code", {}, "delivery"), " in ", link(h("code", {}, "/cobranch.yaml"), at.blob("main", "cobranch.yaml"), { inSentence: true, "data-nav": "" }), " on main." + (visitor ? "" : " Change the file on main to add, rename or drop a target; a branch’s own targets count for nothing.")]));
}
