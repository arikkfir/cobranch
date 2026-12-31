// Tests of an archived branch's page (pages/repo/archived.js): how it says that the branch ended, over the parts of a live
// branch's page, what each viewer may do there, and the page of its change. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { api, fileOf, settled, threadOn } from "./support/review.js";
import { archivedFrom, archivedPageOf, commitOf, dana, environmentOf, head, mainOf, member, runOf, since, stoppedAt, visitor } from "./support/branch.js";

const { view } = await import("../public/assets/pages/repo/archived.js");
const lost = archivedFrom(stoppedAt("review", { stops: { preview: { tornDown: true } } })), timeline = "/archived-branches/b7/timeline";
const merged = archivedFrom(stoppedAt("live"), { merged: true, aheadCount: 0, merge: { by: dana, at: since }, stops: { queue: { state: "done", mergedBy: dana }, live: { state: "done", environments: [{ name: "production" }], since } } });
// hidden is what the API tells a visitor of a branch whose code no live one reaches.
const { commit, stops, ...hidden } = lost;
const manager = { ...member, allowed: [...member.allowed, "repo.manage"] };
const delivery = { environmentID: "e1", number: 4, kind: "teardown", state: "succeeded", sha: head, attempt: 1, reason: "", dryRun: false, queuedAt: since, startedAt: since, endedAt: since };

test("how it ended stands over the stops as they were, each at the branch's own address", async (t) => {
  for (const [name, b, says, title] of [["it never merged", lost, /^Never merged\. Dana Paz archived it .+\. Its 2 commits are on no branch\.$/, "Review"], ["it merged", merged, /^Merged, then archived\. Dana Paz merged it .+, and archived it .+\.$/, "Live"]]) await t.test(name, async () => {
    const page = await archivedPageOf(b);
    assert.match(page.says(), says);
    assert.deepEqual([page.title(), page.failures, page.texts(".branch-status"), page.named.last], [title, [], ["Archived"], { label: "feature/x", code: true, isTitled: true }]);
    assert.deepEqual(page.page.querySelector(".branch-way").querySelectorAll("a").map((a) => a.getAttribute("href")), ["push", "checks", "preview", "review", "queue", "live"].map((stop) => "/acme/web/archived/b7?tab=" + stop));
    assert.ok(api.reads.includes("/v1/orgs/acme/repos/web/archived-branches/b7/timeline?counts=true"));
    assert.equal(page.followed[0], "/orgs/acme/repos/web/archived-branches/b7");
  });
});

