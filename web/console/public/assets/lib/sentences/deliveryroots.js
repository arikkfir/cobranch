// What the Console says in the card of a delivery's root (lib/deliveryroots.js): what became of it, in one sentence that its name
// opens, a line about it, its state, and each thing that it changed. Every kind of root answers says, about, mark, a tone and a
// word, and rows, as a Change takes them (lib/ui/data.js), those that it left as they were apart, in quiet.

import { plainText } from "../ansi.js";
import { ended } from "../deliveries.js";
import { isPruned } from "../deliverystops.js";
import { andList, cantStart, capitalized, spelledUnits, startProblemText } from "../format.js";
import { changesSentence, releaseNoteText, releaseStatus } from "../releases.js";
import { duration } from "../runs.js";
import { rootWaits } from "./delivery.js";
import { readyWords } from "./environmentpage.js";
import { countOf, inWords, sentence, sentences } from "./words.js";

// shortDigest is a digest as a row says it: its algorithm and its first twelve digits.
export const shortDigest = (digest) => digest.replace(/^(sha256:[0-9a-f]{12}).*$/, "$1");

// looks are the tone and the icon of what a delivery did to a thing, or would do.
const looks = { added: ["success", "plus"], changed: ["warning", "pencil"], replaced: ["warning", "refresh-cw"], removed: ["danger", "trash-2"], failed: ["danger", "x"], missing: ["warning", "circle-slash"], starting: ["info", "loader-circle"],
  unknown: ["neutral", "circle-dashed"], left: ["neutral", "minus"], same: ["neutral", "check"] };
// row is a Change of the thing called name, and what else there is to say of it.
const row = (look, name, word, more) => ({ tone: looks[look][0], glyph: looks[look][1], name, word, ...more });
const sameWord = "No change";
// markOf is the mark of a root whose pod reports state: the one of marks, or the API's word for a state that the Console doesn't
// list yet, which nowIn says in a sentence.
const markOf = (marks, state) => marks[state] || ["neutral", capitalized(state)];
const nowIn = (state) => "is " + state + ".";
// told are rows with those that changed nothing apart.
const told = (rows) => ({ rows: rows.filter(({ word }) => word !== sameWord), quiet: rows.filter(({ word }) => word === sameWord) });

// did says what was done to how many of a root's things, of verbs that each have a count: "added two resources, changed one and
// destroyed one". Beside a count too large for words, the others are figures too. It is empty for nothing.
function did(counts, one) {
  const said = counts.some(([, count]) => count > 10) ? (count) => count.toLocaleString() : inWords;
  return andList(counts.filter(([, count]) => count).map(([verb, count], i) => verb + " " + said(count) + (i ? "" : count === 1 ? " " + one : " " + one + "s")));
}

// began is what a root of any kind says before it reported anything: what it, or its pod, waits for, that it can't start, runs, was
// skipped, failed, or is over without a word. It is null for one that reported, or whose objects say it. kind is what works on it.
function began(d, r, roots, kind) {
  const reason = sentence(r.reason);
  if (cantStart(r)) return { says: "can\u2019t start.", about: capitalized(startProblemText(r.startProblem)), mark: ["warning", "Can\u2019t start"] };
  if (r.state === "waiting") return ended(d) ? { says: "never started.", about: reason, mark: ["neutral", "Not run"] } : { says: rootWaits(r, roots), about: reason, mark: ["neutral", "Waiting"] };
  if (r.state === "skipped") return { says: "didn\u2019t run.", about: reason, mark: ["neutral", "Skipped"] };
  if (r.state === "failed") return { says: r.startedAt ? "failed after " + duration(r, spelledUnits) + "." : "failed before it started.", about: reason, mark: ["danger", "Failed"] };
  if (!["running", "applying", "succeeded"].includes(r.state)) return { says: nowIn(r.state), about: reason, mark: markOf({}, r.state) };
  if (r.state !== "succeeded") return { says: "runs now, for " + duration(r, spelledUnits) + ".", about: reason || kind + " is at work on it. What it changed shows here once it is done.", mark: ["info", r.state === "applying" ? "Applying" : "Running"] };
  return null;
}

