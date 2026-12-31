// Tests of an issue's page (lib/issuepage.js) in the shell: which parts a writer, a reader and a visitor see and in what order,
// the breadcrumbs, with what is done with the issue as a whole, the same on a phone, how the page draws itself again, and what
// stands for an issue that isn't there. What each part says is in its own module's test. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, asked, sent, settled } from "./support/shell.js";

globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
const { orgPages } = await import("../public/assets/lib/assets.js");
const { showIssue } = await import("../public/assets/lib/issuepage.js");
const { frame } = await import("../public/assets/lib/layout.js");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { setMe } = await import("../public/assets/lib/state.js");
const issues = await import("../public/assets/pages/org/issues.js");
orgPages.set("issues", issues);
setMe({ id: "u1", displayName: "Noa Levi" });

const { body } = document, place = "/orgs/acme/issues/2", at = "2026-12-27T10:00:00Z", noa = { id: "u1", kind: "user", displayName: "Noa Levi", username: "noa" };
const web = { id: "r1", slug: "web" };
const issue = { id: "i2", number: 2, identifier: "ACME-2", kind: "issue", title: "Fix the `footer`", status: "todo", priority: "high", estimate: "none", assignee: null, repository: web, labels: [], epic: null, blockedBy: [],
  branches: [], description: "Why it matters.", descriptionFormat: "markdown", descriptionHTML: "<p>Why it matters.</p>", createdAt: at, createdBy: noa, version: 3 };
const opened = { id: "e1", kind: "created", actor: noa, at, changes: [] };
const file = { id: "f1", title: "crash.log", kind: "file", head: 1, mediaType: "text/plain", size: 2048, openToReaders: true, readable: true, manageable: false, attachedAt: at, version: 1 };
const relation = { kind: "blocks", issue: { identifier: "ACME-5", number: 5, status: "backlog", title: "Ship it" }, createdAt: at };
const builder = { id: "a1", name: "Builder" };
// The viewers: who may write issues in the organization and give them to agents, who reads them, and a visitor.
const viewers = { writer: ["org.read", "issues.read", "issues.write", "agents.assign", "agents.read"], reader: ["org.read", "issues.read"], visitor: [] };
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
const nameOf = (button) => button.getAttribute("aria-label") || wordsOf(button);

// answersFor has the API answer for the issue, with changes to it and with lists, those of its parts that aren't empty.
function answersFor(changes = {}, { events = [opened], relations = [], branches = [], artifacts = [], grants = [] } = {}) {
  Object.assign(answers, { [place]: { ...issue, ...changes }, [place + "/activity"]: { events }, [place + "/relations"]: { relations }, [place + "/branches"]: { branches }, [place + "/artifacts"]: { artifacts },
    [place + "/access"]: { grants }, "/orgs/acme/members": { members: [{ userID: "u1", displayName: "Noa Levi" }] }, "/orgs/acme/agents": { agents: [builder] }, "/orgs/acme/labels": { labels: [] },
    "/orgs/acme/repos": { repositories: [{ ...web, viewerPermissions: [], summary: {} }] }, "/orgs/acme/issues": { issues: [] } });
}
// show opens the issue's page as viewer, under identifier, and answers the main element.
async function show(viewer = "writer", identifier = "ACME-2") {
  const permissions = viewers[viewer], org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: permissions, viewerIssuePermissions: permissions.filter((p) => p.startsWith("issues.")) };
  const can = (p) => permissions.includes(p), main = frame({ org, can, crumbs: [{ label: "Acme", href: "/acme" }, ...issues.crumbs({ org, sub: identifier })], subject: null });
  await showIssue(org, main, can, identifier);
  return main;
}
// partsOf are the page's parts, top to bottom, each by the heading that names it, or by its class.
const partsOf = (main) => main.children.filter((el) => !el.hidden).map((el) => (el.className === "issue-head" ? "head" : el.querySelector("h2")?.textContent ?? el.className));
// trail is the page's breadcrumbs, with its tools. The page left stays before it, on its way out.
const trail = () => app.querySelectorAll(".app-crumbs").at(-1);

beforeEach(() => {
  closeMenu();
  for (const path of Object.keys(answers)) delete answers[path];
  [asked.length, sent.length] = [0, 0];
});

