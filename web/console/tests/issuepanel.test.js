// Tests of the side panel beside a view of issues (lib/issuepanel.js): one issue in full, several with what they share,
// a change of several and those it fails for, and its menu of labels. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";

const { body } = document;
// all are an element and every element under it.
const all = (el) => [el, ...el.children.flatMap(all)];

const elementsByID = new Map();
Object.assign(document, { getElementById: (id) => elementsByID.get(id) || elementsByID.set(id, document.createElement("div")).get(id), visibilityState: "visible", hidden: false });
globalThis.window = globalThis;
globalThis.innerHeight = 900;
globalThis.location = new URL("http://console.test/acme/issues");
globalThis.history = { state: null, replaceState(state, title, address) { location.href = new URL(address, location.href).href; } };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
// The issues of an epic load whether or not they are in sight, so nothing here is.
globalThis.IntersectionObserver = class { observe() {} unobserve() {} };
globalThis.CSS = { escape: (s) => s };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
// The conversation's composer marks code in its text (lib/codemarks.js), which reads a textarea's own value.
globalThis.HTMLTextAreaElement = class { get value() { return this.text || ""; } set value(v) { this.text = v; } setRangeText() {} };
globalThis.requestAnimationFrame = () => 0;
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;

let issues = []; // the organization's issues, as the API lists them
let patches = []; // the changes the API got: their issue's number, version and patch
let readCount = 0; // how many times the API was asked for one issue
let epicIssues = []; // the issues in the epic the panel shows
let readRefusals = {}; // the API's answer to a read of an issue, by its number, where it refuses
let refusals = {}; // the API's answer to a change of an issue, by its number, where it refuses
const problem = (status, detail) => ({ status, ok: false, headers: { get: () => null }, json: async () => ({ title: detail, detail, code: "x" }) });
const found = (data) => ({ status: 200, ok: true, headers: { get: () => '"1"' }, json: async () => data });
globalThis.fetch = async (url, { method = "GET", headers = {}, body: sent } = {}) => {
  const { pathname, searchParams } = new URL(url, "http://console.test");
  if (searchParams.get("waitSeconds")) return new Promise(() => {});
  const [, number, part] = /^\/v1\/orgs\/acme\/issues\/(\d+)(\/\w+)?$/.exec(pathname) || [];
  if (method === "PATCH") {
    patches.push([Number(number), headers["If-Match"], JSON.parse(sent)]);
    return refusals[number] || found(issues.find((i) => i.number === Number(number)));
  }
  if (number === undefined && pathname.endsWith("/groups")) return found({ count: epicIssues.length, groups: [] });
  if (part === "/timeline") return found({ entries: [], counts: { types: [], authors: [], keptCount: 0 }, updatesCursor: "1" });
  if (part) return found({ relations: [], branches: [], artifacts: [] });
  if (number) {
    readCount++;
    if (readRefusals[number]) return readRefusals[number];
    const one = issues.find((i) => i.number === Number(number));
    return one ? found(one) : problem(404, "No such issue");
  }
  const filter = JSON.parse(searchParams.get("filter") || "{}");
  if (searchParams.has("epicNumber")) return found({ issues: epicIssues });
  return found({ issues: issues.filter((i) => filter.conditions?.[0].values.includes(String(i.number))) });
};
const { changeIssues, issuePanel, labelsPatch } = await import("../public/assets/lib/issuepanel.js");
const { converse, conversationElement, setOpen } = await import("../public/assets/lib/conversationhost.js");
const { closeSidePanel } = await import("../public/assets/lib/layout.js");
const { setMe, unfollow } = await import("../public/assets/lib/state.js");
setMe({ id: "u1" });
// The conversation is open, so its header names what it is about.
setOpen(true);

const bug = { id: "l1", name: "Bug", tone: "red" };
const docs = { id: "l2", name: "Docs", tone: "green" };
const alice = { id: "u1", displayName: "Alice", kind: "user" };
const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read", "issues.read", "issues.write"] };
const choices = { members: [{ userID: "u1", displayName: "Alice" }], agents: [], labels: [bug, docs], repositories: [],
  epics: [{ number: 7, identifier: "ACME-7", title: "Billing", open: true }] };
