// Tests of New issue and New epic (lib/newissue.js): what its address fills in, what each of its buttons sets, what it
// sends as the issue is created, or given to an agent, and what stops it. What a draft looks like is in overlay.test.js,
// and what closes one in dialog.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, sent, settled, statuses } from "./support/shell.js";

globalThis.IntersectionObserver = class { observe() {} disconnect() {} };
const { askedOf, newIssueLink, openNewIssue } = await import("../public/assets/lib/newissue.js");
const { issueContext } = await import("../public/assets/lib/issue.js");
const { issueCan } = await import("../public/assets/lib/issues.js");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { setMe } = await import("../public/assets/lib/state.js");
setMe({ id: "u9" });

const { body } = document, org = { slug: "acme", name: "Acme" }, issues = "/orgs/acme/issues", labels = "/orgs/acme/labels";
const web = { id: "r1", slug: "web" }, docs = { id: "r2", slug: "docs" }, handbook = { id: "r3", slug: "handbook" };
const ana = { userID: "u1", displayName: "Ana" }, builder = { id: "a1", name: "Builder" }, links = { id: "a2", name: "Links", repositoryID: "r2" };
// pageOf is a page of issues whose viewer may write issues in web and docs, and holds held at the organization.
const pageOf = (...held) => ({ org, can: (p, about) => held.includes(p) || (p === "issues.write" && [web, docs].includes(about?.repository)),
  choices: { members: [ana], agents: [builder, links], agentIDs: new Set(["a1", "a2"]), repositories: [web, docs, handbook], labels: [{ id: "l1", name: "bug", color: "red" }, { id: "l2", name: "docs", color: "gray" }],
    epics: [{ number: 7, identifier: "ACME-7", title: "Links **open**", open: true }, { number: 9, identifier: "ACME-9", title: "Old work", open: false }] } });
const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
const buttonIn = (el, words) => el.querySelectorAll("button").find((button) => wordsOf(button) === words);
const factOf = (el, name) => el.querySelectorAll(".draft-fact").find((button) => button.getAttribute("aria-label").startsWith(name + ": "));
const facts = (el) => el.querySelectorAll(".draft-fact").map((button) => button.getAttribute("aria-label"));
const rows = () => body.querySelector(".menu").querySelectorAll(".menu-item");
// pick picks the row of words in the menu that button opens.
function pick(button, words) {
  button.click();
  rows().find((row) => wordsOf(row) === words).click();
}
const write = (el, subject, text = "") => { el.querySelector(".draft-subject").value = subject; el.querySelector(".draft-text").value = text; };
const submit = async (el) => { el.querySelector("form").requestSubmit(); await settled(); await settled(); };
const refusalOf = (el) => (el.querySelector("[role=alert]").hidden ? null : wordsOf(el.querySelector("[role=alert]")));
const isGiving = (el) => !buttonIn(el, "Create and give to an agent").hidden;

beforeEach(() => {
  closeMenu();
  body.querySelectorAll("dialog").forEach((el) => el.close());
  sent.length = 0;
  for (const path of Object.keys(statuses)) delete statuses[path];
  Object.assign(answers, { [issues]: { number: 12, identifier: "ACME-12" }, [labels]: { id: "l3", name: "gifts", color: "gray" } });
});

test("New issue's address says what it fills in, and reads back as it was", () => {
  const cases = [
    { asked: {}, href: "/acme/issues/new", read: { kind: "issue", epicNumber: null, repositoryID: null } },
    { asked: { kind: "epic" }, href: "/acme/issues/new?kind=epic", read: { kind: "epic", epicNumber: null, repositoryID: null } },
    { asked: { epicNumber: 7, repositoryID: "r1" }, href: "/acme/issues/new?epic=7&repository=r1", read: { kind: "issue", epicNumber: 7, repositoryID: "r1" } },
  ];
  for (const { asked, href, read } of cases) {
    assert.equal(newIssueLink(pageOf(), asked).href, href);
    assert.deepEqual(askedOf(new URL(href, location.href).searchParams), read);
  }
});

test("a link to New issue opens it over the page, and leaves another tab to the browser", () => {
  const { onclick } = newIssueLink(pageOf(), { epicNumber: 7 });
  let preventedCount = 0;
  const press = (keys) => onclick({ preventDefault: () => preventedCount++, ...keys });
  [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }].forEach(press);
  assert.deepEqual([preventedCount, body.querySelector("dialog")], [0, null]);
  press({});
  assert.deepEqual([preventedCount, wordsOf(body.querySelector(".dialog-title")), factOf(body, "Epic").getAttribute("aria-label")], [1, "A new issue in Acme", "Epic: ACME-7 Links open"]);
});