// stoppedReport is what is said of root r in place of what its report says, when its delivery ended while it ran (endedRoots).
export const stoppedReport = (r) => (r.state === "stopped" ? { says: "was stopped after " + duration(r, spelledUnits) + ".", about: sentences(sentence(r.reason), "Its delivery ended while it ran, so it may have done a part of its work."), mark: ["neutral", "Stopped"] } : null);

// unreported is what is said of a root that is over without a word on what it changed.
const unreported = { says: "went through.", about: "It reported nothing of what it changed. Its log says what it did.", mark: ["success", "Succeeded"] };
// otherReport is what became of root r, of a kind that the Console doesn't list yet.
export const otherReport = (d, r, roots) => began(d, r, roots, "Cobranch") || unreported;

const imageMarks = { copying: ["info", "Copying"], published: ["success", "Published"], unchanged: ["neutral", sameWord], pending: ["neutral", "Would copy"], failed: ["danger", "Failed"] };

// imageReport is what became of image root r, of its report image, if it has one: the tags that its image was copied to, or
// would be.
export function imageReport(d, r, roots, image) {
  if (!image) return otherReport(d, r, roots);
  const dry = image.state === "pending", tags = image.destinations || [], changed = tags.filter((t) => t.state !== "present");
  const held = (t, verb) => (t.replacedDigest || (t.state === "differs" && t.digest) ? { detail: "it " + verb + " " + shortDigest(t.replacedDigest || t.digest), title: t.replacedDigest || t.digest } : {});
  const rowOf = (t) => (t.state === "present" ? row("same", t.reference, sameWord)
    : t.state === "copied" ? row(t.replacedDigest ? "replaced" : "added", t.reference, t.replacedDigest ? "Replaced" : "Copied", held(t, "held"))
      : t.state === "differs" ? row("replaced", t.reference, dry ? "Would replace" : "Differs", held(t, "holds"))
        : t.state === "missing" ? row(dry ? "added" : "missing", t.reference, dry ? "Would copy" : "Missing") : row("left", t.reference, capitalized(t.state)));
  const count = changed.length === tags.length ? countOf(tags.length, "tag") : inWords(changed.length) + " of its " + countOf(tags.length, "tag");
  const drifted = d.kind === "resync" && !dry ? tags.filter((t) => t.replacedDigest).length : 0;
  const says = { copying: () => "is being copied to " + countOf(tags.length, "tag") + ".", failed: () => "failed after " + duration(r, spelledUnits) + "." }[image.state]
    || (() => (!imageMarks[image.state] ? nowIn(image.state) : !tags.length ? "has no tag to go to." : changed.length ? (dry ? "would be copied to " : "was copied to ") + count + "." : tags.length === 1 ? "is at its tag already." : "is at all of its " + inWords(tags.length) + " tags already."));
  return { ...told(tags.map(rowOf)), says: says(), mark: markOf(imageMarks, image.state),
    about: sentences(image.state === "failed" && sentence(r.reason), drifted ? capitalized(countOf(drifted, "tag")) + " held another image, and " + (drifted === 1 ? "was" : "were") + " put back." : "", tags.length > 1 ? "One image, by its digest, for every tag." : "") };
}

const bucketMarks = { publishing: ["info", "Publishing"], published: ["success", "Published"], unchanged: ["neutral", sameWord], pending: ["neutral", "Would publish"], failed: ["danger", "Failed"] };
// bucketRows are what a bucket root's pod did to an object, or found that a delivery would do.
const bucketRows = { written: ["added", "Written"], deleted: ["removed", "Deleted"], missing: ["added", "Would write"], differs: ["changed", "Would write", { detail: "it holds something else" }], extra: ["removed", "Would delete", { detail: "nothing publishes it" }], unchanged: ["same", sameWord] };

