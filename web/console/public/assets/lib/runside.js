// The side of a run's page (lib/run.js): what ran, what the step whose log shows runs in, how its job's last runs went, and
// what it left behind.

import { api } from "./api.js";
import { copyBranchName, copyTagName } from "./code.js";
import { h } from "./dom.js";
import { fromNow, shortSHA, size, subject, successRates, whenExactly } from "./format.js";
import { icon } from "./icons.js";
import { asksOf, definedContainers } from "./jobdefinition.js";
import { candidateFor, candidateWords } from "./mergequeue.js";
import { causer } from "./runlist.js";
import { active, attemptWords, idTokenWords, lastRunsTitle, lastRunsWords, outcomeWords } from "./sentences/run.js";
import { causeWords } from "./sentences/runs.js";
import { config } from "./state.js";
import { ghostButton, link } from "./ui/actions.js";
import { listOf, listRow, sideLine, sideLines, sideSection } from "./ui/containers.js";
import { meter, outcomes } from "./ui/data.js";

// lastRunCount is how many of its job's last runs a run's page shows.
export const lastRunCount = 14;

// whatRan are the lines of what r ran: its commit, who caused it and when, the branch or the tag it ran for, or the branch
// whose merge its queue's candidate tests, which attempt it is, the ID tokens that it was issued, and its job as it was
// declared, which showDefinition shows.
export function whatRan(at, r, commit, showDefinition) {
  const sha = h("code", { title: r.sha }, shortSHA(r.sha));
  return sideSection("What ran", null, sideLines([
    // A commit that can't be read, as one that no live branch reaches is to a visitor, has no link.
    sideLine("git-commit-horizontal", commit ? link([sha, " ", subject(commit.message)], at.commit(r.sha), { "data-nav": "" }) : sha),
    sideLine(causer(r), [causeWords(r), " ", h("span", { title: whenExactly(r.queuedAt) }, fromNow(r.queuedAt))]), refLine(at, r),
    sideLine("history", r.rerunOf ? [attemptWords(r), " ", link("#" + r.rerunOf, at.run(r.rerunOf), { inSentence: true, "data-nav": "" })] : attemptWords(r)),
    r.idTokensIssued ? sideLine("key-round", h("span", { title: "The ID tokens this run asked for, to prove who it is to other systems" }, idTokenWords(r))) : null,
    sideLine("file-code", link(["How ", h("code", {}, "cobranch.yaml"), " declares it"], "?definition", { onclick: showDefinition })),
  ].filter(Boolean)));
}

// refLine is the line of what r, a run or a delivery, ran for. Nothing is copied of a candidate's branch, which the Console never shows, and a
// visitor's candidate names no queued branch.
export function refLine(at, r) {
  const isTag = r.ref.startsWith("refs/tags/"), ref = r.ref.replace(/^refs\/(heads|tags)\//, ""), candidate = candidateFor(r.candidate, isTag ? null : ref);
  const named = (name, href) => link(h("code", {}, name), href, { "data-nav": "" });
  if (isTag) return sideLine("tag", named(ref, at.tree(ref)), { end: copyTagName(ref) });
  if (!candidate) return sideLine(at.branchIcon({ name: ref }), named(ref, at.branchPage(ref)), { end: copyBranchName(ref) });
  return sideLine(candidate.branch ? at.branchIcon({ name: candidate.branch }) : "git-branch", [candidate.branch ? named(candidate.branch, at.branchPage(candidate.branch)) : "merge queue", " \u00b7 " + candidateWords(candidate)]);
}

// stepContainer is what the container of the step called name runs in, as definition declares it: its image, and the CPU
// and the memory that it asks for. It is null for a container that Cobranch adds, or one that declares none of these.
export function stepContainer(definition, name) {
  const container = definedContainers(definition).find((c) => c.name === name);
  if (!container) return null;
  // An image reads by its last part, without the digest that pins it.
  const image = container.image && sideLine("box", h("code", { title: container.image }, container.image.replace(/@.*$/, "").split("/").at(-1)));
  const asks = asksOf(container).map(({ label, amount, rest }) => meter(label, amount, " " + rest));
  return image || asks.length ? sideSection("This step\u2019s container", null, image ? sideLines([image]) : null, asks.length ? h("div", { class: "run-asks" }, asks) : null) : null;
}

// outcomeTones are the tones of how a run went in the strip of its job's.
const outcomeTones = { waiting: "neutral", queued: "neutral", running: "info", succeeded: "success", failed: "danger", cancelled: "neutral" };

// lastRuns is how r's job's last runs went, runs, newest first: a strip of them, r among them, each a link, what they say
// together, and how often the job's runs succeed.
export function lastRuns(at, r, runs) {
  if (!runs.length) return null;
  const rates = successRates(r.performance, ["run", "runs"]);
  return sideSection(lastRunsTitle(runs.length), ghostButton("All its runs", { size: "xs", href: at.runs() + "?" + new URLSearchParams({ job: r.job.displayName }), "data-nav": "" }),
    outcomes("How the last runs of " + r.job.displayName + " went, the latest last", runs.toReversed().map((o) => ({ tone: outcomeTones[o.state], says: outcomeWords(o), selected: o.number === r.number, href: at.run(o.number) }))),
    h("p", { class: "run-side-words" }, lastRunsWords(r, runs)), rates ? h("p", { class: "run-side-words" }, rates + ".") : null);
}

// whatItLeft is what r left behind, each a row that downloads it: the artifacts it kept, and the logs of all its steps in one
// file, when hasLogs. It is null without any.
export function whatItLeft(path, r, artifacts, hasLogs, fail) {
  const runPath = path + "/runs/" + r.number, logName = r.job.displayName.replaceAll("/", "-") + "-" + r.number + ".log";
  const rows = [...artifacts.map((a) => listRow({ lead: icon("archive"), title: a.name, code: true, meta: [size(a.sizeBytes), expiry(a)].filter(Boolean).join(" \u00b7 "), whole: true,
    download: a.name + ".tar", href: config.restURL + "/v1" + runPath + "/artifacts/" + encodeURIComponent(a.name) + "/content" })),
  hasLogs ? listRow({ lead: icon("file-text"), title: logName, code: true, meta: "Every step\u2019s log" + (active.includes(r.state) ? " so far" : "") + ", in one file", whole: true, role: "button", href: "#", onclick: (e) => {
    e.preventDefault();
    downloadLogs(runPath, logName).catch(fail);
  } }) : null].filter(Boolean);
  return rows.length ? sideSection("What it left", null, listOf(rows, { flush: true })) : null;
}

// expiry is when an artifact goes, as its row says it: expires in 40 min, in 5 h or in 3 days, kept while delivered
// when a delivery holds it, and nothing where the installation keeps it.
export function expiry(a, now = Date.now()) {
  if (a.held) return "kept while delivered";
  if (!a.expiresAt) return "";
  const minutes = Math.floor((new Date(a.expiresAt) - now) / 60000);
  if (minutes < 1) return "expires soon";
  return "expires in " + (minutes < 60 ? minutes + " min" : minutes < 48 * 60 ? Math.floor(minutes / 60) + " h" : Math.floor(minutes / (24 * 60)) + " days");
}

// downloadLogs reads the logs of every step of the run at runPath, and has the browser keep them as one text file, name, each
// under its step's name.
async function downloadLogs(runPath, name) {
  const { logs } = await api("GET", runPath + "/logs");
  const text = logs.map((l) => "==> " + l.container + " <==\n" + l.text + (l.text.endsWith("\n") || !l.text ? "" : "\n")).join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
