// Tests of what the lists of repositories say (lib/sentences/repositories.js): how each one's main stands and how much of
// it moves, what all of them come to, and what the home says first. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { branchCounts, mainStanding, moreBranches, movement, noneMatches, publicStanding, repositoriesStanding, visitorNote, welcome } from "../public/assets/lib/sentences/repositories.js";

const hour = 3600 * 1000, day = 24 * hour;
const ago = (millis) => new Date(Date.now() - millis).toISOString();

test("mainStanding", async (t) => {
  const production = [{ id: "production" }], commit = "e41b6a2";
  const cases = [
    { name: "live", main: { state: "live", commit, environments: production, liveSince: ago(hour) }, want: ["success", "Live 1 h ago"] },
    { name: "live since nobody knows when", main: { state: "live", commit, environments: production }, want: ["success", "Live"] },
    { name: "live, while its checks fail", main: { state: "live", commit, environments: production }, checks: "failing", want: ["danger", "Checks fail"] },
    { name: "live, while its checks run", main: { state: "live", commit, environments: production }, checks: "running", want: ["info", "Checks run"] },
    { name: "a failed delivery, whatever its checks say", main: { state: "failed", commit, environments: production }, checks: "failing", want: ["danger", "Delivery failed"] },
    { name: "unhealthy", main: { state: "unhealthy", commit, environments: production }, checks: "passing", want: ["danger", "Unhealthy"] },
    { name: "delivering", main: { state: "delivering", commit, environments: production }, checks: "running", want: ["info", "Delivering"] },
    { name: "delivered nowhere, its checks pass", main: { state: "undelivered", commit, environments: [] }, checks: "passing", want: ["success", "Checks pass"] },
    { name: "delivered nowhere", main: { state: "undelivered", commit, environments: [] }, checks: "none", want: ["neutral", "Not delivered"] },
    { name: "before its first delivery", main: { state: "undelivered", commit, environments: production }, want: ["neutral", "Not delivered yet"] },
    { name: "empty", main: { state: "undelivered", environments: [] }, want: ["neutral", "No commits yet"] },
  ];
  for (const { name, main, checks, want } of cases) {
    await t.test(name, () => { const { tone, words } = mainStanding({ main }, checks); assert.deepEqual([tone, words], want); });
  }
});

test("movement", async (t) => {
  const old = new Date(Date.now() - 90 * day);
  const cases = [
    { name: "some move", branches: { movingCount: 7, needsViewerCount: 0 }, want: { moving: "7 moving" } },
    { name: "two of them wait for the viewer", branches: { movingCount: 7, needsViewerCount: 2 }, want: { moving: "7 moving,", waits: "2 wait for you" } },
    { name: "to a visitor, whom none waits for", branches: { movingCount: 1 }, want: { moving: "1 moving" } },
    { name: "none moves, and one waits", branches: { movingCount: 0, needsViewerCount: 1 }, pushedAt: ago(15 * day), want: { moving: "Quiet for 2 weeks,", waits: "1 waits for you" } },
    { name: "none moves, pushed to this week", branches: { movingCount: 0 }, pushedAt: ago(2 * hour), want: { moving: "Pushed 2 h ago" } },
    { name: "quiet for a week", branches: { movingCount: 0 }, pushedAt: ago(7 * day), want: { moving: "Quiet for 1 week" } },
    { name: "quiet for months", branches: { movingCount: 0 }, pushedAt: old.toISOString(), want: { moving: "Quiet since " + old.toLocaleDateString(undefined, { dateStyle: "medium" }) } },
    { name: "never pushed to", branches: { movingCount: 0 }, want: { moving: "Nothing pushed yet" } },
  ];
  for (const { name, branches, pushedAt, want } of cases) await t.test(name, () => assert.deepEqual(movement({ branches }, pushedAt), want));
});

test("branchCounts", async (t) => {
  const cases = [
    { name: "some ready", openCount: 12, ready: 3, pushedAt: ago(hour), want: "12 open branches, 3 ready; pushed 1 h ago" },
    { name: "one, none ready", openCount: 1, ready: 0, pushedAt: ago(hour), want: "1 open branch; pushed 1 h ago" },
    { name: "none, never pushed to", openCount: 0, want: "No open branch; nothing pushed yet" },
  ];
  for (const { name, openCount, ready, pushedAt, want } of cases) await t.test(name, () => assert.equal(branchCounts({ branches: { openCount } }, ready, pushedAt), want));
});

