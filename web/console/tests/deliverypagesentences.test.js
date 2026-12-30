// Tests of what a delivery's own page says (lib/sentences/delivery.js): the sentence that is its title, what each root says at its
// stop and over its log, what brought it, and what stands where there is no root or no log. What the card of a root says is in
// tests/deliveryroots.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./support/shell.js";

const { deliveryCause, deliveryLead, failureText, foundText, logWords, noRootLog, noRoots, rootStop, rootWaits, waitedWords } = await import("../public/assets/lib/sentences/delivery.js");

// The clock stands still, so that however slow the machine is, a time that is said in seconds is the one that a test names.
mock.timers.enable({ apis: ["Date"], now: Date.now() });
const ago = (secondCount) => new Date(Date.now() - secondCount * 1000).toISOString();
const sha = "e41b6a2".padEnd(40, "0");
// delivery is delivery 18 in state, which waited ten seconds, and ran for 65 where it is over.
const delivery = (state, more) => ({ number: 18, kind: "deliver", target: "production", sha, state, reason: "", queuedAt: ago(300), startedAt: ["waiting", "queued"].includes(state) ? undefined : ago(290),
  endedAt: ["succeeded", "failed", "cancelled"].includes(state) ? ago(225) : undefined, ...more });
const root = (name, state, more) => ({ name, kind: "kubernetes", state, ...(state === "waiting" || state === "skipped" ? {} : { startedAt: ago(100) }), ...(state === "succeeded" || state === "failed" ? { endedAt: ago(60) } : {}), ...more });
const roots = (...states) => states.map((state, i) => root("abcdefgh"[i], state));
// environment is main's environment, whose last delivery is the one of number.
const environment = (number, more) => ({ target: { displayName: "production" }, branch: "main", state: "synced", latestDelivery: { number }, ...more });
const run = (name, number) => ({ number, job: { displayName: name } });
// text is a sentence as its reader sees it: what a page draws as code, a run or a delivery stands in brackets.
const text = (parts) => parts.map((part) => (part.code ? "[" + part.code + "]" : part.run ? "[" + part.run.job.displayName + "]" : part.delivery ? "[" + part.words + "]" : part)).join("");
const long = "Would change " + "Deployment/api and ".repeat(12) + "Service/api";

