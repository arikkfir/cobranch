// Tests of what a repository says of itself, on its home and under its tabs (lib/sentences/repository.js). Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { agentsCaption, artifactsCaption, authorsCount, branchesCaption, branchesStanding, codeCaption, commitBars, deliveryCaption, gitData, historyLength, issuesCaption, issuesStanding, languageShares, licenseLines, mainStanding, outcomeFigures, passwordMade, runsCaption, tagStanding } from "../public/assets/lib/sentences/repository.js";

const minute = 60 * 1000, day = 24 * 60 * minute;
const ago = (millis) => new Date(Date.now() - millis).toISOString();
const commit = "e41b6a2c0d7f", older = "8d10c4e19b52";
const newYear = new Date(new Date().getFullYear() - 1, 0, 2, 12);
const clock = (at) => new Date(at).toLocaleTimeString(undefined, { timeStyle: "short" });
// environment is one of a target's that follows main, in state, with more of its fields.
const environment = (target, state, more) => ({ id: target, target: { displayName: target }, state, commit, paused: false, ...more });
const main = (state, ...environments) => ({ commit, state, environments });

test("mainStanding", async (t) => {
  const now = new Date().toISOString(), failed = { delivery: { commit: older, endedAt: ago(40 * minute) } };
  const cases = [
    { name: "live since today", main: main("live", environment("production", "live", { since: now })), want: ["main is live", "e41b6a2 runs in production since " + clock(now), "success"] },
    { name: "live since yesterday", main: main("live", environment("production", "live", { since: new Date(new Date().setHours(0, 0, 0, 0) - 1).toISOString() })), want: ["main is live", "e41b6a2 runs in production since yesterday", "success"] },
    { name: "live since another year", main: main("live", environment("production", "live", { since: newYear.toISOString() })),
      want: ["main is live", "e41b6a2 runs in production since " + newYear.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }), "success"] },
    { name: "live since nobody knows when", main: main("live", environment("production", "live")), want: ["main is live", "e41b6a2 runs in production", "success"] },
    { name: "live in two, since the last", main: main("live", environment("production", "live", { since: ago(9 * day) }), environment("staging", "live", { since: now })),
      want: ["main is live", "e41b6a2 runs in production and staging since " + clock(now), "success"] },
    { name: "live in many at different commits", main: main("live", environment("a", "live", { since: now }), environment("b", "live", { since: now, commit: older }), environment("c", "live", { since: now })),
      want: ["main is live", "It runs in 3 environments", "success"] },
    { name: "paused", main: main("live", environment("production", "live", { paused: true, commit: older })), want: ["Delivery is paused", "Production stays at 8d10c4e until it is resumed", "neutral"] },
    { name: "two paused", main: main("live", environment("east", "live", { paused: true }), environment("west", "live", { paused: true })), want: ["Delivery is paused", "East and west stay as they are until they are resumed", "neutral"] },
    { name: "failed", main: main("failed", environment("production", "failed", failed)), want: ["main is not live", "The delivery of 8d10c4e failed 40 minutes ago", "danger"] },
    { name: "failed in one of two", main: main("failed", environment("production", "live"), environment("staging", "failed", failed)), want: ["main is not live", "The delivery of 8d10c4e to staging failed 40 minutes ago", "danger"] },
    { name: "unhealthy", main: main("unhealthy", environment("production", "unhealthy")), want: ["main is unhealthy", "e41b6a2 is in production, but not all of it runs", "danger"] },
    { name: "on its way", main: main("delivering", environment("production", "delivering", { delivery: { commit: older } })), want: ["main is on its way", "8d10c4e goes to production", "info"] },
    { name: "rolling out", main: main("delivering", environment("production", "delivering")), want: ["main is on its way", "e41b6a2 goes to production", "info"] },
    { name: "before a first delivery", main: main("undelivered", environment("production", "undelivered", { commit: undefined })), want: ["Nothing is delivered yet", "Production waits for its first commit", "neutral"] },
    { name: "delivered nowhere", main: main("undelivered"), want: ["Nothing is delivered yet", "No environment follows main", "neutral"] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { title, note, tone } = mainStanding(c.main);
      assert.deepEqual([title, note, tone], c.want);
    });
  }
  await t.test("it is about the first that stands the worst", () => assert.equal(mainStanding(main("failed", environment("production", "live"), environment("staging", "failed", failed))).environment.id, "staging"));
});

