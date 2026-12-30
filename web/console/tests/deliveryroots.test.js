// Tests of lib/deliveryroots.js and lib/sentences/deliveryroots.js: what the card of a delivery's root says of it, for each
// kind of root and each way that one goes. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./support/shell.js";

const { rootCard } = await import("../public/assets/lib/deliveryroots.js");

const digest = "sha256:" + "9c1f4e2a7b3d".padEnd(64, "0"), otherDigest = "sha256:" + "e41b90aa3c77".padEnd(64, "1");
// The clock stands still, so that however slow the machine is, a time that is said in seconds is the one that a test names.
mock.timers.enable({ apis: ["Date"], now: Date.now() });
const ago = (secondCount) => new Date(Date.now() - secondCount * 1000).toISOString();
const over = { state: "succeeded", startedAt: ago(100), endedAt: ago(60) }, failed = { ...over, state: "failed" }, running = { state: "running", get startedAt() { return ago(40); }, endedAt: undefined };
const image = (state, destinations) => ({ image: [{ name: "site", state, source: "artifact image of run #412", sourceDigest: digest, destinations }] });
const bucket = (state, counts, objects, more) => ({ bucket: [{ name: "pages", state, source: "artifact pages of run #42", destination: "gs://example-docs/", counts, objects, ...more }] });
const terraform = (report) => ({ terraform: [{ name: "storage", resources: [], ...report }] });
const touched = (kind, name, action) => ({ group: "", version: "v1", kind, namespace: "shop", name, action });
const object = (kind, name, health, more) => ({ version: "v1", kind, namespace: "shop", name, health, message: "", root: "app", delivery: 18, ...more });
const release = (more) => ({ name: "shop", namespace: "shop", revision: 3, status: "deployed", chart: "shop", chartVersion: "0.4.0", ...more });
const imageFacts = ["Source: artifact image of run #412", "Digest: sha256:9c1f4e2a7b3d"], bucketFacts = ["Source: artifact pages of run #42", "Destination: gs://example-docs/"];

// said is what card says: its title, the line about it, its mark, its facts, each thing that it lists, with its tone, and the buttons
// that show more of them, its parts, and what is under them.
const textOf = (el) => el?.textContent ?? null;
function said(card) {
  const all = (selector, read = textOf) => card.querySelectorAll(selector).map(read);
  const factOf = (el) => textOf(el.querySelector("dt")) + ": " + textOf(el.querySelector("dd"));
  const changeOf = (el) => [/object-change-(\w+)/.exec(el.className)[1], textOf(el.querySelector(".object-change-word")), textOf(el.querySelector(".object-change-name")), textOf(el.querySelector(".object-change-detail")), textOf(el.querySelector(".object-change-error"))].filter(Boolean).join(" | ");
  const parts = card.querySelectorAll(".card-part").flatMap((part) => [textOf(part.querySelector("h3")), ...(part.querySelector(".fact") ? part.querySelectorAll(".fact").map(factOf) : [textOf(part.querySelector(".well"))])]);
  return { title: textOf(card.querySelector("h2")), about: textOf(card.querySelector(".report-card-about")), mark: textOf(card.querySelector(".pill")), facts: all(".facts-strip .fact", factOf), changes: all(".object-change", changeOf),
    more: all(".root-more:not([hidden]) .button"), parts };
}

// tested tests what the card of each of cases says: of root, one of roots, in delivery d, with what its pods reported and what its environment holds.
async function tested(t, kind, cases) {
  for (const c of cases) {
    await t.test(c.name, () => {
      const root = { name: { image: "site", bucket: "pages", terraform: "storage" }[kind] || "app", kind, ...over, ...c.root };
      const card = rootCard({ number: 18, kind: "deliver", state: "succeeded", ...c.d }, root, c.roots || [root], { e: c.e || null, reports: c.reports || {}, unfolded: new Set(c.unfolded) });
      const { about = null, ...others } = c.want;
      const want = { facts: [], changes: [], more: [], parts: [], ...others }, got = said(card);
      if (about instanceof RegExp) assert.match(got.about, about);
      else assert.equal(got.about, about);
      assert.deepEqual(Object.fromEntries(Object.keys(want).map((key) => [key, got[key]])), want);
    });
  }
}

