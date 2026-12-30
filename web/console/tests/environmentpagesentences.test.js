// Tests of what an environment's own page says (lib/sentences/environmentpage.js, and the sentence that is its title, of
// lib/sentences/environments.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { deliveryStep, environmentAbout, environmentNotices, firstWords, noParts, objectAmount, releaseAmount, replaces, rootCounts, standingWords, tornDownWhen } = await import("../public/assets/lib/sentences/environmentpage.js");
const { environmentLead } = await import("../public/assets/lib/sentences/environments.js");

const sha = "e41b6a2".padEnd(40, "0"), next = "0d4e7b1".padEnd(40, "0");
const ago = (minuteCount) => new Date(Date.now() - minuteCount * 60000 - 1000).toISOString();
const inMinutes = (count) => new Date(Date.now() + count * 60000 - 1000).toISOString();
const target = (displayName) => ({ id: "t-" + displayName, displayName });
const delivered = { number: 8, kind: "deliver", trigger: "push", state: "succeeded", sha, subject: "fix: the cart", dryRun: false, reason: "", queuedAt: "2024-03-05T11:58:00Z", startedAt: "2024-03-05T11:58:05Z", endedAt: "2024-03-05T12:00:00Z" };
const production = { target: target("production"), branch: "main", branchNumber: 1, revision: sha, state: "sync", sync: "synced", health: "healthy", paused: false, dryRun: false, latestDelivery: delivered };
const preview = { target: target("preview"), branch: "feature/a", branchNumber: 7 }, tags = { target: target("releases"), branch: undefined, tag: "v1.2.0" }, candidate = { target: target("preview"), branch: "cobranch/queue/17", candidate: { number: 17, branch: "feature/a" } };
// going is a delivery of the next commit, in a state.
const going = (state, more) => ({ ...delivered, number: 9, sha: next, state, startedAt: undefined, endedAt: undefined, ...more });
const teardown = (state, more) => going(state, { kind: "teardown", sha: undefined, subject: "", queuedAt: ago(3), ...more });

