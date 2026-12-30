// Tests of what the Console says of a repository's environments (lib/sentences/environments.js). Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { environmentName, environmentRuns, environmentStanding, environmentWords, repositoryDelivery, targetDelivers } = await import("../public/assets/lib/sentences/environments.js");

const sha = "e41b6a2".padEnd(40, "0"), next = "0d4e7b1".padEnd(40, "0");
const target = (displayName) => ({ id: "t-" + displayName, displayName });
const delivered = { number: 8, kind: "deliver", trigger: "push", state: "succeeded", sha, dryRun: false, reason: "", queuedAt: "2024-03-05T11:58:00Z", startedAt: "2024-03-05T11:58:05Z", endedAt: "2024-03-05T12:00:00Z" };
const production = { target: target("production"), branch: "main", branchNumber: 1, revision: sha, state: "sync", sync: "synced", health: "healthy", paused: false, latestDelivery: delivered };
const preview = (branchNumber, more) => ({ ...production, target: target("preview"), branch: "feature/" + branchNumber, branchNumber, ...more });
// going is a delivery of the next commit, in a state.
const going = (state, more) => ({ ...delivered, number: 9, sha: next, state, startedAt: undefined, endedAt: undefined, ...more });
const failed = { state: "drift", failureReason: "deployment api exceeded its progress deadline.", latestDelivery: going("failed", { endedAt: "2024-03-05T12:10:00Z" }) };
const inMinutes = (count) => new Date(Date.now() + count * 60000 - 1000).toISOString();
const stuck = going("queued", { startProblem: { stalled: true, reason: "no node has room for its pod" } });

