// Tests of the issues table (lib/issuetable.js): the one table that its groups share, which of them start closed, what
// stands in the place of a group's issues while they load or once they didn't, the columns it leaves out beside the side panel, a value changed in a cell, the boxes that pick
// its issues, and the two lines a phone shows of each. Its cells are in issuefacts.test.js, its drags in issueboard.test.js and how it reads its
// groups in issuegroups.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";

const { body } = document;
globalThis.window = globalThis;
globalThis.location = new URL("https://console.test/acme/issues");
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
// phone is the window's width as the table hears of it.
const phone = { matches: false, addEventListener(type, listener, { signal }) {
  this.heard = listener;
  signal.addEventListener("abort", () => { this.heard = null; });
} };
// beside is whether the window has room for the side panel beside the table.
const beside = { matches: false, addEventListener() {} };
globalThis.matchMedia = (query) => (query.includes("max-width: 767px") ? phone : query.includes("min-width: 1101px") ? beside : { matches: false, addEventListener() {} });
globalThis.setInterval = () => 0; // lib/router.js reports page views every 30 seconds
const observers = new Map(); // of an element's size, by the element
globalThis.ResizeObserver = class { constructor(callback) { this.callback = callback; } observe(el) { observers.set(el, this.callback); } unobserve() {} disconnect() {} };
// Every group is in sight as soon as something observes it.
globalThis.IntersectionObserver = class {
  constructor(callback) { this.callback = callback; }
  observe(target) { this.callback([{ target, isIntersecting: true }]); }
  unobserve() {}
};

const { issueTable } = await import("../public/assets/lib/issuetable.js");
const issue = (number, status, more) => ({ id: "i" + number, number, identifier: "ACME-" + number, title: "Issue " + number, kind: "issue", status, priority: "none", estimate: "none", assignee: null, labels: [], branches: [], repository: null,
  createdAt: "2026-12-01T10:00:00Z", updatedAt: new Date(Date.now() - 12 * 60000).toISOString(), version: 1, ...more });
const builder = { id: "a1", displayName: "Builder", type: "agent" };