// bucketReport is what became of bucket root r, of its report bucket, if it has one: the objects that it wrote and deleted, or would.
// Those it left as they were are counted alone, as its pod names those that changed, up to 1,000 of them.
export function bucketReport(d, r, roots, bucket) {
  if (!bucket) return otherReport(d, r, roots);
  const dry = bucket.state === "pending", counts = bucket.counts || {}, objects = (bucket.objects || []).filter((o) => o.state !== "unchanged");
  const changedCount = Object.entries(counts).reduce((sum, [state, count]) => (state === "unchanged" ? sum : sum + count), 0);
  const done = dry ? did([["write", (counts.missing || 0) + (counts.differs || 0)], ["delete", counts.extra || 0]], "object") : did([["wrote", counts.written || 0], ["deleted", counts.deleted || 0]], "object");
  const same = counts.unchanged ? (changedCount ? "The other " : "All ") + counts.unchanged.toLocaleString() + (counts.unchanged === 1 ? " was as it should be." : " were as they should be.") : "";
  return { rows: objects.map((o) => { const [look, word, more] = bucketRows[o.state] || ["left", capitalized(o.state)]; return row(look, o.key, word, more); }), quiet: [],
    says: !bucketMarks[bucket.state] ? nowIn(bucket.state) : bucket.state === "publishing" ? "is being published." : bucket.state === "failed" ? "failed after " + duration(r, spelledUnits) + "." : done ? (dry ? "would " : "") + done + "." : "had nothing to write.",
    about: sentences(bucket.state === "failed" && sentence(r.reason), same, changedCount > objects.length && objects.length ? "Only the first " + objects.length.toLocaleString() + " it changed are listed." : ""),
    mark: markOf(bucketMarks, bucket.state) };
}

const terraformMarks = { unchanged: ["neutral", sameWord], planned: ["neutral", "Would change"], applying: ["info", "Applying"], applied: ["success", "Applied"], destroying: ["info", "Destroying"], destroyed: ["neutral", "Destroyed"], failed: ["danger", "Failed"] };
// What a plan does to a resource: how it looks, and how its row says it before, after and instead of an apply. One that it
// deletes and creates, it replaces.
const resourceRows = { create: ["added", "add", "Added"], update: ["changed", "change", "Changed"], delete: ["removed", "destroy", "Destroyed"], replace: ["replaced", "replace", "Replaced"] };
// reportedResourceCount is how many of a plan's resources a Terraform root's pod reports at most.
const reportedResourceCount = 500;

// terraformReport is what became of Terraform root r, of its report terraform, if it has one: what its plan does to each resource,
// with the names of the attributes that it changes, and how its apply ended for each that failed or that it didn't reach. A plan's values are
// never reported, nor is a sensitive output's.
export function terraformReport(d, r, roots, terraform) {
  if (!terraform) return began(d, r, roots, "Terraform") || unreported;
  const { state } = terraform, resources = terraform.resources || [], done = ["applied", "destroyed"].includes(state), counted = resources.some((o) => o.result);
  const rowOf = (o) => {
    const action = o.actions.includes("delete") && o.actions.includes("create") ? "replace" : o.actions[0] || "update";
    const [look, todo, after] = resourceRows[action] || ["left", action, capitalized(action)];
    const detail = o.attributes?.length ? o.attributes.join(", ") : null;
    if (o.result === "failed") return row("failed", o.address, "Failed", { detail, error: o.error ? plainText(o.error) : null });
    if (o.result === "unreached") return row("left", o.address, "Not reached", { detail: "to " + todo });
    return row(look, o.address, done || o.result === "applied" ? after : state === "planned" && ended(d) ? "Would " + todo : "To " + todo, { detail });
  };
  const counts = (add, change, destroy) => did([[add, terraform.addCount || 0], [change, terraform.changeCount || 0], [destroy, terraform.destroyCount || 0]], "resource");
  const appliedCount = resources.filter((o) => o.result === "applied").length;
  const says = { unchanged: () => "has nothing to change.", planned: () => "would " + counts("add", "change", "destroy") + ".", applying: () => "is to " + counts("add", "change", "destroy") + ".", applied: () => (counts("added", "changed", "destroyed") || "changed nothing") + ".",
    destroying: () => "is being destroyed.", destroyed: () => (counts("added", "changed", "destroyed") || "had nothing to destroy") + ".",
    failed: () => (counted ? "failed after " + (appliedCount ? countOf(appliedCount, "resource") : "none") + " of " + inWords(resources.length) + "." : "failed after " + duration(r, spelledUnits) + ".") }[state] || (() => nowIn(state));
  const failed = state === "failed";
  return { ...told(resources.map(rowOf)), says: says(), outputs: terraform.outputs || [],
    mark: markOf(terraformMarks, state),
    about: sentences(failed && sentence(r.reason), failed && !counted ? (resources.length ? "Its log says which of these it applied." : "It failed before it reported its plan.") : "", resources.some((o) => o.attributes?.length) ? "The plan\u2019s values are never shown." : "",
      resources.length >= reportedResourceCount ? "Only the first " + resources.length + " resources are listed. Its log has them all." : "") };
}

