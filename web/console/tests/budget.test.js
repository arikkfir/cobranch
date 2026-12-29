// Tests of the budgets of held requests that the check of every page reads from the design (tools/shots/budget.js). Run
// with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetOf, exceptions, patternOf } from "../tools/shots/budget.js";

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
  const named = exceptions.find((budget) => budget.address === "/<org>/activity" && !budget.conversationShown);
  assert.ok(named.limit > 3, "the table names Activity");
  assert.deepEqual(budgetOf("/acme/activity", false).limit, named.limit);
  assert.deepEqual(budgetOf("/acme/help", false), { limit: 3 });
  assert.deepEqual(budgetOf("/acme/help", true), { limit: 3 });
});

test("every budget of the table is over three, and its address is one that a page can be at", () => {
  assert.ok(exceptions.length > 0);
  for (const { address, limit, pattern } of exceptions) {
    assert.ok(Number.isInteger(limit) && limit > 3, `${address} holds ${limit}`);
    assert.ok(pattern instanceof RegExp, address);
  }
});

test("a page that keeps to three alone has a budget only beside its conversation", () => {
  const alone = exceptions.filter((budget) => budget.address === "/<org>/settings/members").map((budget) => budget.conversationShown);
  assert.deepEqual(alone, [true]);
  assert.deepEqual(budgetOf("/acme/settings/members", false), { limit: 3 });
});
