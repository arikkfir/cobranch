// What merges a branch, for a viewer who may: Merge when ready, which puts it in the merge queue once it is Ready, what takes
// it out again, and the dialog that merges it now, past the queue; and the card of what main asks of every merge.

import { api } from "./api.js";
import { mergeMethods } from "./automerge.js";
import { branchStatuses } from "./branchdata.js";
import { archiveBranch, archivePolicyHelp, mayArchive, previewCount, previewEnds } from "./branches.js";
import { said } from "./branchparts.js";
import { cloneURL } from "./clone.js";
import { copyIcon } from "./code.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { mayMerge } from "./mergequeue.js";
import { render } from "./router.js";
import { mergeAsks, wayOf } from "./sentences/branch.js";
import { inFigures } from "./sentences/words.js";
import { config, me, setCarried } from "./state.js";
import { primaryButton, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, fact, factsOf, notice } from "./ui/containers.js";
import { checkbox, option, optionsField, radio } from "./ui/forms.js";

const autoMergePath = (path, b) => path + "/branches/" + encodeURIComponent(b.name) + "/auto-merge";

// addToQueue is Merge when ready, which turns b's auto-merge on for the viewer. That puts b in its base's merge queue
// once b is Ready. It turns on only an auto-merge that is off (If-None-Match), so one someone turned on meanwhile stays
// theirs. It is null for a viewer who may not merge b, and once b's auto-merge is on or its merge has nothing to wait for.
export function addToQueue({ path, can, fail }, b) {
  if (!mayMerge(b, can) || b.autoMerge || !["blocked", "processing", "ready"].includes(b.status)) return null;
  const button = primaryButton("Merge when ready", { size: "l", glyph: "git-merge", title: b.status === "ready" ? "It joins the merge queue now" : "It joins the merge queue once it is Ready", onclick: () => {
    showBusy(button);
    api("PUT", autoMergePath(path, b), {}, { "If-None-Match": "*" }).then(render, (err) => { showReady(button); fail(err); });
  } });
  return button;
}

// removeFromQueue is Don't merge it, in its place while b's auto-merge is on, which turns that off, at the version the page
// shows, and so takes b out of the queue: one turned on again since stays on, and the page, drawn again as the branch
// changes, shows it.
export function removeFromQueue({ path, can, fail }, b) {
  if (!mayMerge(b, can) || !b.autoMerge) return null;
  const button = secondaryButton("Don’t merge it", { size: "l", glyph: "circle-slash", title: b.autoMerge.queue ? "Take it out of the merge queue" : "Keep it from the merge queue", onclick: () => {
    showBusy(button);
    api("DELETE", autoMergePath(path, b), undefined, { "If-Match": '"' + b.autoMerge.version + '"' }).then(render, (err) => { showReady(button); fail(err); });
  } });
  return button;
}

// mergeDialog merges b into its base now, past the merge queue, at the head the page shows: it warns that nothing tests b
// with its base first, and that a b that isn't Ready goes past what its base asks for. It asks how: a merge commit or a
// fast-forward, and only a merge commit for a branch behind its base. It says what the repository's policy does with b once
// merged: where the policy archives merged branches at once, that it will; otherwise a viewer who may archive b may have it
// archived once merged, and is told what becomes of it if not, and one who may not is told what becomes of it, in the Info
// notice of the first case, since there is nothing to choose. A branch that moved meanwhile is kept, and the merge stands,
// and one archived first is already as asked.
export function mergeDialog(ctx, b) {
  const { path, can } = ctx;
  // Until the push worker counts a branch's commits, Cobranch picks the method.
  const isCounted = b.ahead != null, methods = isCounted ? mergeMethods(b).filter(([method]) => method === "merge" || !b.behind) : [];
  const [choice, picked] = methodChoice(methods);
  const how = methods.length > 1 ? choice : h("p", {}, isCounted ? "By a merge commit, since it is " + inFigures(b.behind, "commit") + " behind main." : "Cobranch picks how.");
  const isArchivedAtOnce = b.archivePolicy?.mergedAfterSeconds === 0, archive = !isArchivedAtOnce && mayArchive(b, can) ? checkbox() : null;
  const archiving = isArchivedAtOnce ? notice("info", null, "Once merged, it is archived" + (previewCount(b) ? " and " + previewEnds(b).toLowerCase() : "") + ": the repository’s policy archives merged branches at once.")
    : archive ? option(archive, "Archive it once merged", (previewCount(b) ? previewEnds(b) + " with it. " : "") + archivePolicyHelp(b)) : notice("info", null, archivePolicyHelp(b, false));
  const skipping = "The queue would test it with main" + (b.behind ? "’s " + inFigures(b.behind, "newer commit") : "") + " first. Skipping it means that nothing has tested the two together.";
  // How it stands is said as if nothing merged it afterwards, which this does.
  const way = b.status === "ready" ? null : wayOf({ ...b, autoMerge: null }, { viewerID: me?.id });
  const merge = async () => {
    await api("POST", path + "/branches/" + encodeURIComponent(b.name) + "/merge", { head: b.head, method: picked() || undefined, skipQueue: true });
    if (archive?.checked) await archiveBranch(path, b).catch((err) => { if (err.status !== 404) setCarried(new Error("Merged, but the branch was kept: " + err.message)); });
    render();
  };
  openDialog({ title: "Merge #" + b.number + " now, skipping the queue", action: "Merge now", danger: true, submit: merge,
    body: [notice("danger", null, skipping), way ? notice("warning", "It is " + branchStatuses[b.status].word + ".", [said(ctx, b, way.rest), " Merging it now goes past what main asks for."]) : null, how, archiving] });
}

// methodChoice is the How field of a merge's dialog, a radio for each of methods with the first picked, and a function
// that answers the method picked: the only one when there is one, null when there is none.
function methodChoice(methods) {
  const radios = methods.map(([m], i) => radio({ name: "method", value: m, checked: i === 0 }));
  const choice = optionsField("How", methods.map(([, label, help], i) => option(radios[i], label, help)), null, { role: "radiogroup" });
  return [choice, () => (radios.find((r) => r.checked) || { value: null }).value];
}

// mergeCard is what a merge into main needs, called title, if anything: the checks that main's /cobranch.yaml asks for on a
// branch's head, its reviews, a linked issue and the merge queue; and where to clone the repository from.
export function mergeCard({ org, repo }, main, title = "Merge into main") {
  const asks = mergeAsks(main.requirements), inCode = (parts) => parts.map((part) => (part.code === undefined ? part : h("code", {}, part.code)));
  const serverURL = config.gitURL || config.gitSSHURL, url = serverURL && cloneURL(serverURL, org, repo);
  return card({ title }, factsOf(fact("Checks", inCode(asks.checks)), fact("Reviews", asks.reviews), asks.issue ? fact("Issue", asks.issue) : null, fact("Queue", asks.queue),
    url ? fact("Clone", [url.replace(/^https?:\/\//, ""), copyIcon(url, "Copy the address to clone")], { code: true }) : null));
}
