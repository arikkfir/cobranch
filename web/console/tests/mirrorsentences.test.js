// Tests of what the Mirrors of a repository's settings say (lib/sentences/mirrors.js): how a mirror stands and why, what its
// syncs did and found, and what a sync overwrites. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./support/dom.js";
import { mirrorLine, mirrorStanding, planWords, remoteName, syncLines, syncStanding, syncTitle } from "../public/assets/lib/sentences/mirrors.js";

process.env.TZ = "UTC"; // the sentences say times where their reader is
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T18:00:00Z") });
const today = "2026-12-29T16:45:00Z", yesterday = "2026-12-28T09:00:00Z", older = "2026-12-12T09:00:00Z";
const mirror = (more) => ({ url: "https://git.example.com/acme/web.git", host: "git", username: "x-access-token", visibility: "private", onDrift: "repair", state: "active", sync: "in_sync", secretID: "s1", credentialGranted: true, publicationCleared: true, protection: "unverified", syncedAt: today, ...more });
const onGitHub = { host: "github", username: "x-access-token", secretID: undefined, protection: "enforced" };
const manager = { manages: true, orgName: "Acme", canGrant: false };

test("remoteName is an address without its scheme and user, and on GitHub without .git", () => {
  for (const [url, name] of [["https://github.com/acme/web.git", "github.com/acme/web"], ["https://github.com/acme/web", "github.com/acme/web"], ["https://git.example.com/acme/web.git", "git.example.com/acme/web.git"],
    ["ssh://git@codeberg.org/acme/web.git", "codeberg.org/acme/web.git"], ["https://noa@git.example.com:8443/web", "git.example.com:8443/web"]]) assert.equal(remoteName(url), name);
});

for (const [name, m, standing, line, viewer = manager] of [
  ["in step, on GitHub", mirror(onGitHub), "In step", "In step since 4:45 PM · GitHub refuses everyone’s pushes but Cobranch’s"],
  ["in step, on GitHub with its Actions on", mirror({ ...onGitHub, actionsEnabled: true }), "In step", "In step since 4:45 PM · GitHub Actions are on · GitHub refuses everyone’s pushes but Cobranch’s"],
  ["in step, on any host", mirror(), "In step", "In step since 4:45 PM · signs in as x-access-token · others may write there, and Cobranch puts it back"],
  ["in step, public, and pausing", mirror({ visibility: "public", onDrift: "pause", syncedAt: older }), "In step", "In step since Dec 12 · anyone reads it · signs in as x-access-token · pauses once someone else writes there"],
  ["waiting for its first sync's review", mirror({ state: "waiting", syncedAt: undefined }), "Waits for you", "Its first sync overwrites what is there: see what it changes"],
  ["the same, to a reader", mirror({ state: "waiting", syncedAt: undefined }), "Waits for a review", "Its first sync overwrites what is there", { ...manager, manages: false }],
  ["waiting after someone else wrote", mirror({ state: "waiting", syncedAt: yesterday }), "Waits for you", "Someone else wrote there: see what a sync puts back · last in step yesterday"],
  ["the same, to a reader", mirror({ state: "waiting", syncedAt: yesterday }), "Waits for a review", "Someone else wrote there · last in step yesterday", { ...manager, manages: false }],
  ["waiting for the publication check", mirror({ visibility: "public", publicationCleared: false, sync: "pending", syncedAt: undefined }), "Waits for a check", "Public: it syncs once a check of the repository is clean"],
  ["paused, public and unchecked", mirror({ visibility: "public", publicationCleared: false, state: "paused" }), "Paused", "Last in step at 4:45 PM · anyone reads it · puts back what others write"],
  ["paused, never synced", mirror({ state: "paused", onDrift: "pause", syncedAt: undefined }), "Paused", "Never in step yet · pauses once someone else writes there"],
  ["going away", mirror({ ...onGitHub, state: "deleting" }), "Going away", "Cobranch takes its rulesets off GitHub first"],
  ["a secret that it may not read, to who may let it", mirror({ credentialGranted: false }), "Failed", "It may not read its secret: let the mirror read MIRROR_TOKEN", { ...manager, canGrant: true, secretName: "MIRROR_TOKEN" }],
  ["the same, to who may let it but not see the secret's name", mirror({ credentialGranted: false }), "Failed", "It may not read its secret: let the mirror read it", { ...manager, canGrant: true, secretName: null }],
  ["the same, to anyone else", mirror({ credentialGranted: false }), "Failed", "It may not read its secret: someone who manages roles at Acme lets it"],
  ["a secret that was deleted", mirror({ credentialGranted: false, secretID: undefined }), "Failed", "Its secret was deleted: delete the mirror too, and add it again with another"],
  ["failed", mirror({ sync: "failed", syncReason: "The remote refused the push: 403 Forbidden.", syncedAt: yesterday }), "Failed", "The remote refused the push: 403 Forbidden · last in step yesterday"],
  ["failed and open to others", mirror({ ...onGitHub, sync: "failed", syncReason: "GitHub timed out.", protection: "broken", protectionReason: "Its ruleset is gone." }), "Failed", "GitHub timed out · last in step at 4:45 PM"],
  ["open to others", mirror({ ...onGitHub, protection: "broken", protectionReason: "Its ruleset is gone." }), "No longer read-only", "Its ruleset is gone · in step since 4:45 PM"],
  ["about to sync for the first time", mirror({ sync: "pending", syncedAt: undefined }), "Waits to sync", "Its first sync is on its way"],
  ["about to sync", mirror({ sync: "pending" }), "Waits to sync", "A sync is on its way · last in step at 4:45 PM"],
  ["syncing", mirror({ ...onGitHub, sync: "syncing", syncedAt: yesterday }), "Syncing", "Last in step yesterday · GitHub refuses everyone’s pushes but Cobranch’s"],
]) test("a mirror " + name + " stands so, and says why", () => {
  const [tone, glyph, words] = mirrorStanding(m, viewer.manages);
  assert.ok(tone && glyph);
  assert.deepEqual([words, mirrorLine(m, viewer)], [standing, line]);
});

