// Tests of what a repository's settings say of the rules that main holds (lib/sentences/merging.js): what a merge into main
// needs, and when Cobranch archives a branch. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { archiveWords, mainAsks, mergeWords } from "../public/assets/lib/sentences/merging.js";

const textOf = (parts) => parts && h("p", {}, ...parts).textContent;
// plain is what main asks for in a repository without a /cobranch.yaml, and atOnce the archive policy there.
const plain = { annotations: [], linkedIssue: false, linearHistory: false, resolvedThreads: true }, atOnce = { mergedAfterSeconds: 0 };
const reviews = (approvals, ...reviewers) => ({ reviews: { approvals, reviewers, requiresAIReview: false } });

test("what main asks for, in a few words, and in full", async (t) => {
  const cases = [
    { name: "a repository without a file", asks: "nothing but its merge queue", needs: "needs its review comments resolved, and goes through the merge queue. A cobranch.yaml on main can ask for checks, approvals and an issue too." },
    { name: "one check", rules: { annotations: ["test"] }, asks: "green checks", needs: "needs test to pass and its review comments resolved, and goes through the merge queue." },
    { name: "four checks, all named", rules: { annotations: ["a", "b", "c", "d"] }, asks: "green checks", needs: "needs a, b, c and d to pass and its review comments resolved, and goes through the merge queue." },
    { name: "five checks, the first three named", rules: { annotations: ["a", "b", "c", "d", "e"] }, asks: "green checks", needs: "needs a, b, c and 2 more checks to pass and its review comments resolved, and goes through the merge queue." },
    { name: "checks and an approval", rules: { annotations: ["test", "build"], ...reviews(1) }, asks: "green checks and one approval", needs: "needs test and build to pass, one approval and its review comments resolved, and goes through the merge queue." },
    { name: "someone's own approval", rules: reviews(0, "noa"), asks: "one approval", needs: "needs the approval of noa and its review comments resolved, and goes through the merge queue." },
    { name: "two approvals, two people's among them, and an issue", rules: { ...reviews(2, "noa", "scout"), linkedIssue: true }, asks: "two approvals and an issue", needs: "needs two approvals, the approval of noa and scout, an issue and its review comments resolved, and goes through the merge queue." },
    { name: "reviews that ask for nobody", rules: reviews(0), asks: "nothing but its merge queue", needs: "needs its review comments resolved, and goes through the merge queue." },
    { name: "comments that may stay open", rules: { resolvedThreads: false }, asks: "nothing but its merge queue", needs: "goes through the merge queue, and needs nothing else." },
  ];
  for (const { name, rules, asks, needs } of cases) {
    await t.test(name, () => assert.deepEqual([mainAsks({ ...plain, ...rules }), textOf(mergeWords({ ...plain, ...rules }, atOnce))], ["main asks for " + asks, "A merge into main " + needs]));
  }
  await t.test("a file that sets the archive alone is there, so nothing says what one can do", () => assert.equal(textOf(mergeWords(plain, {})), "A merge into main needs its review comments resolved, and goes through the merge queue."));
});

test("when a branch is archived, and who decides it", async (t) => {
  const day = 86400, decided = " cobranch.yaml on main decides both.";
  const cases = [
    { name: "without a file", policy: atOnce, want: "A branch that merged is archived at once." },
    { name: "without a policy, whose file doesn't parse", policy: undefined, want: null },
    { name: "at once, by a file that asks for a check", rules: { annotations: ["test"] }, policy: atOnce, want: "A branch that merged is archived at once." + decided },
    { name: "days later", policy: { mergedAfterSeconds: 3 * day }, want: "A branch that merged is archived 3 days later." + decided },
    { name: "hours later, and an idle one too", policy: { mergedAfterSeconds: 36 * 3600, inactiveAfterSeconds: 30 * day }, want: "A branch that merged is archived 36 hours later, and one that nothing happened on for 30 days is too." + decided },
    { name: "an idle one alone", policy: { inactiveAfterSeconds: day }, want: "A branch that merged stays, and one that nothing happened on for 1 day is archived." + decided },
    { name: "never", policy: {}, want: "A branch that merged stays." + decided },
  ];
  for (const { name, rules, policy, want } of cases) {
    await t.test(name, () => assert.equal(textOf(archiveWords({ ...plain, ...rules }, policy, h("a", {}, "cobranch.yaml"))), want));
  }
});
