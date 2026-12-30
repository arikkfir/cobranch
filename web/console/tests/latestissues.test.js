// Tests of the issues in the island's Issues menu (pages/org/issues.js nav.items, lib/issues.js latestIssuePaths and
// latestIssueOrder): what the menu asks the API for, and in which order it shows them. Which five it shows is in
// sections.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// lib/issues.js, pages/org/issues.js and what they import make a few elements as they load, which this test doesn't look at.
const element = () => ({ children: [], style: { setProperty() {} }, classList: { add() {}, toggle() {} }, setAttribute() {}, addEventListener() {}, append() {} });
globalThis.document = { getElementById: () => null, createElement: element, createElementNS: element, addEventListener() {} };
globalThis.window = globalThis;
globalThis.location = new URL("https://cobranch.test/acme");
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { latestIssueOrder, latestIssuePaths } = await import("../public/assets/lib/issues.js");
const { nav } = await import("../public/assets/pages/org/issues.js");

const org = { slug: "acme", viewerPermissions: ["org.read", "issues.read"] };

// conditions are the conditions of the filter a path asks for, with its limit and its order.
function conditions(path) {
  const url = new URL(path, "http://api.test");
  return { path: url.pathname, conditions: JSON.parse(url.searchParams.get("filter")).conditions, limit: url.searchParams.get("limit"), sort: url.searchParams.get("sort") };
}

test("latestIssuePaths", async (t) => {
  const newest = { path: "/orgs/acme/issues", limit: "5", sort: "-updated",
    conditions: [{ property: "status", operator: "none_of", values: ["merged", "delivered", "canceled", "duplicate"] }] };
  const cases = [
    { name: "no issue opened", visited: [], want: [newest] },
    { name: "issues opened, by their numbers", visited: ["42", "7"],
      want: [newest, { path: "/orgs/acme/issues", limit: "2", sort: null, conditions: [{ property: "identifier", operator: "any_of", values: ["42", "7"] }] }] },
    { name: "keys that are no issue's number left out", visited: ["0", "x", "042", "2147483648", "9"],
      want: [newest, { path: "/orgs/acme/issues", limit: "1", sort: null, conditions: [{ property: "identifier", operator: "any_of", values: ["9"] }] }] },
    { name: "only keys that are no issue's number", visited: ["x"], want: [newest] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.deepEqual(latestIssuePaths(org, c.visited).map(conditions), c.want));
  }
});

// issue is an issue as the menu holds it: its number, status and the minute of the hour it last changed.
const issue = (number, status, minute) => ({ key: String(number), status,
  updatedAt: "2026-12-25T12:" + String(minute).padStart(2, "0") + ":00" + (minute % 2 ? ".5" : ".123456") + "Z" });
const keys = (items) => items.map((i) => i.key);

test("latestIssueOrder", async (t) => {
  const cases = [
    { name: "open before closed, Merged closed", issues: [issue(1, "merged", 50), issue(2, "backlog", 10), issue(3, "delivered", 40), issue(4, "in_review", 5)],
      want: ["2", "4", "1", "3"] },
    { name: "the latest change first, whatever its fraction of a second", issues: [issue(1, "todo", 1), issue(2, "todo", 3), issue(3, "todo", 2)],
      want: ["2", "3", "1"] },
    { name: "each closed status alike", issues: [issue(1, "canceled", 1), issue(2, "duplicate", 2), issue(3, "delivered", 3)], want: ["3", "2", "1"] },
    { name: "a time not known last", issues: [{ key: "1", status: "todo" }, issue(2, "todo", 0)], want: ["2", "1"] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.deepEqual(keys(c.issues.toSorted(latestIssueOrder)), c.want));
  }
});

// views are the organization's views as the API lists them: the built-in ones, a pinned view and one that isn't, and a
// pinned board.
const views = [{ id: "all", name: "All issues", builtIn: true, definition: { layout: "table" } }, { id: "board", name: "Board", builtIn: true, definition: { layout: "board" } },
  { id: "mine", name: "My issues", builtIn: true, definition: { layout: "table" } }, { id: "epics", name: "Epics", builtIn: true, definition: { layout: "table" } }, { id: "v2", name: "Triage", pinned: true, definition: { layout: "table" } },
  { id: "v1", name: "Bugs", pinned: true, definition: { layout: "table" } }, { id: "v3", name: "Old", pinned: false, definition: { layout: "table" } },
  { id: "v4", name: "Lanes", pinned: true, definition: { layout: "board" } }];
// heldViews are they as the section holds them, each with its icon and where it shows.
const looks = { all: ["layers", ""], board: ["kanban", "/views/board"], mine: ["user", "/views/mine"], epics: ["boxes", "/views/epics"], v2: ["pin", "/views/v2"], v1: ["pin", "/views/v1"], v3: ["layers", "/views/v3"], v4: ["pin", "/views/v4"] };
const heldViews = views.map((view) => ({ ...view, glyph: looks[view.id][0], href: "/acme/issues" + looks[view.id][1] }));

// answering stands in for the API: it answers each list of issues it is asked for with the issues that answers maps
// its filter's first property to, each with an ETag that names what it answered, and the views with views.
function answering(answers) {
  const asked = [];
  globalThis.fetch = async (url) => {
    const u = new URL(url, "http://api.test");
    asked.push(u.pathname);
    if (u.pathname.endsWith("/issue-views")) return { status: 200, ok: true, headers: { get: () => null }, json: async () => ({ views }) };
    const [{ property }] = JSON.parse(u.searchParams.get("filter")).conditions;
    return { status: 200, ok: true, headers: { get: () => '"' + property + '"' }, json: async () => ({ issues: answers[property] }) };
  };
  return asked;
}

test("nav.items of Issues", async (t) => {
  // listed is an issue as the API lists it.
  const listed = (number, status) => ({ number, identifier: "ACME-" + number, title: "Issue " + number, status, updatedAt: "2026-12-25T12:00:00Z" });
  const issues = "/v1/orgs/acme/issues", issueViews = "/v1/orgs/acme/issue-views";
  const cases = [
    { name: "nothing opened: the open issues", visited: [], answers: { status: [listed(5, "todo")] }, want: { asked: [issueViews, issues], items: [["5", "todo"]], sought: [], views: heldViews } },
    { name: "the issues opened too, once each", visited: ["2", "5"], answers: { status: [listed(5, "todo")], identifier: [listed(5, "todo"), listed(2, "merged")] },
      want: { asked: [issueViews, issues, issues], items: [["5", "todo"], ["2", "merged"]], sought: ["2", "5"], views: heldViews } },
    { name: "a visitor: no views", org: { slug: "acme", viewerPermissions: [] }, visited: [], answers: { status: [listed(5, "todo")] },
      want: { asked: [issues], items: [["5", "todo"]], sought: [], views: [] } },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const asked = answering(c.answers);
      const { items, sought, views, follow: [path, tag] } = await nav.items({ org: c.org || org, visited: c.visited });
      assert.deepEqual({ asked: asked.toSorted(), items: items.map((i) => [i.key, i.status]), sought, views }, c.want);
      assert.deepEqual([path, tag], [latestIssuePaths(org, [])[0], '"status"'], "it follows the open ones");
      assert.equal(nav.itemOrder, latestIssueOrder);
    });
  }
});