test("what a draft starts with", async (t) => {
  const cases = [
    { name: "an issue", asked: {}, facts: ["Status: Backlog", "Priority: No priority", "Size: No size", "Assignee: Nobody yet", "Labels: None", "Epic: No epic", "Repository: Choose a repository"], action: "Create issue" },
    { name: "an issue of an epic, about a repository", asked: { epicNumber: 7, repositoryID: "r2" },
      facts: ["Status: Backlog", "Priority: No priority", "Size: No size", "Assignee: Nobody yet", "Labels: None", "Epic: ACME-7 Links open", "Repository: docs"], action: "Create issue" },
    { name: "an epic, which is in none and no agent works on", asked: { kind: "epic", epicNumber: 7 },
      facts: ["Status: Backlog", "Priority: No priority", "Size: No size", "Assignee: Nobody yet", "Labels: None", "Repository: Choose a repository"], action: "Create epic" },
    { name: "a repository that the viewer writes no issue in", asked: { repositoryID: "r3" },
      facts: ["Status: Backlog", "Priority: No priority", "Size: No size", "Assignee: Nobody yet", "Labels: None", "Epic: No epic", "Repository: Choose a repository"], action: "Create issue" },
  ];
  for (const { name, asked, facts: want, action } of cases) {
    await t.test(name, () => {
      const el = openNewIssue(pageOf(), asked);
      assert.deepEqual(facts(el), want);
      assert.equal(wordsOf(el.querySelector(".dialog-actions").querySelectorAll("button").at(-1)), action);
    });
  }
});

test("whoever writes issues in one repository alone creates one there", () => {
  const page = pageOf();
  const el = openNewIssue({ ...page, can: (p, about) => p === "issues.write" && about?.repository === docs });
  assert.equal(factOf(el, "Repository").getAttribute("aria-label"), "Repository: docs");
});

test("what is set before the issue exists is sent with it, and its page shows", async () => {
  const el = openNewIssue(pageOf());
  write(el, "  Links open  ", "At once.");
  pick(factOf(el, "Status"), "Todo");
  pick(factOf(el, "Priority"), "High");
  pick(factOf(el, "Size"), "S");
  pick(factOf(el, "Assignee"), "Ana");
  pick(factOf(el, "Labels"), "bug");
  pick(factOf(el, "Epic"), "Links openACME-7");
  pick(factOf(el, "Repository"), "web");
  assert.deepEqual(facts(el), ["Status: Todo", "Priority: High", "Size: S", "Assignee: Ana", "Labels: bug", "Epic: ACME-7 Links open", "Repository: web"]);
  await submit(el);
  assert.deepEqual(sent, [["POST", issues, { kind: "issue", title: "Links open", description: "At once.", status: "todo", priority: "high", estimate: "s", assigneeID: "u1", epicNumber: 7, repositoryID: "r1", labelIDs: ["l1"] }]]);
  assert.equal(body.contains(el), false);
});

test("no menu offers what a new issue can't take: Duplicate, or an epic that is closed", () => {
  const el = openNewIssue(pageOf());
  factOf(el, "Status").click();
  assert.equal(rows().map(wordsOf).includes("Duplicate"), false);
  closeMenu();
  factOf(el, "Epic").click();
  assert.deepEqual(rows().map(wordsOf), ["No epic", "Links openACME-7"]);
});

test("a draft says what it lacks, one thing at a time, and creates nothing", async () => {
  const el = openNewIssue(pageOf());
  await submit(el);
  assert.deepEqual([refusalOf(el), document.activeElement], ["Write the subject line of the issue.", el.querySelector(".draft-subject")]);
  write(el, "Links open");
  await submit(el);
  assert.deepEqual([refusalOf(el), document.activeElement, sent], ["Choose the repository that the issue belongs to.", factOf(el, "Repository"), []]);
});