const issueOf = (number, changes) => ({ id: "i" + number, identifier: "ACME-" + number, number, kind: "issue", title: "Issue " + number, status: "todo", priority: "high", estimate: "m",
  assignee: null, repository: null, labels: [], blockedBy: [], description: "", descriptionHTML: "", creator: alice, createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z",
  version: number, ...changes });

beforeEach(() => {
  unfollow();
  issues = [];
  epicIssues = [];
  patches = [];
  readCount = 0;
  readRefusals = {};
  refusals = {};
});

// wait lets what was started, such as a read and what it draws, end.
const wait = () => new Promise((resolve) => setTimeout(resolve, 20));
// shown is the panel with the issues of numbers selected, for a viewer who holds permissions, and the names onName heard.
async function shown(numbers, permissions = ["issues.read", "issues.write"]) {
  const names = [];
  const selection = { numbers: new Set(numbers.map(String)), anchor: null };
  const panel = issuePanel({ org: { ...org, viewerIssuePermissions: permissions }, can: (p) => permissions.includes(p), choices, selection, onName: (name) => names.push(name), onClose() { selection.numbers = new Set(); } });
  body.replaceChildren(panel.el);
  await panel.show();
  return { panel, selection, names, el: panel.el };
}
// factsOf are what the panel's Facts say, by their label, and rowOf the row of one.
const rowOf = (el, label) => el.querySelectorAll(".fact").find((x) => x.children[0].textContent === label);
const factsOf = (el) => Object.fromEntries(el.querySelectorAll(".fact").map((row) => [row.children[0].textContent, row.children[1].textContent]));
const menuItems = () => body.querySelectorAll(".menu-item");
const pick = (word) => menuItems().find((x) => x.textContent === word).click();
const buttonIn = (el) => all(el).find((x) => x.tagName === "BUTTON");
// closeMenus closes the open menu, as a press outside it does.
const closeMenus = () => body.dispatchEvent({ type: "pointerdown" });

test("the panel with one issue shows it in full", async () => {
  issues = [issueOf(2, { labels: [bug], assignee: alice })];
  const { el, names } = await shown([2]);
  assert.equal(el.hidden, false);
  assert.deepEqual(names, ["ACME-2"]);
  const { Status, Priority, Size, Assignee, Labels, Repository } = factsOf(el);
  assert.deepEqual({ Status, Priority, Size, Assignee, Labels, Repository },
    { Status: "Todo", Priority: "High", Size: "M", Assignee: "Alice", Labels: "Bug", Repository: "One you can’t read" });
  for (const word of ["ACME-2", "Issue 2", "No branch yet. Push one whose name holds acme-2.", "No branch, no relation and no file yet", "Relations", "Files", "Activity"]) assert.ok(el.textContent.includes(word), word);
});

test("the panel with an epic shows its issues, and nothing of branches", async (t) => {
  const progress = { deliveredCount: 1, issueCount: 2 };
  const cases = [
    { name: "with issues", epicIssues: [issueOf(3), issueOf(4, { status: "delivered" })], progress, says: ["1 of 2 delivered", "ACME-3 Issue 3", "ACME-4 Issue 4"] },
    { name: "with every issue canceled", epicIssues: [issueOf(3, { status: "canceled" })], says: ["1 issue", "ACME-3 Issue 3"] },
    { name: "without issues", epicIssues: [], says: ["No issue yet. The epic takes its status from those it gets."] },
    { name: "without issues, for a reader", epicIssues: [], permissions: ["issues.read"], says: ["No issue yet."], lacks: ["Add issue"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      issues = [issueOf(2, { kind: "epic", progress: c.progress })];
      ({ epicIssues } = c);
      const { panel, selection, el } = await shown([2], c.permissions);
      for (const words of c.says) assert.ok(el.textContent.includes(words), el.textContent);
      for (const words of ["Fixed by", ...(c.lacks || [])]) assert.ok(!el.textContent.includes(words), words);
      assert.equal(factsOf(el).Epic, undefined);
      const section = all(el).find((x) => x.className === "epic-issues");
      await panel.show();
      assert.ok(all(el).includes(section), "the panel shown again keeps the issues it shows");
      issues.push(issueOf(3));
      selection.numbers = new Set(["3"]);
      await panel.show();
      assert.ok(!all(el).some((x) => x.className === "epic-issues"), "an issue shows none");
    });
  }
});