// objectRows are what a root's apply did to an object, how that looks and its word, which is Deleted of a teardown's, and unwell how
// one that isn't well now does, or one whose health Cobranch can't tell.
const objectRows = { created: ["added", "Added"], configured: ["changed", "Changed"], unchanged: ["same", sameWord], pruned: ["removed", "Pruned"] };
const unwell = { degraded: ["failed", "Degraded"], missing: ["missing", "Missing"], progressing: ["starting", "Starting"], unknown: ["unknown", "Unknown"] };
// healthOf is the health of o, an object as its environment holds it: unknown for one that the Console doesn't list yet.
const healthOf = (o) => (o.health === "healthy" || unwell[o.health] ? o.health : "unknown");

// objectsReport is the objects that root r of delivery d has to say something of: those that its apply touched, each with what it did,
// and, of those that d was the last to apply, held in its environment, how each is now, those that aren't well first. A delivery that applied
// nothing, or that kept nothing of it, has those that its environment holds. isPast is whether a later delivery has applied them since.
function objectsReport(d, r, held) {
  const key = (o) => [o.group || "", o.kind, o.namespace || "", o.name].join("/"), touched = r.objects || [], byKey = new Map(held.map((o) => [key(o), o]));
  const isPast = touched.length > 0 && held.some((o) => o.delivery > d.number);
  const rowOf = (o) => {
    const now = isPast || o.action === "pruned" ? null : byKey.get(key(o)), [look, word] = objectRows[o.action] || (o.action ? ["left", capitalized(o.action)] : []), sick = now && unwell[healthOf(now)];
    const more = { title: (o.namespace ? o.namespace + "/" : "") + o.name, detail: now ? readyWords(now) : null, rank: sick ? Object.keys(unwell).indexOf(healthOf(now)) : 9 };
    const name = o.kind + "/" + o.name;
    if (sick) {
      const isFailed = sick[0] === "failed", said = [more.detail, look && look !== "same" ? word.toLowerCase() : "", isFailed ? "" : now.message];
      return row(sick[0], name, sick[1], { ...more, detail: said.filter(Boolean).join(" \u00b7 "), error: isFailed ? now.message || null : null });
    }
    return look ? row(look, name, d.kind === "teardown" && o.action === "pruned" ? "Deleted" : word, more) : row("same", name, sameWord, more);
  };
  const objects = touched.length ? touched : held, rows = objects.map(rowOf).sort((a, b) => a.rank - b.rank);
  const healths = isPast ? [] : objects.filter((o) => o.action !== "pruned" && byKey.has(key(o))).map((o) => healthOf(byKey.get(key(o)))), countIn = (health) => healths.filter((one) => one === health).length;
  const sick = Object.keys(unwell).map((health) => [countIn(health), health]).filter(([count]) => count);
  return { ...told(rows), objects, isPast, sick, worst: sick[0]?.[1], isHealthy: objects.length > 0 && countIn("healthy") === objects.filter((o) => o.action !== "pruned").length };
}

// healthWords says how the objects of a report are now, or that they are a later delivery's.
const healthSaid = { degraded: "degraded", missing: "missing", progressing: "starting", unknown: "of unknown health" };
function healthWords({ objects, isPast, sick, isHealthy }) {
  if (isPast) return "A later delivery has applied them since: the environment\u2019s page says how they are now.";
  if (sick.length) return capitalized(andList(sick.map(([count, health], i) => (i ? inWords(count) : countOf(count, "object")) + (count === 1 ? " is " : " are ") + healthSaid[health]))) + ".";
  return !isHealthy ? "" : objects.length === 1 ? "Its object is healthy." : "All of its objects are healthy.";
}