test("a label is made in lower case, as the Labels dialog makes it, and is no longer than one may be", async () => {
  const el = openNewIssue(pageOf("issues.manage"), { repositoryID: "r1" });
  factOf(el, "Labels").click();
  const search = body.querySelector(".menu input[type=search]");
  assert.equal(search.getAttribute("maxlength"), "50");
  search.value = "Gifts";
  search.dispatchEvent({ type: "input", bubbles: true });
  assert.deepEqual(rows().map(wordsOf), ["New label “gifts”"]);
  rows()[0].click();
  closeMenu();
  write(el, "Links open");
  await submit(el);
  assert.deepEqual(sent.find(([, path]) => path === labels), ["POST", labels, { name: "gifts", color: "gray", description: "" }]);
});

test("Preview shows a draft as its page will, and Write goes back to the first box that is empty", async (t) => {
  const cases = [
    { name: "written in full", subject: "Links **open**", text: "At once.", shows: "Links open", focused: ".draft-text" },
    { name: "without a subject line", subject: "", text: "At once.", shows: "No subject line yet", focused: ".draft-subject" },
  ];
  for (const { name, subject, text, shows, focused } of cases) {
    await t.test(name, async () => {
      sent.length = 0;
      answers["/orgs/acme/issues/preview"] = { descriptionHTML: "<p>At once.</p>" };
      const el = openNewIssue(pageOf()), [written, shown] = el.querySelectorAll(".draft-words");
      write(el, subject, text);
      buttonIn(el, "Preview").click();
      await settled();
      assert.deepEqual([written.hidden, shown.hidden, wordsOf(shown.querySelector(".draft-subject"))], [true, false, shows]);
      assert.deepEqual(sent, [["POST", "/orgs/acme/issues/preview", { description: text }]]);
      buttonIn(el, "Write").click();
      assert.deepEqual([written.hidden, shown.hidden, document.activeElement === el.querySelector(focused)], [false, true, true]);
    });
  }
});

test("Create and give to an agent assigns the issue to the agent picked as it is created", async () => {
  const el = openNewIssue(pageOf("agents.assign"), { repositoryID: "r1" });
  write(el, "Links open");
  const give = buttonIn(el, "Create and give to an agent");
  give.click();
  assert.deepEqual(rows().map(wordsOf), ["Builder"], "the agents that work in its repository");
  rows()[0].click();
  await settled();
  await settled();
  assert.deepEqual(sent.map(([, path, { assigneeID }]) => [path, assigneeID]), [[issues, "a1"]]);
});

test("a draft is offered to agents only where one could take it, by who may give it", async (t) => {
  const cases = [
    { name: "by who may assign agents", page: pageOf("agents.assign"), want: true },
    { name: "not by who may not", page: pageOf(), want: false },
    { name: "not once an agent has it", page: pageOf("agents.assign"), set: (el) => pick(factOf(el, "Assignee"), "Builder"), want: false },
    { name: "still once a person has it", page: pageOf("agents.assign"), set: (el) => pick(factOf(el, "Assignee"), "Ana"), want: true },
  ];
  for (const { name, page, set = () => {}, want } of cases) {
    await t.test(name, () => {
      const el = openNewIssue(page);
      set(el);
      assert.equal(isGiving(el), want);
    });
  }
});

test("an agent that doesn't work in the repository picked since no longer has the issue", () => {
  const el = openNewIssue(pageOf("agents.assign"));
  pick(factOf(el, "Repository"), "docs");
  pick(factOf(el, "Assignee"), "Links");
  assert.equal(factOf(el, "Assignee").getAttribute("aria-label"), "Assignee: Links");
  pick(factOf(el, "Repository"), "web");
  assert.equal(factOf(el, "Assignee").getAttribute("aria-label"), "Assignee: Nobody yet");
});

test("a label that nobody made yet is made with the issue, by who may, and once however often it is tried", async () => {
  const el = openNewIssue(pageOf("issues.manage"), { repositoryID: "r1" });
  write(el, "Gifts");
  factOf(el, "Labels").click();
  const search = body.querySelector(".menu").querySelector("input"), type = (words) => { search.value = words; search.dispatchEvent({ type: "input" }); };
  type("doc");
  assert.deepEqual(rows().map(wordsOf), ["docs", "New label “doc”"]);
  type("DOCS");
  assert.deepEqual(rows().map(wordsOf), ["docs"], "a name that a label has makes none");
  type("gifts");
  search.dispatchEvent({ type: "keydown", key: "Enter", bubbles: true, preventDefault() {} });
  assert.deepEqual([rows().map(wordsOf), factOf(el, "Labels").getAttribute("aria-label"), sent], [["bug", "docs", "gifts"], "Labels: gifts", []]);
  statuses[issues] = 500;
  await submit(el);
  assert.equal(refusalOf(el) !== null && body.contains(el), true, "what was written stays");
  delete statuses[issues];
  await submit(el);
  assert.deepEqual(sent.map(([, path, { name, labelIDs }]) => [path, name ?? labelIDs]), [[labels, "gifts"], [issues, ["l3"]], [issues, ["l3"]]]);
});

