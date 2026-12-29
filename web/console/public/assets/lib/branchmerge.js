// What a branch's merge into its base waits for, as the branch's page and its changes' page show it over their parts
// (branch.js): the card of its merge status, a row for each requirement and for its place in the merge queue; Queue when
// ready; the dialog that merges it now, past the queue; and the card of what the default branch asks of every merge.

import { annotationStatuses } from "./annotations.js";
import { api } from "./api.js";
import { autoMergeOffParts, autoMergedFor, autoMergedHow, mergeMethods } from "./automerge.js";
import { branchStatuses } from "./branchdata.js";
import { linkDialog } from "./branchissues.js";
import { archiveBranch, archivePolicyHelp, mayArchive, processingWhat, reviewingCheck } from "./branches.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { commitLink, fromNow, plural, whenExactly } from "./format.js";
import { holdsIssues } from "./issues.js";
import { readTagged } from "./live.js";
import { candidateAnnotations, candidateWords, ejectedWhy, newestRuns, ordinal, queueNext, queueStanding, shownStatus, timeoutWords } from "./mergequeue.js";
import { visiting } from "./organization.js";
import { principal } from "./principal.js";
import { adviceFrom, openTask, pendingWhy, reviewerState, reviewerStates, reviewsWords } from "./reviewerdata.js";
import { render } from "./router.js";
import { pushRuns, timesKept, tookInAllKept } from "./runs.js";
import { base, config, setCarried } from "./state.js";
import { ghostButton, link, primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, fact, factsOf, listOf, listRow, notice, rowAside, statusSentence } from "./ui/containers.js";
import { checkbox, option, optionsField, radio } from "./ui/forms.js";
import { pill, statusIcon } from "./ui/status.js";

// The tone that each branch status's merge stands in: Merged and Empty have nothing left to hold them back.
const statusTones = { blocked: "danger", processing: "info", ready: "success", queued: "info", empty: "neutral", merged: "neutral" };

// checking are the statuses whose merge requirements a branch's page lists, as its checks stand against them.
const checking = ["blocked", "processing", "ready"];

// mergeStatus is how b's merge stands: why it is Blocked or Processing, or that it is Ready, Empty or Merged, over
// each of its merge requirements as its status last worked them out, and how it stands in the merge queue, which an
// Empty branch shows too, since its auto-merge stays on until someone turns it off, as the Branch screen draws them.
// tab is the tab shown, whose sections its action may link.
export async function mergeStatus(ctx, b, tab) {
  const [required, parts, headRuns] = await Promise.all([baseRequirements(ctx, b), queueParts(ctx, b), runsAtHead(ctx, b)]);
  const shown = shownStatus(b);
  const s = branchStatuses[shown];
  // A visitor reads no auto-merge, so the queue's next step for b isn't theirs to see.
  const [standing, why, action] = statusReason(ctx, b, tab, !visiting(ctx.org));
  const last = queueRows(ctx, b, required, parts);
  const rows = (checking.includes(b.status) ? [...checkRows(ctx, b, headRuns), last]
    : b.status === "empty" ? [last] : []).filter(Boolean);
  return card({}, statusSentence(statusTones[shown], s.icon, standing, why, action), rows.length ? listOf(rows) : null);
}

// baseRequirements reads the requirements of b's base, which b's checks stand against: b's own are those of merges into it.
// It answers null when b's page lists no requirement, and when the read fails.
async function baseRequirements({ path }, b) {
  if (!checking.includes(b.status)) return null;
  const baseBranch = await api("GET", path + "/branches/" + encodeURIComponent(b.base)).catch(() => null);
  return baseBranch && baseBranch.requirements;
}

