// Tests of what an organization's Activity says (lib/sentences/activity.js), a table for each of its sentences. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import "./support/dom.js";
import { activityNow, deedOf, reasonOf } from "../public/assets/lib/sentences/activity.js";

mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 30, 15) });
// each runs a test per case of cases: what says answers of it is its want.
const each = (name, cases, says) => test(name, async (t) => {
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(says(c), c.want));
});
const at = (day, hours, minutes = 0) => new Date(2026, 11, day, hours, minutes).toISOString();
const time = (hours, minutes = 0) => new Date(2026, 11, 30, hours, minutes).toLocaleTimeString(undefined, { timeStyle: "short" });

// did is an event of kind, today at ten unless more says when, and delivery one of an environment.
const did = (kind, more = {}) => ({ kind, at: at(30, 10), ...more });
const delivery = (state, more = {}) => did("delivered", { sha: "a".repeat(40), delivery: { kind: "deliver", state, environmentBranch: "main", ...more } });
const merged = (...branches) => did("merged", { mergedHeads: branches.map((branch) => ({ branch })) }), [push, review, stopped] = [did("pushed"), did("reviewed"), did("mirror_failed")];
each("activityNow", [
  { name: "of an organization where nothing happened", events: [], want: ["Nothing has happened yet.", "Pushes, reviews, merges and deliveries show here, day by day.", false] },
  { name: "of a day with nothing in it, after yesterday", events: [did("pushed", { at: at(29, 18, 50) })], want: ["Nothing happened today.", "The last thing was yesterday at " + time(18, 50) + ".", false] },
  { name: "of one after a quiet week", events: [did("pushed", { at: at(20, 9) })], want: ["Nothing happened today.", "The last thing was on Dec 20.", false] },
  { name: "of merges and deliveries", events: [merged("a", "b"), merged("c"), delivery("succeeded"), push], want: ["Three branches merged today, and one delivery went out.", "", false] },
  { name: "of a merge that names no branch", events: [did("merged")], want: ["One branch merged today.", "", false] },
  { name: "of a merge and a delivery that failed", events: [merged("a"), delivery("failed")], want: ["One branch merged today.", "One delivery failed.", true] },
  { name: "of deliveries, one more of which failed, and a mirror that stopped", events: [delivery("succeeded"), delivery("succeeded"), delivery("failed"), stopped], want: ["Two deliveries went out today.", "One more failed and one mirror stopped.", true] },
  { name: "of a teardown, which delivers nothing", events: [delivery("succeeded", { kind: "teardown" }), push], want: ["Nothing merged today.", "One push so far.", false] },
  { name: "of pushes and reviews alone", events: [push, push, review], want: ["Nothing merged today.", "Two pushes and one review so far.", false] },
  { name: "of what is none of those", events: [did("created")], want: ["Nothing merged today.", "", false] },
  { name: "of a day whose morning isn't read", events: [merged("a"), did("pushed", { at: at(30, 9, 5) })], hasMore: true, want: ["One branch merged since " + time(9, 5) + ".", "", false] },
  { name: "of a day that is read whole, with more before it", events: [merged("a"), did("pushed", { at: at(29, 9) })], hasMore: true, want: ["One branch merged today.", "", false] },
], ({ events, hasMore = false }) => activityNow(events, hasMore));