test("the panel follows the selection", async (t) => {
  const cases = [
    { name: "none hides it", numbers: [], hidden: true, names: [null, null] },
    { name: "an issue that isn't there says so", numbers: [9], says: "No such issue", names: [null, null] },
    { name: "several says how many", numbers: [2, 3], says: "2 issues selected", names: [null, null] },
    { name: "several, one of them gone, counts those there are", numbers: [2, 9], says: "1 issue selected", names: [null, null] },
    { name: "another issue replaces the first", numbers: [3], says: "Issue 3", names: [null, "ACME-3"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      issues = [issueOf(2), issueOf(3)];
      const { panel, selection, names, el } = await shown([]);
      assert.equal(el.hidden, true);
      selection.numbers = new Set(c.numbers.map(String));
      await panel.show();
      assert.equal(el.hidden, !!c.hidden);
      if (c.says) assert.ok(el.textContent.includes(c.says), el.textContent);
      assert.deepEqual(names, c.names);
    });
  }
});

// activityIn is the activity beneath the panel, and shownInstead whether the page's own conversation shows, which gives it its
// place.
const activityIn = (el) => el.querySelector(".activity-column");
const shownInstead = () => !conversationElement().hidden;

test("a read of an issue that fails says why, and leaves no other issue's activity", async (t) => {
  const cases = [
    { name: "a failure is tried again", refusal: problem(500, "Broken"), from: 2, keeps: false, triedAgain: true },
    { name: "a refusal for good isn't", refusal: problem(403, "Not yours"), from: 2, keeps: false, triedAgain: false },
    { name: "the same issue's activity stays", refusal: problem(500, "Broken"), from: 3, keeps: true, triedAgain: true },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      issues = [issueOf(2), issueOf(3)];
      converse({ key: "page", title: "Page" });
      const { panel, selection, names, el } = await shown([c.from]);
      const activity = activityIn(el);
      assert.deepEqual([Boolean(activity), shownInstead()], [true, false]);
      readRefusals = { 3: c.refusal };
      selection.numbers = new Set(["3"]);
      await panel.show();
      await wait();
      assert.ok(el.textContent.includes((await c.refusal.json()).detail), el.textContent);
      assert.deepEqual([activityIn(el), shownInstead()], c.keeps ? [activity, false] : [null, true]);
      assert.equal(names.at(-1), "3");
      const count = readCount;
      await new Promise((resolve) => setTimeout(resolve, 1700));
      assert.equal(readCount > count, c.triedAgain);
    });
  }
});

test("an issue's activity shows beneath its panel, and with several selected there is only the panel", async () => {
  issues = [issueOf(2), issueOf(3)];
  converse({ key: "page", title: "Page" });
  const { panel, selection, el } = await shown([2]);
  const activity = activityIn(el);
  assert.deepEqual(el.children.map((part) => part.className), ["issue-panel", "activity-column"]);
  await panel.show();
  assert.equal(activityIn(el), activity, "the panel shown again keeps it, with what its viewer writes there");
  const select = async (...numbers) => { selection.numbers = new Set(numbers.map(String)); await panel.show(); };
  await select(3);
  assert.notEqual(activityIn(el), activity);
  assert.deepEqual([el.children.length, shownInstead()], [2, false]);
  await select(2, 3);
  assert.deepEqual([activityIn(el), shownInstead()], [null, true]);
  await select();
  assert.deepEqual([el.hidden, shownInstead()], [true, true]);
});

test("another issue's activity shows without the filter of the one before", async () => {
  history.replaceState(null, "", "/acme/issues?types=action&view=mine");
  issues = [issueOf(2), issueOf(3)];
  const { panel, selection } = await shown([2]);
  assert.equal(location.search, "?types=action&view=mine");
  selection.numbers = new Set(["3"]);
  await panel.show();
  assert.equal(location.search, "?view=mine");
});

