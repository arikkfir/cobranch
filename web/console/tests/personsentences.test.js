// Tests of what a person's page says (lib/sentences/person.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { branchStanding, commitsBrought, issueStanding, movingTitle, nothingMoving, rolesHeld, waitingBranches } from "../public/assets/lib/sentences/person.js";

const inOrganization = (name, ...roles) => ({ name, roles: roles.map((role) => ({ name: role })) });

test("rolesHeld", async (t) => {
  const cases = [
    { name: "one role", organizations: [inOrganization("Acme", "Developer")], want: "A Developer in Acme." },
    { name: "one that starts with a vowel", organizations: [inOrganization("Acme", "Owner")], want: "An Owner in Acme." },
    { name: "several organizations", organizations: [inOrganization("Acme", "Developer"), inOrganization("Orchard", "Admin")], want: "A Developer in Acme and an Admin in Orchard." },
    { name: "several roles in one", organizations: [inOrganization("Acme", "Developer", "Auditor")], want: "A Developer and an Auditor in Acme." },
    { name: "no role", organizations: [inOrganization("Acme")], want: "A member of Acme." },
    { name: "no organization", organizations: [], want: "" },
  ];
  for (const { name, organizations, want } of cases) await t.test(name, () => assert.equal(rolesHeld(organizations), want));
});

test("waitingBranches", async (t) => {
  const cases = [
    { name: "one review", count: 1, needs: ["review"], want: "One branch of Noa’s waits for your review." },
    { name: "several reviews", count: 3, needs: ["review", "review"], want: "Three of Noa’s branches wait for your review." },
    { name: "one merge", count: 1, needs: ["merge"], want: "One branch of Noa’s waits for you to merge it." },
    { name: "several merges", count: 2, needs: ["merge", "merge"], want: "Two of Noa’s branches wait for you to merge them." },
    { name: "a review and a merge", count: 2, needs: ["review", "merge"], want: "Two of Noa’s branches wait for you." },
    { name: "none among those that show", count: 1, needs: [], want: "One branch of Noa’s waits for you." },
  ];
  for (const { name, count, needs, want } of cases) await t.test(name, () => assert.equal(waitingBranches("Noa Levi", count, needs), want));
});

test("what somebody has moving, theirs and the viewer's", () => {
  assert.deepEqual([movingTitle("Noa Levi", false), movingTitle("Noa Levi", true)], ["What Noa has moving", "What you have moving"]);
  assert.deepEqual(nothingMoving("Noa Levi", false, true), ["Nothing of Noa’s is moving", "No branch of Noa’s was pushed to in the last 7 days, and no open issue is assigned to Noa."]);
  assert.deepEqual(nothingMoving("Noa Levi", true, true), ["Nothing of yours is moving", "No branch of yours was pushed to in the last 7 days, and no open issue is assigned to you."]);
  assert.deepEqual(nothingMoving("Noa Levi", false, false)[1], "No branch of Noa’s was pushed to in the last 7 days.");
});

test("branchStanding", async (t) => {
  const reviewer = { kind: "reviewer", name: "dana", met: false }, builder = { displayName: "Builder" };
  const cases = [
    { name: "one that asks for the viewer's review", need: "review", stops: { at: "review", review: { state: "waiting" } }, want: ["warning", "Review", "asks for your review"] },
    { name: "one that the viewer may merge", need: "merge", stops: { at: "queue", queue: { state: "waiting" } }, want: ["warning", "Merge", "is ready for you to merge"] },
    { name: "one that brings nothing yet", stops: { at: "push", push: { state: "not_started" } }, want: ["neutral", "Push", "no commits ahead of main"] },
    { name: "one whose checks run", stops: { at: "checks", checks: { state: "running", requiredPassedCount: 1, requiredCount: 2 } }, want: ["info", "Checks", "checks running, 1 of 2"] },
    { name: "one whose check failed, by its name", stops: { at: "checks", checks: { state: "failed", failedNames: ["Lint"] } }, want: ["danger", "Checks", "Lint failed"] },
    { name: "one of which several failed", stops: { at: "checks", checks: { state: "failed", failedNames: ["Lint", "Test"] } }, want: ["danger", "Checks", "2 checks failed"] },
    { name: "one that waits for a preview", stops: { at: "preview", preview: { state: "running" } }, want: ["info", "Preview", "its preview is on its way"] },
    { name: "one that waits for a review", stops: { at: "review", review: { state: "waiting", approvalCount: 0, requiredCount: 1 } }, want: ["warning", "Review", "needs a review"] },
    { name: "one that waits for a reviewer whom its base names", checks: [{ ...reviewer, name: "rosa", met: true }, reviewer], stops: { at: "review", review: { state: "waiting" } }, want: ["warning", "Review", "waits for @dana’s review"] },
    { name: "one that an agent reads, by its name", stops: { at: "review", review: { state: "running", by: builder } }, want: ["ai", "Review", "Builder is reading it"] },
    { name: "one with changes requested of it", checks: [reviewer], stops: { at: "review", review: { state: "failed" } }, want: ["danger", "Review", "changes requested"] },
    { name: "one that the queue took out, for who may merge it", need: "merge", stops: { at: "queue", queue: { state: "failed" } }, want: ["danger", "Taken out", "taken out of the merge queue"] },
    { name: "one that nobody merges yet", stops: { at: "queue", queue: { state: "waiting" } }, want: ["success", "Ready", "every requirement is met"] },
    { name: "one at the queue, to a visitor, whom the API tells nothing of it", stops: { at: "queue" }, want: ["success", "Ready", "every requirement is met"] },
    { name: "the first in the queue", stops: { at: "queue", queue: { state: "running", position: 1 } }, want: ["info", "In queue", "first in the merge queue"] },
    { name: "one further back", stops: { at: "queue", queue: { state: "running", position: 3 } }, want: ["info", "In queue", "3rd in the merge queue"] },
    { name: "one that joins it", stops: { at: "queue", queue: { state: "running" } }, want: ["info", "In queue", "joining the merge queue"] },
    { name: "one that it took out", stops: { at: "queue", queue: { state: "failed" } }, want: ["danger", "Taken out", "taken out of the merge queue"] },
  ];
  for (const { name, stops, checks, need, want } of cases) {
    await t.test(name, () => { const { tone, word, says } = branchStanding({ stops, checks }, need); assert.deepEqual([tone, word, says], want); });
  }
});

test("commitsBrought", async (t) => {
  const cases = [
    { name: "some", stops: { push: { commitCount: 2 }, queue: { state: "waiting" } }, want: "2 commits" }, { name: "one", stops: { push: { commitCount: 1 } }, want: "1 commit" },
    { name: "not worked out yet", stops: { push: { state: "running" } }, want: "" }, { name: "in the queue", stops: { push: { commitCount: 2 }, queue: { state: "running" } }, want: "" },
  ];
  for (const { name, stops, want } of cases) await t.test(name, () => assert.equal(commitsBrought(stops), want));
});

test("issueStanding", async (t) => {
  const cases = [
    { status: { tone: "info", word: "In progress" }, want: "An issue of Noa’s, in progress" }, { status: { tone: "neutral", word: "Todo" }, want: "An issue of Noa’s, to do" },
    { status: { tone: "neutral", word: "Backlog" }, isViewer: true, want: "An issue of yours, in the backlog" },
  ];
  for (const { status, isViewer = false, want } of cases) {
    await t.test(status.word, () => { const { tone, word, says } = issueStanding(status, "Noa Levi", isViewer); assert.deepEqual([{ tone, word }, says], [status, want]); });
  }
});