// healthMark is the mark of a root whose objects aren't all well.
const healthMark = (worst) => ({ degraded: ["danger", "Degraded"], missing: ["warning", "Missing"], progressing: ["info", "Starting"], unknown: ["neutral", "Unknown"] }[worst]);

// kubernetesReport is what became of Kubernetes root r: what its apply did to its objects, held being those that the environment holds of it
// now, or, for one that the commit dropped or that a teardown took apart, those that it deleted.
export function kubernetesReport(d, r, roots, held) {
  const report = objectsReport(d, r, held), { objects, worst } = report, prunedCount = objects.filter((o) => o.action === "pruned").length;
  if (isPruned(d, r)) return { ...report, says: "is gone from cobranch.yaml.", about: "This delivery didn\u2019t run it, and deleted " + (prunedCount ? countOf(prunedCount, "object") : "what") + " it had applied.", mark: ["neutral", "Pruned"] };
  const first = began(d, r, roots, "Cobranch");
  if (first) return r.state === "failed" ? { ...report, ...first } : { ...first };
  if (d.kind === "teardown") return { ...report, says: prunedCount ? "is gone, with its " + countOf(prunedCount, "object") + "." : "had nothing to delete.", mark: ["neutral", "Deleted"] };
  if (d.dryRun) return { ...report, says: "was compared with the cluster.", about: sentences("Nothing was applied.", held.length ? "These are the objects that it runs now." : ""), mark: ["neutral", "Compared"] };
  const kept = objects.filter((o) => o.action), changedCount = kept.filter((o) => o.action !== "unchanged").length;
  const says = !objects.length ? "applied nothing." : !kept.length ? "runs " + countOf(objects.length, "object") + "." : !changedCount ? (objects.length === 1 ? "changed nothing: its object was as it should be." : "changed none of its " + inWords(objects.length) + " objects.")
    : changedCount === objects.length ? "changed " + (objects.length === 1 ? "its one object." : objects.length === 2 ? "both of its objects." : "all of its " + inWords(objects.length) + " objects.") : "changed " + inWords(changedCount) + " of its " + inWords(objects.length) + " objects.";
  return { ...report, says, about: healthWords(report), mark: healthMark(worst) || (changedCount || (objects.length && !kept.length) ? ["success", "Applied"] : ["neutral", sameWord]) };
}

// helmReport is what became of Helm root r: the revision that its release is at and Helm's status of it, or what a dry run would change;
// what the revision did to each object, held being those that the environment holds of it now; and the notes of its chart.
export function helmReport(d, r, roots, held) {
  const { release = {} } = r, report = objectsReport(d, r, held), notes = release.notes || null, changes = release.changes || [];
  if (release.status) {
    const [tone, , word] = releaseStatus(release.status), over = release.status === "uninstalled", mark = [tone, word];
    const says = over ? "was uninstalled." : release.status === "failed" || r.state === "failed" ? "failed at revision " + release.revision + "." : "is at revision " + release.revision + ", " + word.toLowerCase() + ".";
    return { ...report, notes, says, about: sentences(sentence(r.reason), over ? (d.kind === "teardown" ? "" : releaseNoteText(release, r.state, ended(d))) : healthWords(report)), mark: r.state === "failed" ? ["danger", "Failed"] : !over && healthMark(report.worst) || mark };
  }
  const first = began(d, r, roots, "Helm");
  if (first) return { ...first, about: first.about || releaseNoteText(release, r.state, ended(d)) };
  if (d.dryRun) return { ...report, notes, says: changes.length ? "would change." : "has nothing to change.", about: sentences(changes.length ? changesSentence(changes) + "." : "", "Nothing was applied."), mark: ["neutral", changes.length ? "Would change" : sameWord] };
  return { ...report, notes, says: "went through.", about: releaseNoteText(release, r.state, ended(d)), mark: ["success", "Succeeded"] };
}