test("what is linked to the issue unfolds, and stays unfolded for the next one", async () => {
  issues = [issueOf(2), issueOf(3)];
  const { panel, selection, el } = await shown([2]);
  const relations = () => el.querySelector(".issue-panel").children.find((x) => x.textContent.startsWith("Relations"));
  const toggle = () => all(el.querySelector(".issue-panel-linked")).find((x) => x.tagName === "BUTTON");
  assert.deepEqual([relations().hidden, toggle().textContent, toggle().getAttribute("aria-expanded")], [true, "Show", "false"]);
  toggle().click();
  assert.deepEqual([relations().hidden, toggle().textContent, toggle().getAttribute("aria-expanded")], [false, "Hide", "true"]);
  selection.numbers = new Set(["3"]);
  await panel.show();
  assert.deepEqual([relations().hidden, toggle().textContent], [false, "Hide"]);
});

test("a part of the panel whose issue changed elsewhere stays in place", async () => {
  issues = [issueOf(2)];
  const { panel, el } = await shown([2]);
  const description = all(el).find((x) => x.textContent === "No description yet. Edit adds one.");
  issues = [issueOf(2, { status: "in_progress", version: 3 })];
  await panel.show();
  assert.equal(factsOf(el).Status, "In progress");
  assert.ok(all(el).includes(description));
});

test("several issues show what they share", async (t) => {
  const cases = [
    { name: "all the same", second: {}, want: { Status: "Todo", Priority: "High", Size: "M", Assignee: "Nobody yet", Labels: "No labels", Epic: "No epic" } },
    { name: "nothing the same", second: { status: "backlog", priority: "low", estimate: "none", assignee: alice, labels: [bug], epic: { number: 7, title: "Billing" } },
      want: { Status: "Mixed", Priority: "Mixed", Size: "Mixed", Assignee: "Mixed", Labels: "Mixed", Epic: "Mixed" } },
    { name: "one label of two shared", first: { labels: [bug] }, second: { labels: [bug, docs] }, want: { Status: "Todo", Priority: "High", Size: "M", Assignee: "Nobody yet", Labels: "Mixed", Epic: "No epic" } },
    { name: "the same labels in another order", first: { labels: [docs, bug] }, second: { labels: [bug, docs] },
      want: { Status: "Todo", Priority: "High", Size: "M", Assignee: "Nobody yet", Labels: "DocsBug", Epic: "No epic" } },
  ];
  for (const c of cases) {
    for (const [viewer, permissions] of [["a writer", ["issues.read", "issues.write"]], ["a reader", ["issues.read"]]]) {
      await t.test(c.name + ", for " + viewer, async () => {
        issues = [issueOf(2, c.first), issueOf(3, c.second)];
        const { el } = await shown([2, 3], permissions);
        assert.deepEqual(factsOf(el), c.want);
        assert.equal(!!buttonIn(rowOf(el, "Status")), viewer === "a writer");
      });
    }
  }
});

test("a change of several issues", async (t) => {
  const cases = [
    { name: "changes each from the version it was read at", label: "Priority", pick: "Urgent", want: [[2, '"2"', { priority: "urgent" }], [3, '"3"', { priority: "urgent" }]] },
    { name: "leaves an issue that has the value already", label: "Status", pick: "Backlog", second: { status: "backlog" }, want: [[2, '"2"', { status: "backlog" }]] },
    { name: "unassigns", label: "Assignee", pick: "Nobody", second: { assignee: alice }, want: [[3, '"3"', { assigneeID: null }]] },
    { name: "puts each in an epic", label: "Epic", pick: "BillingACME-7", second: { epic: { number: 7, title: "Billing" } }, want: [[2, '"2"', { epicNumber: 7 }]] },
    { name: "says which issue someone else changed", label: "Size", pick: "XS", refusals: { 3: problem(412, "Changed") }, count: 2,
      says: ["1 of 2 issues wasn’t changed", "ACME-3: someone else changed it meanwhile. Try again."] },
    { name: "says why each issue failed", label: "Size", pick: "XS", refusals: { 2: problem(403, "You may not"), 3: problem(404, "Gone") }, count: 2,
      says: ["2 of 2 issues weren’t changed", "ACME-2: You may not", "ACME-3: Gone"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      issues = [issueOf(2), issueOf(3, c.second)];
      refusals = c.refusals || {};
      const { el } = await shown([2, 3]);
      buttonIn(rowOf(el, c.label)).click();
      pick(c.pick);
      await wait();
      if (c.want) assert.deepEqual(patches, c.want);
      else assert.equal(patches.length, c.count);
      for (const words of c.says || []) assert.ok(el.textContent.includes(words), el.textContent);
      assert.equal(el.textContent.includes("changed"), !!c.says);
    });
  }
});