test("the page shows an issue's parts from what it is to its activity", async (t) => {
  const full = { relations: [relation], artifacts: [file] };
  const cases = [
    { name: "a writer, an issue that has everything", viewer: "writer", lists: full, parts: ["head", "Fixed by", "Give ACME-2 to an agent", "issue-text", "Relations", "Files", "Activity"] },
    { name: "a writer, a new one, whose parts say how to fill them", viewer: "writer", parts: ["head", "Fixed by", "Give ACME-2 to an agent", "issue-text", "Relations", "Files", "Activity"] },
    { name: "a reader, an issue that has everything", viewer: "reader", lists: full, parts: ["head", "Fixed by", "issue-text", "Relations", "Files", "Activity"] },
    { name: "a reader, a new one, without what is empty", viewer: "reader", parts: ["head", "Fixed by", "issue-text", "Activity"] },
    { name: "a visitor", viewer: "visitor", lists: full, parts: ["head", "Fixed by", "issue-text", "Relations", "Files", "Activity"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answersFor({}, c.lists);
      const main = await show(c.viewer);
      assert.deepEqual(partsOf(main), c.parts);
      assert.deepEqual([wordsOf(main.querySelector("h1")), main.querySelector("h1").querySelector("code").textContent], ["Fix the footer", "footer"]);
      assert.equal(asked.includes(place + "/access"), c.viewer !== "visitor", "whom it is shared with is for members");
    });
  }
});

test("the breadcrumbs lead back to where the viewer found the issue, with what they may do with it", async (t) => {
  const cases = [
    { name: "a writer", viewer: "writer", crumbs: ["Acme", "Issues", "ACME-2"], tools: ["Copy a branch name: acme-2-fix-the-footer", "Edit", "More", "Give it to an agent"] },
    { name: "a reader", viewer: "reader", crumbs: ["Acme", "Issues", "ACME-2"], tools: ["Copy a branch name: acme-2-fix-the-footer", "More"] },
    { name: "a visitor", viewer: "visitor", crumbs: ["Acme", "web", "Issues", "ACME-2"], tools: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answersFor();
      await show(c.viewer);
      assert.deepEqual([trail().querySelectorAll(".crumbs-step").map(wordsOf), trail().querySelectorAll("button").map(nameOf)], [c.crumbs, c.tools]);
    });
  }
});

test("a phone has the way back in its header, and what the page is there to do at its foot", async (t) => {
  const cases = [
    { name: "a writer", viewer: "writer", more: true, actions: ["Give it to an agent", "Edit"] },
    { name: "a writer, while an agent works on it", viewer: "writer", changes: { drive: true }, more: true, actions: ["Edit"] },
    { name: "a reader", viewer: "reader", more: true, actions: null },
    { name: "a visitor", viewer: "visitor", more: false, actions: null },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answersFor(c.changes);
      if (c.changes) answers[place + "/drive"] = { id: "d1", agent: { id: "a1", displayName: "Builder" }, assignedBy: noa, state: "working", task: { number: 4, state: "running" }, plans: [], createdAt: at, version: 1 };
      await show(c.viewer);
      const header = app.querySelector(".phone-header"), actions = app.querySelector(".phone-actions"), bar = app.querySelector(".phone-bar");
      assert.equal(wordsOf(header.querySelector(".phone-header-parent")), "Issues / ACME-2");
      assert.equal(header.querySelectorAll("button").some((button) => nameOf(button) === "More"), c.more);
      assert.deepEqual(actions.hidden ? null : actions.querySelectorAll("button").map(nameOf), c.actions);
      assert.equal(!!bar && !bar.hidden, !c.actions, "the places give way to the actions");
    });
  }
});

test("More copies the issue's key, a branch's name and its link, and deletes it for who manages issues", async () => {
  answersFor();
  await show("writer");
  const copied = [];
  globalThis.navigator.clipboard ??= {};
  globalThis.navigator.clipboard.writeText = async (text) => { copied.push(text); };
  const more = () => {
    trail().querySelectorAll("button").find((button) => nameOf(button) === "More").click();
    return body.querySelector(".menu").querySelectorAll(".menu-item");
  };
  assert.deepEqual(more().map(wordsOf), ["Copy key", "Copy branch name", "Copy link"]);
  for (const n of [0, 1, 2]) {
    closeMenu();
    more()[n].click();
  }
  assert.deepEqual(copied, ["ACME-2", "acme-2-fix-the-footer", location.origin + "/acme/issues/ACME-2"]);
  viewers.manager = [...viewers.writer, "issues.manage"];
  await show("manager");
  closeMenu();
  assert.equal(wordsOf(more().at(-1)), "Delete issue");
});

test("a narrow window has the page's details and its activity in two tabs, which a link to a message picks", async (t) => {
  t.after(() => { location.hash = ""; });
  answersFor();
  answers[place + "/timeline"] = { entries: [{ id: "e1", type: "message", at, thread: { id: "t1", version: 1, createdAt: at, messages: [{ id: "m1", version: 1, body: "Words.", author: noa, createdAt: at }] } }], updatesCursor: "1",
    counts: { types: [{ type: "message", entryCount: 1 }], authors: [], keptCount: 1 } };
  let main = await show();
  await settled();
  const tabs = () => main.querySelector(".activity-tabs").querySelectorAll("button");
  assert.deepEqual([main.querySelector(".activity-tabs").dataset.part, tabs().map(wordsOf)], ["details", ["Details", "Activity1"]]);
  tabs()[1].click();
  assert.equal(main.querySelector(".activity-tabs").dataset.part, "activity");
  location.hash = "#message-m1";
  main = await show();
  await settled();
  assert.equal(main.querySelector(".activity-tabs").dataset.part, "activity");
});