test("branchesStanding", async (t) => {
  const cases = [
    { name: "none", branches: { openCount: 0, movingCount: 0 }, want: ["Only main", "No branch is open", undefined] },
    { name: "some need the viewer, one is queued", branches: { openCount: 12, movingCount: 7, needsViewerCount: 2, queuedCount: 1 }, want: ["12 branches", "2 need you, and 1 is in the queue", "warning"] },
    { name: "one needs the viewer", branches: { openCount: 3, movingCount: 3, needsViewerCount: 1, queuedCount: 0 }, want: ["3 branches", "1 needs you", "warning"] },
    { name: "two are queued", branches: { openCount: 3, movingCount: 3, needsViewerCount: 0, queuedCount: 2 }, want: ["3 branches", "2 are in the queue", undefined] },
    { name: "to a visitor", branches: { openCount: 12, movingCount: 7 }, want: ["12 branches", "7 moving, 5 quiet", undefined] },
    { name: "all move", branches: { openCount: 1, movingCount: 1, needsViewerCount: 0, queuedCount: 0 }, want: ["1 branch", "Pushed to in the last week", undefined] },
    { name: "all are quiet", branches: { openCount: 2, movingCount: 0 }, want: ["2 branches", "Quiet for a week or longer", undefined] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { title, note, tone } = branchesStanding(c.branches);
      assert.deepEqual([title, note, tone], c.want);
    });
  }
});

test("issuesStanding", async (t) => {
  const cases = [
    { name: "none", issues: { openCount: 0, blockedCount: 0 }, want: { title: "No issues open" } },
    { name: "one", issues: { openCount: 1, blockedCount: 0 }, want: { title: "1 issue open", note: "It is not blocked" } },
    { name: "one, blocked", issues: { openCount: 1, blockedCount: 1 }, want: { title: "1 issue open", note: "It is blocked" } },
    { name: "none blocked", issues: { openCount: 6, blockedCount: 0 }, want: { title: "6 issues open", note: "None is blocked" } },
    { name: "one of them blocked", issues: { openCount: 6, blockedCount: 1 }, want: { title: "6 issues open", note: "1 is blocked" } },
    { name: "some blocked", issues: { openCount: 1200, blockedCount: 3 }, want: { title: (1200).toLocaleString() + " issues open", note: "3 are blocked" } },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(issuesStanding(c.issues), c.want));
});