test("a change that starts an agent on several issues asks first", async (t) => {
  const builder = { id: "a1", displayName: "Builder", kind: "agent" }, reviewer = { id: "a2", displayName: "Reviewer", kind: "agent" };
  const assigned = (number, version = number) => [number, `"${version}"`, { assigneeID: "a1" }];
  const once = "Builder starts on it now, and that is work that costs. It writes a plan first, and pushes nothing before the plan gets a yes.";
  const each = "Builder starts on each of them now, and each start is work that costs. It writes a plan first, and pushes nothing before the plan gets a yes.";
  const cases = [
    { name: "both start", title: "Give 2 issues to Builder?", says: [each], action: "Give them to Builder", want: [assigned(2), assigned(3)] },
    { name: "one is its own, with a drive", second: { assignee: builder, drive: { state: "asleep" } }, title: "Give 1 issue to Builder?", says: [once], action: "Give it to Builder", want: [assigned(2)] },
    { name: "one is its own, with a task at work", second: { assignee: builder, task: { number: 4, state: "waiting" } }, title: "Give 1 issue to Builder?", says: [once], action: "Give it to Builder", want: [assigned(2)] },
    { name: "one is its own, and idle", second: { assignee: builder, task: { number: 4, state: "succeeded" } }, title: "Give 2 issues to Builder?", says: [each], action: "Give them to Builder", want: [assigned(2), assigned(3)] },
    { name: "one is closed, and starts nothing", second: { status: "delivered" }, title: "Give 1 issue to Builder?", says: [once], action: "Give it to Builder", want: [assigned(2), assigned(3)] },
    { name: "another agent stops", first: { assignee: reviewer, drive: { state: "working" } }, second: { assignee: reviewer, drive: { state: "planning" } },
      title: "Give 2 issues to Builder?", says: [each, "Reviewer stops on ACME-2 and ACME-3."], action: "Give them to Builder", want: [assigned(2), assigned(3)] },
    { name: "one is its own and closed", second: { assignee: builder, status: "delivered" }, title: "Give 1 issue to Builder?", says: [once], action: "Give it to Builder", want: [assigned(2)] },
    { name: "one is an epic, which starts none", second: { kind: "epic" }, title: "Give 1 issue to Builder?", says: [once], action: "Give it to Builder", want: [assigned(2), assigned(3)] },
  ];
  const openers = {
    "the button": (el) => all(el).find((x) => x.tagName === "BUTTON" && x.textContent === "Give them to an agent").click(),
    "the assignee's menu": (el) => buttonIn(rowOf(el, "Assignee")).click(),
  };
  for (const c of cases) {
    for (const [from, open] of Object.entries(openers)) {
      await t.test(c.name + ", from " + from, async () => {
        choices.agents = [{ id: "a1", name: "Builder", kind: "agent" }];
        issues = [issueOf(2, c.first), issueOf(3, c.second)];
        const { el } = await shown([2, 3], ["issues.read", "issues.write", "agents.assign"]);
        open(el);
        pick("Builder");
        const dialog = body.querySelector("dialog");
        assert.equal(dialog?.querySelector(".dialog-title").textContent, c.title);
        if (dialog) {
          assert.deepEqual([dialog.querySelectorAll("p").map((x) => x.textContent), patches], [c.says, []], "nothing changes before the answer");
          all(dialog).find((x) => x.tagName === "BUTTON" && x.textContent === c.action);
          dialog.querySelector("form").dispatchEvent({ type: "submit" });
        }
        await wait();
        assert.deepEqual(patches, c.want);
        choices.agents = [];
      });
    }
  }
});