// statusReason is how b's merge stands, why, and the button that opens what that names, if any: the reviews on the Overview
// and Files changed tabs, the annotations on the Overview, which alone show them, or the one that links an issue, for a
// viewer who may link one. A Ready branch's reason says what the merge queue does with it next, for a viewer who reads its
// auto-merge (queued), and one in the queue stands so.
function statusReason(ctx, b, tab, queued) {
  const { at } = ctx;
  const s = branchStatuses[b.status];
  const go = (href, label) => secondaryButton(label, { size: "m", href, "data-nav": href.startsWith("#") ? null : "" });
  if (b.status === "merged") {
    const holder = autoMergedFor(b);
    return ["Merged into " + b.base + ".", [holder ? [autoMergedHow(b).replace(/^./, (c) => c.toUpperCase()) + ", for ", principal(holder)] : ["By ", b.merge && b.merge.by ? principal(b.merge.by) : "a principal since gone"], " · ",
      b.merge ? whenExactly(b.merge.at) : whenExactly(b.updatedAt), ". Archive the branch to tear down its environments."], go(at.history(b.base), "History")];
  }
  if (b.status === "empty") return ["Nothing to merge.", ["Every commit of it is in ", h("code", {}, b.base), " already."], null];
  if (b.status === "ready") return [shownStatus(b) === "queued" ? "In the merge queue." : "Ready to merge.", ["It meets every requirement of ", h("code", {}, b.base), " at ", commitLink(at, b.head), ".",
    queued ? " " + queueNext(b) : null], null];
  const c = b.status === "blocked" ? b.checks.find((c) => !c.met) : null;
  if (b.status === "processing" || !c) return [s.word + ":", [whyNot(at, b), " Every push checks the branch again."], null];
  // A required reviewer that doesn't review the branch, can't approve it or whose username no one has, has no review to
  // view.
  const reviewed = c.kind === "approvals" || (c.kind === "reviewer" && !["not_reviewing", "missing", "cannot_approve"].includes(c.reviewerState));
  const action = reviewed && (tab === "" || tab === "changes") ? go("#reviews", "View reviews")
    : c.kind === "annotation" && tab === "" ? go("#annotations", "View annotations")
    : c.kind === "issue" && holdsIssues(ctx.org, "issues.write") ? secondaryButton("Link to an issue", { size: "m", onclick: () => linkDialog(ctx, b) }) : null;
  const again = { threads: " Resolving the last one checks the branch again.", issue: " A link checks the branch again, without a push." };
  return [s.word + ":", [whyNot(at, b), again[c.kind] || " Every push checks the branch again."], action];
}

// checkRows are b's merge requirements as check rows: its required annotations together, then its approvals, each
// required reviewer's approval, a person's or an agent's, by username, its review comments resolved, an issue linked,
// and the change requests that are only advice,
// each with how it stands on b's head. An agent's review that its approvals or its approval wait for links its task.
// The annotations' row also says how long the runs at b's head, headRuns, took in all, kept current while one hasn't
// ended. The last row says that the merge queue brings in the base's newer commits.
function checkRows({ org, at }, b, headRuns) {
  const head = () => commitLink(at, b.head);
  const on = () => [" on ", head()];
  const of = (kind) => b.checks.filter((c) => c.kind === kind);
  const taskOf = (agentID) => (b.reviewTasks || []).find((t) => t.agent.id === agentID);
  const rows = [];
  const annotations = of("annotation");
  if (annotations.length) {
    const failing = annotations.find((c) => c.status === "failed") || annotations.find((c) => !c.status) || annotations.find((c) => !c.met);
    const s = failing && failing.status ? annotationStatuses[failing.status] : null;
    const took = tookInAllKept(headRuns);
    const inAll = took ? [" · ", took] : null;
    rows.push(failing ? checkRow(s ? s.icon : "circle-x", s ? s.tone : "danger", "Required annotations pass", [failing.name + " " + (s ? s.word.toLowerCase() : "missing"), on(), inAll])
      : checkRow("circle-check", "success", "Required annotations pass", [plural(annotations.length, "annotation") + " successful", on(), inAll]));
  }
  const approvals = of("approvals")[0];
  if (approvals) {
    const s = reviewerStates[approvals.reviewerState];
    const t = s && s.pending ? openTask(b, approvals) : null;
    const reviewing = s && s.pending ? [" · ", s.short(t ? t.agent.displayName : "an agent"), t ? [" · ", reviewTaskLink(org, t)] : null] : null;
    rows.push(checkRow(...(reviewing ? [s.icon, s.tone] : met(approvals)), "At least " + plural(approvals.required, "approval"),
      [approvals.count + " of " + approvals.required, on(), reviewing]));
  }
  for (const c of of("reviewer")) {
    const s = reviewerState(c.reviewerState);
    const t = c.reviewerKind === "agent" ? taskOf(c.principalID) : null;
    rows.push(checkRow(s.icon, s.tone, c.name + " approves", [s.detail(head(), c.reason), t ? [" · ", reviewTaskLink(org, t)] : null]));
  }
  const threads = of("threads")[0];
  if (threads) rows.push(checkRow(...met(threads), "Review comments resolved", threads.count ? plural(threads.count, "review comment") + " open" : "None open"));
  const issue = of("issue")[0];
  if (issue) rows.push(checkRow(...met(issue), "Issue linked", issue.met ? "Linked" : "None linked"));
  for (const reviewer of adviceFrom(b, b.commit ? b.commit.reviews : [])) {
    rows.push(checkRow("message-square", "neutral", [principal(reviewer), " requested changes"], "Advice: not a required reviewer"));
  }
  rows.push(checkRow("list-ordered", "info", "Merges through the queue", b.behind ? "The queue brings in " + b.base + "'s " + plural(b.behind, "newer commit")
    : b.behind === 0 ? "Up to date with " + b.base : "The queue brings in " + b.base + "'s newest commits"));
  return rows;
}