// issues are those the API holds, failing the values of the groups whose issues it doesn't answer, and refusal what it
// answers a change with in place of the issue.
let issues, failing, refusal;
globalThis.fetch = async (address, { signal, method, body: patch }) => {
  const { pathname, searchParams } = new URL(address, location.href);
  if (method === "PATCH") {
    const changed = issues.find((i) => pathname.endsWith("/" + i.number));
    return refusal ? Response.json({ detail: refusal }, { status: 412 }) : Response.json({ ...changed, ...JSON.parse(patch), version: changed.version + 1 });
  }
  if (searchParams.get("waitSeconds")) return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("abandoned")), { once: true }));
  const by = searchParams.get("groupBy")?.split(",").filter(Boolean) ?? [], values = searchParams.get("group")?.split(",") ?? [];
  const valueOf = { status: (i) => i.status, assignee: (i) => i.assignee?.id ?? "none" };
  const grouped = (list, [property, ...rest]) => (property ? [...new Set(list.map(valueOf[property]))].map((value) => {
    const own = list.filter((i) => valueOf[property](i) === value);
    return { value, count: own.length, principal: property === "assignee" ? own[0].assignee : undefined, groups: grouped(own, rest) };
  }) : undefined);
  if (!pathname.endsWith("/groups") && failing.includes(values[0])) return Response.json({ detail: "The database is busy." }, { status: 503 });
  return Response.json(pathname.endsWith("/groups") ? { count: issues.length, groups: grouped(issues, by) ?? [] }
    : { issues: issues.filter((i) => values.every((value, n) => valueOf[by[n]](i) === value)) }, { headers: { ETag: '"1"' } });
};
const until = async (done, what) => {
  for (let n = 0; !done(); n++) {
    if (n > 300) assert.fail("never happened: " + what);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

let table, selection, isPanelShown;
// show puts the table on the page with what more says of its definition.
async function show(more = {}) {
  selection = { numbers: new Set(), anchor: null };
  table = issueTable({ org: { id: "o1", slug: "acme" }, viewID: "all", choices: { members: [], agents: [], labels: [], epics: [], repositories: [] }, can: () => true, empty: () => document.createElement("p"), fail: (err) => assert.fail(err),
    onChange() {}, onProperties() {}, isPanelShown: () => isPanelShown, selection, onSelect() {} });
  body.replaceChildren(table.el);
  await table.show({ filter: { match: "all", conditions: [] }, groupBy: ["status"], groupLayout: "grids", sort: [], properties: ["identifier", "status", "updated"], ...more }, "");
}
const numbers = () => body.querySelectorAll("tr[data-number]").filter((row) => !row.closest("[hidden]")).map((row) => row.dataset.number);
const groups = () => body.querySelectorAll(".table-group-toggle").map((el) => [el.querySelector(".table-group-label").textContent, el.getAttribute("aria-expanded") === "true"]);
const group = (name) => body.querySelectorAll(".table-group-toggle").find((el) => el.querySelector(".table-group-label").textContent === name);

beforeEach(() => {
  table?.stop();
  phone.matches = beside.matches = isPanelShown = false;
  failing = [];
  refusal = null;
  issues = [issue(1, "in_progress"), issue(2, "in_progress", { assignee: builder }), issue(3, "delivered")];
});

test("the groups share one table, and those that close an issue start closed beside others", async (t) => {
  const cases = [
    { name: "beside others", want: [["In progress", true], ["Delivered", false]], numbers: ["1", "2"] },
    { name: "alone", issues: [issue(3, "delivered"), issue(4, "canceled")], want: [["Delivered", true], ["Canceled", true]], numbers: ["3", "4"] },
    { name: "in a tree, the second level under the first", shown: { groupBy: ["status", "assignee"], groupLayout: "tree" }, want: [["In progress", true], ["Unassigned", true], ["Builder", true], ["Delivered", false]], numbers: ["1", "2"] },
    { name: "by what closes none", shown: { groupBy: ["assignee"] }, want: [["Unassigned", true], ["Builder", true]] },
  ];
  for (const { name, issues: own, shown, want, numbers: rows } of cases) {
    await t.test(name, async () => {
      issues = own ?? issues;
      await show(shown);
      assert.deepEqual([body.querySelectorAll("table").length, groups()], [1, want]);
      if (rows) await until(() => numbers().join() === rows.join(), "the open groups' issues show");
      table.stop();
    });
  }
});

test("a group stays as its viewer left it while the grouping stays, and keeps the focus", async () => {
  await show();
  group("Delivered").focus();
  group("Delivered").click();
  await until(() => numbers().includes("3"), "the closed group's issues show");
  assert.equal(document.activeElement, group("Delivered"));
  group("In progress").click();
  assert.deepEqual([groups(), numbers()], [[["In progress", false], ["Delivered", true]], ["3"]]);
  await table.show({ filter: { match: "all", conditions: [] }, groupBy: ["status"], groupLayout: "grids", sort: ["priority"], properties: ["identifier"] }, "");
  assert.deepEqual(groups(), [["In progress", false], ["Delivered", true]]);
  await table.show({ filter: { match: "all", conditions: [] }, groupBy: ["status", "assignee"], groupLayout: "tree", sort: [], properties: ["identifier"] }, "");
  assert.deepEqual(groups().filter(([name]) => name !== "Unassigned" && name !== "Builder"), [["In progress", true], ["Delivered", false]]);
});

test("the table stays on the page as its groups change, so that it stays as far across as its reader scrolled it", async () => {
  await show();
  const shown = body.querySelector(".table");
  // A browser takes every child out of the page to replace them, and one that comes back is at its start again.
  table.el.replaceChildren = () => assert.fail("the table left the page");
  group("In progress").click();
  await until(() => !groups()[0][1], "the group closes");
  assert.equal(body.querySelector(".table"), shown);
});

test("a group whose issues didn't load says why in their place, and loads them at once when asked", async () => {
  failing = ["in_progress"];
  await show();
  await until(() => body.querySelector('[role="alert"]'), "it says so");
  assert.equal(body.querySelector('[role="alert"]').textContent, "These issues didn’t load. The database is busy.");
  failing = [];
  body.querySelectorAll("button").find((el) => el.textContent === "Try again").click();
  assert.equal(document.activeElement, group("In progress"));
  await until(() => numbers().join() === "1,2", "its issues show");
  assert.equal(body.querySelector('[role="alert"]'), null);
});

test("beside the side panel the table leaves out the last columns, those it has no room for", async (t) => {
  const all = ["Issue", "Status", "Priority", "Updated"], names = () => body.querySelectorAll("th").map((el) => el.textContent).filter(Boolean);
  const cases = [
    { name: "room for them all", width: 1000, want: all },
    { name: "room for the subject lines first", width: 900, properties: ["identifier", "status", "branches", "priority", "updated"], want: ["Issue", "Status", "Branches", "Priority"], closed: ["Issue", "Status", "Branches", "Priority", "Updated"] },
    { name: "room for two", width: 640, want: all.slice(0, 3) },
    { name: "room for none", width: 400, want: all.slice(0, 1) },
    { name: "no panel, so the table scrolls sideways", width: 400, isPanelShown: false, want: all },
    { name: "a panel that lies over the page", width: 400, beside: false, want: all },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      await show({ groupBy: [], properties: c.properties ?? ["identifier", "status", "priority", "updated"] });
      isPanelShown = c.isPanelShown ?? true;
      beside.matches = c.beside ?? true;
      table.el.clientWidth = c.width;
      observers.get(table.el)();
      assert.deepEqual([names(), numbers()], [c.want, ["1", "2", "3"]]);
      isPanelShown = false;
      observers.get(table.el)();
      assert.deepEqual(names(), c.closed ?? all, "they come back as the panel closes");
    });
  }
});

