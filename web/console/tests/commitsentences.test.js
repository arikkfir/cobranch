// Tests of what a commit's page says (lib/sentences/commit.js), a table for each of its sentences. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { branchOf, cameWith, commitOpening, commitStops, messageOf, peopleOf } from "../public/assets/lib/sentences/commit.js";

const now = new Date(2026, 11, 30, 18, 0), today = (hours, minutes = 0) => new Date(2026, 11, 30, hours, minutes).toISOString();
const clock = (hours, minutes = 0) => new Date(2026, 11, 30, hours, minutes).toLocaleTimeString(undefined, { timeStyle: "short" });
const noa = { id: "p1", displayName: "Noa Levi", username: "noa" }, dana = { id: "p2", displayName: "Dana Paz", username: "dana" }, builder = { id: "p3", displayName: "Builder", kind: "agent" }, avi = { id: "p4", displayName: "Avi Bar", username: "avi" };
const wrote = (principal, at, email = principal.id + "@acme.test") => ({ name: principal.displayName, email, at, principal });
const live = { id: "b1", number: 419, name: "keys", archived: false, issues: [] }, archived = { ...live, archived: true }, main = { id: "b0", number: 1, name: "main", archived: false, issues: [] };
const check = (status, startedAt = today(16), completedAt = today(16, 4)) => ({ status, startedAt, completedAt: ["failed", "successful"].includes(status) ? completedAt : undefined });
const review = (reviewer, state, submittedAt = today(17)) => ({ reviewer, state, submittedAt });
// commitOf is a commit that Builder wrote and pushed to #419, with extra in place of what it has.
const commitOf = (extra = {}) => ({ message: "fix(keys): compare hashes in constant time", author: wrote(builder, today(15, 37)), committer: wrote(builder, today(15, 37)), annotations: [], reviews: [], branch: live,
  push: { pusher: builder, transport: "https", at: today(15, 40), branches: ["keys"] }, ...extra });
const merged = (extra = {}) => ({ branch: archived, landing: { at: today(16, 44), by: noa, commitSHA: "m1", branch: archived, commitCount: 5, approvals: [], ...extra } });
const pushedToMain = { branch: main, push: { pusher: noa, transport: "ssh", at: today(16), branches: ["main"] }, landing: { at: today(16), by: noa, commitSHA: "c1", commitCount: 1, approvals: [] } };
// mergeCommit is the commit that Noa's merge of a branch made in main, once that branch was deleted for good.
const mergeCommit = { ...pushedToMain, author: wrote(noa, today(16)), committer: wrote(noa, today(16)), push: { ...pushedToMain.push, transport: "api" } };

test("the branch a commit belongs to", async (t) => {
  const other = { ...live, id: "b2", number: 420 };
  const cases = [
    { name: "the one it is on", c: commitOf(), want: 419 },
    { name: "the one it came to main with, over the one it was pushed to first", c: commitOf(merged({ branch: other })), want: 420 },
    { name: "none, in main with a push that doesn't tell with which branch", c: commitOf(merged({ branch: undefined })), want: undefined },
    { name: "none, pushed to main itself", c: commitOf(pushedToMain), want: undefined },
    { name: "none, pushed with a tag alone", c: commitOf({ branch: undefined }), want: undefined },
  ];
  for (const { name, c, want } of cases) await t.test(name, () => assert.equal(branchOf(c)?.number, want));
});

test("what the page opens with", async (t) => {
  const cases = [
    { name: "on its way to main", c: commitOf(), want: "Compare hashes in constant time. Builder wrote it and it isn’t in main yet." },
    { name: "in main", c: commitOf(merged()), want: "Compare hashes in constant time. Builder wrote it and it is in main." },
    { name: "its branch archived without it", c: commitOf({ branch: archived }), want: "Compare hashes in constant time. Builder wrote it and it isn’t in main." },
    { name: "with no branch", c: commitOf({ branch: undefined }), want: "Compare hashes in constant time. Builder wrote it and it isn’t in main." },
    { name: "a title that ends by itself, by somebody no account holds", c: commitOf({ message: "Why not?", author: { name: "Rui", email: "rui@x.test", at: today(12) } }), want: "Why not? Rui wrote it and it isn’t in main yet." },
    { name: "without a message", c: commitOf({ message: "" }), want: "A commit without a message. Builder wrote it and it isn’t in main yet." },
  ];
  for (const { name, c, want } of cases) {
    await t.test(name, () => {
      const { lead, rest, end } = commitOpening(c);
      assert.equal(lead + " " + (rest + "main" + end).replace(/ wrote it .*, and/, " wrote it and"), want);
    });
  }
});