test("the sentence that a delivery's page opens with", async (t) => {
  const cases = [
    { name: "one that waits for its viewer", d: delivery("waiting"), options: { mayStart: true }, want: ["Delivery 18 waits for you to start it.", "It was pushed from outside the organization, so a member looks at it first.", "warning"] },
    { name: "one that waits for someone else", d: delivery("waiting"), want: ["Delivery 18 waits for a member to start it.", "It was pushed from outside the organization, so a member looks at it first.", "warning"] },
    { name: "one that waits for a job", d: delivery("queued", { reason: "waits for the jobs of its commit" }), options: { awaited: { runs: [run("images", 41)], busy: null } }, want: ["Delivery 18 waits for [images].", "It starts once it succeeds.", "info"] },
    { name: "one that waits for several", d: delivery("queued", { reason: "waits for the jobs of its commit", estimate: { waitSeconds: 330, runSeconds: 60 } }), options: { awaited: { runs: [run("images", 41), run("pages", 42), run("test", 43)], busy: null } },
      want: ["Delivery 18 waits for [images], [pages] and [test].", /^It starts once they succeed\.( About .+ left\.)?$/, "info"] },
    { name: "one behind another of its environment", d: delivery("queued"), options: { awaited: { runs: [], busy: { number: 17 } } }, want: ["Delivery 18 waits for [delivery 17] to finish.", "An environment takes one delivery at a time.", "info"] },
    { name: "one whose reason names no run that its viewer may read", d: delivery("queued", { reason: "waits for the jobs of its commit" }), want: ["Delivery 18 waits its turn.", "It waits for the jobs of its commit.", "info"] },
    { name: "one that the installation has no room for yet", d: delivery("queued"), want: ["Delivery 18 waits its turn.", "", "info"] },
    { name: "one that can't start", d: delivery("queued", { startProblem: { stalled: true, since: ago(700), retryAt: ago(-200), attemptCount: 3, reason: "secret DEPLOY_KEY has no value" } }), want: ["Delivery 18 can\u2019t start.", /^Secret DEPLOY_KEY has no value\. It was tried 3 times/, "warning"] },
    { name: "one that works out what to run", d: delivery("rendering"), want: ["Delivery 18 has run for 4 min 50 s.", "It works out what to run.", "info"] },
    { name: "one that says what it does", d: delivery("rendering", { reason: "copying images, publishing files" }), want: ["Delivery 18 has run for 4 min 50 s.", "It is copying images, publishing files.", "info"] },
    { name: "one of which a root runs", d: delivery("applying"), roots: roots("succeeded", "running", "waiting"), want: ["Delivery 18 has run for 4 min 50 s.", "b runs now.", "info"] },
    { name: "one of which many run", d: delivery("applying"), roots: roots("running", "running", "applying", "running", "running"), want: ["Delivery 18 has run for 4 min 50 s.", "a, b and three more run now.", "info"] },
    { name: "one of which a root can't start", d: delivery("applying"), roots: [root("a", "running"), root("b", "running", { startProblem: { stalled: true } })], want: ["Delivery 18 has run for 4 min 50 s.", "a runs now. b can\u2019t start yet.", "info"] },
    { name: "one that lists no roots", d: delivery("applying"), roots: [root("*", "running")], want: ["Delivery 18 has run for 4 min 50 s.", "All roots run now.", "info"] },
    { name: "a dry run under way", d: delivery("applying", { dryRun: true }), roots: roots("running"), want: ["Delivery 18 has run for 4 min 50 s.", "It is a dry run, so it changes nothing. a runs now.", "info"] },
    { name: "a teardown under way", d: delivery("deleting", { kind: "teardown" }), roots: roots("running"), want: ["Delivery 18 takes its environment down.", "It has run for 4 min 50 s. a runs now.", "info"] },
    { name: "one that put its commit live", d: delivery("succeeded"), roots: roots("succeeded"), want: ["Delivery 18 put [e41b6a2] live in 1 min 05 s.", "", "success"] },
    { name: "one that put its tag live", d: delivery("succeeded", { tag: "v1.4.0" }), roots: roots("succeeded", "succeeded"), want: ["Delivery 18 put [v1.4.0] live in 1 min 05 s.", "Two roots ran side by side.", "success"] },
    { name: "one whose roots ran in a line", d: delivery("succeeded"), roots: [root("a", "succeeded"), root("b", "succeeded", { dependsOn: ["a"] })], want: ["Delivery 18 put [e41b6a2] live in 1 min 05 s.", "Two roots ran, one after another.", "success"] },
    { name: "one whose roots ran in steps, with one pruned", d: delivery("succeeded"), roots: [root("a", "succeeded"), root("b", "succeeded", { dependsOn: ["a"] }), root("c", "succeeded", { dependsOn: ["a"] }), root("d", "succeeded", { startedAt: undefined })],
      want: ["Delivery 18 put [e41b6a2] live in 1 min 05 s.", "Three roots ran, in two steps, and one more was pruned.", "success"] },
    { name: "one that put back what drifted", d: delivery("succeeded", { kind: "resync", trigger: "drift", reason: "drift: Deployment/api was changed" }), want: ["Delivery 18 put back what had drifted in 1 min 05 s.", "Deployment/api was changed.", "success"] },
    { name: "a teardown that is over", d: delivery("succeeded", { kind: "teardown" }), roots: roots("succeeded", "succeeded"), want: ["Delivery 18 took its environment down in 1 min 05 s.", "Two roots ran, one after another.", "success"] },
    { name: "a teardown of more roots than a line holds", d: delivery("succeeded", { kind: "teardown" }), roots: Array.from({ length: 10 }, (_, i) => root("r" + i, "succeeded")), want: ["Delivery 18 took its environment down in 1 min 05 s.", "Ten roots ran, one after another.", "success"] },
    { name: "a dry run that would change something", d: delivery("succeeded", { dryRun: true, reason: "dry run: would change Deployment/api" }), want: ["A dry run of [e41b6a2] changed nothing.", "Would change Deployment/api.", undefined] },
    { name: "a dry run that would change more than a title holds", d: delivery("succeeded", { dryRun: true, reason: "dry run: " + long }), want: ["A dry run of [e41b6a2] changed nothing.", "", undefined] },
    { name: "a dry run that would change nothing", d: delivery("succeeded", { dryRun: true }), want: ["A dry run of [e41b6a2] changed nothing.", "Nothing would change.", undefined] },
    { name: "one of which a root failed", d: delivery("failed", { reason: "root b failed" }), roots: roots("succeeded", "failed", "skipped"), want: ["Delivery 18 failed after 1 min 05 s.", "b failed, so c didn\u2019t run.", "danger"] },
    { name: "one that failed without a root to blame", d: delivery("failed", { reason: "cobranch.yaml: line 4: unknown key" }), want: ["Delivery 18 failed after 1 min 05 s.", "cobranch.yaml: line 4: unknown key.", "danger"] },
    { name: "one that failed before it started", d: delivery("failed", { startedAt: undefined, reason: "job images failed" }), want: ["Delivery 18 failed before it started.", "Job images failed.", "danger"] },
    { name: "one that failed for more than a title holds", d: delivery("failed", { reason: long }), want: ["Delivery 18 failed after 1 min 05 s.", "", "danger"] },
    { name: "one that its environment tries again", d: delivery("failed"), roots: roots("failed"), options: { e: environment(18, { state: "drift", retryAt: ago(-230) }) }, want: ["Delivery 18 failed after 1 min 05 s.", "a failed. Production tries again in 4 minutes.", "danger"] },
    { name: "one that nothing tries again", d: delivery("failed"), roots: roots("failed"), options: { e: environment(18, { state: "error" }) }, want: ["Delivery 18 failed after 1 min 05 s.", "a failed. Nothing tries it again: deliver again, or push a fix.", "danger"] },
    { name: "one that failed before a later one", d: delivery("failed"), roots: roots("failed"), options: { e: environment(19, { state: "error" }) }, want: ["Delivery 18 failed after 1 min 05 s.", "a failed.", "danger"] },
    { name: "one that a later one replaced", d: delivery("cancelled", { startedAt: undefined, reason: "superseded by #19" }), want: ["Delivery 18 was cancelled before it started.", "[Delivery 19] took its place.", undefined] },
    { name: "one that someone cancelled", d: delivery("cancelled", { reason: "cancelled by Noa Levi" }), want: ["Delivery 18 was cancelled after 1 min 05 s.", "Cancelled by Noa Levi.", undefined] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { now, rest, tone } = deliveryLead(c.d, c.roots, c.options), [wantNow, wantRest, wantTone] = c.want;
      assert.deepEqual([text(now), tone], [wantNow, wantTone]);
      (wantRest instanceof RegExp ? assert.match : assert.equal)(text(rest), wantRest);
    });
  }
});