test("environmentName", async (t) => {
  const cases = [
    { name: "main's", e: production, want: "Production" },
    { name: "one of tags", e: { target: target("releases"), tag: "v1.2.0" }, want: "Releases" },
    { name: "a branch's", e: preview(421), want: "Preview of #421" },
    { name: "a branch's whose number isn't known", e: preview(undefined), want: "Preview" },
    { name: "a merge queue candidate's", e: preview(undefined, { branch: "cobranch/queue/17", candidate: { number: 17, branch: "feature/a" } }), want: "Preview of candidate #17" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(environmentName(c.e), c.want));
});

test("environmentStanding and environmentWords", async (t) => {
  const cases = [
    { name: "main's, in sync and healthy", e: {}, word: "Synced", icon: "rocket", full: "Synced, healthy", words: null },
    { name: "a branch's, in sync", e: { branch: "a" }, word: "Synced", icon: "circle-check", full: "Synced, healthy", words: null },
    { name: "one whose health nothing tells", e: { health: "unknown" }, word: "Synced", icon: "rocket", full: "Synced", words: null },
    { name: "a dry run that would change objects", e: { dryRun: true, latestDelivery: { ...delivered, dryRun: true, reason: "dry run: 3 objects would change" } }, word: "Synced", icon: "circle-check", full: "Synced, healthy", words: "3 objects would change" },
    { name: "syncing", e: { state: "drift", latestDelivery: going("applying") }, word: "Syncing", icon: "loader-circle", full: "Syncing, drifted, healthy", words: "Applying 0d4e7b1" },
    { name: "queued", e: { state: "drift", latestDelivery: going("queued", { reason: "waits for jobs ci/build and ci/images" }) }, word: "Queued", icon: "circle-dashed", full: "Queued, drifted, healthy", words: "Waits for jobs ci/build and ci/images" },
    { name: "its first delivery is queued", e: { revision: undefined, state: "drift", latestDelivery: going("queued", { reason: "waits for jobs ci/build" }) }, word: "Queued", icon: "circle-dashed", full: "Queued", words: "Waits for jobs ci/build" },
    { name: "waits for a member", e: { state: "drift", latestDelivery: going("waiting") }, word: "Waiting", icon: "circle-pause", full: "Waiting, drifted, healthy", words: "Waits for a member to start it" },
    { name: "can't start", e: { state: "drift", latestDelivery: stuck }, word: "Can't start", icon: "triangle-alert", full: "Can't start, drifted, healthy", words: "No node has room for its pod" },
    { name: "failed, tried again soon", e: { ...failed, retryAt: inMinutes(4) }, word: "Failed", icon: "circle-x", full: "Failed, drifted, healthy", words: "Deployment api exceeded its progress deadline. Tries again in 4 minutes" },
    { name: "failed, for good", e: { ...failed, state: "error" }, word: "Failed", icon: "circle-x", full: "Failed, healthy", words: "Deployment api exceeded its progress deadline. Gave up retrying" },
    { name: "failed, to a visitor, who isn't told why", e: { ...failed, state: "error", failureReason: undefined }, word: "Failed", icon: "circle-x", full: "Failed, healthy", words: "Gave up retrying" },
    { name: "paused, with a push that waits", e: { state: "paused", paused: true, sync: "out_of_sync" }, word: "Paused", icon: "circle-pause", full: "Paused, healthy", words: "A push waits until it resumes" },
    { name: "paused, with nothing to deliver", e: { state: "paused", paused: true }, word: "Paused", icon: "circle-pause", full: "Paused, healthy", words: null },
    { name: "drifted", e: { state: "drift" }, word: "Drifted", icon: "triangle-alert", full: "Drifted, healthy", words: "It differs from what main renders" },
    { name: "drifted, of tags", e: { state: "drift", branch: undefined, tag: "v1.2.0" }, word: "Drifted", icon: "triangle-alert", full: "Drifted, healthy", words: "It differs from what v1.2.0 renders" },
    { name: "degraded", e: { health: "degraded" }, word: "Degraded", icon: "circle-x", full: "Degraded, synced", words: null },
    { name: "starting", e: { health: "progressing" }, word: "Starting", icon: "loader-circle", full: "Starting, synced", words: null },
    { name: "its last delivery was cancelled", e: { latestDelivery: { ...going("cancelled"), reason: "cancelled by Rosa" } }, word: "Synced", icon: "rocket", full: "Synced, healthy", words: "Cancelled: cancelled by Rosa" },
    { name: "nothing delivered", e: { revision: undefined, latestDelivery: undefined }, word: "Not delivered", icon: "circle-dashed", full: "Not delivered", words: null },
    { name: "being deleted", e: { latestDelivery: going("deleting", { kind: "teardown" }) }, word: "Deleting", icon: "loader-circle", full: "Deleting, synced, healthy", words: "Deletes everything it holds" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const e = { ...production, ...c.e }, { word, icon, full } = environmentStanding(e);
      assert.deepEqual({ word, icon, full, words: environmentWords(e) }, { word: c.word, icon: c.icon, full: c.full, words: c.words });
    });
  }
});