test("how far a commit got", async (t) => {
  const stopOf = (word, c, options) => { const { state, glyph, says, note } = commitStops(c, { now, ...options }).find((stop) => stop.word === word); return [state, note, glyph, says].filter(Boolean); };
  const cases = [
    { stop: "Written", name: "today", c: commitOf(), want: ["done", "By Builder, at " + clock(15, 37), "git-commit-horizontal"] },
    { stop: "Pushed", name: "to a branch", c: commitOf(), want: ["done", "To #419 at " + clock(15, 40), "send"] },
    { stop: "Pushed", name: "to main", c: commitOf(pushedToMain), want: ["done", "To main at " + clock(16), "send"] },
    { stop: "Pushed", name: "to a branch the API no longer tells of", c: commitOf({ branch: undefined }), want: ["done", "To keys at " + clock(15, 40), "send"] },
    { stop: "Pushed", name: "with no branch", c: commitOf({ branch: undefined, push: { transport: "https", at: today(9), branches: [] } }), want: ["done", "With no branch, at " + clock(9), "send"] },
    { stop: "Pushed", name: "to what a server of the release before doesn't say", c: commitOf({ branch: undefined, push: { transport: "https", at: today(9) } }), want: ["done", "With no branch, at " + clock(9), "send"] },
    { stop: "Checked", name: "by nothing", c: commitOf(), want: ["next", "No checks", "minus"] },
    { stop: "Checked", name: "all passed", c: commitOf({ annotations: [check("successful"), check("successful", today(16, 1), today(16, 3))] }), want: ["done", "2 of 2 passed in 4 min"] },
    { stop: "Checked", name: "in seconds", c: commitOf({ annotations: [check("successful", today(16), new Date(Date.parse(today(16)) + 40_000).toISOString())] }), want: ["done", "1 of 1 passed in 40 s"] },
    { stop: "Checked", name: "in close to a minute", c: commitOf({ annotations: [check("successful", today(16), new Date(Date.parse(today(16)) + 59_700).toISOString())] }), want: ["done", "1 of 1 passed in 1 min"] },
    { stop: "Checked", name: "in hours", c: commitOf({ annotations: [check("successful", today(14), today(15, 20))] }), want: ["done", "1 of 1 passed in 1 h 20 min"] },
    { stop: "Checked", name: "one failed while another runs", c: commitOf({ annotations: [check("successful"), check("failed"), check("in_progress")] }), want: ["failed", "1 of 3 failed"] },
    { stop: "Checked", name: "one runs", c: commitOf({ annotations: [check("successful"), check("in_progress"), check("pending")] }), want: ["now", "1 of 3 passed, 1 is running"] },
    { stop: "Checked", name: "two wait", c: commitOf({ annotations: [check("successful"), check("pending"), check("pending")] }), want: ["now", "1 of 3 passed, 2 are waiting", "clock"] },
    { stop: "Reviewed", name: "by nobody", c: commitOf(), want: ["next", "Nobody reviewed it"] },
    { stop: "Reviewed", name: "approved", c: commitOf({ reviews: [review(noa, "approved"), review(dana, "neutral")] }), want: ["done", "Noa Levi approved it", "eye"] },
    { stop: "Reviewed", name: "changes asked for, on a branch that may still merge", c: commitOf({ reviews: [review(noa, "changes_requested"), review(dana, "approved")] }), want: ["needs-you", "Noa Levi asked for changes", "eye", "Waits for changes"] },
    { stop: "Reviewed", name: "changes asked for, in main since", c: commitOf({ ...merged(), reviews: [review(noa, "changes_requested")] }), want: ["done", "Noa Levi asked for changes", "eye"] },
    { stop: "Reviewed", name: "changes asked for, then approved by the same reviewer", c: commitOf({ reviews: [review(noa, "changes_requested", today(16)), review(noa, "approved", today(17))] }), want: ["done", "Noa Levi approved it", "eye"] },
    { stop: "Reviewed", name: "commented on alone", c: commitOf({ reviews: [review(noa, "neutral"), review(null, "neutral")] }), want: ["done", "Noa Levi and Someone since gone commented on it", "eye"] },
    { stop: "Reviewed", name: "by four", c: commitOf({ reviews: [noa, dana, builder, avi].map((by) => review(by, "approved")) }), want: ["done", "Noa Levi, Dana Paz and 2 others approved it", "eye"] },
    { stop: "Reviewed", name: "with a branch that isn't known", c: commitOf(merged({ branch: undefined, approvals: [{ by: dana, at: today(16, 30) }] })), want: ["done", "Dana Paz approved it", "eye"] },
    { stop: "Reviewed", name: "with its branch", c: commitOf(merged({ approvals: [{ by: dana, at: today(16, 30) }] })), want: ["done", "Dana Paz approved #419", "eye"] },
    { stop: "In main", name: "not yet", c: commitOf(), want: ["next", "#419 isn’t merged yet"] },
    { stop: "In main", name: "merged", c: commitOf(merged()), want: ["done", "Merged with #419 at " + clock(16, 44), "git-merge"] },
    { stop: "In main", name: "and live", c: commitOf(merged({ liveSince: today(16, 50) })), want: ["live", "Merged with #419 at " + clock(16, 44) + ", live since " + clock(16, 50), "git-merge"] },
    { stop: "In main", name: "pushed there", c: commitOf(pushedToMain), want: ["done", "Pushed at " + clock(16), "git-merge"] },
    { stop: "In main", name: "with a branch that isn't known", c: commitOf({ ...merged({ branch: undefined }), push: { transport: "https", at: today(15, 40) } }), want: ["done", "Merged at " + clock(16, 44), "git-merge"] },
    { stop: "In main", name: "made by a merge of a branch that isn't known", c: commitOf(mergeCommit), want: ["done", "Merged at " + clock(16), "git-merge"] },
    { stop: "In main", name: "its branch merged without it", c: commitOf({ branch: archived }), options: { isBranchMerged: true }, want: ["next", "#419 merged without it", "minus"] },
    { stop: "In main", name: "its branch archived", c: commitOf({ branch: archived }), options: { isBranchMerged: false }, want: ["next", "#419 was archived without a merge", "minus"] },
    { stop: "In main", name: "its branch archived, how isn't known", c: commitOf({ branch: archived }), want: ["next", "#419 is archived", "minus"] },
    { stop: "In main", name: "with no branch", c: commitOf({ branch: undefined }), want: ["next", "Not in main"] },
  ];
  for (const { stop, name, c, options, want } of cases) await t.test(stop + ": " + name, () => assert.deepEqual(stopOf(stop, c, options), want));
});