test("captions", async (t) => {
  const none = { openCount: 0, movingCount: 0 }, production = (state) => ({ main: main(state, environment("production", state)) });
  const three = (state, ...states) => ({ main: main(state, ...states.map((s, i) => environment("e" + i, s))) });
  const cases = [
    { name: "code", got: codeCaption({ main: main("live"), branches: none }), want: "main at e41b6a2" },
    { name: "code without main", got: codeCaption({ main: {}, branches: { openCount: 2, movingCount: 2 } }), want: "main has no commits" },
    { name: "no code", got: codeCaption({ main: {}, branches: none }), want: "Nothing yet" },
    { name: "branches", got: branchesCaption({ main: main("live"), branches: { openCount: 12, movingCount: 7 } }), want: "7 moving · 5 quiet" },
    { name: "branches that all move", got: branchesCaption({ main: main("live"), branches: { openCount: 1, movingCount: 1 } }), want: "1 moving" },
    { name: "quiet branches", got: branchesCaption({ main: main("live"), branches: { openCount: 5, movingCount: 0 } }), want: "5 quiet" },
    { name: "only main", got: branchesCaption({ main: main("live"), branches: none }), want: "Only main" },
    { name: "no branches", got: branchesCaption({ main: {}, branches: none }), want: "None yet" },
    { name: "runs", got: runsCaption({ runningRunCount: 2 }), want: "2 running now" },
    { name: "no runs", got: runsCaption({ runningRunCount: 0 }), want: "None running" },
    { name: "one environment, live", got: deliveryCaption(production("live")), want: "Production is live" },
    { name: "one environment, failed", got: deliveryCaption(production("failed")), want: "Production failed" },
    { name: "one environment, on its way", got: deliveryCaption(production("delivering")), want: "Production updating" },
    { name: "one environment, unhealthy", got: deliveryCaption(production("unhealthy")), want: "Not all of it runs" },
    { name: "three environments, live", got: deliveryCaption(three("live", "live", "live", "live")), want: "All 3 live" },
    { name: "three environments, one failed", got: deliveryCaption(three("failed", "live", "failed", "delivering")), want: "1 of 3 failed" },
    { name: "no environments", got: deliveryCaption({ main: main("undelivered") }), want: "None yet" },
    { name: "issues", got: issuesCaption({ issues: { openCount: 6, blockedCount: 1 } }), want: "6 open" },
    { name: "no issues", got: issuesCaption({ issues: { openCount: 0, blockedCount: 0 } }), want: "None open" },
    { name: "artifacts", got: artifactsCaption(4), want: "4 artifacts" },
    { name: "no artifacts", got: artifactsCaption(0), want: "None yet" },
    { name: "an agent", got: agentsCaption(1), want: "1 agent" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(c.got, c.want));
});

test("outcomeFigures", async (t) => {
  const none = { successCount: 0, failureCount: 0 };
  const cases = [
    { name: "a busy month", statistics: { mergedBranchCount: 31, pushToLiveSeconds: 42 * 60, runs: { successCount: 1053, failureCount: 67 }, deliveries: { successCount: 27, failureCount: 1 } },
      want: [["31", "branches merged"], ["42 min", "push to live, median"], ["94%", "of " + (1120).toLocaleString() + " runs passed"], ["28", "deliveries, 1 failed"]] },
    { name: "nothing", statistics: { mergedBranchCount: 0, runs: none, deliveries: none }, want: [] },
    { name: "one of each", statistics: { mergedBranchCount: 1, pushToLiveSeconds: 0, runs: { successCount: 1, failureCount: 0 }, deliveries: { successCount: 1, failureCount: 0 } },
      want: [["1", "branch merged"], ["0 s", "push to live, median"], ["100%", "of 1 run passed"], ["1", "delivery, none failed"]] },
    { name: "one failure is never rounded away", statistics: { mergedBranchCount: 0, runs: { successCount: 1999, failureCount: 1 }, deliveries: none }, want: [["99%", "of " + (2000).toLocaleString() + " runs passed"]] },
    { name: "a share rounds as a job's success rate does", statistics: { mergedBranchCount: 0, runs: { successCount: 2, failureCount: 1 }, deliveries: none }, want: [["67%", "of 3 runs passed"]] },
    { name: "hours to live", statistics: { mergedBranchCount: 0, pushToLiveSeconds: 3.46 * 3600, runs: none, deliveries: none }, want: [["3.5 h", "push to live, median"]] },
    { name: "days to live", statistics: { mergedBranchCount: 0, pushToLiveSeconds: 12.4 * 24 * 3600, runs: none, deliveries: none }, want: [["12 days", "push to live, median"]] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(outcomeFigures(c.statistics), c.want));
});

test("commitBars", async (t) => {
  const on = (date, peopleCommitCount, agentCommitCount, automationCommitCount = 0) => ({ date, peopleCommitCount, agentCommitCount, automationCommitCount });
  await t.test("nobody wrote", () => assert.equal(commitBars({ days: [on("2020-03-01", 0, 0)] }), null));
  await t.test("people and agents", () => assert.deepEqual(commitBars({ days: [on("2020-03-01", 2, 1), on("2020-03-02", 0, 0)] }), {
    title: "3 commits",
    stack: [{ tone: "inverse", agent: undefined, words: "2 by people" }, { tone: "ai", agent: true, words: "1 by agents" }],
    days: [{ name: "1 Mar", amounts: [2, 1], says: "3 commits" }, { name: "2 Mar", amounts: [0, 0], says: "0 commits" }],
  }));
  await t.test("automation alone", () => assert.deepEqual(commitBars({ days: [on("2020-03-01", 0, 0, 1)] }).stack, [{ tone: "neutral", agent: undefined, words: "1 by automation" }]));
});

test("authorsCount and gitData", async (t) => {
  const cases = [
    { name: "people and agents", got: authorsCount({ people: { count: 4 }, agents: { count: 3 } }), want: "4 people and 3 agents" },
    { name: "a person", got: authorsCount({ people: { count: 1 }, agents: { count: 0 } }), want: "1 person" },
    { name: "an agent", got: authorsCount({ people: { count: 0 }, agents: { count: 1 } }), want: "1 agent" },
    { name: "nobody", got: authorsCount({ people: { count: 0 }, agents: { count: 0 } }), want: "" },
    { name: "Git data", got: gitData({ gitDataBytes: 84 * 1024 * 1024 }), want: "84 MiB of Git data" },
    { name: "no Git data", got: gitData({ gitDataBytes: 0 }), want: "" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(c.got, c.want));
});

test("languageShares", async (t) => {
  const written = (...bytes) => ({ facts: { languages: bytes.map((n, i) => ({ name: "L" + i, bytes: n })) } });
  const cases = [
    { name: "nothing before the files were read", statistics: {}, want: [] },
    { name: "nothing without code", statistics: written(), want: [] },
    { name: "one language", statistics: written(7), want: [["L0", "100%"]] },
    { name: "four languages, by name", statistics: written(71, 17, 8, 4), want: [["L0", "71%"], ["L1", "17%"], ["L2", "8%"], ["L3", "4%"]] },
    { name: "more, of which the small ones are one", statistics: written(70, 17, 8, 3, 2), want: [["L0", "70%"], ["L1", "17%"], ["L2", "8%"], ["Other", "5%"]] },
    { name: "a share that is there is never nothing, nor is another all of it", statistics: written(9999, 1), want: [["L0", "over 99%"], ["L1", "under 1%"]] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(languageShares(c.statistics).map(({ name, words }) => [name, words]), c.want));
  await t.test("the shares themselves", () => assert.deepEqual(languageShares(written(3, 1)).map(({ share }) => share), [0.75, 0.25]));
});

test("licenseLines", async (t) => {
  const held = (...licenses) => ({ facts: { licenses: licenses.map(([path, spdxID]) => ({ path, spdxID })) } });
  const cases = [
    { name: "nothing before the files were read", statistics: {}, want: [] },
    { name: "no license file", statistics: held(), want: [{ words: "No license file" }] },
    { name: "one license", statistics: held(["LICENSE", "MIT"]), want: [{ words: "MIT License", path: "LICENSE" }] },
    { name: "one that has the word in its name", statistics: held(["UNLICENSE", "Unlicense"]), want: [{ words: "Unlicense", path: "UNLICENSE" }] },
    { name: "a text that isn't known", statistics: held(["LICENSE"]), want: [{ words: "License not recognized", path: "LICENSE" }] },
    { name: "two files", statistics: held(["LICENSE-APACHE", "Apache-2.0"], ["LICENSE-MIT", "MIT"]), want: [{ words: "Apache-2.0 License", path: "LICENSE-APACHE" }, { words: "MIT License", path: "LICENSE-MIT" }] },
    { name: "two licenses in a file", statistics: held(["LICENSE", "Apache-2.0"], ["LICENSE", "MIT"]), want: [{ words: "Apache-2.0 and MIT Licenses", path: "LICENSE" }] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(licenseLines(c.statistics), c.want));
});

test("historyLength and tagStanding", async (t) => {
  const year = new Date().getFullYear(), monthOf = (date, options) => date.toLocaleDateString(undefined, { month: "long", ...options });
  const history = (commitCount, first) => ({ facts: { commitCount, firstCommitAt: first.toISOString() } });
  const cases = [
    { name: "a history that began this year", got: historyLength(history(1284, new Date(year, 0, 5, 12))), want: (1284).toLocaleString() + " commits since " + monthOf(new Date(year, 0, 5)) },
    { name: "one that began in another", got: historyLength(history(1, new Date(2019, 2, 3, 12))), want: "1 commit since " + monthOf(new Date(2019, 2, 3), { year: "numeric" }) },
    { name: "one that isn't known", got: historyLength({}), want: "" },
    { name: "the latest tag", got: tagStanding({ facts: { latestTag: { name: "v0.0.2", createdAt: new Date().toISOString() } } }), want: { title: "v0.0.2", note: "The latest tag, just now" } },
    { name: "no tag", got: tagStanding({ facts: {} }), want: null },
    { name: "tags that aren't known", got: tagStanding({}), want: null },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(c.got, c.want));
});

test("passwordMade", async (t) => {
  const until = "2026-12-30T15:32:00Z";
  const cases = [
    { access: "read", want: "It clones and pulls this repository alone" },
    { access: "write", want: "It clones, pulls and pushes this repository alone" },
  ];
  for (const { access, want } of cases) await t.test(access, () => assert.equal(passwordMade(access, until), `Copy it now: nothing shows it again. ${want}, until ${clock(until)}.`));
});