test("the card of a root of any kind that reported nothing yet", (t) => tested(t, "terraform", [
  { name: "waits for what it depends on", d: { state: "applying" }, root: { state: "waiting", startedAt: undefined, dependsOn: ["network"] }, roots: [{ name: "network", state: "running" }],
    want: { title: "storage waits for network.", mark: "Waiting", facts: ["Depends on: network"] } },
  { name: "runs", d: { state: "applying" }, root: running, want: { title: "storage runs now, for 40 s.", mark: "Running", about: "Terraform is at work on it. What it changed shows here once it is done." } },
  { name: "runs, while its pod waits for the cluster", d: { state: "applying" }, root: { ...running, reason: "The cluster has no node for its pod", startProblem: { reason: "The cluster has no node for its pod", stalled: false, attemptCount: 0, since: ago(30), retryAt: ago(-3500) } }, want: { title: "storage runs now, for 40 s.", mark: "Running", about: "The cluster has no node for its pod." } },
  { name: "can't start", d: { state: "applying" }, root: { ...running, startProblem: { reason: "secret deploy-key isn't there", stalled: true, attemptCount: 4, since: ago(700), retryAt: ago(-240) } }, want: { title: "storage can\u2019t start.", mark: "Can\u2019t start", about: /^Secret deploy-key isn't there\. It was tried 4 times since .+, and is tried again in 4 minutes\.$/ } },
  { name: "failed", d: { state: "failed" }, root: { ...failed, reason: "terraform init exited 1" }, want: { title: "storage failed after 40 s.", mark: "Failed", about: "Terraform init exited 1." } },
  { name: "failed before it started", d: { state: "failed" }, root: { state: "failed", startedAt: undefined, reason: "its image can't be pulled" }, want: { title: "storage failed before it started.", mark: "Failed", about: "Its image can't be pulled." } },
  { name: "was skipped", d: { state: "failed" }, root: { state: "skipped", startedAt: undefined, reason: "network failed" }, want: { title: "storage didn\u2019t run.", mark: "Skipped", about: "Network failed." } },
  { name: "never started, as its delivery ended", d: { state: "cancelled" }, root: { state: "waiting", startedAt: undefined }, want: { title: "storage never started.", mark: "Not run" } },
  { name: "was stopped, as its delivery ended while it ran", d: { state: "cancelled" }, root: { state: "stopped" }, want: { title: "storage was stopped after 40 s.", mark: "Stopped", about: "Its delivery ended while it ran, so it may have done a part of its work." } },
  { name: "was stopped before its pod started", d: { state: "cancelled" }, root: { state: "stopped", reason: "The cluster has no node for its pod" }, want: { title: "storage was stopped after 40 s.", mark: "Stopped", about: "The cluster has no node for its pod. Its delivery ended while it ran, so it may have done a part of its work." } },
  { name: "is in a state that the Console doesn't list yet", d: { state: "applying" }, root: { ...running, state: "verifying" }, want: { title: "storage is verifying.", mark: "Verifying" } },
  { name: "is of a kind that the Console doesn't list yet", root: { kind: "function", name: "resize" }, want: { title: "resize went through.", mark: "Succeeded", about: "It reported nothing of what it changed. Its log says what it did." } },
  { name: "is over without a report", want: { title: "storage went through.", mark: "Succeeded", about: "It reported nothing of what it changed. Its log says what it did." } },
]));

test("the card of an image root", (t) => tested(t, "image", [
  { name: "that was copied, and replaced what one tag held", root: { dependsOn: ["db"] }, reports: image("published", [{ reference: "r.example.com/site:main", digest, state: "copied", replacedDigest: otherDigest },
    { reference: "r.example.com/site:v2", digest, state: "copied" }, { reference: "r.example.com/site:latest", digest, state: "present" }]),
    want: { title: "site was copied to two of its three tags.", about: "One image, by its digest, for every tag.", mark: "Published", facts: [...imageFacts, "Depends on: db"],
      changes: ["warning | Replaced | r.example.com/site:main | it held sha256:e41b90aa3c77", "success | Copied | r.example.com/site:v2", "neutral | No change | r.example.com/site:latest"] } },
  { name: "that a look for drift put back", d: { kind: "resync" }, reports: image("published", [{ reference: "r.example.com/site:main", digest, state: "copied", replacedDigest: otherDigest }]),
    want: { title: "site was copied to one tag.", about: "One tag held another image, and was put back.", mark: "Published", facts: imageFacts, changes: ["warning | Replaced | r.example.com/site:main | it held sha256:e41b90aa3c77"] } },
  { name: "that is where it should be", reports: image("unchanged", [{ reference: "r.example.com/site:main", digest, state: "present" }]),
    want: { title: "site is at its tag already.", mark: "No change", facts: imageFacts, changes: ["neutral | No change | r.example.com/site:main"] } },
  { name: "of a dry run", d: { dryRun: true }, reports: image("pending", [{ reference: "r.example.com/site:main", digest: otherDigest, state: "differs" }, { reference: "r.example.com/site:new", digest: "", state: "missing" }]),
    want: { title: "site would be copied to two tags.", about: "One image, by its digest, for every tag.", mark: "Would copy", facts: imageFacts,
      changes: ["warning | Would replace | r.example.com/site:main | it holds sha256:e41b90aa3c77", "success | Would copy | r.example.com/site:new"] } },
  { name: "that is being copied", d: { state: "applying" }, root: running, reports: image("copying", [{ reference: "r.example.com/site:main", digest, state: "copied" }, { reference: "r.example.com/site:v2", state: "missing" }]),
    want: { title: "site is being copied to two tags.", about: "One image, by its digest, for every tag.", mark: "Copying", facts: imageFacts, changes: ["success | Copied | r.example.com/site:main", "warning | Missing | r.example.com/site:v2"] } },
  { name: "whose copy failed", d: { state: "failed" }, root: { ...failed, reason: "the registry refused it: denied" }, reports: image("failed", [{ reference: "r.example.com/site:main", state: "missing" }]),
    want: { title: "site failed after 40 s.", about: "The registry refused it: denied.", mark: "Failed", facts: imageFacts, changes: ["warning | Missing | r.example.com/site:main"] } },
  { name: "in a state that the Console doesn't list yet, as is one of its tags", reports: image("signed", [{ reference: "r.example.com/site:main", digest, state: "sealed" }]),
    want: { title: "site is signed.", mark: "Signed", facts: imageFacts, changes: ["neutral | Sealed | r.example.com/site:main"] } },
]));

test("the card of a bucket root", (t) => tested(t, "bucket", [
  { name: "that wrote and deleted, what it left counted alone", reports: bucket("published", { written: 1, deleted: 1, unchanged: 233 }, [{ key: "a.md", state: "written" }, { key: "old.md", state: "deleted" }, { key: "same.md", state: "unchanged" }], { bucket: "docs" }),
    want: { title: "pages wrote one object and deleted one.", about: "The other 233 were as they should be.", mark: "Published", facts: [bucketFacts[0], "Destination: docs \u00b7 gs://example-docs/"], changes: ["success | Written | a.md", "danger | Deleted | old.md"] } },
  { name: "that wrote more than its card lists at first", reports: bucket("published", { written: 12, unchanged: 1 }, Array.from({ length: 12 }, (_, i) => ({ key: "f" + i, state: "written" }))),
    want: { title: "pages wrote 12 objects.", about: "The other 1 was as it should be.", mark: "Published", facts: bucketFacts, changes: Array.from({ length: 8 }, (_, i) => "success | Written | f" + i), more: ["Show all 12"] } },
  { name: "that wrote more than its pod names", unfolded: ["pages/changed"], reports: bucket("published", { written: 1200 }, Array.from({ length: 1000 }, (_, i) => ({ key: "f" + i, state: "written" }))),
    want: { title: "pages wrote 1,200 objects.", about: "Only the first 1,000 it changed are listed.", mark: "Published", facts: bucketFacts, changes: Array.from({ length: 1000 }, (_, i) => "success | Written | f" + i) } },
  { name: "that changed nothing", reports: bucket("unchanged", { unchanged: 4 }, []), want: { title: "pages had nothing to write.", about: "All 4 were as they should be.", mark: "No change", facts: bucketFacts } },
  { name: "of a dry run", d: { dryRun: true }, reports: bucket("pending", { missing: 1, differs: 1, extra: 1 }, [{ key: "new.md", state: "missing" }, { key: "a.md", state: "differs" }, { key: "old.md", state: "extra" }]),
    want: { title: "pages would write two objects and delete one.", mark: "Would publish", facts: bucketFacts, changes: ["success | Would write | new.md", "warning | Would write | a.md | it holds something else", "danger | Would delete | old.md | nothing publishes it"] } },
  { name: "that failed", d: { state: "failed" }, root: { ...failed, reason: "access denied" }, reports: bucket("failed", { written: 1 }, [{ key: "a.md", state: "written" }]),
    want: { title: "pages failed after 40 s.", about: "Access denied.", mark: "Failed", facts: bucketFacts, changes: ["success | Written | a.md"] } },
  { name: "in a state that the Console doesn't list yet, as is one of its files", reports: bucket("purged", { cached: 1 }, [{ key: "a.md", state: "cached" }]),
    want: { title: "pages is purged.", mark: "Purged", facts: bucketFacts, changes: ["neutral | Cached | a.md"] } },
]));

test("the card of a Terraform root", (t) => tested(t, "terraform", [
  { name: "that applied its plan", root: { dependsOn: ["network"] }, reports: terraform({ state: "applied", addCount: 1, changeCount: 1, destroyCount: 2, resources: [
    { address: "google_storage_bucket.docs", actions: ["update"], attributes: ["labels", "lifecycle_rule"] }, { address: "module.cdn.backend", actions: ["delete", "create"], attributes: ["bucket_name"] }, { address: "google_iam.legacy", actions: ["delete"] }] }),
    want: { title: "storage added one resource, changed one and destroyed two.", about: "The plan\u2019s values are never shown.", mark: "Applied", facts: ["Depends on: network"],
      changes: ["warning | Changed | google_storage_bucket.docs | labels, lifecycle_rule", "warning | Replaced | module.cdn.backend | bucket_name", "danger | Destroyed | google_iam.legacy"] } },
  { name: "with outputs", reports: terraform({ state: "applied", addCount: 1, resources: [{ address: "google_storage_bucket.docs", actions: ["create"], result: "applied" }],
    outputs: [{ name: "bucket_url", sensitive: false, value: "gs://example-docs" }, { name: "empty", sensitive: false, value: "" }, { name: "deploy_key", sensitive: true }] }),
    want: { title: "storage added one resource.", mark: "Applied", changes: ["success | Added | google_storage_bucket.docs"], parts: ["Outputs", "bucket_url: gs://example-docs", "empty: \u2013", "deploy_key: Sensitive"] } },
  { name: "whose apply failed, each resource with how it ended", d: { state: "failed" }, root: { ...failed, reason: "terraform apply exited 1: Error 403" }, reports: terraform({ state: "failed", addCount: 2, changeCount: 1, resources: [
    { address: "google_storage_bucket.docs", actions: ["update"], result: "applied" }, { address: "google_iam.writer", actions: ["create"], result: "failed", error: "\u001b[31mError 403\u001b[0m: Permission denied" }, { address: "google_iam.reader", actions: ["create"], result: "unreached" }] }),
    want: { title: "storage failed after one resource of three.", about: "Terraform apply exited 1: Error 403.", mark: "Failed",
      changes: ["warning | Changed | google_storage_bucket.docs", "danger | Failed | google_iam.writer | Error 403: Permission denied", "neutral | Not reached | google_iam.reader | to add"] } },
  { name: "whose apply failed without saying what it applied", d: { state: "failed" }, root: { ...failed, reason: "terraform apply failed: exit status 1" }, reports: terraform({ state: "failed", addCount: 1, resources: [{ address: "google_iam.writer", actions: ["create"] }] }),
    want: { title: "storage failed after 40 s.", about: "Terraform apply failed: exit status 1. Its log says which of these it applied.", mark: "Failed", changes: ["success | To add | google_iam.writer"] } },
  { name: "whose plan failed", d: { state: "failed" }, root: { ...failed, reason: "terraform plan exited 1" }, reports: terraform({ state: "failed" }),
    want: { title: "storage failed after 40 s.", about: "Terraform plan exited 1. It failed before it reported its plan.", mark: "Failed" } },
  { name: "at work on its plan", d: { state: "applying" }, root: { ...running, state: "applying" }, reports: terraform({ state: "applying", addCount: 1, resources: [{ address: "google_iam.writer", actions: ["create"] }] }),
    want: { title: "storage is to add one resource.", mark: "Applying", changes: ["success | To add | google_iam.writer"] } },
  { name: "of a dry run", d: { dryRun: true }, reports: terraform({ state: "planned", destroyCount: 1, resources: [{ address: "google_iam.writer", actions: ["delete"] }] }),
    want: { title: "storage would destroy one resource.", mark: "Would change", changes: ["danger | Would destroy | google_iam.writer"] } },
  { name: "whose plan touches more than its pod reports", d: { dryRun: true }, unfolded: ["storage/changed"], reports: terraform({ state: "planned", addCount: 600, resources: Array.from({ length: 500 }, (_, i) => ({ address: "r" + i, actions: ["create"] })) }),
    want: { title: "storage would add 600 resources.", about: "Only the first 500 resources are listed. Its log has them all.", mark: "Would change", changes: Array.from({ length: 500 }, (_, i) => "success | Would add | r" + i) } },
  { name: "with nothing to change", reports: terraform({ state: "unchanged" }), want: { title: "storage has nothing to change.", mark: "No change" } },
  { name: "of a teardown", d: { kind: "teardown" }, reports: terraform({ state: "destroyed", destroyCount: 1, resources: [{ address: "google_iam.writer", actions: ["delete"] }] }),
    want: { title: "storage destroyed one resource.", mark: "Destroyed", changes: ["danger | Destroyed | google_iam.writer"] } },
  { name: "in a state that the Console doesn't list yet, as is what its plan does to a resource", reports: terraform({ state: "imported", resources: [{ address: "google_iam.writer", actions: ["import"] }] }),
    want: { title: "storage is imported.", mark: "Imported", changes: ["neutral | To import | google_iam.writer"] } },
  { name: "whose report names no action for a resource", reports: terraform({ state: "applied", changeCount: 1, resources: [{ address: "google_iam.writer", actions: null, result: "applied" }] }),
    want: { title: "storage changed one resource.", mark: "Applied", changes: ["warning | Changed | google_iam.writer"] } },
]));

test("the card of a Kubernetes root", (t) => tested(t, "kubernetes", [
  { name: "that changed some objects, those that aren't well first, another root's left out", e: { namespace: "shop" },
    root: { objects: [touched("Deployment", "api", "configured"), touched("Service", "api", "unchanged"), touched("Deployment", "worker", "configured"), touched("Service", "web", "unchanged"), touched("ConfigMap", "old", "pruned")] },
    reports: { objects: [object("Deployment", "api", "healthy", { readiness: "2/2" }), object("Service", "api", "healthy"), object("Service", "web", "healthy"), object("Deployment", "worker", "progressing", { readiness: "1/2", message: "Waiting for a pod" }), object("CustomResourceDefinition", "crd", "healthy", { root: "crds" })] },
    want: { title: "app changed three of its five objects.", about: "One object is starting.", mark: "Starting", facts: ["Namespace: shop"],
      changes: ["info | Starting | Deployment/worker | 1 of 2 ready \u00b7 changed \u00b7 Waiting for a pod", "warning | Changed | Deployment/api | 2 of 2 ready", "danger | Pruned | ConfigMap/old"], more: ["Show 2 without a change"] } },
  { name: "whose Deployment is degraded", root: { objects: [touched("Deployment", "api", "unchanged")] }, reports: { objects: [object("Deployment", "api", "degraded", { readiness: "0/2", message: "Its image can't be pulled" })] },
    want: { title: "app changed nothing: its object was as it should be.", about: "One object is degraded.", mark: "Degraded", changes: ["danger | Degraded | Deployment/api | 0 of 2 ready | Its image can't be pulled"] } },
  { name: "of which Cobranch can't tell how an object is, after those that it can", root: { objects: [touched("Widget", "search", "configured"), touched("Service", "api", "unchanged"), touched("Deployment", "api", "unchanged")] },
    reports: { objects: [object("Widget", "search", "unknown", { message: "the server could not find the requested resource" }), object("Service", "api", "healthy"), object("Deployment", "api", "progressing", { readiness: "1/2" })] },
    want: { title: "app changed one of its three objects.", about: "One object is starting and one is of unknown health.", mark: "Starting",
      changes: ["info | Starting | Deployment/api | 1 of 2 ready", "neutral | Unknown | Widget/search | changed \u00b7 the server could not find the requested resource", "neutral | No change | Service/api"] } },
  { name: "of which Cobranch can't tell how any is, in a health that the Console doesn't list yet", root: { objects: [touched("Service", "api", "unchanged")] }, reports: { objects: [object("Service", "api", "suspended")] },
    want: { title: "app changed nothing: its object was as it should be.", about: "One object is of unknown health.", mark: "Unknown", changes: ["neutral | Unknown | Service/api"] } },
  { name: "whose apply did what the Console doesn't list yet", root: { objects: [touched("Service", "api", "adopted")] }, want: { title: "app changed its one object.", mark: "Applied", changes: ["neutral | Adopted | Service/api"] } },
  { name: "that changed all it holds", root: { objects: [touched("Service", "api", "created")] }, reports: { objects: [object("Service", "api", "healthy")] },
    want: { title: "app changed its one object.", about: "Its object is healthy.", mark: "Applied", changes: ["success | Added | Service/api"] } },
  { name: "whose objects a later delivery has applied since", root: { objects: [touched("Service", "api", "created"), touched("Service", "web", "created")] }, reports: { objects: [object("Service", "api", "degraded", { delivery: 19 })] },
    want: { title: "app changed both of its objects.", about: "A later delivery has applied them since: the environment\u2019s page says how they are now.", mark: "Applied", changes: ["success | Added | Service/api", "success | Added | Service/web"] } },
  { name: "that changed one more than a card lists at first, and left one as it was", root: { objects: [...Array.from({ length: 9 }, (_, i) => touched("Service", "s" + i, "created")), touched("Service", "same", "unchanged")] },
    want: { title: "app changed nine of its ten objects.", mark: "Applied", changes: [...Array.from({ length: 9 }, (_, i) => "success | Added | Service/s" + i), "neutral | No change | Service/same"] } },
  { name: "that changed nothing", unfolded: ["app/same"], root: { objects: [touched("Service", "api", "unchanged"), touched("Service", "web", "unchanged")] }, reports: { objects: [object("Service", "api", "healthy"), object("Service", "web", "healthy")] },
    want: { title: "app changed none of its two objects.", about: "All of its objects are healthy.", mark: "No change", changes: ["neutral | No change | Service/api", "neutral | No change | Service/web"] } },
  { name: "alone in its delivery, before roots had names", root: { name: "*" }, reports: { objects: [object("Service", "api", "healthy", { root: undefined, delivery: undefined })] },
    want: { title: "The delivery runs one object.", about: "Its object is healthy.", mark: "Applied", changes: ["neutral | No change | Service/api"] } },
  { name: "that stands for all that its target lists none of, which the delivery applied together", root: { name: "*", objects: [touched("Service", "api", "configured"), touched("Service", "web", "unchanged")] }, unfolded: ["*/same"],
    want: { title: "The delivery changed one of its two objects.", mark: "Applied", changes: ["warning | Changed | Service/api", "neutral | No change | Service/web"] } },
  { name: "that stands for all, at work", d: { state: "applying" }, root: { ...running, name: "*" }, want: { title: "The delivery runs now, for 40 s.", about: "Cobranch is at work on it. What it changed shows here once it is done.", mark: "Running" } },
  { name: "that stands for all, and failed", d: { state: "failed" }, root: { ...failed, name: "*", reason: "kustomize build exited 1" }, want: { title: "The delivery failed after 40 s.", about: "Kustomize build exited 1.", mark: "Failed" } },
  { name: "that its commit dropped", e: { namespace: "shop" }, root: { startedAt: undefined, endedAt: undefined, objects: [touched("Service", "worker", "pruned"), touched("Deployment", "worker", "pruned")] },
    want: { title: "app is gone from cobranch.yaml.", about: "This delivery didn\u2019t run it, and deleted two objects it had applied.", mark: "Pruned", facts: ["Namespace: shop"], changes: ["danger | Pruned | Service/worker", "danger | Pruned | Deployment/worker"] } },
  { name: "of a teardown, its environment's last objects those that it deleted", d: { kind: "teardown" }, root: { objects: [touched("Deployment", "api", "pruned"), touched("Service", "api", "pruned")] },
    reports: { objects: [object("Deployment", "api", "healthy", { readiness: "2/2" }), object("Service", "api", "healthy")] },
    want: { title: "app is gone, with its two objects.", mark: "Deleted", changes: ["danger | Deleted | Deployment/api", "danger | Deleted | Service/api"] } },
  { name: "of a dry run", d: { dryRun: true }, reports: { objects: [object("Service", "api", "healthy", { delivery: 17 })] },
    want: { title: "app was compared with the cluster.", about: "Nothing was applied. These are the objects that it runs now.", mark: "Compared", changes: ["neutral | No change | Service/api"] } },
  { name: "that failed, with what it had applied", d: { state: "failed" }, root: { ...failed, reason: "Deployment/api: spec.replicas is immutable", objects: [touched("Service", "api", "created")] }, reports: { objects: [object("Service", "api", "healthy")] },
    want: { title: "app failed after 40 s.", about: "Deployment/api: spec.replicas is immutable.", mark: "Failed", changes: ["success | Added | Service/api"] } },
  { name: "that holds nothing", want: { title: "app applied nothing.", mark: "No change" } },
]));

const releaseFacts = ["Release: shop", "Chart: shop 0.4.0", "Namespace: shop"];
test("the card of a Helm root", (t) => tested(t, "helm", [
  { name: "whose release is deployed", root: { dependsOn: ["cache"], release: release({ notes: "Installed." }), objects: [touched("ConfigMap", "shop", "created"), touched("Secret", "old", "pruned")] }, reports: { objects: [object("ConfigMap", "shop", "healthy")] },
    want: { title: "app is at revision 3, deployed.", about: "All of its objects are healthy.", mark: "Deployed", facts: [...releaseFacts, "Depends on: cache"], changes: ["success | Added | ConfigMap/shop", "danger | Pruned | Secret/old"], parts: ["What the chart says, from its NOTES.txt", "Installed."] } },
  { name: "whose release is deployed, though Cobranch can't tell how its object is", root: { release: release(), objects: [touched("Widget", "shop", "created")] }, reports: { objects: [object("Widget", "shop", "unknown")] },
    want: { title: "app is at revision 3, deployed.", about: "One object is of unknown health.", mark: "Unknown", facts: releaseFacts, changes: ["neutral | Unknown | Widget/shop | added"] } },
  { name: "whose upgrade failed", d: { state: "failed" }, root: { ...failed, reason: "timed out waiting for the condition", release: release({ status: "failed" }) },
    want: { title: "app failed at revision 3.", about: "Timed out waiting for the condition.", mark: "Failed", facts: releaseFacts } },
  { name: "that its commit no longer declares", root: { release: release({ status: "uninstalled", uninstalled: true }), objects: [touched("Deployment", "shop", "pruned")] },
    want: { title: "app was uninstalled.", about: "The commit no longer declares this root, so the delivery uninstalled its release.", mark: "Uninstalled", facts: releaseFacts, changes: ["danger | Pruned | Deployment/shop"] } },
  { name: "that Helm is at work on", d: { state: "applying" }, root: { ...running, release: { name: "shop", namespace: "shop" } },
    want: { title: "app runs now, for 40 s.", about: "Helm is at work on it. What it changed shows here once it is done.", mark: "Running", facts: ["Release: shop", "Namespace: shop"] } },
  { name: "of a dry run", d: { dryRun: true }, root: { release: { name: "shop", namespace: "shop", changes: ["would be upgraded from revision 2, as its values changed"] } },
    want: { title: "app would change.", about: "Would be upgraded from revision 2, as its values changed. Nothing was applied.", mark: "Would change", facts: ["Release: shop", "Namespace: shop"] } },
]));

test("Show all and Show those without a change draw the rest of a root's rows, and stay so when the page draws again", () => {
  const root = { name: "app", kind: "kubernetes", ...over, objects: [...Array.from({ length: 10 }, (_, i) => touched("Service", "s" + i, "created")), touched("Secret", "a", "unchanged"), touched("Secret", "b", "unchanged")] };
  const view = { e: null, reports: {}, unfolded: new Set() }, draw = () => rootCard({ number: 18, kind: "deliver", state: "succeeded" }, root, [root], view);
  const card = draw(), press = (words) => card.querySelectorAll(".root-more .button").find((button) => button.textContent === words).click();
  assert.deepEqual([said(card).changes.length, said(card).more], [8, ["Show all 10", "Show 2 without a change"]]);
  press("Show all 10");
  assert.deepEqual([said(card).changes.length, said(card).more], [10, ["Show 2 without a change"]]);
  press("Show 2 without a change");
  assert.deepEqual([said(card).changes.length, said(card).more], [12, []]);
  assert.equal(said(draw()).changes.length, 12);
});