test("what stands under a title that has no room for it", () => {
  const failed = delivery("failed", { reason: long });
  assert.equal(failureText(failed, []), long + ".");
  assert.equal(failureText(failed, roots("failed")), "", "a root that failed says why itself");
  assert.equal(failureText(delivery("failed", { reason: "job images failed" }), []), "", "the title says it");
  assert.deepEqual(foundText(delivery("succeeded", { dryRun: true, reason: "dry run: " + long })), { title: "What would change", text: long + "." });
  assert.deepEqual(foundText(delivery("succeeded", { kind: "resync", reason: "drift: " + long })).title, "What had drifted");
  assert.equal(foundText(delivery("succeeded", { dryRun: true, reason: "dry run: would change Deployment/api" })), null, "the title says it");
  assert.equal(foundText(failed), null);
});

test("a root's stop", async (t) => {
  const cases = [
    { name: "one that has its turn to come", d: delivery("applying"), r: root("app", "waiting"), want: ["next", "Not started", "app", "Kubernetes"] },
    { name: "one that runs", d: delivery("applying"), r: root("storage", "running", { kind: "terraform" }), want: ["now", "Running", "storage", "Terraform \u00b7 1 min 40 s"] },
    { name: "one that applies", d: delivery("applying"), r: root("app", "applying", { kind: "helm" }), want: ["now", "Applying", "app", "Helm \u00b7 1 min 40 s"] },
    { name: "one that succeeded", d: delivery("succeeded"), r: root("site", "succeeded", { kind: "image" }), want: ["done", "Succeeded", "site", "Image \u00b7 40 s"] },
    { name: "one of a dry run", d: delivery("succeeded", { dryRun: true }), r: root("docs", "succeeded", { kind: "bucket" }), want: ["dry", undefined, "docs", "Bucket \u00b7 40 s"] },
    { name: "one that failed", d: delivery("failed"), r: root("app", "failed", { reason: "Deployment/api timed out" }), want: ["failed", "Failed: Deployment/api timed out", "app", "Kubernetes \u00b7 40 s"] },
    { name: "one that another's failure skipped", d: delivery("failed"), r: root("app", "skipped", { reason: "storage failed" }), want: ["next", "Skipped: storage failed", "app", "Skipped", "minus"] },
    { name: "one that its delivery ended before", d: delivery("cancelled"), r: root("app", "waiting"), want: ["next", "Not started", "app", "Never started"] },
    { name: "one that its delivery ended during", d: delivery("cancelled"), r: root("app", "stopped", { endedAt: ago(60) }), want: ["next", "Stopped", "app", "Kubernetes \u00b7 40 s", "ban"] },
    { name: "one that can't start", d: delivery("applying"), r: root("app", "waiting", { startProblem: { stalled: true } }), want: ["needs-you", "It can\u2019t start", "app", "Can\u2019t start", "triangle-alert"] },
    { name: "one of a kind and in a state that the Console doesn't list yet", d: delivery("applying"), r: root("resize", "verifying", { kind: "function" }), want: ["next", "Verifying", "resize", "Function \u00b7 1 min 40 s"] },
    { name: "the one of a delivery that lists none", d: delivery("succeeded"), r: root("*", "succeeded"), want: ["done", "Succeeded", "All roots", "Kubernetes \u00b7 40 s"] },
  ];
  for (const { name, d, r, want } of cases) {
    await t.test(name, () => {
      const { state, says, word, note, glyph } = rootStop(d, r);
      assert.deepEqual([state, says, word, note, glyph], [...want, ...(want.length < 5 ? [undefined] : [])]);
    });
  }
});