const met = (c) => c.met ? ["circle-check", "success"] : ["circle-x", "danger"];

// runsAtHead reads the runs at b's head on b, for a branch whose merge card has a row for its required annotations,
// and the page follows them, so that how long they took in all stays current. It answers none for any other branch,
// and when the read fails.
async function runsAtHead({ path, follow }, b) {
  if (!checking.includes(b.status) || !b.checks.some((c) => c.kind === "annotation")) return [];
  const runsPath = pushRuns(path, b, b.head);
  const answer = await readTagged(runsPath).catch(() => null);
  if (!answer) return [];
  // Under a key of its own: the Jobs tab follows the branch's runs, another query of the same list.
  follow(runsPath, answer.tag, null, runsPath);
  return answer.data.runs;
}

// queueParts reads what b's merge card needs to know about the merge queue. required is the base's requirements. While
// the queue tests b, it reads the candidate, and the page follows the queue so that the annotations stay current. It
// also reads the newest run of each job at the candidate's commit, and the page follows them too, so that how long each
// waited and ran stays current. It reads the candidate's environments by target. The annotation rows link to them.
// After the queue ejected b, it reads the run of the annotation that failed. It answers null when none of this applies.
// A read that fails is left out.
async function queueParts({ path, follow }, b) {
  const runsAt = (sha) => api("GET", path + "/runs?" + new URLSearchParams({ sha, limit: "100" })).then((p) => p.runs, () => []);
  if (queueStanding(b) === "tested") {
    const answer = await readTagged(path + "/merge-queue").catch(() => null);
    if (!answer) return null;
    follow(path + "/merge-queue", answer.tag);
    const candidate = answer.data.candidate;
    if (!candidate || candidate.queued !== b.name) return null;
    const runsPath = path + "/runs?" + new URLSearchParams({ sha: candidate.commit, limit: "100" });
    const [runs, environments] = await Promise.all([readTagged(runsPath).then((answer) => {
      if (!answer) return [];
      // Under a key of its own: the Jobs tab follows the branch's runs, another query of the same list.
      follow(runsPath, answer.tag, null, runsPath);
      return answer.data.runs;
    }, () => []), api("GET", path + "/environments?" + new URLSearchParams({ branch: candidate.branch })).then((d) => d.environments, () => [])]);
    return { candidate, runs: newestRuns(runs), environments: new Map(environments.map((e) => [e.target.id, e])) };
  }
  const ended = !b.autoMerge && b.autoMergeEnded;
  if (!ended || ended.reason !== "ejected" || !ended.candidate || !ended.annotation) return null;
  const failedRun = (await runsAt(ended.candidate.commit)).find((r) => r.job.displayName === ended.annotation);
  return failedRun ? { failedRun } : null;
}

