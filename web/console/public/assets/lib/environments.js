import { copyBranchName } from "./code.js";
import { dryRunWord, ended, sha, standing, tagLink } from "./deliveries.js";
import { h } from "./dom.js";
import { healthWord } from "./facts.js";
import { cantStart, plural } from "./format.js";
import { icon } from "./icons.js";
import { candidateFor, candidateWords } from "./mergequeue.js";
import { link, secondaryButton } from "./ui/actions.js";
import { card, cardFootnote, cardNote, listOf, listRow } from "./ui/containers.js";
import { cell, cellLines, cellNothing, codeCell, table, tableBody, tableRow } from "./ui/data.js";
import { statusWord } from "./ui/status.js";

// A repository's environments and targets, as the Figma file's Repository · Delivery screens list them, and what a row
// and an environment's own card (lib/environment.js) both say of one: how it stands, its cluster, and its branch or tag.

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

// shortStanding is how e stands on the Delivery page's row, from its newest delivery of any kind: its number, linking
// to its page, then its standing.
function shortStanding(at, e) {
  const d = e.latestDelivery;
  let text = d ? [" ", standing(at, d)[0]] : ["nothing delivered yet"];
  if (e.paused && e.sync === "out_of_sync" && (!d || ended(d))) text = [text, " · a push since waits until resumed"];
  return [d ? link("#" + d.number, at.delivery(e.id, d.number), { inSentence: true, "data-nav": "", title: "Open #" + d.number + ": its roots and their logs" }) : null, text];
}

// environmentRow is e's row in the Delivery page's Environments card: its target, linking to its page, its health,
// how it stands and its branch or tag; where it answers, the commit it holds and its newest delivery, linking to its page; and Open, until a
// teardown deletes it.
// Copy branch name follows the branch, and Copy tag name the tag.
const environmentRow = (at, e) => listRow({ glyph: "globe", title: e.target.displayName, href: at.environment(e.id),
  mark: [refIcon(e), environmentBranch(at, e, "environment")],
  meta: [e.url ? e.url + " · " : null, e.revision ? [sha(at, e.revision), " "] : null,
    h("span", { class: e.latestDelivery && e.latestDelivery.state === "failed" ? "environment-failed" : null }, shortStanding(at, e))] },
healthWord(e.health), environmentWords(e, e.latestDelivery), e.url && !(e.latestDelivery && e.latestDelivery.kind === "teardown" && !ended(e.latestDelivery))
  ? secondaryButton("Open", { size: "xs", glyph: "globe", href: e.url, target: "_blank", rel: "noopener", title: "Open " + e.url }) : null);

// environmentsCard lists the repository's environments, by target and then branch.
export function environmentsCard(at, envs) {
  const targets = new Set(envs.map((e) => e.target.id)).size;
  return card({ title: "Environments", meta: envs.length + " across " + plural(targets, "target") }, envs.length ? listOf(envs.map((e) => environmentRow(at, e)))
    : cardNote("No environments yet. Each target makes one for every branch it matches, on that branch's first push, or one for its tags, with the first that matches."));
}

// targetsCard lists the targets main's /cobranch.yaml declares, their variables unexpanded: to a visitor, without
// their clusters, and without how to change them. Each says the branches it delivers, or its tags and the branch that
// must reach their commits.
export function targetsCard(at, targets, visitor) {
  const delivers = (t) => (t.tags.length ? "tags " + t.tags.join(", ") + (t.reachableFrom ? " on " + t.reachableFrom : "") : t.branches.join(", "));
  const row = (t) => tableRow([cell(cellLines(t.name)), codeCell(delivers(t)), visitor ? null : cell(clusterName(t)), codeCell(t.namespace), codeCell(t.url || cellNothing(), { title: t.url || null })]);
  return card({ title: "Targets", class: "targets-card" },
    table("Targets", ["Target", "Delivers", visitor ? null : "Cluster", "Namespace", "URL"], tableBody(targets.map(row)), { fixed: true, cut: true, class: "targets-table" + (visitor ? " targets-table-public" : "") }),
    cardFootnote(["Declared under ", h("code", {}, "delivery"), " in ", link(h("code", {}, "/cobranch.yaml"), at.blob("main", "cobranch.yaml"), { inSentence: true, "data-nav": "" }), " on main." + (visitor ? "" : " Change the file on main to add, rename or drop a target; a branch’s own targets count for nothing.")]));
}