test("moreBranches", () => assert.deepEqual([moreBranches(4, "Review", false), moreBranches(4, "Review", true)], ["4 more at Review", "At least 4 more at Review"]));

test("repositoriesStanding", async (t) => {
  const cases = [
    { counts: [6, 4, 2], want: ["Six repositories. Four are moving, and", "two wait for you.", true] }, { counts: [6, 1, 1], want: ["Six repositories. One is moving, and", "one waits for you.", true] },
    { counts: [14, 4, 0], want: ["14 repositories.", "Four are moving.", undefined] }, { counts: [6, 0, 0], want: ["Six repositories.", "None is moving.", undefined] },
    { counts: [1, 1, 1], want: ["One repository. It is moving, and", "it waits for you.", true] }, { counts: [1, 0, 0], want: ["One repository.", "It is quiet.", undefined] },
  ];
  for (const { counts, want } of cases) {
    await t.test(counts.join(", "), () => { const { now, rest, waits } = repositoriesStanding(...counts); assert.deepEqual([now, rest, waits], want); });
  }
});

test("publicStanding", () => assert.deepEqual([[3, 2], [1, 0], [0, 0]].map((counts) => Object.values(publicStanding("Acme", ...counts)).join(" ")),
  ["Acme has three public repositories. Two are moving.", "Acme has one public repository. It is quiet.", "Acme has no public repository yet. Its members see the rest once they sign in."]));

test("noneMatches", () => assert.deepEqual([noneMatches("", "zebra"), noneMatches("moving", "zebra"), noneMatches("moving", ""), noneMatches("needs", ""), noneMatches("quiet", "")],
  ["None has “zebra” in its name or in what it says of itself.", "None that moves has “zebra” in its name or in what it says of itself.", "Nobody pushed to a branch in the last 7 days.", "No branch waits for you.", "A branch moves in each of them."]));

test("welcome", async (t) => {
  const noa = { displayName: "Noa Levi" }, member = { isMember: true, isOpen: true, isWhole: true };
  const cases = [
    { name: "signed out", me: null, on: { isOpen: true }, want: "Cobranch hosts code, runs its jobs and delivers what merges. People and agents work on the same branches. This is what they build in the open." },
    { name: "signed out, with nothing public", me: null, on: { isOpen: false }, want: "Cobranch hosts code, runs its jobs and delivers what merges. People and agents work on the same branches." },
    { name: "in no organization", me: noa, on: { isOpen: true }, want: "Welcome, Noa. You are in no organization yet. Start one or ask to join one. Until then you read what is public, like anyone." },
    { name: "in no organization, where nothing may be public", me: noa, on: { isOpen: false }, want: "Welcome, Noa. You are in no organization yet. Start one or ask to join one." },
    { name: "a member, nothing waits", me: noa, on: { ...member, needCount: 0 }, want: "Welcome back, Noa. Nothing waits for you." },
    { name: "a member, one waits", me: noa, on: { ...member, needCount: 1 }, want: "Welcome back, Noa. One branch waits for you." },
    { name: "a member of more than the page has, some wait", me: noa, on: { ...member, isWhole: false, needCount: 3 }, want: "Welcome back, Noa. At least three branches wait for you." },
    { name: "a member of more than the page has, none waits", me: noa, on: { ...member, isWhole: false, needCount: 0 }, want: "Welcome back, Noa. Nothing waits for you in what was pushed to last." },
  ];
  for (const { name, me, on, want } of cases) await t.test(name, () => { const { now, rest } = welcome(me, on); assert.equal(now + " " + rest, want); });
});

test("visitorNote offers a visitor nothing but to read, signed in or not", () => assert.deepEqual([null, { displayName: "Noa" }].map((me) => visitorNote(me).split(". ")[1]),
  ["Members sign in to push, review, comment or ask.", "To push, review, comment or ask, join their organization."]));
test("visitorNote tells whoever is signed in which organization they visit", () => assert.deepEqual([null, { displayName: "Noa" }].map((me) => /^You are visiting Acme\. .* join it\.$/.test(visitorNote(me, "Acme"))), [false, true]));