test("what a root that hasn't started waits for", () => {
  const all = [root("network", "running"), root("db", "waiting"), root("cache", "succeeded"), root("queue", "applying"), root("disk", "waiting")];
  const waits = (...dependsOn) => rootWaits(root("app", "waiting", { dependsOn }), all);
  assert.equal(waits("network", "cache"), "waits for network.");
  assert.equal(waits("network", "db", "queue"), "waits for network, db and queue.");
  assert.equal(waits("network", "db", "queue", "disk"), "waits for network, db and two more.");
  assert.equal(waits("cache"), "waits its turn.");
  assert.equal(waits(), "waits its turn.");
});

test("what brought a delivery", async (t) => {
  const startedBy = { displayName: "Noa Levi" };
  const cases = [
    { name: "a push by someone Cobranch knows", d: { trigger: "push", startedBy }, want: "Noa Levi pushed" },
    { name: "a push by nobody it knows", d: { trigger: "push" }, want: "Pushed" },
    { name: "a tag", d: { trigger: "push", tag: "v1", startedBy }, want: "Noa Levi pushed the tag" },
    { name: "a tag by nobody it knows", d: { trigger: "push", tag: "v1" }, want: "Tagged" },
    { name: "someone who delivered it again", d: { trigger: "redeliver", startedBy }, want: "Noa Levi delivered it again" },
    { name: "someone who left since", d: { trigger: "resume" }, want: "Someone since gone resumed the environment" },
    { name: "a drift", d: { trigger: "drift" }, want: "Cobranch saw it drift" },
    { name: "a try after a failure", d: { trigger: "retry" }, want: "Cobranch tried it again" },
    { name: "a preview's end", d: { trigger: "schedule" }, want: "Cobranch dropped it" },
    { name: "one that the Console doesn't know", d: { trigger: "webhook" }, want: "Webhook" },
  ];
  for (const { name, d, want } of cases) await t.test(name, () => assert.equal(deliveryCause(d), want));
});

test("how long a delivery waited and ran", () => {
  assert.equal(waitedWords(delivery("succeeded")), "Waited 10 s, then ran 1 min 05 s");
  assert.equal(waitedWords(delivery("applying")), "Waited 10 s, runs for 4 min 50 s");
  assert.equal(waitedWords(delivery("queued")), "Waiting for 5 min 00 s");
  assert.equal(waitedWords(delivery("cancelled", { startedAt: undefined })), "Waited 1 min 15 s, and never ran");
});

test("what stands where there is no root, or no line of a root's log", () => {
  assert.equal(noRoots(delivery("queued")).title, "No roots yet");
  assert.deepEqual([delivery("failed"), delivery("cancelled", { startedAt: undefined })].map((d) => noRoots(d).text), ["It ended without running a root.", "It ended before it started."]);
  assert.deepEqual([logWords(0, false), logWords(1, false), logWords(1200, true)], ["its log", "its log \u00b7 1 line", "its setup\u2019s log \u00b7 1,200 lines"]);
  const over = root("app", "succeeded"), running = root("app", "running");
  assert.equal(noRootLog(over, new Error("Too many requests"), null), "The logs couldn\u2019t be read: Too many requests");
  assert.equal(noRootLog(running, [], null), "Nothing logged yet.");
  assert.equal(noRootLog(running, [], { live: true }), "Nothing logged yet.");
  assert.equal(noRootLog(over, [], { live: false }), "It logged nothing.");
  assert.equal(noRootLog(over, [], null), "No log was kept for this root.");
});
