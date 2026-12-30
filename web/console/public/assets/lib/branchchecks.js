// The part Checks of a branch's page (lib/branch.js): how each check of its head stands, those that a merge asks for first, and
// its earlier pushes. main's page shows its own the same way, the deliveries of its head among them.

import { annotationLink, annotationPages, annotationStatuses, annotationTook, askToDeleteAnnotation, mayDeleteAnnotation } from "./annotations.js";
import { plainText } from "./ansi.js";
import { api } from "./api.js";
import { branchPart, foldOf, partNote, said } from "./branchparts.js";
import { h } from "./dom.js";
import { capitalized, shortSHA, whenExactly } from "./format.js";
import { go, render } from "./router.js";
import { branchRuns, checkRow, earlierWords, olderPushes, pushOf, pushRuns, pushesIn, pushesOf, tookInAllKept } from "./runs.js";
import { checksNote } from "./sentences/branch.js";
import { checksIn, passedOf } from "./sentences/branchrows.js";
import { checksOf } from "./sentences/review.js";
import { follows } from "./state.js";
import { ghostButton, iconButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, listOf, listRow, rowAside } from "./ui/containers.js";
import { statusIcon } from "./ui/status.js";

// checksPart is the part Checks of b, whose runs the page follows; environments are those that a delivery's check of main's
// head leads to.
export async function checksPart(ctx, b, { environments = [] } = {}) {
  const { path, at, can, fail } = ctx, latest = await branchRuns(path, b);
  ctx.follow(latest.path, latest.tag);
  // The latest runs of a branch with more of them may lack some of its head's.
  const runs = latest.next ? (await api("GET", pushRuns(path, b, b.head))).runs : latest.runs.filter((r) => r.sha === b.head);
  const requiredNames = b.base ? checksOf(b, "annotation").map((c) => c.name) : [], annotations = b.commit?.annotations ?? [];
  const checks = checksIn({ runs, annotations, requiredNames, manualJobs: b.manualJobs ?? [] }, { withDeliveries: !b.base });
  const pageOf = annotationPages(at, runs, environments), took = tookInAllKept(runs), note = checksNote(b.stops?.checks ?? passedOf(checks), b.head);
  const notes = note.length ? [...said(ctx, b, note), took ? [" · ", took] : null] : b.base && !b.archivedAt ? "main asks for none" : null;
  const seen = new Set([b.head]), earlier = pushesIn(latest.runs, seen), draw = (sha) => pushOf(path, at, b, sha);
  // What its viewer unfolds would close as the page is drawn again, so it follows nothing from then on.
  const unfold = async () => {
    follows(null);
    return [...await pushesOf(earlier, seen, draw), olderPushes(latest.next, seen, draw, fail)];
  };
  return branchPart("Checks", { note: notes, tool: runAllAgain(ctx, runs) },
    checks.length ? card({}, listOf(checks.map((c) => (c.isManual ? manualRow(ctx, b, c.name) : checkLine(ctx, c, { pageOf, commit: b.commit, missing: "hasn’t reported" }))))) : b.archivedAt ? partNote("No job ran on it.") : partNote("Nothing in its ", h("code", {}, "/cobranch.yaml"), " runs on a push to this branch."),
    earlier.length ? foldOf(earlierWords(earlier.length), unfold, fail) : olderPushes(latest.next, seen, draw, fail));
}

// runAllAgain runs each job of runs, those of one push, again, for a viewer who may, once all of them ended.
function runAllAgain({ path, can, fail }, runs) {
  const newest = runs.filter((r, i) => runs.findIndex((other) => other.job.id === r.job.id) === i);
  if (!newest.length || !newest.every((r) => r.endedAt) || !can("jobs.run")) return null;
  const button = secondaryButton("Run all again", { size: "s", glyph: "refresh-cw", title: "Run each job again at " + shortSHA(newest[0].sha), onclick: async () => {
    showBusy(button);
    try {
      for (const r of newest) await api("POST", path + "/runs/" + r.number + "/rerun");
      render();
    } catch (err) {
      showReady(button);
      fail(err);
    }
  } });
  return button;
}

// checkLine is the row of a check of a commit (checksIn): its run, or what somebody set, which pageOf leads to
// (annotationPages), or, in the words of missing, that it hasn't reported. A viewer who may delete what somebody set on commit
// finds Delete there; without a commit nobody does.
export function checkLine(ctx, { name, run, annotation, isRequired }, { pageOf, commit, missing }) {
  if (run) return checkRow(ctx.at, run, plainText(annotation?.summary ?? ""), { isRequired });
  const required = isRequired ? "Required · " : "";
  if (!annotation) return listRow({ lead: statusIcon("neutral", "circle-dashed", "Not reported"), title: name, code: true, line: true, wrapped: true, meta: required + missing });
  const status = annotationStatuses[annotation.status], by = annotation.principal?.displayName ?? "somebody since gone", summary = plainText(annotation.summary);
  return listRow({ lead: statusIcon(status.tone, status.icon, status.word), title: name, code: true, line: true, wrapped: true, ...annotationLink(annotation, pageOf), meta: required + (summary ? capitalized(summary) + ", set by " : required ? "set by " : "Set by ") + by },
    rowAside(annotationTook(annotation), { title: "Started " + whenExactly(annotation.startedAt) }),
    commit && mayDeleteAnnotation(annotation, ctx.can) ? iconButton("trash-2", "Delete " + name, { onclick: () => askToDeleteAnnotation(ctx.path, commit, annotation) }) : null);
}

// manualRow is a job that b's head starts by hand, with Run, for a viewer who may, which starts it there and opens its run.
function manualRow({ path, at, can, fail }, b, job) {
  const run = can("jobs.run") ? ghostButton("Run", { size: "s", glyph: "play", title: "Run " + job + " at " + shortSHA(b.head), onclick: () => {
    showBusy(run);
    api("POST", path + "/branches/" + encodeURIComponent(b.name) + "/jobs/" + encodeURIComponent(job) + "/runs").then((r) => go(at.run(r.number))).catch((err) => { showReady(run); fail(err); });
  } }) : null;
  return listRow({ lead: statusIcon("neutral", "circle-dashed", "Manual"), title: job, code: true, line: true, wrapped: true, meta: "Runs when a member starts it" }, run);
}