test("a grouped table leaves out the columns that its groups say, which come back in their places", async () => {
  const names = () => body.querySelectorAll("th").map((el) => el.textContent).filter(Boolean), properties = ["identifier", "status", "priority", "assignee", "updated"];
  await show({ properties });
  const cases = [
    { groupBy: ["status"], want: ["Issue", "Priority", "Assignee", "Updated"] },
    { groupBy: ["status", "assignee"], want: ["Issue", "Priority", "Updated"] },
    { groupBy: ["assignee"], want: ["Issue", "Status", "Priority", "Updated"] },
    { groupBy: [], want: ["Issue", "Status", "Priority", "Assignee", "Updated"] },
  ];
  for (const { groupBy, want } of cases) {
    await table.show({ filter: { match: "all", conditions: [] }, groupBy, groupLayout: "grids", sort: [], properties }, "");
    await until(() => numbers().length, "the issues show");
    assert.deepEqual([names(), body.querySelector("tr[data-number]").children.length], [want, want.length + 1]);
  }
});

test("a row shows the number of the branch that was linked last, the live ones first, and how far it got", async (t) => {
  const branch = (number, name, stage, more) => ({ number, name, stage, deleted: false, repository: { id: "r1", slug: "web" }, ...more });
  const stops = { at: "checks", push: { state: "done" }, checks: { state: "failed", failedNames: ["test"] }, preview: { state: "skipped" }, review: { state: "not_started" }, queue: { state: "not_started" }, live: { state: "not_started" } };
  const cases = [
    { name: "one on its way", branches: [branch(7, "fix", "active", { stops })], want: [["In progress", "The stops of fix: Push, Done; Checks, Failed; Preview, Skipped; Review, Not started; Queue, Not started; Live, Not started"], "#7", "/acme/web/branches/fix", "web · fix"] },
    { name: "one without stops", branches: [branch(7, "fix", "active")], want: [["In progress"], "#7", "/acme/web/branches/fix", "web · fix"] },
    { name: "one that left, after those that are live", branches: [branch(9, "again", "reviewed"), branch(7, "fix", "merged", { deleted: true })], want: [["Reviewed"], "#9", "/acme/web/branches/again", "web · again"] },
    { name: "one that left", branches: [branch(7, "fix", "delivered", { deleted: true })], want: [["Delivered"], "#7", "/acme/web/7", "web · fix"] },
    { name: "one of the issue's repository", of: { repository: { id: "r1", slug: "web" } }, branches: [branch(7, "fix", "active")], want: [["In progress"], "#7", "/acme/web/branches/fix", "fix"] },
    { name: "none", branches: [], want: [[], "No branch yet", undefined, undefined] },
  ];
  for (const { name, of, branches, want } of cases) {
    await t.test(name, async () => {
      issues = [issue(1, "in_progress", { branches, ...of })];
      await show({ properties: ["identifier", "branches"] });
      await until(() => numbers().length === 1, "the issue shows");
      const cell = body.querySelectorAll("tr[data-number] td").at(-1);
      const link = cell.querySelector("a");
      assert.deepEqual([cell.querySelectorAll('[role="img"]').map((x) => x.getAttribute("aria-label")), cell.textContent, link?.getAttribute("href"), link?.getAttribute("title")], want);
      table.stop();
    });
  }
});