// queueRows are the last rows of b's merge card, how it stands in the merge queue, as the Branch · Merge queue
// screens draw them. While b waits to be Ready, or waits its turn, one row says so and for whom. While the queue tests
// b, one row names the candidate, and a row under it shows each of the candidate's annotations. These rows have Remove
// from queue for a viewer who may merge b. After the queue ejected b, a row says why, with View run when the page knows
// the failed run. After b left the queue another way, a row says how. It is null when b was never in the queue.
// required is the base's requirements, and parts is what queueParts read.
function queueRows(ctx, b, required, parts) {
  const a = b.autoMerge;
  const remove = a && mayMerge(ctx, b) ? secondaryButton("Remove from queue", { size: "xs", onclick: (e) => turnOffAutoMerge(ctx, b, e.currentTarget) }) : null;
  const added = a ? h("span", { title: whenExactly(a.since) }, "Added " + fromNow(a.since)) : null;
  const standing = queueStanding(b);
  if (standing === "waiting") return checkRow("clock", "neutral", ["Joins the merge queue once Ready, for ", principal(a.holder)], added, remove);
  if (standing === "queued") return checkRow("list-ordered", "info", ["In the merge queue, " + ordinal(a.queue.position) + ", for ", principal(a.holder)], added, remove);
  if (standing === "tested") {
    const c = a.queue.candidate;
    return [checkRow("loader-circle", "info", ["Being tested as " + candidateWords(c) + ", for ", principal(a.holder)],
      h("span", { title: whenExactly(c.since) }, "Built " + fromNow(c.since) + " with " + b.base + " at ", commitLink(ctx.at, c.base)), remove),
    parts && parts.candidate ? candidateRows(ctx, required, parts) : null];
  }
  const ended = b.autoMergeEnded;
  if (!ended) return null;
  const when = h("span", { title: whenExactly(ended.at) }, fromNow(ended.at));
  if (ended.reason === "ejected") {
    const run = parts && parts.failedRun ? ghostButton("View run", { size: "xs", href: ctx.at.run(parts.failedRun.number), "data-nav": "" }) : null;
    return checkRow("list-x", "danger", "Left the merge queue: " + ejectedWhy(ended), when, run);
  }
  const why = ended.reason === "turned_off" ? [ended.by ? principal(ended.by) : "someone since gone", " removed it"] : autoMergeOffParts(ended, (p) => principal(p), (sha) => commitLink(ctx.at, sha));
  return why ? checkRow("circle-slash", "neutral", ["Left the merge queue: ", why], when) : null;
}

// candidateRows show the annotations on the candidate, a row each, under the row that names the candidate. The
// annotations that the base requires come first. Each row says whether the base requires it and how it stands. A
// required annotation that isn't posted yet hasn't started. Each name links its run or its environment, when the page
// knows it. A run's row also says how long it waited and ran, kept current while it hasn't ended. required is the
// base's requirements.
function candidateRows({ at }, required, { candidate, runs, environments }) {
  const shown = candidateAnnotations(candidate.annotations || [], (required && required.annotations) || [])
    .map((item) => ({ ...item, run: item.annotation.principal ? runs.get(item.annotation.principal.id) : null }));
  const times = timesKept(shown.filter((item) => item.run).map((item) => item.run));
  return shown.map(({ annotation: a, required: isRequired, run }) => {
    const s = a.status ? annotationStatuses[a.status] : null;
    const env = a.principal ? environments.get(a.principal.id) : null;
    const href = run ? at.run(run.number) : env ? at.environment(env.id) : null;
    const standing = [isRequired ? "Required" : "Not required", s ? s.word : "Not started", run ? "run #" + run.number : null].filter(Boolean).join(" · ");
    return checkRow(s ? s.icon : "circle", s ? s.tone : "neutral", a.name,
      run ? [standing, " · ", times.shift()] : standing, null, { href, class: "merge-status-candidate" });
  });
}