test("environmentLead's tone", async (t) => {
  const cases = [
    { name: "healthy", e: {}, want: "success" },
    { name: "syncing", e: { latestDelivery: going("applying") }, want: "info" },
    { name: "failed", e: { state: "error", latestDelivery: going("failed") }, want: "danger" },
    { name: "waits for a member", e: { latestDelivery: going("waiting") }, want: "warning" },
    { name: "syncing the commit that it runs", e: { latestDelivery: going("applying", { sha }) }, want: "info" },
    { name: "the commit that it runs waits for a member", e: { latestDelivery: going("waiting", { sha }) }, want: "warning" },
    { name: "in dry mode", e: { dryRun: true }, want: "info" },
    { name: "nothing more to say", e: { health: "unknown" }, want: null },
    { name: "nothing delivered yet", e: { revision: undefined, latestDelivery: undefined }, want: "info" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(environmentLead({ ...production, ...c.e }).tone, c.want));
});

test("standingWords", async (t) => {
  const cases = [
    { name: "main's, live", e: {}, want: "Live since Mar 5, 2024" },
    { name: "main's, delivered once more, which doesn't tell since when", e: { latestDelivery: { ...delivered, trigger: "redeliver" } }, want: "Healthy" },
    { name: "one of tags, live", e: tags, want: "Live since Mar 5, 2024" },
    { name: "one of tags that runs nothing", e: { ...tags, health: "unknown" }, want: "Published v1.2.0" },
    { name: "a branch's", e: preview, want: "Healthy" },
    { name: "a branch's whose health nothing tells", e: { ...preview, health: "unknown" }, want: "Synced" },
    { name: "syncing", e: { latestDelivery: going("rendering", { reason: "copying images" }) }, want: "Copying images" },
    { name: "failed", e: { state: "error", latestDelivery: going("failed") }, want: "Failed" },
    { name: "in dry mode", e: { dryRun: true }, want: "Synced" },
    { name: "being deleted", e: { latestDelivery: teardown("deleting") }, want: "Deleting" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(standingWords({ ...production, ...c.e }), c.want));
});

test("environmentNotices", async (t) => {
  const failed = going("failed", { endedAt: ago(1), reason: "root dns: another run holds its state" }), waiting = going("waiting");
  const dryRun = { ...delivered, dryRun: true, reason: "dry run: 3 objects would change" };
  const cases = [
    { name: "all is well", e: {}, want: [] },
    { name: "failed, tried again soon", e: { state: "drift", retryAt: inMinutes(4), failureReason: failed.reason, latestDelivery: failed }, want: [["danger", "Delivery #9 failed", "Root dns: another run holds its state. It tries again in 4 minutes.", "opens 9"]] },
    { name: "failed, for good", e: { state: "error", failureReason: failed.reason, latestDelivery: failed }, want: [["danger", "Delivery #9 failed, and nothing tries it again", "Root dns: another run holds its state. Deliver again, or push a fix.", "opens 9"]] },
    { name: "failed, to a visitor, who isn't told why", e: { state: "error", latestDelivery: { ...failed, reason: "" } }, want: [["danger", "Delivery #9 failed, and nothing tries it again", "Deliver again, or push a fix.", "opens 9"]] },
    { name: "can't start", e: { state: "drift", latestDelivery: going("queued", { startProblem: { stalled: true, reason: "no node has room for its pod" } }) }, want: [["warning", "Delivery #9 can't start", "No node has room for its pod. Cobranch keeps trying.", "opens 9"]] },
    { name: "queued behind its jobs", e: { state: "drift", latestDelivery: going("queued", { reason: "waits for jobs ci/build" }) }, want: [["info", "Delivery #9 waits", "Waits for jobs ci/build.", "opens 9"]] },
    { name: "queued for no reason told", e: { state: "drift", latestDelivery: going("queued") }, want: [] },
    { name: "paused, with a push that waits", e: { state: "paused", paused: true, sync: "out_of_sync" }, want: [["warning", "A push waits until it resumes", "Production takes no delivery until then."]] },
    { name: "paused, with nothing to deliver", e: { state: "paused", paused: true }, want: [] },
    { name: "drifted", e: { state: "drift" }, want: [["warning", "It differs from what main renders", "Cobranch puts back by itself what changed."]] },
    { name: "drifted, a candidate's", e: { ...candidate, state: "drift" }, want: [["warning", "It differs from what its commit renders", "Cobranch puts back by itself what changed."]] },
    { name: "a push waits for a member", e: { state: "drift", latestDelivery: waiting }, list: [waiting], want: [["warning", "0d4e7b1 waits for a member to start it", "It was pushed from outside the organization, so a member looks at it first.", "starts 9"]] },
    { name: "in dry mode", e: { dryRun: true }, list: [dryRun], want: [["info", "Its deliveries are dry runs", "They compare, and apply nothing. 3 objects would change."]] },
    { name: "in dry mode, before its first", e: { dryRun: true, revision: undefined, latestDelivery: undefined }, want: [["info", "Its deliveries are dry runs", "They compare, and apply nothing."]] },
    { name: "deleted, for its branch was", e: { ...preview, latestDelivery: teardown("deleting") }, live: false, want: [["info", "Delivery #9 deletes everything it holds", "Its branch was archived 3 minutes ago.", "opens 9"]] },
    { name: "deleted, though its branch lives", e: { ...preview, latestDelivery: teardown("queued") }, want: [["info", "Delivery #9 deletes everything it holds", "Main stopped matching its branch 3 minutes ago.", "opens 9"]] },
    { name: "deleted, of tags, while a push waits", e: { ...tags, latestDelivery: teardown("deleting") }, list: [waiting], want: [["info", "Delivery #9 deletes everything it holds", "Main dropped it or its tags 3 minutes ago.", "opens 9"]] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const notices = environmentNotices({ ...production, ...c.e }, c.list || [], c.live ?? true);
      assert.deepEqual(notices.map(({ tone, title, text, opened, started }) => [tone, title, text, ...(opened ? ["opens " + opened.number] : started ? ["starts " + started.number] : [])]), c.want);
    });
  }
});

test("environmentAbout and tornDownWhen", async (t) => {
  const went = (waitSeconds, runSeconds) => [{ days: 7, successCount: 0 }, { days: 30, successCount: 4, waitSeconds, runSeconds }];
  const cases = [
    { name: "main's", e: {}, about: "Every push to main is delivered here.", when: "When main stops matching it" },
    { name: "main's, in seconds", e: {}, performance: went(4, 18), about: "Every push to main is delivered here, 22 seconds after it on average.", when: "When main stops matching it" },
    { name: "main's, in minutes", e: {}, performance: went(4, 476), about: "Every push to main is delivered here, 8 minutes after it on average.", when: "When main stops matching it" },
    { name: "in dry mode", e: { dryRun: true }, performance: went(4, 18), about: "Every push to main is compared here, and nothing is applied.", when: "When main stops matching it" },
    { name: "one of tags", e: tags, about: "Every tag that its target matches is delivered here.", when: "When main drops it or its tags" },
    { name: "a branch's", e: preview, about: "It is torn down once its branch is archived.", when: "When its branch is archived, or main stops matching it" },
    { name: "a candidate's", e: candidate, about: "The merge queue tests candidate #17 here, and tears it down after that.", when: "When its branch is archived, or main stops matching it" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual([environmentAbout({ ...production, ...c.e }, c.performance), tornDownWhen({ ...production, ...c.e })], [c.about, c.when]));
});

test("rootCounts", async (t) => {
  const roots = (...kinds) => kinds.map((kind) => ({ kind }));
  const cases = [
    { name: "images and a bucket's files", roots: roots("image", "bucket", "image", "image", "image"), want: "Four images and the files of one bucket" },
    { name: "one of each", roots: roots("terraform", "image", "bucket"), want: "One image, the files of one bucket and one Terraform root" },
    { name: "Terraform roots alone", roots: roots("terraform", "terraform"), want: "Two Terraform roots" },
    { name: "none of these", roots: roots("kubernetes"), want: "" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(rootCounts(c.roots), c.want));
});

test("noParts", async (t) => {
  const held = delivered, outside = { namespace: "" };
  const cases = [
    { name: "nothing delivered yet", e: { revision: undefined, namespace: "shop" }, want: "Nothing yet." },
    { name: "nothing applied yet, as its deliveries are dry runs", e: { dryRun: true, namespace: "shop" }, want: "Nothing yet." },
    { name: "a delivery that left nothing in the cluster", e: { namespace: "shop" }, held, roots: [], want: "Nothing runs there now." },
    { name: "nothing in a cluster, and nothing delivered yet", e: { ...outside, revision: undefined }, want: "Nothing yet." },
    { name: "nothing in a cluster, to a visitor", e: outside, held, isMember: false, want: "The organization\u2019s members read what a delivery brought." },
    { name: "nothing in a cluster, and roots that can't be read", e: outside, held, roots: null, want: "What it delivered couldn\u2019t be read just now." },
    { name: "nothing in a cluster, and more deliveries since than the page reads", e: outside, roots: null, want: "What it delivered couldn\u2019t be read just now." },
    { name: "nothing in a cluster, and a delivery that brought nothing", e: outside, held, roots: [], want: "Its last delivery brought nothing." },
  ];
  for (const { name, e, want, isMember = true, ...of } of cases) await t.test(name, () => assert.equal(noParts({ ...production, ...e }, { isMember, ...of }), want));
});

test("deliveryStep", async (t) => {
  const ended = { startedAt: ago(70), endedAt: ago(65) };
  const cases = [
    { name: "holds now", d: {}, want: ["holds", "fix: the cart", "live since Mar 5, 2024 · #8"] },
    { name: "held until the next", d: {}, next: { ...delivered, number: 9, endedAt: "2024-03-07T12:00:00Z" }, want: ["past", "fix: the cart", "Mar 5, 2024 to Mar 7, 2024 · #8"] },
    { name: "without its commit's subject", d: { subject: "" }, want: ["holds", "Delivery #8", "live since Mar 5, 2024 · #8"] },
    { name: "failed", d: { ...ended, state: "failed", reason: "deployment api exceeded its progress deadline." }, want: ["failed", "fix: the cart", "failed 1 hour ago · #8 · deployment api exceeded its progress deadline"] },
    { name: "failed, to a visitor, who isn't told why", d: { ...ended, state: "failed" }, want: ["failed", "fix: the cart", "failed 1 hour ago · #8"] },
    { name: "cancelled", d: { ...ended, state: "cancelled", reason: "superseded by #9" }, want: ["never", "fix: the cart", "cancelled 1 hour ago · #8 · superseded by #9"] },
    { name: "waits for a member", d: { state: "waiting", startedAt: undefined, endedAt: undefined }, want: ["never", "fix: the cart", "waits for a member to start it · #8"] },
    { name: "queued", d: { state: "queued", reason: "waits for jobs ci/build", queuedAt: ago(3), startedAt: undefined, endedAt: undefined }, want: ["never", "fix: the cart", "queued 3 minutes ago · #8 · waits for jobs ci/build"] },
    { name: "can't start", d: { state: "queued", startProblem: { stalled: true, reason: "no room" }, queuedAt: ago(3), startedAt: undefined, endedAt: undefined }, want: ["never", "fix: the cart", "queued 3 minutes ago · #8 · can't start"] },
    { name: "under way", d: { state: "rendering", reason: "copying images", startedAt: ago(1), endedAt: undefined }, want: ["now", "fix: the cart", "copying images · #8"] },
    { name: "a dry run", d: { ...ended, dryRun: true, reason: "dry run: 3 objects would change" }, want: ["past", "fix: the cart", "dry run 1 hour ago · #8 · 3 objects would change"] },
    { name: "a teardown under way", d: { ...teardown("deleting"), startedAt: ago(1) }, want: ["now", "Teardown", "deletes everything · #9"] },
    { name: "a teardown", d: { ...teardown("succeeded"), ...ended }, want: ["past", "Teardown", "torn down 1 hour ago · #9"] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { state, title, words } = deliveryStep({ ...delivered, ...c.d }, c.next || null);
      assert.deepEqual([state, title, words], c.want);
    });
  }
});

test("replaces", async (t) => {
  const cases = [{ name: "brought a commit", d: {}, want: true }, { name: "a teardown", d: teardown("succeeded", { endedAt: ago(1) }), want: true }, { name: "a dry run", d: { dryRun: true }, want: false },
    { name: "failed", d: { state: "failed" }, want: false }, { name: "under way", d: going("applying"), want: false }];
  for (const c of cases) await t.test(c.name, () => assert.equal(replaces({ ...delivered, ...c.d }), c.want));
});

test("firstWords", async (t) => {
  const cases = [
    { name: "a branch's", e: preview, want: "No deliveries yet. A push to feature/a delivers it." },
    { name: "one of tags", e: { ...tags, tag: undefined }, want: "No deliveries yet. A tag that its target matches delivers it." },
    { name: "a candidate's", e: candidate, want: "No deliveries yet. The merge queue delivers the candidate's commit here." },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(firstWords({ ...production, ...c.e }), c.want));
});

test("objectAmount and releaseAmount", async (t) => {
  const cases = [
    { name: "a Deployment", o: { kind: "Deployment", readiness: "3/3", createdAt: ago(4 * 24 * 60) }, want: "3 of 3 ready · 4 d" },
    { name: "a Job", o: { kind: "Job", readiness: "1/1", createdAt: ago(120) }, want: "1 of 1 done · 2 h" },
    { name: "one whose readiness is a word", o: { kind: "PersistentVolumeClaim", readiness: "Bound" }, want: "Bound" },
    { name: "one that counts nothing", o: { kind: "ConfigMap" }, want: null },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(objectAmount(c.o), c.want));
  assert.equal(releaseAmount({ chart: "shop", chartVersion: "0.0.2", revision: 14 }), "shop 0.0.2, revision 14");
});