test("a view without columns has a table of its own on a phone, and another in a wide window", async () => {
  await show({ properties: ["identifier"] });
  const columnCounts = () => [body.querySelectorAll("th").length, body.querySelector("tr[data-number]").children.length];
  await until(() => numbers().join() === "1,2", "the issues show");
  assert.deepEqual(columnCounts(), [2, 2], "the box that picks a row, and the issue");
  for (const { matches, want } of [{ matches: true, want: [1, 1] }, { matches: false, want: [2, 2] }]) {
    phone.matches = matches;
    phone.heard();
    assert.deepEqual(columnCounts(), want);
  }
});

test("what is said in the place of a group's issues lies across the table on a phone, and in a wide window again", async () => {
  failing = ["in_progress"];
  await show();
  const across = () => Number(body.querySelector('[role="alert"]').closest("td").getAttribute("colspan"));
  await until(() => body.querySelector('[role="alert"]'), "it says that they didn't load");
  assert.equal(across(), 3);
  for (const { matches, want } of [{ matches: true, want: 1 }, { matches: false, want: 3 }]) {
    phone.matches = matches;
    phone.heard();
    assert.equal(across(), want);
  }
});

test("a value changed in a cell stays from the press on, before the group is read again, and goes back once refused", async (t) => {
  const size = () => body.querySelector('[aria-label="Size of ACME-1: change it"]');
  const cases = [{ name: "saved", want: "M" }, { name: "refused", refusal: "Someone changed it.", want: "" }];
  for (const { name, refusal: said, want } of cases) {
    await t.test(name, async () => {
      refusal = said ?? null;
      await show({ properties: ["identifier", "status", "estimate"] });
      await until(() => size(), "the issue shows");
      const says = [size().textContent];
      size().click();
      body.querySelectorAll('[role^="menuitem"]').find((item) => item.textContent === "M").click();
      says.push(size().textContent, size().getAttribute("aria-busy"));
      await until(() => !size().hasAttribute("aria-busy"), "the change ends");
      says.push(size().textContent);
      assert.deepEqual(says, [says[0], "M", "true", want || says[0]]);
      assert.notEqual(says[0], "M");
      table.stop();
    });
  }
});

test("a row's box picks its issue beside those picked", async () => {
  await show();
  await until(() => numbers().length === 2, "the issues show");
  const boxes = () => body.querySelectorAll('input[type="checkbox"]');
  assert.deepEqual(boxes().map((el) => el.getAttribute("aria-label")), ["Pick ACME-1", "Pick ACME-2"]);
  boxes()[0].click();
  boxes()[1].click();
  assert.deepEqual([[...selection.numbers], boxes().map((el) => el.checked), body.querySelectorAll(".row-selected").length], [["1", "2"], [true, true], 2]);
  boxes()[0].click();
  assert.deepEqual([[...selection.numbers], boxes().map((el) => el.checked)], [["2"], [false, true]]);
});

test("Escape drops the selection alone, and the page hears the next one", async () => {
  await show();
  await until(() => numbers().length === 2, "the issues show");
  body.querySelectorAll('input[type="checkbox"]')[0].click();
  const row = body.querySelector("tr[data-number]"), pressed = [1, 2].map(() => {
    const event = { type: "keydown", key: "Escape", bubbles: true };
    row.dispatchEvent(event);
    return [selection.numbers.size, Boolean(event.defaultPrevented)];
  });
  assert.deepEqual(pressed, [[0, true], [0, false]]);
});

test("a phone shows two lines of each issue, and the table comes back in a wide window", async () => {
  phone.matches = true;
  issues[0].blockedBy = ["ACME-9"];
  await show();
  await until(() => numbers().length === 2, "the issues show");
  const lines = () => body.querySelectorAll("tr[data-number]").map((row) => [row.children.length, row.querySelector(".cell-line")?.textContent, row.querySelector(".cell-line-more")?.textContent]);
  assert.deepEqual(lines(), [[1, "Issue 1", "ACME-1 Blocked by ACME-9"], [1, "Issue 2", "ACME-2 12 min ago"]]);
  assert.equal(body.querySelector("tr[data-number] .status-icon").getAttribute("aria-label"), "In progress");
  phone.matches = false;
  phone.heard();
  await until(() => lines()[0]?.[0] === 3, "the columns show");
  assert.deepEqual(body.querySelectorAll("th").map((el) => el.textContent || el.getAttribute("aria-label")), ["Picked", "Issue", "Updated"]);
  table.stop();
  assert.equal(phone.heard, null);
});