test("Give it to an agent assigns one issue to the agent picked, without a question", async (t) => {
  const assigns = ["issues.read", "issues.write", "agents.assign"], builder = { id: "a1", name: "Builder", kind: "agent" };
  const given = (el) => all(el).find((x) => x.tagName === "BUTTON" && x.textContent === "Give it to an agent");
  t.after(() => { choices.agents = []; });
  await t.test("the agent picked", async () => {
    choices.agents = [builder];
    issues = [issueOf(2)];
    const { el } = await shown([2], assigns);
    given(el).click();
    pick("Builder");
    await wait();
    assert.deepEqual(patches, [[2, '"2"', { assigneeID: "a1" }]]);
    assert.equal(body.querySelectorAll("dialog").length, 0);
  });
  const cases = [
    { name: "a viewer who doesn't assign agents", permissions: ["issues.read", "issues.write"] },
    { name: "an epic", changes: { kind: "epic" } },
    { name: "an issue an agent works on", changes: { drive: { state: "working" } } },
    { name: "an organization without agents", agents: [] },
  ];
  for (const c of cases) {
    await t.test("nothing for " + c.name, async () => {
      choices.agents = c.agents ?? [builder];
      issues = [issueOf(2, c.changes)];
      const { el } = await shown([2], c.permissions ?? assigns);
      assert.equal(given(el), undefined);
    });
  }
});

test("the assignee's menu asks nothing where no agent starts", async (t) => {
  const assignee = { id: "a1", displayName: "Builder", kind: "agent" };
  const cases = [
    { name: "one is closed, and the agent works on the other", first: { status: "canceled" }, second: { assignee, drive: { state: "working" } }, permissions: ["agents.assign"], want: [[2, '"2"', { assigneeID: "a1" }]] },
    { name: "a viewer who may not start the idle agent of both", first: { assignee }, second: { assignee }, permissions: [], want: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      choices.agents = [{ id: "a1", name: "Builder", kind: "agent" }];
      issues = [issueOf(2, c.first), issueOf(3, c.second)];
      const { el } = await shown([2, 3], ["issues.read", "issues.write", ...c.permissions]);
      buttonIn(rowOf(el, "Assignee")).click();
      pick("Builder");
      await wait();
      assert.equal(body.querySelector("dialog"), null);
      assert.deepEqual(patches, c.want);
      choices.agents = [];
    });
  }
});

test("Give them to an agent is there for whoever may assign one that would start", async (t) => {
  const cases = [
    { name: "a viewer who assigns agents", want: true },
    { name: "a viewer who doesn't", permissions: ["issues.read", "issues.write"], want: false },
    { name: "issues that are closed", changes: { status: "delivered" }, want: false },
    { name: "epics", changes: { kind: "epic" }, want: false },
    { name: "issues the one agent works on", changes: { assignee: { id: "a1", displayName: "Builder", kind: "agent" }, drive: { state: "working" } }, want: false },
    { name: "an organization without agents", agents: [], want: false },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      choices.agents = c.agents ?? [{ id: "a1", name: "Builder", kind: "agent" }];
      issues = [issueOf(2, c.changes), issueOf(3, c.changes)];
      const { el } = await shown([2, 3], c.permissions ?? ["issues.read", "issues.write", "agents.assign"]);
      assert.equal(el.textContent.includes("Give them to an agent"), c.want);
      choices.agents = [];
    });
  }
});

test("Status offers several issues no Duplicate", async () => {
  issues = [issueOf(2), issueOf(3)];
  const { el } = await shown([2, 3]);
  buttonIn(rowOf(el, "Status")).click();
  assert.deepEqual(menuItems().map((x) => x.textContent), ["Backlog", "Todo", "In progress", "Blocked", "In review", "Merged", "Delivered", "Canceled"]);
  closeMenus();
});