test("each stop's part is what the branch left there", async (t) => {
  const answers = { "/commits": { commits: [commitOf("aaaaaaa", "Pack a note")] }, "/runs": { runs: [runOf(7, "test", "succeeded")] }, "/deliveries": { deliveries: [delivery] }, "/environments": { environments: [environmentOf("production")] }, "/diff": { files: [fileOf("a.go")] } };
  for (const [name, b, search, title, note, says] of [
    ["its commits and files", lost, "?tab=push", "Push", /^2 commits ahead of main · 3 files/, /Pack a note.*a\.go/], ["its runs, at the old tab's address", lost, "?tab=jobs", "Checks", /^1 of 1 required passed/, /test/],
    ["what its environments took, at the old tab's address", lost, "?tab=environment", "Preview", /^Torn down$/, /#4.*its branch was archived/], ["its queue", lost, "?tab=queue", "Queue", /^Not merged$/, /It was archived before anyone merged it\./],
    ["what never went live", lost, "?tab=live", "Live", /^Not merged$/, /main never took it\./], ["where it is live", merged, "?tab=live", "Live", /./, /production/i]]) await t.test(name, async () => {
    const page = await archivedPageOf(b, { search, answers });
    assert.deepEqual([page.title(), page.failures], [title, []]);
    assert.match(page.note(), note);
    assert.match(page.page.querySelector(".branch-part").textContent, says);
  });
  await t.test("its reads name it by its ID and its head, which another branch of its name has not", async () => {
    await archivedPageOf(lost, { search: "?tab=push", answers });
    assert.equal(api.reads.some((read) => read.includes("ref=" + head)) && api.reads.some((read) => read.includes("/archived-branches/b7/diff")), true);
    await archivedPageOf(lost, { search: "?tab=checks", answers });
    assert.equal(api.reads.some((read) => read.includes("branchID=b7")), true);
    assert.equal(api.reads.some((read) => read.includes("/branches/feature%2Fx")), false);
  });
  await t.test("nothing ran, and nothing delivered it", async () => {
    assert.match((await archivedPageOf(lost, { search: "?tab=checks" })).page.textContent, /No job ran on it\./);
    assert.match((await archivedPageOf(lost, { search: "?tab=preview" })).page.textContent, /Nothing delivered it while it lived\./);
  });
});

test("what each viewer may do with it", async (t) => {
  for (const [name, viewer, tools] of [["one who manages the repository", manager, ["Restore", "More"]], ["one who may push", member, ["Restore"]], ["one who only reads", { ...member, allowed: [] }, []], ["a visitor", visitor, []]])
    for (const search of ["", "?tab=checks", "?tab=queue"]) await t.test(name + (search && ", at " + search), async () => {
      const page = await archivedPageOf(lost, { viewer, search, answers: { "/runs": { runs: [runOf(7, "test", "succeeded")] } } });
      assert.deepEqual(page.tools(), tools);
      assert.equal(page.button("Run all again"), undefined, "nothing moves it on any more");
    });
  await t.test("Delete for good asks for its name, and goes to the archived branches", async () => {
    const page = await archivedPageOf(lost, { viewer: manager });
    assert.deepEqual(await page.menu(), ["Delete for good"]);
    const dialog = await (await archivedPageOf(lost, { viewer: manager })).dialogOf("Delete for good"), name = dialog.querySelector("input"), confirm = dialog.querySelector('[type="submit"]');
    assert.deepEqual([dialog.querySelector("h2").textContent, confirm.disabled], ["Delete feature/x for good?", true]);
    name.value = "feature/x";
    name.dispatchEvent({ type: "input" });
    assert.equal(confirm.disabled, false);
    dialog.querySelector("form").dispatchEvent({ type: "submit", preventDefault() {}, bubbles: true });
    await settled();
    assert.deepEqual([api.sent.map(({ path }) => path), api.address], [["/v1/orgs/acme/repos/web/archived-branches/b7"], "/acme/web/branches?state=archived"]);
  });
});

test("its change, read on a page of its own", async (t) => {
  const answers = { "/diff": { base: "b", head, additions: 1, deletions: 0, filesLeftOut: 0, files: [fileOf("a.go")] }, [timeline]: { entries: [{ type: "review_comment", thread: threadOn("t1", "a.go") }], updatesCursor: "c" } };
  for (const [name, b, says] of [["it never merged", lost, "Two commits change 1 file. It was archived without merging."], ["it merged", merged, "It changed 1 file. It’s merged."]]) await t.test(name, async () => {
    const page = await archivedPageOf(b, { search: "?tab=changes", answers });
    assert.equal(page.texts("h1")[0], says);
    assert.deepEqual(page.named.crumbs.map(({ label, href }) => [label, href]), [["web", "/acme/web"], ["Branches", "/acme/web/branches?state=archived"], ["#7 feature/x", "/acme/web/archived/b7"], ["Its change", undefined]]);
    assert.deepEqual([page.texts(".diff-thread").length, page.texts(".change-review").length, page.button("Mark read"), view()], [1, 0, undefined, "repository.changes"]);
  });
  await t.test("one with nothing that main lacked shows its page", async () => assert.equal((await archivedPageOf({ ...lost, aheadCount: 0 }, { search: "?tab=changes" })).title(), "Review"));
});

test("a visitor who can't read its code finds what else it left", async () => {
  for (const search of ["", "?tab=changes", "?tab=queue"]) {
    const page = await archivedPageOf(hidden, { viewer: visitor, search });
    assert.deepEqual([page.texts(".branch-stops"), page.texts(".branch-page h2"), page.failures], [[], ["Its changes aren’t public", "Checks", "Preview"], []]);
    assert.match(page.texts(".branch-purpose")[0], /^It wanted to merge /);
    assert.match(page.says(), /^Never merged\./);
    assert.equal(page.page.querySelectorAll("a").some((a) => a.getAttribute("href")?.includes("/commit/")), false);
  }
});

test("a visitor reads the code that a live branch still reaches, though main lacks it and its stops are withheld", async () => {
  const reached = { ...hidden, commit }, answers = { "/commits": { commits: [commitOf("aaaaaaa", "Pack a note")] }, "/diff": { base: "b", head, additions: 1, deletions: 0, filesLeftOut: 0, files: [fileOf("a.go")] } };
  const page = await archivedPageOf(reached, { viewer: visitor, answers });
  assert.deepEqual([page.texts(".branch-stops"), page.texts(".branch-page h2"), page.failures], [[], ["Push", "Checks", "Preview"], []]);
  assert.match(page.page.textContent, /Omer Katz wanted to merge .*Pack a note.*a\.go/);
  const change = await archivedPageOf(reached, { viewer: visitor, search: "?tab=changes", answers });
  assert.equal(change.texts("h1")[0], "Two commits change 1 file. It was archived without merging.");
});

test("one that works on no issue offers no link to one, which only a live branch takes", async () => {
  const page = await archivedPageOf({ ...lost, issues: [] }, { viewer: { ...manager, issuePermissions: ["issues.write"] } });
  assert.match(page.texts(".branch-facts")[0], /^Omer Katz wanted to merge 2 commits into main$/);
});

test("an address with no archived branch says so", async () => {
  const page = await archivedPageOf(null);
  assert.match(page.page.textContent, /No such archived branch.*This repository has no archived branch at this address\./);
  assert.equal(page.button("Archived branches").getAttribute("href"), "/acme/web/branches?state=archived");
});