test("its message", async (t) => {
  const long = "A plain comparison of two hashes leaks, through timing,", rest = "how many of their bytes match.";
  const cases = [
    { name: "a title alone", message: "Say why\n", want: { title: "Say why", body: "" } },
    { name: "a paragraph broken for its width, on one line", message: "Say why\n\n" + long + "\n" + rest + "\n\nTest both.", want: { title: "Say why", body: long + " " + rest + "\n\nTest both." } },
    { name: "short lines and a list as they are", message: "Say why\n\nOne\nTwo\n\n- " + long + "\n- " + rest, want: { title: "Say why", body: "One\nTwo\n\n- " + long + "\n- " + rest } },
    { name: "trailers on lines of their own, without its co-authors", message: "Say why\n\n" + long + "\nFixes: KFIRS-1\nCo-authored-by: Dana Paz <dana@acme.test>\nSession: 7", want: { title: "Say why", body: long + "\nFixes: KFIRS-1\nSession: 7" } },
    { name: "none", message: "", want: { title: "", body: "" } },
  ];
  for (const { name, message, want } of cases) await t.test(name, () => assert.deepEqual(messageOf({ message }), want));
});

test("who is behind it", async (t) => {
  const said = ({ person, did, when }) => `${person.principal?.displayName ?? person.name} ${did}${when ? ", " + when : ""}`;
  const cases = [
    { name: "one who did it all", c: commitOf(), want: ["Builder wrote it and pushed it over HTTPS, " + clock(15, 40)] },
    { name: "and who merged it", c: commitOf(merged()), want: ["Builder wrote it and pushed it over HTTPS, " + clock(15, 40), "Noa Levi merged #419, " + clock(16, 44)] },
    { name: "and who merged it, with a branch that isn't known", c: commitOf(merged({ branch: undefined })), want: ["Builder wrote it and pushed it over HTTPS, " + clock(15, 40), "Noa Levi merged it, " + clock(16, 44)] },
    { name: "who made it by merging a branch that isn't known", c: commitOf(mergeCommit), want: ["Noa Levi wrote it, pushed it through the API and merged it, " + clock(16)] },
    { name: "nobody merged what was pushed to main itself", c: commitOf(pushedToMain), want: ["Builder wrote it, " + clock(15, 37), "Noa Levi pushed it over SSH, " + clock(16)] },
    { name: "each a step", c: commitOf({ author: wrote(dana, today(14)), push: { pusher: noa, transport: "ssh", at: today(16), branches: ["keys"] } }), want: ["Dana Paz wrote it, " + clock(14), "Builder committed it, " + clock(15, 37), "Noa Levi pushed it over SSH, " + clock(16)] },
    { name: "with co-authors, once each", c: commitOf({ message: "Say why\n\nCo-authored-by: Rui <rui@x.test>\nCo-Authored-By: Rui <RUI@x.test>\nCo-authored-by: Builder <p3@acme.test>" }), want: ["Builder wrote it and pushed it over HTTPS, " + clock(15, 40), "Rui wrote it too"] },
    { name: "yesterday", c: commitOf({ push: { transport: "api", at: new Date(2026, 11, 29, 9).toISOString(), branches: ["keys"] } }), want: ["Builder wrote it, " + clock(15, 37), "Someone since gone pushed it through the API, Yesterday"] },
  ];
  for (const { name, c, want } of cases) await t.test(name, () => assert.deepEqual(peopleOf(c, now).map(said), want));
});

test("what it came with", async (t) => {
  const cases = [
    { name: "a branch that merged", c: commitOf(merged()), b: archived, want: "merged at " + clock(16, 44) },
    { name: "one that didn't yet", c: commitOf(), b: live, want: "not merged yet" },
    { name: "one that is gone", c: commitOf({ branch: archived }), b: archived, want: "archived" },
    { name: "one that may have brought it to main", c: commitOf(merged({ branch: undefined })), b: live, want: null },
  ];
  for (const { name, c, b, want } of cases) await t.test(name, () => assert.equal(cameWith(c, b, now), want));
});