test("whoever may not make a label is told who may", async (t) => {
  const { choices } = pageOf(), managed = { ...web, viewerPermissions: ["issues.read", "issues.write", "issues.manage"] };
  const epic = { number: 7, identifier: "ACME-7", repository: managed, viewerPermissions: managed.viewerPermissions, version: 1 };
  const cases = [
    { name: "from a list", page: pageOf() },
    { name: "from the page of an epic that they manage alone", page: issueContext({ issue: epic }, { org, can: issueCan(() => false, [managed]), choices: { ...choices, repositories: [managed] } }) },
  ];
  for (const { name, page } of cases) {
    await t.test(name, () => {
      const el = openNewIssue(page);
      factOf(el, "Labels").click();
      const search = body.querySelector(".menu").querySelector("input");
      search.value = "gifts";
      search.dispatchEvent({ type: "input" });
      assert.deepEqual([rows().length, wordsOf(body.querySelector(".menu-note"))], [0, "No label is named “gifts”. Whoever manages issues makes new ones."]);
      closeMenu();
    });
  }
});

test("a draft with words in it asks before they go, and an empty one closes", async () => {
  const el = openNewIssue(pageOf());
  write(el, "", "At once.");
  el.querySelector("[aria-label=Close]").click();
  const asked = body.querySelectorAll("dialog").at(-1);
  assert.deepEqual([wordsOf(asked.querySelector(".dialog-title")), wordsOf(asked.querySelector("form"))], ["Discard this issue?", "What you wrote goes with it."]);
  asked.close();
  write(el, " ", "");
  el.querySelector("[aria-label=Close]").click();
  await settled();
  assert.equal(body.contains(el), false);
});

test("New issue's address opens it over the issues, and New epic over the epics, with what the address fills in", async (t) => {
  const { default: draw } = await import("../public/assets/pages/org/issues.js");
  const shownOrg = { ...org, viewerPermissions: ["org.read"], viewerIssuePermissions: ["issues.read", "issues.write"] }, main = document.createElement("main");
  const repositories = [web, docs].map((r) => ({ ...r, viewerPermissions: ["issues.read", "issues.write"] }));
  const viewOf = (id, name) => ({ id, name, builtIn: true, shared: true, definition: { layout: "table", filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: ["status"], groupLayout: "grids", emptyGroupsShown: false } });
  const views = [viewOf("all", "All issues"), viewOf("epics", "Epics")], epics = pageOf().choices.epics.map((e) => ({ ...e, status: e.open ? "todo" : "delivered" }));
  const from = location.href;
  t.mock.method(history, "replaceState", (state, title, address) => { location.href = new URL(address, location.href).href; }); // the view names itself
  body.append(main);
  t.after(() => { main.remove(); location.href = from; });
  const cases = [
    { search: "?epic=7&repository=r2", address: "/acme/issues", title: "A new issue in Acme", filled: ["Epic: ACME-7 Links open", "Repository: docs"] },
    { search: "?kind=epic&repository=r1", address: "/acme/issues/views/epics", title: "A new epic in Acme", filled: ["Repository: web"] },
  ];
  for (const { search, address, title, filled } of cases) {
    await t.test(search, async () => {
      Object.assign(answers, { "/orgs/acme/members": { members: [ana] }, "/orgs/acme/agents": { agents: [builder] }, "/orgs/acme/repos": { repositories }, [labels]: { labels: [] }, [issues]: { issues: epics },
        [issues + "/groups"]: { count: 0, groups: [] }, "/orgs/acme/issue-views": { views }, "/orgs/acme/issue-views/all": views[0], "/orgs/acme/issue-views/epics": views[1] });
      location.href = "https://cobranch.test/acme/issues/new" + search;
      await draw({ org: shownOrg, main, can: () => false, sub: "new", rest: [], head: null });
      const el = body.querySelector("dialog");
      assert.deepEqual([location.pathname + location.search, wordsOf(el.querySelector(".dialog-title")), facts(el).filter((fact) => /^(Epic|Repository): /.test(fact))], [address, title, filled]);
      el.close();
    });
  }
});