// turnOffAutoMerge turns b's auto-merge off from button, at the version the page shows: one turned on again since
// stays on, and the page, drawn again as the branch changes, shows it.
function turnOffAutoMerge({ path, fail }, b, button) {
  showBusy(button);
  api("DELETE", path + "/branches/" + encodeURIComponent(b.name) + "/auto-merge", undefined, { "If-Match": '"' + b.autoMerge.version + '"' })
    .then(render, (err) => { showReady(button); fail(err); });
}

// reviewTaskLink links an agent's review task.
export const reviewTaskLink = (org, t) => link("task #" + t.taskNumber, base + org.slug + "/tasks/" + t.taskNumber, { inSentence: true, "data-nav": "" });

// checkRow is one requirement of a branch's merge: an icon in its tone, what is required, and how it stands; and an
// action, when it has one.
const checkRow = (glyph, tone, title, standing, action = null, attrs = {}) => listRow({ lead: statusIcon(tone, glyph), title, line: true, wrapped: true, ...attrs }, standing ? rowAside(standing) : null, action);

// whyNot says, in a sentence, what holds b back when it is Blocked or Processing: the first requirement it fails, or
// what it waits for. The sentence is parts, whose head links its commit through at.commit, or is its SHA alone.
function whyNot(at, b) {
  const head = commitLink(at, b.head);
  if (b.status === "processing") {
    const running = b.checks.find((c) => c.kind === "annotation" && (c.status === "pending" || c.status === "in_progress"));
    const reviewing = reviewingCheck(b);
    if (running) return [running.name + " is " + annotationStatuses[running.status].word.toLowerCase() + " on ", head, "."];
    if (!reviewing) return "Cobranch is processing the push that last moved it.";
    return reviewing.kind === "reviewer" ? reviewerState(reviewing.reviewerState).why(reviewing.name, head)
      : pendingWhy(reviewing, openTask(b, reviewing), head);
  }
  const c = b.checks.find((c) => !c.met);
  if (!c) return "Cobranch works its requirements out once it has processed the push that last moved it.";
  if (c.kind === "annotation") return [c.name + (c.status === "failed" ? " failed on " : " isn't Successful on "), head, "."];
  if (c.kind === "approvals") return b.base + " requires " + plural(c.required, "approval") + " of its head, and it has " + (c.count || "none") + ".";
  if (c.kind === "threads") return b.base + " requires every review comment resolved, and " + plural(c.count, "review comment") + (c.count === 1 ? " is" : " are") + " open.";
  if (c.kind === "issue") return b.base + " requires a linked issue: name one in the branch's description, or link one by hand.";
  return reviewerState(c.reviewerState).why(c.name, head, c.reason);
}

// addToQueue is Queue when ready, which turns b's auto-merge on for the viewer. That puts b in its base's merge queue
// once b is Ready. It turns on only an auto-merge that is off (If-None-Match), so one someone turned on meanwhile stays
// theirs. It is null for a viewer who may not merge b, and once b's auto-merge is on or its merge has nothing to wait for.
export function addToQueue(ctx, b) {
  if (!mayMerge(ctx, b) || b.autoMerge || !checking.includes(b.status)) return null;
  const { path, fail } = ctx;
  const button = primaryButton("Queue when ready", { size: "m", glyph: "list-plus", title: b.status === "ready" ? null : "It joins the queue once it is Ready" });
  button.onclick = () => {
    showBusy(button);
    api("PUT", path + "/branches/" + encodeURIComponent(b.name) + "/auto-merge", {}, { "If-None-Match": "*" })
      .then(render, (err) => { showReady(button); fail(err); });
  };
  return button;
}

// mayMerge reports whether the viewer may merge b, Ready, into its base: with repo.merge, while it has commits to merge.
const mayMerge = ({ can }, b) => b.base && b.status !== "merged" && can("repo.merge");