const sync = (more) => ({ trigger: "push", result: "synced", createdCount: 0, movedCount: 0, deletedCount: 0, finishedAt: today, drift: [], ...more });
const expectedSHA = "9f27c1e".padEnd(40, "0"), foundSHA = "7a64e58".padEnd(40, "0"), main = "refs/heads/main", spike = "refs/heads/spike";

test("syncTitle says what made a sync due and when it ended, and syncStanding how", () => {
  assert.deepEqual([sync(), sync({ trigger: "reconcile" }), sync({ trigger: "request", finishedAt: yesterday }), sync({ trigger: "change", finishedAt: older })].map(syncTitle),
    ["A push, at 4:45 PM", "The scheduled check, at 4:45 PM", "Sync now, yesterday", "A change to the mirror, on Dec 12"]);
  assert.deepEqual(["synced", "failed", "waiting"].map((result) => syncStanding(sync({ result }))[2]), ["Synced", "Failed", "Waited"]);
});

for (const [name, s, lines] of [
  ["what it changed", sync({ createdCount: 14, movedCount: 1, deletedCount: 2 }), ["Created 14 refs, moved 1, deleted 2."]],
  ["one kind of change", sync({ movedCount: 1 }), ["Moved 1 ref."]],
  ["a ref put back", sync({ movedCount: 1, drift: [{ ref: main, expectedSHA, foundSHA }] }), ["Put back a ref someone else wrote: refs/heads/main was at 7a64e58, and is at 9f27c1e again."]],
  ["a deleted ref put back", sync({ createdCount: 1, drift: [{ ref: main, expectedSHA }] }), ["Put back a ref someone else wrote: refs/heads/main was deleted, and is at 9f27c1e again."]],
  ["a new ref taken away, beside what it changed", sync({ movedCount: 2, deletedCount: 1, drift: [{ ref: spike, foundSHA }] }), ["Moved 2 refs, deleted 1. Put back a ref someone else wrote: refs/heads/spike was new, and is gone again."]],
  ["several refs put back, a line each", sync({ movedCount: 1, deletedCount: 1, drift: [{ ref: main, expectedSHA, foundSHA }, { ref: spike, foundSHA }] }),
    ["Put back 2 refs someone else wrote.", "refs/heads/main was at 7a64e58, and is at 9f27c1e again", "refs/heads/spike was new, and is gone again"]],
  ["why it failed", sync({ result: "failed", reason: "The remote refused the push: 403 Forbidden." }), ["The remote refused the push: 403 Forbidden."]],
  ["why it failed, and what it found", sync({ result: "failed", reason: "GitHub timed out", drift: [{ ref: main, expectedSHA, foundSHA }] }), ["GitHub timed out. Found a ref someone else wrote: refs/heads/main was at 7a64e58 instead of 9f27c1e."]],
  ["that the first one waited", sync({ result: "waiting", reason: "Review what it overwrites." }), ["Its first sync waited for a review of what it overwrites."]],
  ["what it waited over", sync({ result: "waiting", reason: "Review it.", drift: [{ ref: main, expectedSHA }] }), ["Found a ref someone else wrote: refs/heads/main was deleted."]],
]) test("a past sync says " + name, () => assert.deepEqual(syncLines(s), lines));

test("a plan shows what it overwrites and deletes first, twelve of it, and counts the rest", () => {
  const create = (i) => ({ ref: "refs/heads/b" + i, action: "create", toSHA: expectedSHA }), move = { ref: main, action: "move", fromSHA: expectedSHA, toSHA: foundSHA }, drop = (i) => ({ ref: spike + i, action: "delete", fromSHA: foundSHA });
  const words = (changes) => planWords({ changes });
  assert.deepEqual(words([create(1), drop(1), move]).shown.map((c) => [c.ref, c.words, c.standing[2]]), [[main, "9f27c1e becomes 7a64e58", "Overwritten"], [spike + "1", "It is at 7a64e58", "Deleted"], ["refs/heads/b1", "At 9f27c1e", "Created"]]);
  assert.equal(words([create(1), move]).rest, null);
  const many = (count, of) => Array.from({ length: count }, (_, i) => of(i));
  assert.equal(words(many(12, create)).rest, null);
  assert.equal(words(many(13, create)).rest, "And 1 more ref, created.");
  assert.equal(words([move, ...many(29, create)]).rest, "And 18 more refs, all created.");
  assert.equal(words([...many(14, drop), ...many(3, create)]).rest, "And 5 more refs, 2 deleted and 3 created.");
});
