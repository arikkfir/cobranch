// The part Queue of a branch's page (lib/branch.js): where the branch is in the merge queue, what the queue does with it next,
// the checks of the candidate that it tests it as, or why the queue took it out.

import { annotationPages } from "./annotations.js";
import { api } from "./api.js";
import { checkLine } from "./branchchecks.js";
import { branchPart, partNote, said } from "./branchparts.js";
import { fromNow, whenExactly } from "./format.js";
import { readTagged } from "./live.js";
import { queueStanding } from "./mergequeue.js";
import { queueNote, queueSays } from "./sentences/branch.js";
import { checksIn, passedOf } from "./sentences/branchrows.js";
import { ghostButton } from "./ui/actions.js";
import { card, listOf, listRow, rowAside } from "./ui/containers.js";
import { statusIcon } from "./ui/status.js";

// queuePart is the part Queue of b, which follows the queue while b is in it.
export async function queuePart(ctx, b, reads) {
  const { queue, candidate, requirements, checks, pageOf } = await readQueue(ctx, b);
  const says = partNote(said(ctx, b, queueSays(b, { timeoutSeconds: requirements?.mergeQueue.timeoutSeconds })));
  const note = queueNote(b, { length: queue?.branches.length, checks: checks && passedOf(checks) });
  if (candidate) return branchPart("Queue", { note }, says, card({}, listOf(checks.map((c) => checkLine(ctx, c, { pageOf, commit: null, missing: "hasn’t started" })))));
  const ended = !b.autoMerge && b.autoMergeEnded, isEjected = ended && ended.reason === "ejected" && b.status !== "merged";
  return branchPart("Queue", { note }, isEjected ? ejectedCard(ctx, ended, await reads.failedRun().catch(() => undefined)) : null, says);
}

// readQueue reads what the part says of b while it is in the queue: queue, which the page follows, requirements, those of
// main, and, while the queue tests b, candidate, with the checks on it (checksIn), whose runs the page follows too, and what
// each leads to (annotationPages). What can't be read is left out.
async function readQueue({ path, at, follow }, b) {
  const standing = queueStanding(b), nothing = () => null;
  if (!standing || b.status === "merged") return {};
  const [answer, main] = await Promise.all([standing === "waiting" ? null : readTagged(path + "/merge-queue").catch(nothing), api("GET", path + "/branches/" + encodeURIComponent(b.base)).catch(nothing)]);
  if (!answer) return { requirements: main?.requirements };
  follow(path + "/merge-queue", answer.tag);
  const queue = answer.data, requirements = main?.requirements, candidate = queue.candidate?.queued === b.name ? queue.candidate : null;
  if (!candidate) return { queue, requirements };
  const runsPath = path + "/runs?" + new URLSearchParams({ sha: candidate.commit, limit: "100" });
  const [latest, environments] = await Promise.all([readTagged(runsPath).catch(nothing), api("GET", path + "/environments?" + new URLSearchParams({ branch: candidate.branch })).then((r) => r.environments, () => [])]);
  if (latest) follow(runsPath, latest.tag);
  const runs = latest?.data.runs ?? [], checks = checksIn({ runs, annotations: candidate.annotations ?? [], requiredNames: requirements?.annotations ?? [] }, { withDeliveries: true });
  return { queue, requirements, candidate, checks, pageOf: annotationPages(at, runs, environments) };
}

// ejectedCard says why the queue took the branch out: the check that failed on its candidate, with run, the one that did, if
// known, or what the queue says of it, such as that it conflicts with main.
function ejectedCard({ at }, ended, run) {
  const when = rowAside(fromNow(ended.at), { title: whenExactly(ended.at) });
  if (!ended.annotation) return card({}, listOf(listRow({ lead: statusIcon("danger", "list-x"), title: ended.message || "The queue couldn’t merge it", line: true, wrapped: true }, when)));
  return card({}, listOf(listRow({ lead: statusIcon("danger", "circle-x"), title: ended.annotation, code: true, line: true, wrapped: true, meta: "Failed on candidate #" + ended.candidate?.number + ", with main merged in" }, when,
    run ? ghostButton("See the run", { size: "s", href: at.run(run.number), "data-nav": "" }) : null)));
}