test("environmentRuns", async (t) => {
  const cases = [
    { name: "healthy", e: {}, want: "Production runs e41b6a2 since Mar 5, 2024, and it is healthy." },
    { name: "delivered once more, which doesn't tell since when", e: { latestDelivery: { ...delivered, trigger: "redeliver" } }, want: "Production runs e41b6a2, and it is healthy." },
    { name: "resumed, perhaps at the commit that it ran before", e: { latestDelivery: { ...delivered, trigger: "resume" } }, want: "Production runs e41b6a2, and it is healthy." },
    { name: "tried again, perhaps at the commit that it ran before", e: { latestDelivery: { ...delivered, trigger: "retry" } }, want: "Production runs e41b6a2, and it is healthy." },
    { name: "a resync", e: { latestDelivery: { ...delivered, kind: "resync" } }, want: "Production runs e41b6a2, and it is healthy." },
    { name: "one whose health nothing tells", e: { health: "unknown" }, want: "Production runs e41b6a2 since Mar 5, 2024." },
    { name: "syncing", e: { latestDelivery: going("applying") }, want: "Production runs e41b6a2, and 0d4e7b1 is on its way." },
    { name: "queued", e: { latestDelivery: going("queued") }, want: "Production runs e41b6a2, and 0d4e7b1 waits its turn." },
    { name: "waits for a member", e: { latestDelivery: going("waiting") }, want: "Production runs e41b6a2, and 0d4e7b1 waits for a member." },
    { name: "a resync goes", e: { latestDelivery: going("applying", { kind: "resync", sha }) }, want: "Production runs e41b6a2, and its next delivery is on its way." },
    { name: "a resync is queued", e: { latestDelivery: going("queued", { kind: "resync", sha }) }, want: "Production runs e41b6a2, and its next delivery waits its turn." },
    { name: "the commit that it runs is queued once more", e: { latestDelivery: going("queued", { trigger: "redeliver", sha }) }, want: "Production runs e41b6a2, and its next delivery waits its turn." },
    { name: "resumed without a new push", e: { latestDelivery: going("rendering", { trigger: "resume", sha }) }, want: "Production runs e41b6a2, and its next delivery is on its way." },
    { name: "the commit that it runs waits for a member", e: { latestDelivery: going("waiting", { sha }) }, want: "Production runs e41b6a2, and its next delivery waits for a member." },
    { name: "failed", e: { ...failed }, want: "Production runs e41b6a2, but 0d4e7b1 failed to deliver." },
    { name: "failed at the commit that it runs", e: { state: "error", latestDelivery: going("failed", { sha }) }, want: "Production runs e41b6a2, but its last delivery failed." },
    { name: "can't start", e: { latestDelivery: stuck }, want: "Production runs e41b6a2, but its next delivery can't start." },
    { name: "paused", e: { state: "paused", paused: true }, want: "Production runs e41b6a2 since Mar 5, 2024, and its deliveries are paused." },
    { name: "degraded", e: { health: "degraded" }, want: "Production runs e41b6a2 since Mar 5, 2024, but it is degraded." },
    { name: "its first delivery goes", e: { revision: undefined, latestDelivery: going("applying") }, want: "Production gets its first delivery." },
    { name: "its first delivery failed", e: { revision: undefined, state: "error", latestDelivery: going("failed") }, want: "Production's first delivery failed." },
    { name: "nothing delivered", e: { revision: undefined, latestDelivery: undefined }, want: "Production waits for its first delivery." },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(environmentRuns({ ...production, ...c.e }), c.want));
});

test("repositoryDelivery", async (t) => {
  const lead = "Production runs e41b6a2 since Mar 5, 2024, and it is healthy.";
  const previewFailed = preview(3, { state: "error", latestDelivery: going("failed") });
  const cases = [
    { name: "nothing", envs: [], want: ["Nothing is delivered yet.", "Each target makes an environment for every branch it matches, on that branch's first push, or one for its tags, with the first that matches."] },
    { name: "main's alone", envs: [production], want: [lead] },
    { name: "main's and one preview", envs: [production, preview(2)], want: [lead, "One preview is up."] },
    { name: "main's and previews", envs: [production, preview(2), preview(4), previewFailed], want: [lead, "Two previews are up, and one failed."] },
    { name: "main's and others that aren't previews", envs: [production, { ...production, target: target("staging") }, preview(2)], want: [lead, "Two other environments are up."] },
    { name: "each way to stand", envs: [production, preview(2), previewFailed, preview(5, { health: "degraded" }), preview(6, { health: "progressing" }), preview(7, { latestDelivery: going("deleting", { kind: "teardown" }) })],
      want: [lead, "One preview is up, one is starting, one failed, one is unhealthy, and one is being deleted."] },
    { name: "a dry run of main before the one that delivers", envs: [{ ...production, target: target("staging"), dryRun: true }, production], want: [lead, "One other environment is up."] },
    { name: "previews alone", envs: [preview(2), previewFailed], want: ["One preview is up, and one failed."] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(repositoryDelivery(c.envs), c.want));
});

test("targetDelivers", async (t) => {
  const cases = [
    { name: "branches", target: { branches: ["feature/**", "fix/**"], tags: [] }, want: "feature/**, fix/**" },
    { name: "tags", target: { branches: [], tags: ["v*.*.*", "!v*-*"] }, want: "tags v*.*.*, !v*-*" },
    { name: "tags of commits a branch reaches", target: { branches: [], tags: ["v*"], reachableFrom: "main" }, want: "tags v* on main" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(targetDelivers(c.target), c.want));
});