test("a change saves from the version the page shows, and the page draws itself again", async () => {
  answersFor();
  const main = await show("writer"), priority = main.querySelector(".issue-facts").querySelectorAll("button").find((button) => button.getAttribute("aria-label").startsWith("Priority"));
  priority.click();
  answers[place] = { ...issue, priority: "low", version: 4 };
  body.querySelector(".menu").querySelectorAll(".menu-item").find((item) => wordsOf(item) === "Low").click();
  await settled();
  await settled();
  assert.deepEqual(sent, [["PATCH", place, { priority: "low" }]]);
  assert.match(wordsOf(main.querySelector(".issue-facts")), /^Todo\s?Low/);
});

test("an epic's page says how far its issues are, and shows them under its description", async (t) => {
  const its = [{ ...issue, id: "i3", number: 3, identifier: "ACME-3", title: "Fold the log", status: "delivered" }, { ...issue, id: "i4", number: 4, identifier: "ACME-4", title: "Search the log" }];
  const cases = [
    { name: "a writer", viewer: "writer", parts: ["issue-head", "card", "issue-text", "epic-section", "Relations", "Files", "Activity"], says: /^One of two issues is delivered\. ACME-4 is next, and nobody has it\./ },
    { name: "a reader", viewer: "reader", parts: ["issue-head", "card", "issue-text", "epic-section", "Activity"], says: /^One of two issues is delivered\. ACME-4 is next, and nobody has it\./ },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answersFor({ kind: "epic", status: "in_progress", statusOrigin: "issues" });
      Object.assign(answers, { "/orgs/acme/issues": { issues: its }, "/orgs/acme/issues/groups": { count: 2, groups: [] }, "/orgs/acme/issue-views": { views: [] },
        "/orgs/acme/issue-views/all": { id: "all", name: "All issues", builtIn: true, definition: { layout: "table", filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: ["status"], groupLayout: "grids", emptyGroupsShown: false } } });
      const main = await show(c.viewer);
      await settled();
      assert.deepEqual(main.children.filter((el) => !el.hidden).map((el) => (["issue-head", "card", "issue-text", "epic-section"].includes(el.className) ? el.className : el.querySelector("h2")?.textContent)), c.parts);
      assert.match(wordsOf(main.querySelector(".issue-standing")), c.says);
      assert.deepEqual(main.querySelectorAll(".epic-part").map((part) => part.getAttribute("title")), ["ACME-3 Delivered", "ACME-4 Todo"]);
    });
  }
});

test("an issue that isn't there says so, with the way back that the viewer has", async (t) => {
  for (const [viewer, words, href] of [["reader", "Back to the issues", "/acme/issues"], ["visitor", "Back to the repositories", "/acme"]]) {
    await t.test(viewer, async () => {
      answersFor();
      delete answers[place];
      const main = await show(viewer), back = main.querySelector("a");
      assert.equal(wordsOf(main.querySelector("h1")).replace(/\u00a0/g, " "), "ACME-2 isn’t there. It was deleted, or you may not see it. Cobranch doesn’t say which.");
      assert.deepEqual([wordsOf(back), back.getAttribute("href")], [words, href]);
    });
  }
});

test("an epic's long description folds until its reader unfolds it", async () => {
  let tell = null;
  globalThis.ResizeObserver = class { constructor(callback) { tell = callback; } observe() {} unobserve() {} disconnect() {} };
  answersFor({ kind: "epic", status: "backlog", statusOrigin: "issues" });
  Object.assign(answers, { "/orgs/acme/issues/groups": { count: 0, groups: [] }, "/orgs/acme/issue-views": { views: [] },
    "/orgs/acme/issue-views/all": { id: "all", name: "All issues", builtIn: true, definition: { layout: "table", filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: ["status"], groupLayout: "grids", emptyGroupsShown: false } } });
  const main = await show("writer"), text = main.querySelector(".issue-text"), box = text.children[0], rest = text.querySelector("button");
  for (const [scrollHeight, hidden] of [[196, true], [400, false]]) {
    Object.assign(box, { scrollHeight, clientHeight: 192 });
    tell();
    assert.equal(rest.hidden, hidden);
  }
  rest.click();
  assert.deepEqual([box.className, text.querySelector("button")], ["", null]);
});
