// Tests of the budgets of held requests that the check of every page reads from the design, and of how it tells whose a
// request is (tools/shots/budget.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetOf, exceptions, pathsBesides, patternOf, splitActivity } from "../tools/shots/budget.js";

test("patternOf matches the pages at an address of the table, letter for letter outside its parts", () => {
  const cases = [
    { name: "an organization's page", address: "/<org>/activity", path: "/acme/activity", want: true },
    { name: "another page of the organization", address: "/<org>/activity", path: "/acme/activity/more", want: false },
    { name: "an organization the demo data lacks", address: "/<org>/activity", path: "/other/activity", want: false },
    { name: "a query, whose question mark stands for itself", address: "/<org>/issues?issue=<KEY>", path: "/orchard/issues?issue=ORCH-1", want: true },
    { name: "the same page without its query", address: "/<org>/issues?issue=<KEY>", path: "/orchard/issues", want: false },
    { name: "a dot, which stands for itself", address: "/<org>/a.b", path: "/acme/axb", want: false },
    { name: "a branch's name with a slash", address: "/<org>/<repo>/branches/<name>", path: "/acme/website/branches/feature/search", want: true },
    { name: "a name, which ends at the query", address: "/<org>/<repo>/branches/<name>", path: "/acme/website/branches/feature/search?tab=jobs", want: false },
    { name: "an ID, which the check writes as a star", address: "/<org>/<repo>/environments/<id>", path: "/acme/website/environments/*", want: true },
    { name: "an ID written out", address: "/<org>/<repo>/environments/<id>", path: "/acme/website/environments/01a2", want: false },
    { name: "a commit's SHA", address: "/<org>/<repo>/commit/<sha>", path: "/acme/website/commit/0a1b2c", want: true },
  ];
  for (const { name, address, path, want } of cases) assert.equal(patternOf(address).test(path), want, name);
});

test("patternOf refuses a part that it doesn't know", () => {
  assert.throws(() => patternOf("/<org>/<repository>"), /unknown part <repository>/);
});

test("budgetOf is three for a page that the table doesn't name, and the table's number for one that it does", () => {
  const named = exceptions.find((budget) => budget.address === "/<org>/issues/<KEY>");
  assert.ok(named.limit > 3, "the table names an issue");
  assert.deepEqual(budgetOf("/acme/issues/ACME-1"), named);
  assert.deepEqual(budgetOf("/acme/help"), { limit: 3 });
});

test("every budget of the table is over three, and its address is one that a page can be at", () => {
  assert.ok(exceptions.length > 0);
  for (const { address, limit, pattern } of exceptions) {
    assert.ok(Number.isInteger(limit) && limit > 3, `${address} holds ${limit}`);
    assert.ok(pattern instanceof RegExp, address);
  }
});

test("splitActivity takes what is new in a page's activity out of what the page holds", () => {
  const branch = "/orgs/orchard/repos/storefront/branches/x", updates = branch + "/timeline/updates?updatesCursor=0";
  assert.deepEqual(splitActivity([branch, updates]), { activityPaths: [updates], pagePaths: [branch] });
  assert.deepEqual(splitActivity([branch]), { activityPaths: [], pagePaths: [branch] });
});

test("pathsBesides leaves what a page doesn't hold by itself, whichever groups of a list it follows by now", async (t) => {
  const counts = "/orgs/orchard/issues/groups?groupBy=status", chat = "/orgs/orchard/issues/1/chat/updates?updatesCursor=0", drive = "/orgs/orchard/issues/1/drive";
  const group = (name) => `/orgs/orchard/issues?groupBy=status&group=${name}&limit=50`;
  const cases = [
    { name: "the same requests, each once", paths: [counts, group("todo"), chat], otherPaths: [counts, group("todo")], want: [chat] },
    { name: "one that both hold", paths: [group("todo"), group("todo")], otherPaths: [group("todo")], want: [group("todo")] },
    { name: "one that is held no more, and was twice", paths: [chat], otherPaths: [drive, drive], want: [chat] },
    { name: "a list that moved on to another group", paths: [group("in_review"), chat], otherPaths: [group("blocked")], want: [chat] },
    { name: "a list that moved on to two others", paths: [counts, group("blocked"), group("in_review"), chat, drive], otherPaths: [counts, group("todo"), group("in_progress")], want: [chat, drive] },
    { name: "a list that moved on by one, the group that stays listed after the new one", paths: [group("in_review"), group("blocked"), chat], otherPaths: [group("todo"), group("in_review")], want: [chat] },
    { name: "a request at another address, however alike", paths: [chat], otherPaths: [group("blocked")], want: [chat] },
    // It goes by how many there are at an address, so one more than the page held by itself is the conversation's, whoever asked for it.
    { name: "one more group than the page held by itself", paths: [group("blocked"), group("in_review"), chat], otherPaths: [group("todo")], want: [group("in_review"), chat] },
    { name: "none held", paths: [], otherPaths: [counts], want: [] },
  ];
  for (const { name, paths, otherPaths, want } of cases) {
    await t.test(name, () => {
      const pathsBefore = [...paths];
      assert.deepEqual(pathsBesides(paths, otherPaths), want);
      assert.deepEqual(paths, pathsBefore, "the paths that it is given stay as they are");
    });
  }
});