// mergeDialog merges b into its base now, past the merge queue, at the head the page shows, as Branch · Merge queue ·
// Merge now draws it: it warns that nothing tests b with its base first, and that a b that isn't Ready bypasses its
// requirements. It asks how: a merge commit or a fast-forward, and only a merge commit for a branch behind its base. It
// says what the repository's policy does with b once merged: where the policy archives merged branches at once, that
// it will; otherwise a viewer who may archive b may have it archived once merged, and is told what becomes of it if
// not, and one who may not is told what becomes of it, in the Info notice of the first case, since there is nothing to
// choose. A branch that moved meanwhile is kept, and the merge stands, and one archived first is already as asked.
export function mergeDialog({ path, can }, b) {
  // Until the push worker counts a branch's commits, Cobranch picks the method.
  const known = b.ahead != null;
  const methods = !known ? [] : mergeMethods(b.base).filter(([m]) => m === "merge" || !b.behind);
  const [choice, picked] = methodChoice(methods);
  const how = methods.length > 1 ? choice
    : h("p", {}, !known ? "Cobranch picks how." : "By a merge commit: it is " + plural(b.behind, "commit") + " behind " + b.base + ".");
  const atOnce = b.archivePolicy && b.archivePolicy.mergedAfterSeconds === 0;
  const archive = !atOnce && mayArchive(b, can) ? checkbox() : null;
  const archiving = atOnce ? notice("info", null, "Once merged, it is archived and its environments are torn down: the repository's policy archives merged branches at once.")
    : archive ? option(archive, "Archive it once merged", archivePolicyHelp(b))
      : notice("info", null, archivePolicyHelp(b, false));
  const bypassing = b.status === "ready" ? null : "It is " + branchStatuses[b.status].word + ": " + (b.status === "blocked" ? [whyNot(null, b)].flat(Infinity).join("") : processingWhat(b) + ".") +
    " Merging it bypasses " + b.base + "'s requirements.";
  const skipping = b.base + " merges through its merge queue. Merging now skips it, so nothing tests the branch with " +
    (b.behind ? b.base + "'s " + plural(b.behind, "newer commit") : b.base) + " first.";
  const merge = async () => {
    await api("POST", path + "/branches/" + encodeURIComponent(b.name) + "/merge", { head: b.head, method: picked() || undefined, skipQueue: true });
    if (archive && archive.checked) await archiveBranch(path, b).catch((err) => { if (err.status !== 404) setCarried(new Error("Merged, but the branch was kept: " + err.message)); });
    render();
  };
  openDialog({ title: "Merge " + b.name + " now, skipping the queue", action: "Merge now", danger: true,
    body: [notice("danger", null, [skipping, bypassing].filter(Boolean).join(" ")), how, archiving], submit: merge });
}

// methodChoice is the How field of a merge's dialog, a radio for each of methods with the first picked, and a function
// that answers the method picked: the only one when there is one, null when there is none.
function methodChoice(methods) {
  const radios = methods.map(([m], i) => radio({ name: "method", value: m, checked: i === 0 }));
  const choice = optionsField("How", methods.map(([, label, help], i) => option(radios[i], label, help)), null, { role: "radiogroup" });
  return [choice, () => (radios.find((r) => r.checked) || { value: null }).value];
}

// mergeCard is what a merge into main needs: the annotations main's
// /cobranch.yaml requires on a branch's head, the reviews, the merge queue's timeout, and
// where to clone the repository from.
export function mergeCard({ org, repo }, main) {
  const r = main.requirements;
  const requires = r.annotations.length ? r.annotations.map((n) => pill(n))
    : "Nothing besides the queue";
  const reviews = reviewsWords(r.reviews);
  const url = config.gitURL ? config.gitURL + "/" + org.slug + "/" + repo.slug + ".git" : config.gitSSHURL ? config.gitSSHURL + "/" + org.slug + "/" + repo.slug + ".git" : null;
  return card({ title: "Merge into main" }, factsOf(fact("Requires", requires), fact("Reviews", reviews),
      fact("Queue", "Every merge, " + timeoutWords(r.mergeQueue.timeoutSeconds) + " timeout"),
      url ? fact("Clone", url.replace(/^https?:\/\//, ""), { code: true }) : null));
}