test("Assignee offers several issues the agents who may take each", async (t) => {
  const agents = [{ id: "a1", name: "Beth", kind: "agent" }, { id: "a2", name: "Carl", kind: "agent" }];
  const beth = { id: "a1", displayName: "Beth", kind: "agent" };
  const cases = [
    { name: "a viewer who assigns agents", permissions: ["agents.assign"], assignees: [null, null], want: ["Beth", "Carl"] },
    { name: "a viewer who doesn't", permissions: [], assignees: [null, null], want: [] },
    { name: "a viewer who doesn't, of issues an agent has", permissions: [], assignees: [beth, beth], want: ["Beth"], checked: "Beth" },
    { name: "a viewer who doesn't, of issues of which an agent has one", permissions: [], assignees: [beth, null], want: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      choices.agents = agents;
      issues = c.assignees.map((assignee, n) => issueOf(n + 2, { assignee }));
      const { el } = await shown([2, 3], ["issues.read", "issues.write", ...c.permissions]);
      buttonIn(rowOf(el, "Assignee")).click();
      const items = menuItems();
      assert.deepEqual(items.map((x) => x.textContent).filter((word) => agents.some((a) => a.name === word)), c.want);
      if (c.checked) assert.equal(items.find((x) => x.textContent === c.checked).getAttribute("aria-checked"), "true");
      closeMenus();
      choices.agents = [];
    });
  }
});

test("the labels of several issues", async (t) => {
  const cases = [
    { name: "a mixed label left alone stays as each issue has it", picks: ["Docs"], want: [[2, '"2"', { labelIDs: ["l1", "l2"] }], [3, '"3"', { labelIDs: ["l2"] }]] },
    { name: "a mixed label checked goes to every issue", picks: ["Bug"], want: [[3, '"3"', { labelIDs: ["l1"] }]] },
    { name: "a mixed label checked and unchecked goes from every issue", picks: ["Bug", "Bug"], want: [[2, '"2"', { labelIDs: [] }]] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      issues = [issueOf(2, { labels: [bug] }), issueOf(3)];
      const { el } = await shown([2, 3]);
      buttonIn(rowOf(el, "Labels")).click();
      for (const word of c.picks) pick(word);
      closeMenus();
      await wait();
      assert.deepEqual(patches, c.want);
    });
  }
});

test("labelsPatch", async (t) => {
  const cases = [
    { name: "adds after those the issue has", labelIDs: ["a"], added: ["b"], removed: [], want: { labelIDs: ["a", "b"] } },
    { name: "removes", labelIDs: ["a", "b"], added: [], removed: ["a"], want: { labelIDs: ["b"] } },
    { name: "one for another", labelIDs: ["a"], added: ["b"], removed: ["a"], want: { labelIDs: ["b"] } },
    { name: "changes nothing where the issue has it already", labelIDs: ["a"], added: ["a"], removed: ["b"], want: null },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(labelsPatch(c.labelIDs, c.added, c.removed), c.want));
});

test("changeIssues sends a few changes at a time, and answers the failures in the issues' order", async () => {
  const many = Array.from({ length: 20 }, (_, n) => issueOf(n + 1));
  let atOnce = 0;
  let most = 0;
  const failures = await changeIssues(many, () => ({ status: "todo" }), async ({ number }) => {
    most = Math.max(most, ++atOnce);
    await new Promise((resolve) => setTimeout(resolve, 21 - number));
    atOnce--;
    if (number % 9 === 0) throw new Error("no " + number);
  });
  assert.deepEqual(failures, [["ACME-9", "no 9"], ["ACME-18", "no 18"]]);
  assert.equal(most, 6);
});

test("the shell closes the panel, which drops the selection, while it is open on the page shown", async () => {
  issues = [issueOf(1)];
  const { panel, selection, el } = await shown([1]);
  assert.deepEqual([closeSidePanel(), selection.numbers.size], [true, 0]);
  await panel.show();
  assert.deepEqual([el.hidden, closeSidePanel()], [true, false]);
  await shown([1]);
  body.replaceChildren();
  assert.equal(closeSidePanel(), false, "one of a page that the viewer left");
});