// said is an event's deed as its row reads, with what it names in brackets after the kind of thing that is.
const said = (event) => deedOf(event).map((part) => (typeof part === "string" ? part : Object.entries(part).map(([kind, name]) => "[" + kind + " " + name.slice(0, 16) + "]")[0])).join("");
const zeros = "0".repeat(40), sha = "a".repeat(40);
const ref = (name, newSHA = sha) => ({ name, oldSHA: sha, newSHA }), heads = (...names) => names.map((name) => ref("refs/heads/" + name));
const drift = (driftedRefCount, syncResult) => did("mirror_drifted", { mirror: { driftedRefCount, syncResult } });
each("deedOf", [
  { name: "a push of commits", event: did("pushed", { commits: 2, refs: heads("a/b") }), want: "pushed 2 commits to [branch a/b]" },
  { name: "a push that brings none", event: did("pushed", { refs: heads("a") }), want: "pushed to [branch a]" },
  { name: "a push to several branches", event: did("pushed", { commits: 1, refs: heads("a", "b") }), want: "pushed 1 commit to 2 branches" },
  { name: "a push of a ref that is neither a branch nor a tag", event: did("pushed", { refs: [ref("refs/notes/x")] }), want: "pushed to [ref refs/notes/x]" },
  { name: "a push of a branch and a tag", event: did("pushed", { commits: 3, refs: [...heads("a"), ref("refs/tags/v1")] }), want: "pushed 3 commits to 2 refs" },
  { name: "a push of a tag", event: did("pushed", { commits: 1, refs: [ref("refs/tags/v1")] }), want: "pushed the tag [tag v1]" },
  { name: "a push of tags", event: did("pushed", { refs: [ref("refs/tags/v1"), ref("refs/tags/v2")] }), want: "pushed 2 tags" },
  { name: "a push that archives a branch", event: did("pushed", { refs: [ref("refs/heads/a", zeros)] }), want: "archived [branch a]" },
  { name: "a push that deletes a tag", event: did("pushed", { refs: [ref("refs/tags/v1", zeros)] }), want: "deleted the tag [tag v1]" },
  { name: "a push that deletes other refs", event: did("pushed", { refs: [ref("refs/notes/x", zeros), ref("refs/notes/y", zeros)] }), want: "deleted 2 refs" },
  { name: "a push that brings an archived branch back", event: did("pushed", { restoredBranchID: "b1", refs: heads("a") }), want: "restored [branch a]" },
  { name: "a merge", event: merged("a"), want: "merged [branch a]" },
  { name: "a merge of three branches", event: merged("a", "b", "c"), want: "merged [branch a], [branch b] and [branch c]" },
  { name: "a merge that names no branch", event: did("merged"), want: "merged a branch" },
  { name: "an approval", event: did("reviewed", { reviewState: "approved", branch: "a", sha }), want: "approved [branch a] at [commit aaaaaaaaaaaaaaaa]" },
  { name: "an approval of a commit that no branch is at", event: did("reviewed", { reviewState: "approved", sha }), want: "approved [commit aaaaaaaaaaaaaaaa]" },
  { name: "a review that asks for changes", event: did("reviewed", { reviewState: "changes_requested", branch: "a", sha }), want: "asked for changes on [branch a]" },
  { name: "a review with comments alone", event: did("reviewed", { reviewState: "neutral", branch: "a", sha }), want: "commented on [branch a]" },
  { name: "a branch's delivery", event: delivery("succeeded"), want: "delivered [branch main] at [commit aaaaaaaaaaaaaaaa]" },
  { name: "a tag's delivery that failed", event: delivery("failed", { environmentBranch: undefined, tag: "v1.2.0" }), want: "couldn\u2019t deliver the tag [tag v1.2.0] at [commit aaaaaaaaaaaaaaaa]" },
  { name: "a branch's teardown", event: delivery("succeeded", { kind: "teardown", environmentBranch: "a" }), want: "took down the environment of [branch a]" },
  { name: "a tag's teardown that failed", event: delivery("failed", { kind: "teardown", environmentBranch: undefined, tag: "v1.2.0" }), want: "couldn\u2019t take down the environment of the tag [tag v1.2.0]" },
  { name: "the teardown of an environment no tag reached", event: delivery("succeeded", { kind: "teardown", environmentBranch: undefined }), want: "took down an environment of tags" },
  { name: "what a mirror put back", event: drift(1, "synced"), want: "found 1 ref that someone else wrote, and put it back" },
  { name: "what a mirror asks about before it puts it back", event: drift(2, "waiting"), want: "found 2 refs that someone else wrote, and waits for a yes before it puts them back" },
  { name: "what a mirror couldn't put back", event: drift(2, "failed"), want: "found 2 refs that someone else wrote, and couldn\u2019t put them back" },
  { name: "a mirror that stopped", event: stopped, want: "stopped mirroring" },
  { name: "a branch deleted for good", event: did("branch_deleted", { branch: "a" }), want: "deleted [deleted a] for good" },
  { name: "a new repository", event: did("created"), want: "created the repository" },
  { name: "a kind that this Console doesn't know", event: did("forked"), want: "did something new" },
], ({ event }) => said(event));

each("reasonOf", [
  { name: "a mirror that stopped", event: did("mirror_failed", { mirror: { reason: "the remote refused the push" } }), want: "The remote refused the push." },
  { name: "one that put something back", event: drift(1, "synced"), want: null },
  { name: "anything else", event: push, want: null },
], ({ event }) => reasonOf(event));
