// Tests of what stands over a view of issues: its head (lib/viewhead.js), whose title opens the views and what can be
// done with this one, whose sentence narrows the list, and on a phone its quick choices; what its bar (lib/viewbar.js)
// offers once the view is changed or matches nothing; and what a view says while it shows no issue (lib/viewempty.js).
// What the sentence says is in issuesentences.test.js, and the bar's panels in viewbar.test.js. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";

const { body } = document;
globalThis.window = globalThis;
globalThis.innerHeight = 900;
globalThis.location = new URL("https://console.test/acme/issues");
globalThis.history = { state: null, replaceState(state, title, address) { location.href = new URL(address, location.href).href; } };
// phone is the window's width as the head hears of it.
const phone = { matches: false, listeners: [], addEventListener(type, listener, { signal }) {
  this.listeners.push(listener);
  signal.addEventListener("abort", () => { this.listeners = this.listeners.filter((one) => one !== listener); });
} };
globalThis.matchMedia = (query) => (query.includes("max-width: 767px") ? phone : { matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.IntersectionObserver = globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.setInterval = () => 0;

// issues are those the API holds, and calls what the Console asked it for: a view, or issues, by their filter's conditions
// on what valueOf reads, and on their text.
let issues, view, calls;
const org = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read", "issues.read", "issues.write"], viewerIssuePermissions: ["issues.read", "issues.write"] };
const valueOf = { status: (i) => i.status, assignee: (i) => (i.assignee ? (i.assignee.id === "u1" ? "me" : i.assignee.id) : "none"), agent: (i) => i.agent ?? "none", kind: (i) => i.kind };
const met = (params) => {
  const { match, conditions } = JSON.parse(params.get("filter") ?? '{"match":"all","conditions":[]}');
  const checks = conditions.map((c) => (i) => (c.property === "text" ? i.title.includes(c.values[0]) : c.values.includes(valueOf[c.property](i))));
  return issues.filter((i) => (match === "any" && checks.length ? checks.some((check) => check(i)) : checks.every((check) => check(i))));
};
const grouped = (list, [property, ...rest]) => (property ? [...new Set(list.map(valueOf[property]))].map((value) => {
  const own = list.filter((i) => valueOf[property](i) === value);
  return { value, count: own.length, ...(rest.length ? { groups: grouped(own, rest) } : {}) };
}) : undefined);
function answerTo(url, method) {
  const { pathname, searchParams } = new URL(url, location.href);
  if (pathname.endsWith("/issue-views")) return { views: [view, { id: "v2", name: "Bugs", builtIn: false, shared: true }, { id: "v3", name: "Agent work", builtIn: false, shared: false, pinned: true }] };
  if (pathname.includes("/issue-views/")) return method === "GET" && !pathname.endsWith("/" + view.id) ? null : view;
  if (/\/issues\/\d+(\/timeline)?$/.test(pathname)) return null; // no issue is read by its number here
  const list = met(searchParams), by = searchParams.get("groupBy")?.split(",").filter(Boolean) ?? [];
  return pathname.endsWith("/groups") ? { count: list.length, groups: grouped(list, by) ?? [] } : { issues: list.filter((i) => !searchParams.get("group") || searchParams.get("group").split(",")[0] === i.status) };
}
globalThis.fetch = (url, { method = "GET", body: sent } = {}) => {
  if (String(url).includes("waitSeconds")) return new Promise(() => {});
  calls.push({ method, path: new URL(url, location.href).pathname, sent: sent && JSON.parse(sent) });
  if (method === "PATCH") return new Promise(() => {}); // once saved, the Console draws the page again, which isn't here
  const data = answerTo(String(url), method);
  return Promise.resolve({ status: data ? 200 : 404, ok: Boolean(data), headers: { get: () => '"1"' }, json: async () => data ?? { detail: "Not found" } });
};
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { setMe, unfollow } = await import("../public/assets/lib/state.js");
const { issuesView } = await import("../public/assets/lib/viewbar.js");
setMe({ id: "u1", displayName: "Noa Levi" });

const issue = (number, status, more) => ({ id: "i" + number, number, identifier: "ACME-" + number, title: "Issue " + number, kind: "issue", status, priority: "none", estimate: "none", assignee: null, labels: [], repository: null,
  createdAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z", version: 1, ...more });
const needsYou = { property: "agent", operator: "is", values: ["needs_you"] };
const settled = async () => { for (let n = 0; n < 12; n++) await new Promise((resolve) => setTimeout(resolve, 0)); };
// show puts view v1 on the page, at address, with the filter's conditions, how many of them an issue meets (match) and what else it says of itself.
async function show({ address = "/acme/issues", conditions = [], match = "all", isPhone = false, options = {}, ...said } = {}) {
  location.href = "https://console.test" + address;
  phone.matches = isPhone;
  view = { id: "v1", name: "All issues", builtIn: true, ...said, definition: { layout: "table", filter: { match, conditions }, groupBy: [], sort: [], properties: ["status"], groupLayout: "grids", emptyGroupsShown: false } };
  body.replaceChildren(...await issuesView({ org, can: () => true, choicesRead: Promise.resolve({ members: [], agents: [], labels: [], epics: [], repositories: [] }), viewID: "v1", ...options }));
  await settled();
}
beforeEach(() => {
  closeMenu();
  calls = [];
  issues = [issue(1, "in_progress", { assignee: { id: "u1", displayName: "Noa Levi" } }), issue(2, "in_progress", { agent: "needs_you" }), issue(3, "blocked"), issue(4, "todo"), issue(5, "delivered")];
});
const shownOf = (selector) => body.querySelectorAll(selector).filter((el) => !el.closest("[hidden]"));
const wordsOf = (selector) => shownOf(selector).map((el) => el.textContent);
const sentence = () => wordsOf(".lead-sentence")[0];
const press = (el, more = {}) => { const event = { type: "click", bubbles: true, preventDefault() { this.defaultPrevented = true; }, ...more }; el.dispatchEvent(event); return Boolean(event.defaultPrevented); };
const part = (words) => shownOf(".lead-sentence-part").find((el) => el.textContent === words);
const conditionsShown = () => wordsOf(".filter-chip-words");
const button = (words) => shownOf("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent) === words);

test("the title opens the views and what the viewer may do with this one", async (t) => {
  const link = ["This view", "Copy link"];
  const cases = [
    { name: "a built-in view", want: ["Built in", "All issues", "Shared with Acme", "Bugs", "Yours", "Agent work", "", ...link] },
    { name: "the viewer's own", said: { name: "Mine", builtIn: false, owner: { id: "u1" }, shared: false },
      want: ["Shared with Acme", "Bugs", "Yours", "Mine", "Agent work", "", "This view", "Rename", "Pin to the Issues menu", "Share with Acme", "Copy link", "", "Delete view"] },
    { name: "one that they share", said: { name: "Ours", builtIn: false, owner: { id: "u1" }, shared: true, pinned: true },
      want: ["Shared with Acme", "Ours", "Bugs", "Yours", "Agent work", "", "This view", "Rename", "Unpin from the Issues menu", "Make personal", "Copy link", "", "Delete view"] },
  ];
  for (const { name, said, want } of cases) {
    await t.test(name, async () => {
      await show(said);
      const title = body.querySelector("h1 .title-menu");
      assert.equal(title.textContent, said?.name ?? "All issues");
      title.click();
      const menu = body.querySelector(".menu");
      assert.deepEqual(menu.querySelectorAll(".menu-heading, .menu-item, .menu-divider").map((el) => el.textContent), want);
      assert.deepEqual(menu.querySelectorAll('[aria-checked="true"]').map((el) => el.textContent), [said?.name ?? "All issues"]);
      closeMenu();
    });
  }
});

test("a view that is gone says so, and its title still opens the others", async () => {
  await show({ options: { viewID: "v9" } });
  assert.deepEqual([wordsOf("h1"), sentence(), shownOf("a.button").map((el) => el.getAttribute("href")), shownOf(".view-bar").length],
    [["No such view"], "This view isn’t there. Someone deleted it, or it is theirs alone.", ["/acme/issues"], 0]);
  body.querySelector(".title-menu").click();
  assert.deepEqual(body.querySelector(".menu").querySelectorAll(".menu-item").map((el) => el.textContent), ["All issues", "Bugs", "Agent work"]);
});

test("New issue is New epic while the list holds epics alone", async () => {
  const made = () => shownOf(".view-head-line a.button").map((el) => [el.textContent, el.getAttribute("href")]);
  await show({ address: "/acme/issues?filter=" + encodeURIComponent('{"match":"all","conditions":[{"property":"kind","operator":"is","values":["epic"]}]}') });
  assert.deepEqual([conditionsShown(), made()], [["Kind is epic"], [["New epic", "/acme/issues/new?kind=epic"]]]);
  button("Remove this filter").click();
  await settled();
  assert.deepEqual([conditionsShown(), made()], [[], [["New issue", "/acme/issues/new"]]]);
});

test("a part of the sentence narrows the list, and the focus goes on to its condition", async () => {
  await show();
  assert.equal(sentence(), "Four issues are open. Two are being built, ACME-3 is blocked, and one waits for a person.");
  assert.equal(shownOf(".lead-sentence-key")[0].getAttribute("href"), "/acme/issues/ACME-3");
  const built = part("Two are being built"), href = built.getAttribute("href");
  assert.equal(press(built, { metaKey: true }), false, "a key that opens another tab leaves the link to the browser");
  assert.deepEqual(conditionsShown(), []);
  assert.equal(press(built), true);
  await settled();
  assert.deepEqual([conditionsShown(), document.activeElement.textContent], [["Status is In progress"], "Status is In progress"]);
  assert.equal(location.pathname + location.search, href);
  assert.equal(sentence(), "Two issues are open. Both are being built, and one waits for a person.");
});

test("a view names itself in the address as it draws, whatever address it is drawn from", async () => {
  await show({ address: "/acme/issues/new" });
  assert.equal(location.pathname + location.search, "/acme/issues/views/v1");
});

test("the sentence follows its list, once a burst of changes is over", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const turns = async () => { for (let n = 0; n < 20; n++) await Promise.resolve(); };
  const { viewHead } = await import("../public/assets/lib/viewhead.js");
  const definition = { layout: "table", filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: ["status"] };
  const v = { org, can: () => true, repository: null, epic: null, view: { id: "v1", name: "All issues" }, views: [], saved: definition, shown: definition, q: "", path: "/acme/issues", standing: null, bar: { showStanding() {} } };
  v.head = viewHead(v);
  body.replaceChildren(v.head.el);
  await v.head.read();
  assert.match(sentence(), /^Four issues are open\./);
  calls = [];
  issues.pop();
  issues.push(issue(6, "todo"), issue(7, "todo"));
  v.head.changed();
  t.mock.timers.tick(150);
  v.head.changed();
  t.mock.timers.tick(150);
  assert.equal(calls.length, 0);
  t.mock.timers.tick(50);
  await turns();
  assert.match(sentence(), /^Six issues are open\./);
  assert.equal(calls.filter(({ path }) => path.endsWith("/groups")).length, 1);
});

test("a changed view says so, beside what can be done about it", async (t) => {
  const cases = [
    { name: "a built-in view", want: ["Save as new view", "Reset"] },
    { name: "the viewer's own", said: { builtIn: false, owner: { id: "u1" }, shared: false }, want: ["Save", "Save as new view", "Reset"] },
  ];
  for (const { name, said, want } of cases) {
    await t.test(name, async () => {
      await show(said);
      assert.deepEqual(wordsOf(".change-note"), []);
      button("Board").click();
      await settled();
      assert.deepEqual([wordsOf(".change-note-words"), wordsOf(".change-note button")], [["Changed"], want]);
      assert.deepEqual(wordsOf(".setting-name").slice(0, 1), ["Lanes None"]);
    });
  }
});

test("Match shows once an issue has several conditions to meet, the search among them", async () => {
  await show({ conditions: [{ property: "status", operator: "is", values: ["todo"] }] });
  const settings = () => wordsOf(".setting-name");
  assert.deepEqual(settings(), ["Group None", "Sort Newest first"]);
  button("Search issues").click();
  const input = shownOf(".view-search input")[0];
  assert.equal(document.activeElement, input);
  input.value = "Issue";
  input.dispatchEvent({ type: "input", bubbles: true });
  await new Promise((resolve) => setTimeout(resolve, 260));
  await settled();
  assert.deepEqual(settings(), ["Match All", "Group None", "Sort Newest first"]);
  button("Match All").click();
  body.querySelectorAll(".menu-item").find((el) => el.textContent === "Any of the conditions").click();
  await settled();
  assert.deepEqual([settings()[0], new URLSearchParams(location.search).get("q")], ["Match Any", "Issue"]);
});

test("Escape empties the search and gives the focus back to its icon", async () => {
  await show({ address: "/acme/issues?q=Issue" });
  const input = shownOf(".view-search input")[0];
  assert.equal(input.value, "Issue");
  input.focus();
  input.dispatchEvent({ type: "keydown", key: "Escape", bubbles: true });
  await new Promise((resolve) => setTimeout(resolve, 260));
  assert.deepEqual([shownOf(".view-search").length, document.activeElement.getAttribute("aria-label"), location.search], [0, "Search issues", ""]);
});

test("where nothing matches, the view says which condition to take away, and Clear all takes them all", async () => {
  await show({ address: "/acme/issues?q=Issue+4", conditions: [{ property: "status", operator: "is", values: ["in_progress"] }] });
  assert.deepEqual([sentence(), wordsOf(".hint")], ["No issue matches. Change the search or a condition, or clear them.", ["Without “Issue 4”, two issues match."]]);
  button("Clear all").click();
  await settled();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.match(sentence(), /^Four issues are open\./);
  assert.deepEqual([conditionsShown(), button("Clear all"), shownOf(".view-search").length, document.activeElement.textContent], [[], undefined, 0, "Filter"]);
});

test("a list that holds nothing says what would fill it", async (t) => {
  issues = [];
  const repository = { id: "r1", slug: "web" };
  const cases = [
    { name: "an organization's", sentence: undefined, hero: "No issues yet. An issue says what should change and why. Assign one to an agent and it plans the work first." },
    { name: "a repository's", options: { repository }, sentence: "No issues yet. An issue says what should change in this repository and why. Assign one to an agent and it plans the work first." },
    { name: "of epics", conditions: [{ property: "kind", operator: "is", values: ["epic"] }], sentence: "No epics yet. An epic holds the issues of one large piece of work, says why they exist, and shows how far the whole is." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      issues = [];
      await show(c);
      assert.deepEqual([sentence(), wordsOf("h1.hero, .hero")[0], shownOf(".view-bar").length, wordsOf(".hint")], [c.sentence, c.hero, 0, []]);
    });
  }
});

// onEpic are the options of the view on the page of an epic that has count issues, for a viewer who holds permissions.
const onEpic = (count, permissions = ["issues.write"]) => ({ org: { ...org, viewerIssuePermissions: permissions }, can: (p) => permissions.includes(p), epic: { number: 7, identifier: "ACME-7", kind: "epic" }, epicIssueCount: () => count });

test("on an epic's page the head says how many issues it has, and adds one", async (t) => {
  const blocked = [{ property: "status", operator: "is", values: ["blocked"] }], drags = "Drag an issue up or down to place it. The order is the epic\u2019s, the same for everyone.";
  const cases = [
    { name: "all of them", count: "5 issues", adds: true, foot: [drags] },
    { name: "one", held: 1, count: "1 issue", adds: true, foot: [] },
    { name: "one of them, where the filter leaves the others out", conditions: blocked, count: "1 of 5", adds: true, foot: [] },
    { name: "on a phone, in figures", isPhone: true, count: "5", adds: true, foot: [] },
    { name: "to a reader", permissions: [], count: "5 issues", adds: false, foot: [] },
  ];
  for (const { name, held = 5, permissions, count, adds, foot, ...said } of cases) {
    await t.test(name, async () => {
      issues = issues.slice(0, held);
      await show({ ...said, options: onEpic(held, permissions) });
      assert.deepEqual([wordsOf("h2 .title-menu"), wordsOf(".view-head-count"), Boolean(button("Add issue")), sentence(), wordsOf(".view-foot-words")], [["All issues"], [count], adds, undefined, foot]);
    });
  }
});

test("an epic's page says why it shows no issue, and what to do about it", async (t) => {
  const blocked = [{ property: "status", operator: "is", values: ["blocked"] }];
  const cases = [
    { name: "it has none", held: 0, title: "No issue yet", says: "An epic holds the issues of one large piece of work. Its first one sets its status, and each gets a part of the bar.", ways: ["New issue", "Add one that exists"], bars: 0 },
    { name: "it has none, to a reader", held: 0, permissions: [], title: "No issue yet", says: "Nobody has put an issue in this epic.", ways: [], bars: 0 },
    { name: "the filter leaves them all out", held: 2, conditions: blocked, title: "No issue of this epic matches", says: "The epic has two. The filter leaves both out.", ways: ["Clear the filter"], bars: 1 },
  ];
  for (const { name, held, permissions, title, says, ways, bars, conditions } of cases) {
    await t.test(name, async () => {
      issues = issues.slice(0, held);
      await show({ conditions, options: onEpic(held, permissions) });
      assert.deepEqual([wordsOf(".view-epic-card h2"), wordsOf(".view-epic-none"), wordsOf(".view-epic-ways a, .view-epic-ways button"), shownOf(".view-bar").length], [[title], [says], ways, bars]);
      if (!conditions) return;
      button(ways[0]).click();
      await settled();
      assert.deepEqual([wordsOf(".view-head-count"), wordsOf(".view-epic-none")], [["2 issues"], []]);
    });
  }
});

test("a sort hides an epic's own order, and gives it back", async () => {
  await show({ address: "/acme/issues/ACME-7?sort=-priority", options: onEpic(5) });
  assert.deepEqual(wordsOf(".view-foot-words"), ["Sorted by priority. The epic\u2019s own order is kept."]);
  button("Back to the epic\u2019s order").click();
  await settled();
  assert.match(wordsOf(".view-foot-words")[0], /^Drag an issue/);
});

test("the first issue brings an organization's title and bar back", async () => {
  issues = [];
  await show();
  assert.deepEqual([shownOf(".line-of-stops").length, shownOf(".view-first-step a").map((el) => el.getAttribute("href"))], [1, ["/acme/issues/new"]]);
  issues = [issue(1, "todo")];
  phone.listeners.forEach((heard) => heard()); // a head counts again as the window's width changes
  await settled();
  assert.deepEqual([wordsOf("h1"), sentence(), shownOf(".view-bar").length], [["All issues"], "One issue is open. It hasn’t started.", 1]);
});

test("a phone's quick choices narrow the list, and are no change to keep", async () => {
  await show({ isPhone: true });
  const choices = () => shownOf(".facet").map((el) => [el.textContent, el.getAttribute("aria-pressed")]);
  assert.equal(sentence(), "Four issues are open. One waits for a person.");
  assert.deepEqual(choices(), [["Needs you1", "false"], ["Mine1", "false"], ["Working0", "false"], ["All5", "true"]]);
  shownOf(".facet")[0].click();
  await settled();
  assert.deepEqual([choices()[0], choices()[3], conditionsShown(), wordsOf(".change-note")], [["Needs you1", "true"], ["All5", "false"], [], []]);
  assert.deepEqual([location.search, shownOf("[data-number]").length], ["?choice=needs-you", 1]);
  shownOf(".facet")[2].click();
  await settled();
  assert.deepEqual([wordsOf(".hint"), sentence()], [["No agent works on these issues."], "Four issues are open. One waits for a person."]);
  shownOf(".facet")[3].click();
  await settled();
  assert.deepEqual([choices()[3], location.search], [["All5", "true"], ""]);
});

test("a phone's quick choice never shows what its view leaves out", async (t) => {
  const facets = () => shownOf(".facet").map((el) => el.textContent), listed = () => shownOf("[data-number]").length;
  const cases = [
    { name: "of issues whose agent works", condition: { property: "agent", operator: "is", values: ["working"] }, sentence: "One issue is open.", choices: ["Needs you0", "Mine0", "All1"], press: 0, hint: "None of these issues waits for a person." },
    { name: "of someone else's issues", condition: { property: "assignee", operator: "is", values: ["u2"] }, sentence: "One issue is open.", choices: ["Needs you0", "Mine0", "Working1", "All1"], press: 1, hint: "None of these issues is yours." },
  ];
  for (const { name, condition, sentence: says, choices, press: at, hint } of cases) {
    await t.test(name, async () => {
      issues.push(issue(6, "in_progress", { agent: "working", assignee: { id: "u2", displayName: "Dan Azulay" } }));
      await show({ isPhone: true, builtIn: false, owner: { id: "u1" }, conditions: [condition] });
      assert.deepEqual([sentence(), facets()], [says, choices]);
      shownOf(".facet")[at].click();
      await settled();
      assert.deepEqual([sentence(), facets(), wordsOf(".hint"), listed(), wordsOf(".change-note-words")], [says, choices, [hint], 0, []]);
      issues.pop();
    });
  }
});

test("a condition that a quick choice asks for too is a change to keep on a phone, once it isn't chosen there", async () => {
  await show({ isPhone: true, address: "/acme/issues?filter=" + encodeURIComponent(JSON.stringify({ match: "all", conditions: [needsYou] })) });
  assert.deepEqual([conditionsShown(), wordsOf(".change-note-words"), shownOf(".facet").at(-1).getAttribute("aria-pressed")], [["Agent is Needs you"], ["Changed"], "true"]);
  shownOf(".facet")[1].click();
  await settled();
  assert.deepEqual([conditionsShown(), wordsOf(".change-note-words"), shownOf(".facet")[1].getAttribute("aria-pressed")], [["Agent is Needs you"], ["Changed"], "true"]);
  button("Save as new view").click();
  assert.match(body.querySelector(".view-saved-issues").textContent, /Needs you/);
  body.querySelector("dialog").close();
});

test("a phone's quick choice leaves what its view saves alone, and is over once an issue has any of its conditions to meet", async (t) => {
  const facets = () => shownOf(".facet").map((el) => el.textContent), inProgress = { property: "status", operator: "is", values: ["in_progress"] };
  await t.test("a view of one condition, any of them met, has no choices, with a search or without", async () => {
    await show({ isPhone: true, match: "any", conditions: [inProgress], address: "/acme/issues?choice=needs-you" });
    assert.deepEqual([facets(), shownOf("[data-number]").length, sentence()], [[], 2, "Two issues are open. One waits for a person."]);
    await show({ isPhone: true, match: "any", conditions: [inProgress], address: "/acme/issues?choice=needs-you&q=3" });
    assert.deepEqual([facets(), shownOf("[data-number]").length, sentence()], [[], 3, "Three issues are open. One waits for a person."]);
  });
  await t.test("a choice and another change", async () => {
    await show({ isPhone: true, builtIn: false, owner: { id: "u1" }, match: "any" });
    shownOf(".facet")[0].click();
    await settled();
    button("Board").click();
    await settled();
    assert.deepEqual([facets().length, location.search], [4, "?layout=board&groupBy=status&choice=needs-you"]);
    button("Save").click();
    await settled();
    assert.deepEqual(calls.find(({ method }) => method === "PATCH").sent, { definition: { layout: "board", groupBy: ["status"] } });
  });
});

test("a view stops hearing of the window's width, and counting, once the Console draws another", async () => {
  await show();
  const count = phone.listeners.length;
  await show();
  assert.equal(phone.listeners.length, count);
  const { viewHead } = await import("../public/assets/lib/viewhead.js");
  const definition = { layout: "table", filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: ["status"] };
  const head = viewHead({ org, can: () => true, repository: null, epic: null, view: { id: "v1", name: "All issues" }, views: [], saved: definition, shown: definition, q: "", path: "/acme/issues", standing: null, bar: { showStanding() {} } });
  calls = [];
  head.changed();
  unfollow();
  head.read();
  await new Promise((resolve) => setTimeout(resolve, 260));
  assert.deepEqual([phone.listeners.length, calls], [0, []]);
});

test("a wide window has no quick choices, and shows as a condition what a phone's asked for", async () => {
  await show({ isPhone: true });
  shownOf(".facet")[0].click();
  phone.matches = false;
  phone.listeners.forEach((heard) => heard());
  await settled();
  assert.deepEqual([shownOf(".facet").length, conditionsShown(), wordsOf(".change-note-words")], [0, ["Agent is Needs you"], ["Changed"]]);
});

test("a wide window's address names no quick choice, so that a phone shows what its link asks for as a condition", async (t) => {
  const choiceIn = (address) => new URL(address, "https://console.test").searchParams.get("choice");
  await t.test("as the sentence narrows the list", async () => {
    await show();
    const part = shownOf(".lead-sentence-waits")[0];
    assert.equal(choiceIn(part.getAttribute("href")), null);
    part.click();
    await settled();
    assert.deepEqual([conditionsShown(), choiceIn(location.search || "/")], [["Agent is Needs you"], null]);
  });
  await t.test("as it opens a phone's link", async () => {
    await show({ address: "/acme/issues?choice=needs-you&q=2#top" });
    const params = new URL(location.href).searchParams;
    assert.deepEqual([conditionsShown(), JSON.parse(params.get("filter")).conditions, params.get("choice"), params.get("q"), location.hash], [["Agent is Needs you"], [needsYou], null, "2", "#top"]);
  });
});

test("an epic's page keeps the filter of the activity in view in its address", async (t) => {
  const { showIssueKey } = await import("../public/assets/lib/viewchange.js");
  const cases = [
    { name: "the epic's, as the page opens", address: "/acme/issues/ACME-7?types=message", options: onEpic(2), want: "?types=message" },
    { name: "none of the panel's, once the issue it showed is gone", address: "/acme/issues/ACME-7?issue=ACME-1&types=change", options: onEpic(2), want: "" },
    { name: "no filter of an activity over the organization's issues", address: "/acme/issues?types=message", want: "" },
  ];
  for (const { name, address, options, want } of cases) {
    await t.test(name, async () => {
      await show({ address, options });
      assert.equal(location.search, want);
    });
  }
  await t.test("the panel's while it shows an issue, then the epic's again", () => {
    location.href = "https://console.test/acme/issues/ACME-7?types=message";
    const definition = { layout: "table", filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: ["status"] };
    const v = { org, epic: { number: 7 }, saved: definition, shown: definition, q: "", choiceID: null, path: "/acme/issues/ACME-7", issueKey: null };
    const addresses = ["ACME-1", "ACME-2", null].map((issueKey) => {
      showIssueKey(v, issueKey);
      const { search } = location;
      if (issueKey === "ACME-2") history.replaceState(null, "", location.pathname + search + "&types=change");
      return search;
    });
    assert.deepEqual(addresses, ["?issue=ACME-1", "?issue=ACME-2", "?types=message"]);
  });
});
