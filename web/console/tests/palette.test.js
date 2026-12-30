// Tests of the palette (lib/palette.js): what opens and closes it and where the focus goes, what it asks the API for and
// whom it shows what, how the keys and a screen reader find their way in it, and that it holds no page back. What it finds
// and in which order is in palettedata.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { abandoned, answers, asked, hold, resizeWindow, settled, statuses, tellWindow } from "./support/shell.js";

const { orgPages } = await import("../public/assets/lib/assets.js");
const { askBarElement } = await import("../public/assets/lib/askbar.js");
const { privateSubject } = await import("../public/assets/lib/chat.js");
const { h } = await import("../public/assets/lib/dom.js");
const { frame, showMove, showOutside } = await import("../public/assets/lib/layout.js");
const { paletteElement } = await import("../public/assets/lib/palette.js");
const { openOver, toggleOver } = await import("../public/assets/lib/menu.js");
const { pageCovered } = await import("../public/assets/lib/popovers.js");
const { remember } = await import("../public/assets/lib/sections.js");
const state = await import("../public/assets/lib/state.js");
for (const part of ["repos", "issues", "agents", "artifacts"]) orgPages.set(part, await import(`../public/assets/pages/org/${part}.js`));
orgPages.set("", {});

const searchRest = 230, saidRest = 530; // a little longer than the palette's own
const passed = (millis) => new Promise((resolve) => setTimeout(resolve, millis));
state.setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [] });

let orgCount = 0;
let org, can; // the organization of a test, one of its own, so that no read of another shows, and what its viewer may do

// person is what the API answers of one, and the rest what each of its lists does.
const repository = (slug, visibility = "private") => ({ id: "r-" + slug, slug, name: slug, visibility, createdAt: "2026-12-01T09:00:00Z" });
const branch = (name, number, status, day = 1) => ({ name, number, status, updatedAt: `2026-12-${10 + day}T09:00:00Z` });
const issue = (number, title, more) => ({ number, identifier: "ACME-" + number, title, kind: "issue", status: "in_progress", updatedAt: "2026-12-20T09:00:00Z", ...more });
const agent = (id, name, more) => ({ id, name, username: name.toLowerCase(), ...more });
const artifact = (id, title, permissions = ["artifacts.read"]) => ({ id, title, permissions, kind: "page", updatedAt: "2026-12-20T09:00:00Z" });

// organization makes the organization of a test, whose viewer holds permissions, and what the API answers of it.
function organization({ permissions = ["org.read"], issuePermissions = ["issues.read"], ...held } = {}) {
  const slug = "acme" + ++orgCount, path = "/orgs/" + slug;
  org = { id: "o" + orgCount, slug, name: "Acme", issueKey: permissions.length ? "ACME" : undefined, viewerPermissions: permissions, viewerIssuePermissions: issuePermissions };
  can = (p) => permissions.includes(p);
  const lists = { repositories: [repository("website"), repository("push-relay")], views: [{ id: "all", name: "All issues", builtIn: true }, { id: "v1", name: "Pushed this week", pinned: true }], issues: [issue(57, "Annotation API")], agents: [agent("a1", "Builder"), agent("a2", "Pusher", { retiredAt: "2026-12-01T09:00:00Z" })], artifacts: [artifact("d1", "Push times, November"), artifact("d2", "Pushes nobody may open", [])], branches: [branch("main", 1), branch("feature/push-worker", 412, "blocked", 3)], ...held };
  Object.assign(answers, { [path + "/repos"]: { repositories: lists.repositories }, [path + "/issue-views"]: { views: lists.views }, [path + "/issues"]: { issues: lists.issues }, [path + "/agents"]: { agents: lists.agents }, [path + "/tasks"]: { tasks: [] },
    [path + "/artifacts"]: { artifacts: lists.artifacts }, [path + "/repos/website/branches"]: { branches: lists.branches }, [path + "/conversation"]: { threads: [], updatesCursor: "c1" }, [path + "/members"]: { members: [] } });
  return path;
}

// show draws the page of org at the path after its own, under no organization with org null.
async function show(after = "", { of = org } = {}) {
  location.href = "https://cobranch.test/" + (of?.slug ?? "account") + after;
  const main = frame({ org: of, can, crumbs: [{ label: "Page" }], subject: of && can("org.read") ? privateSubject("org:" + of.slug, "Acme", false, "/orgs/" + of.slug + "/conversation", (p) => p !== "agents.assign") : null });
  main.append(h("h1", {}, "Page"));
  await settled();
  return main;
}
const el = () => paletteElement(), field = () => el().querySelector("input");
const isOpen = () => !el().hidden;
const press = (key, more = {}) => { const event = { type: "keydown", key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, bubbles: true, ...more }; (document.activeElement ?? document.body).dispatchEvent(event); return event; };
const pressShortcut = (more) => { const event = { type: "keydown", key: "k", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false, preventDefault() { this.defaultPrevented = true; }, ...more }; tellWindow(event); return event; };
const typeWords = (words) => { field().value = words; field().dispatchEvent({ type: "input", bubbles: true }); };
const options = () => el().querySelectorAll("[role=option]");
const said = (row) => row.getAttribute("aria-label");
const rowsSaid = () => options().map(said);
const marked = () => options().filter((row) => row.getAttribute("aria-selected") === "true").map(said);
const notes = () => el().querySelectorAll(".menu-note").map((note) => note.textContent);
const heading = () => el().querySelector(".menu-heading").textContent;
const search = (holder) => document.querySelector(holder + ' [aria-label="Search"]');
const lists = (path) => asked.filter((one) => one.startsWith(path) && !one.endsWith("/conversation"));
const status = () => el().querySelector("[role=status]").textContent;
// openRead opens the palette and waits until its lists came.
async function openRead() {
  pressShortcut();
  await settled();
  await settled();
}
// queried answers the queries of what the API is asked for meanwhile.
async function queried(ask) {
  const queries = [], { fetch } = globalThis;
  globalThis.fetch = (url, init) => { queries.push(new URL(url, location.href).searchParams); return fetch(url, init); };
  await ask();
  globalThis.fetch = fetch;
  return queries;
}

beforeEach(async () => {
  if (isOpen()) pressShortcut();
  document.querySelectorAll("dialog").forEach((dialog) => dialog.remove());
  document.activeElement = document.body;
  for (const path of Object.keys(statuses)) delete statuses[path];
  asked.length = abandoned.length = 0;
});

test("what opens it, and gets the focus back as it closes", async (t) => {
  organization();
  const main = await show("/website"), button = h("button", { type: "button" }, "On the page");
  main.append(button);
  const ways = { "⌘K or Ctrl+K": () => { button.focus(); pressShortcut(); return button; }, "the island's Search": () => { const el = search(".island"); el.focus(); el.click(); return el; },
    "a phone's magnifier": () => { const el = search(".phone-header"); el.focus(); el.click(); return el; }, "the key at the ask bar's end": () => { const el = search(".app-ask-bar"); el.focus(); el.click(); return el; } };
  for (const [name, openIt] of Object.entries(ways)) {
    await t.test(name, () => {
      const from = openIt();
      assert.ok(isOpen());
      assert.equal(document.activeElement, field());
      for (const holder of [".island", ".phone-header"]) assert.equal(search(holder).getAttribute("aria-expanded"), "true");
      const escape = press("Escape");
      assert.ok(!isOpen() && escape.cancelBubble);
      assert.equal(document.activeElement, from);
      assert.equal(search(".island").getAttribute("aria-expanded"), "false");
    });
  }
  for (const holder of [".island", ".phone-header", ".app-ask-bar"]) assert.deepEqual([search(holder).title, search(holder).getAttribute("aria-haspopup")], ["Search (Ctrl+K)", "dialog"]);
});

test("what closes it", async (t) => {
  organization();
  const main = await show("/website"), outside = h("button", {}, "On the page"), beside = h("a", { href: "#", onpointerdown: (e) => e.stopPropagation() }, "Beside"), { length } = document.listeners;
  main.append(outside, beside);
  const ways = { "the shortcut again": [() => pressShortcut(), outside], "×": [() => el().querySelector('[aria-label="Close"]').click(), outside], "a press outside": [() => beside.dispatchEvent({ type: "pointerdown", bubbles: true }), outside],
    "the island's Search again": [() => { search(".island").dispatchEvent({ type: "pointerdown", bubbles: true }); search(".island").click(); }, outside],
    "Tab out of it": [() => { document.activeElement = beside; beside.dispatchEvent({ type: "focusin", bubbles: true }); }, beside] };
  for (const [name, [closeIt, focused]] of Object.entries(ways)) {
    await t.test(name, () => {
      outside.focus();
      pressShortcut();
      closeIt();
      assert.ok(!isOpen());
      assert.equal(document.activeElement, focused);
      assert.equal(document.listeners.length, length, "and it hears nothing more");
    });
  }
  await t.test("a move, whose page takes the focus", async () => {
    pressShortcut();
    showMove();
    assert.ok(!isOpen());
    await show("/issues");
    assert.equal(document.activeElement.tagName, "H1");
  });
  await t.test("the page of another organization", async () => {
    pressShortcut();
    organization();
    await show("/website");
    assert.ok(!isOpen());
  });
  await t.test("nothing in it, nor a window that lost the focus", () => {
    pressShortcut();
    field().dispatchEvent({ type: "pointerdown", bubbles: true });
    el().querySelector('[aria-label="Close"]').dispatchEvent({ type: "focusin", bubbles: true });
    field().dispatchEvent({ type: "focusout", bubbles: true, relatedTarget: null });
    assert.ok(isOpen());
  });
});

test("where the shortcut opens nothing", async (t) => {
  organization();
  await t.test("over a dialog, which holds the page", async () => {
    await show("/website");
    document.body.append(h("dialog", { open: "" }));
    pressShortcut();
    assert.ok(!isOpen());
  });
  await t.test("on a page without an organization, which has no Search either", async () => {
    document.querySelectorAll("dialog").forEach((dialog) => dialog.remove());
    await show("", { of: null });
    assert.ok(!pressShortcut().defaultPrevented, "the browser keeps its own");
    assert.ok(!isOpen());
    for (const holder of [".island", ".phone-header"]) assert.ok(search(holder).hidden);
  });
  await t.test("on a page outside the shell", async () => {
    await show("/website");
    pressShortcut();
    showOutside({ class: "centered" }, h("p", {}, "Welcome"));
    assert.ok(!isOpen());
    pressShortcut();
    assert.ok(!isOpen());
  });
  await t.test("with another modifier, or another key", async () => {
    await show("/website");
    for (const more of [{ shiftKey: true }, { altKey: true }, { ctrlKey: false }, { metaKey: true }, { key: "l" }]) pressShortcut(more);
    assert.ok(!isOpen());
  });
  await t.test("a key held down opens it once", async () => {
    pressShortcut();
    assert.ok(pressShortcut({ repeat: true }).defaultPrevented, "and the browser's own search stays shut");
    assert.ok(isOpen());
  });
});

test("the focus goes on where its viewer finds it", async (t) => {
  organization();
  const main = await show("/website");
  await t.test("to what opened a menu, for the shortcut pressed in one", () => {
    const opener = h("button", {}, "More"), row = h("button", { role: "menuitem" }, "A row"), menu = h("div", { role: "menu" }, row);
    main.append(opener);
    openOver(menu, opener);
    assert.equal(document.activeElement, row);
    pressShortcut();
    assert.ok(!menu.isConnected, "one thing is open at a time");
    press("Escape");
    assert.equal(document.activeElement, opener);
  });
  await t.test("and one whose rows are still read then opens no more", async () => {
    const opener = h("button", {}, "More"), menu = h("div", { role: "menu" }, h("button", { role: "menuitem" }, "A row"));
    main.append(opener);
    toggleOver(opener, async () => menu);
    pressShortcut();
    await settled();
    assert.ok(!menu.isConnected && isOpen());
  });
  await t.test("to Search, once what had it is gone from sight", () => {
    const gone = h("button", {}, "Gone");
    main.append(gone);
    gone.focus();
    pressShortcut();
    gone.hidden = true;
    press("Escape");
    assert.equal(document.activeElement, search(".island"));
  });
  await t.test("without the page scrolling to it", () => {
    const far = h("button", {}, "Far down"), asked = [];
    main.append(far);
    far.focus();
    pressShortcut();
    far.focus = (options) => asked.push(options);
    press("Escape");
    assert.deepEqual(asked, [{ preventScroll: true }]);
  });
});

test("a mouse that presses its rows leaves the focus in its field, where the keys are heard", async () => {
  organization();
  await show("/website");
  await openRead();
  const pressed = (target) => { const event = { type: "mousedown", bubbles: true }; target.dispatchEvent(event); return event.defaultPrevented; };
  for (const target of [options()[1], options()[1].querySelector(".menu-item-words"), el().querySelector(".menu-heading")]) assert.ok(pressed(target));
  for (const target of [field(), el().querySelector('[aria-label="Close"]')]) assert.ok(!pressed(target), "its field and its × take it as ever");
});

test("on a phone its field says less, which fits", async () => {
  organization();
  await show("/website");
  resizeWindow(390);
  pressShortcut();
  assert.equal(field().placeholder, "Jump to an issue, an agent…");
  pressShortcut();
  resizeWindow(1440);
  pressShortcut();
  assert.equal(field().placeholder, "Jump to a repository, an issue, an agent…");
});

test("whoever writes in the ask bar finds the words, and the focus, where they left them", async () => {
  organization();
  await show("/website");
  const text = askBarElement().querySelector("textarea");
  text.value = "Why does it wait?";
  text.focus();
  pressShortcut();
  typeWords("push");
  press("Escape");
  assert.equal(document.activeElement, text);
  assert.equal(text.value, "Why does it wait?");
  pressShortcut();
  assert.equal(field().value, "", "it opens empty each time");
});

test("before a word is typed it has what its viewer had to do with last", async () => {
  const path = organization();
  await show("/website");
  pressShortcut();
  assert.deepEqual([heading(), rowsSaid(), notes()], ["Jump to", [], ["Reading…"]]);
  await settled();
  await settled();
  assert.equal(heading(), "Lately");
  assert.deepEqual(rowsSaid(), ["feature/push-worker, #412, Branch, Blocked", "ACME-57 Annotation API, Issue, In progress", "Builder, Agent", "Push times, November, Artifact"]);
  assert.deepEqual(options().map((row) => row.getAttribute("href")), ["website/branches/feature/push-worker", "issues/ACME-57", "agents/a1", "artifacts/d1"].map((after) => "/" + org.slug + "/" + after));
  assert.deepEqual(new Set(lists(path)), new Set(["/repos", "/repos/website/branches", "/issues", "/issue-views", "/agents", "/tasks", "/artifacts"].map((one) => path + one)));
});

test("before a word is typed, the page on screen is left out, and an epic is called one", async () => {
  organization({ issues: [issue(57, "Annotation API"), issue(9, "The relay", { kind: "epic", status: "todo" })] });
  await show("/agents/a1");
  await openRead();
  assert.deepEqual(rowsSaid(), ["ACME-57 Annotation API, Issue, In progress", "ACME-9 The relay, Epic, Todo", "Push times, November, Artifact"]);
});

test("the issues it shows then are those of the island's menu, the open ones first", async () => {
  organization({ issues: [issue(3, "Long done", { status: "delivered" }), issue(4, "Rotate `api` keys"), issue(5, "Older", { updatedAt: "2026-12-01T09:00:00Z" })] });
  await show("/issues");
  await openRead();
  assert.deepEqual(rowsSaid().slice(0, 2), ["ACME-4 Rotate api keys, Issue, In progress", "ACME-5 Older, Issue, In progress"]);
  assert.equal(options()[0].querySelector("code").textContent, "api", "its code as the menu has it");
});

test("on its way to another organization, it asks for no branches of this one", async () => {
  const path = organization();
  await show("/website");
  location.href = "https://cobranch.test/other/website";
  await openRead();
  assert.ok(!lists(path).some((one) => one.endsWith("/branches")));
});

test("a thing goes by each of its names", async () => {
  organization({ repositories: [{ ...repository("site"), name: "Our public pages" }], agents: [{ ...agent("a1", "Builder"), username: "robot-one" }] });
  await show("/site");
  Object.assign(answers, { ["/orgs/" + org.slug + "/repos/site/branches"]: { branches: [branch("feature/push-worker", 412, "blocked")] } });
  await openRead();
  for (const [typed, want] of [["#412", "feature/push-worker, #412, Branch, Blocked"], ["412", "feature/push-worker, #412, Branch, Blocked"], ["public", "site, Repository"], ["robot", "Builder, Agent"]]) {
    typeWords(typed);
    assert.deepEqual(rowsSaid(), [want], typed);
  }
});

test("among names as near, what its viewer is in comes first, then what they opened last", async () => {
  const path = organization({ repositories: [repository("web-api"), repository("website")], agents: [agent("a1", "Planner"), agent("a2", "Planter")], artifacts: [artifact("d1", "Plan A"), artifact("d2", "Plan B")] });
  await show("/website");
  remember(org, "agents", { key: "a2", href: "/x" });
  remember(org, "artifacts", { key: "d2", href: "/x" });
  await openRead();
  assert.ok(asked.includes(path + "/agents"));
  typeWords("web");
  assert.deepEqual(rowsSaid(), ["website, Repository", "web-api, Repository"]);
  typeWords("plan");
  assert.deepEqual(rowsSaid(), ["Planter, Agent", "Plan B, Artifact", "Planner, Agent", "Plan A, Artifact"]);
});

test("among issues of like names, what its viewer opened last comes first", async () => {
  const path = organization({ repositories: [], artifacts: [], agents: [] });
  await show();
  for (const number of [2, 1]) remember(org, "issues", { key: String(number), href: "/x" });
  await openRead();
  answers[path + "/issues"] = { issues: [3, 2, 1].map((number) => issue(number, "Release notes")) };
  typeWords("release");
  await passed(searchRest);
  assert.deepEqual(rowsSaid(), [1, 2, 3].map((number) => `ACME-${number} Release notes, Issue, In progress`));
});

test("a branch that somebody must look at says so in red, and a name cut short says the whole of it", async () => {
  organization();
  await show("/website");
  await openRead();
  typeWords("feature");
  const [row] = options(), name = row.querySelector(".palette-branch-name");
  assert.equal(row.querySelector(".palette-blocked").textContent, "Blocked");
  Object.assign(name, { scrollWidth: 200, clientWidth: 100 });
  row.dispatchEvent({ type: "pointerenter" });
  assert.equal(row.title, "feature/push-worker");
});

test("typing finds every kind by its name, then issues from the API", async () => {
  const path = organization();
  await show("/website");
  pressShortcut();
  await settled();
  await settled();
  asked.length = 0;
  answers[path + "/issues"] = { issues: [issue(88, "Push events reach the console late"), issue(9, "The relay", { kind: "epic", status: "todo" })] };
  const named = ["push-relay, Repository", "Pushed this week, View", "Push times, November, Artifact", "feature/push-worker, #412, Branch, Blocked"];
  const [query] = await queried(async () => {
    typeWords("pu");
    typeWords("push");
    assert.deepEqual([heading(), rowsSaid(), notes()], ["Jump to", named, ["Searching issues…"]]);
    assert.ok(!rowsSaid().some((words) => /nobody may open|Pusher/.test(words)), "neither what the viewer only sees listed nor a retired agent");
    await passed(searchRest);
  });
  assert.deepEqual([rowsSaid(), notes()], [[...named, "ACME-88 Push events reach the console late, Issue, In progress", "ACME-9 The relay, Epic, Todo"], []]);
  assert.deepEqual(asked, [path + "/issues"], "once the typing rests, and nothing but issues");
  assert.deepEqual(JSON.parse(query.get("filter")), { match: "all", conditions: [{ property: "kind", operator: "any_of", values: ["issue", "epic"] }, { property: "text", operator: "contains", values: ["push"] }] });
  assert.deepEqual(["repository", "sort", "limit"].map((name) => query.get(name)), [null, "-updated", "20"], "in all that a member reads, those that changed last");
  await passed(saidRest);
  assert.equal(status(), "Six results");
  pressShortcut();
  assert.equal(status(), "", "closed, it says nothing");
  pressShortcut();
  await settled();
  pressShortcut();
  await passed(saidRest);
  assert.equal(status(), "", "nor later");
});

test("the API is asked for no more words, nor longer ones, than it takes", async () => {
  organization();
  await show("/website");
  await openRead();
  const [query] = await queried(async () => {
    typeWords(["x".repeat(240), ...Array.from({ length: 24 }, (_, i) => "word" + i)].join(" "));
    await passed(searchRest);
  });
  const { conditions } = JSON.parse(query.get("filter"));
  assert.equal(conditions.length, 20);
  assert.equal(conditions[1].values[0].length, 200);
});

test("issues found for the words before stay while the API looks again, as far as they hold what is typed now", async () => {
  const path = organization();
  await show("/website");
  await openRead();
  answers[path + "/issues"] = { issues: [issue(88, "Queue times"), issue(89, "Queues that wait")] };
  typeWords("queue");
  await passed(searchRest);
  assert.equal(options().length, 2);
  answers[path + "/issues"] = { issues: [issue(90, "Queue tickets"), issue(88, "Queue times")] };
  typeWords("queue ti");
  assert.deepEqual([rowsSaid(), notes()], [["ACME-88 Queue times, Issue, In progress"], ["Searching issues…"]]);
  await passed(searchRest);
  assert.deepEqual(rowsSaid(), ["ACME-88 Queue times, Issue, In progress", "ACME-90 Queue tickets, Issue, In progress"], "and those that come go under them");
});

test("one letter, or the same words again, ask the API for nothing", async () => {
  organization();
  await show("/website");
  pressShortcut();
  await settled();
  await settled();
  asked.length = 0;
  typeWords("p");
  await passed(searchRest);
  assert.deepEqual(asked, []);
  typeWords("push");
  await passed(searchRest);
  typeWords("push ");
  await passed(searchRest);
  assert.equal(asked.length, 1);
});

test("words typed on give the search before up, and so does closing", async () => {
  const path = organization();
  await show("/website");
  pressShortcut();
  await settled();
  await settled();
  const release = hold(path + "/issues");
  typeWords("push");
  await passed(searchRest + saidRest);
  assert.equal(status(), "", "nothing is counted while more may come");
  typeWords("push e");
  assert.deepEqual(abandoned, [path + "/issues"]);
  await passed(searchRest);
  press("Escape");
  assert.equal(abandoned.length, 2);
  release();
});

test("Enter goes to the marked row, once it is there", async (t) => {
  const openOn = async (more) => {
    const path = organization(more);
    await show("/website");
    const went = [];
    return { path, went, watch: () => el().addEventListener("click", (e) => { const row = e.target.closest("[role=option]"); if (row) went.push(said(row)); }) };
  };
  await t.test("the first", async () => {
    const { went, watch } = await openOn();
    watch();
    pressShortcut();
    await settled();
    await settled();
    typeWords("relay");
    assert.ok(press("Enter").defaultPrevented);
    assert.deepEqual(went, ["push-relay, Repository"]);
  });
  await t.test("the first that comes, pressed before the lists did", async () => {
    const { went, watch } = await openOn();
    watch();
    pressShortcut();
    typeWords("relay");
    press("Enter");
    assert.deepEqual(went, []);
    await settled();
    await settled();
    assert.deepEqual(went, ["push-relay, Repository"]);
  });
  await t.test("the issue whose identifier is typed whole, for which it waits", async () => {
    const { path, went, watch } = await openOn({ artifacts: [artifact("d1", "ACME-88 in pictures")] });
    watch();
    pressShortcut();
    await settled();
    await settled();
    answers[path + "/issues"] = { issues: [issue(88, "Push events reach the console late")] };
    typeWords("acme-88");
    press("Enter");
    assert.deepEqual(went, []);
    await passed(searchRest);
    assert.deepEqual(went, ["ACME-88 Push events reach the console late, Issue, In progress"]);
  });
  for (const [name, answered] of Object.entries({ "nor another in its place, where there is none": { issues: [issue(9, "After ACME-88")] }, "nor where it couldn't be read": null })) {
    await t.test(name, async () => {
      const { path, went, watch } = await openOn({ artifacts: [artifact("d1", "ACME-88 in pictures")] });
      watch();
      await openRead();
      if (answered) answers[path + "/issues"] = answered;
      else statuses[path + "/issues"] = 500;
      typeWords("acme-88");
      press("Enter");
      await passed(searchRest);
      assert.deepEqual(went, []);
      press("Enter");
      assert.deepEqual(went, ["ACME-88 in pictures, Artifact"], "pressed again, it goes to the one that is marked");
    });
  }
  await t.test("at once, where what is typed is no identifier of this organization's", async () => {
    const { went, watch } = await openOn({ artifacts: [artifact("d1", "Sprint-5 notes")] });
    watch();
    pressShortcut();
    typeWords("sprint-5");
    press("Enter");
    assert.deepEqual(went, []);
    await settled();
    await settled();
    assert.deepEqual(went, ["Sprint-5 notes, Artifact"], "as its list came");
    if (!isOpen()) pressShortcut();
    typeWords("sprint-5");
    press("Enter");
    assert.equal(went.length, 2, "and with the issues still searched");
  });
  await t.test("the row that its viewer moved to, whatever is still on its way", async () => {
    const { path, went, watch } = await openOn({ artifacts: [artifact("d1", "ACME-88"), artifact("d2", "ACME-88 in words")] });
    watch();
    await openRead();
    answers[path + "/issues"] = { issues: [issue(88, "Push events reach the console late")] };
    typeWords("acme-88");
    press("Enter");
    press("ArrowDown");
    await passed(searchRest);
    assert.deepEqual(went, [], "once they moved, it waits for their Enter");
    typeWords("acme-8");
    press("ArrowDown");
    press("Enter");
    assert.deepEqual(went, ["ACME-88 in words, Artifact"]);
  });
  await t.test("the issue, the only one that comes, but none that only mentions the words", async () => {
    const { path, went, watch } = await openOn();
    watch();
    await openRead();
    answers[path + "/issues"] = { issues: [issue(3, "Something else")] };
    typeWords("queue");
    press("Enter");
    await passed(searchRest);
    assert.deepEqual([went, rowsSaid()], [[], ["ACME-3 Something else, Issue, In progress"]]);
    answers[path + "/issues"] = { issues: [issue(4, "The queue waits")] };
    typeWords("queue w");
    press("Enter");
    await passed(searchRest);
    assert.deepEqual(went, ["ACME-4 The queue waits, Issue, In progress"]);
  });
  await t.test("nowhere, once its viewer typed on or closed it", async () => {
    const { went, watch } = await openOn();
    watch();
    pressShortcut();
    typeWords("rela");
    press("Enter");
    typeWords("relay");
    await settled();
    await settled();
    assert.deepEqual([went, rowsSaid()], [[], ["push-relay, Repository"]]);
    press("Escape");
    organization();
    await show("/website");
    pressShortcut();
    press("Enter");
    press("Escape");
    pressShortcut();
    await settled();
    await settled();
    assert.deepEqual([went, options().length > 0], [[], true]);
  });
  await t.test("nor for the Enter that opened it, still held", async () => {
    const { went, watch } = await openOn();
    watch();
    await openRead();
    assert.ok(press("Enter", { repeat: true }).defaultPrevented);
    assert.deepEqual(went, []);
  });
  await t.test("nor for one on its ×", async () => {
    const { went, watch } = await openOn();
    watch();
    await openRead();
    el().querySelector('[aria-label="Close"]').focus();
    assert.ok(!press("Enter").defaultPrevented, "which it presses");
    assert.deepEqual(went, []);
  });
  await t.test("nor while a word is being composed", async () => {
    const { went, watch } = await openOn();
    watch();
    pressShortcut();
    await settled();
    await settled();
    assert.ok(!press("Enter", { isComposing: true }).defaultPrevented);
    press("Escape", { isComposing: true });
    assert.ok(isOpen());
    assert.deepEqual(went, []);
  });
});

test("the arrows move through the rows, and the field keeps the focus", async () => {
  organization();
  await show("/website");
  pressShortcut();
  await settled();
  await settled();
  const [first, second, , last] = rowsSaid();
  assert.deepEqual(marked(), [first]);
  for (const [key, want] of [["ArrowDown", second], ["ArrowUp", first], ["ArrowUp", last], ["ArrowDown", first]]) {
    assert.ok(press(key).defaultPrevented);
    assert.deepEqual(marked(), [want], key);
    assert.equal(field().getAttribute("aria-activedescendant"), options().find((row) => said(row) === want).id);
    assert.equal(document.activeElement, field());
  }
  const revealed = [];
  for (const row of options()) row.scrollIntoView = () => revealed.push(said(row));
  options()[2].dispatchEvent({ type: "pointermove", bubbles: true });
  assert.deepEqual(marked(), ["Builder, Agent"], "a mouse that moves over a row marks it");
  assert.deepEqual(revealed, [], "where it is");
  press("ArrowDown");
  assert.deepEqual(revealed, [last], "and the arrows bring theirs into view");
  for (const key of ["Home", "End", "a"]) assert.ok(!press(key).defaultPrevented, key + " is the field's");
});

test("a row that its viewer moved to stays marked as others come", async () => {
  const path = organization();
  await show("/website");
  pressShortcut();
  await settled();
  await settled();
  answers[path + "/issues"] = { issues: [issue(412, "Push")] };
  typeWords("push");
  press("ArrowDown");
  await passed(searchRest);
  assert.deepEqual(marked(), ["Pushed this week, View"]);
  typeWords("pus");
  assert.ok(rowsSaid().indexOf("Pushed this week, View") > 0);
  assert.deepEqual(marked(), [rowsSaid()[0]], "and typing on starts at the first again");
  press("ArrowDown");
  pressShortcut();
  await openRead();
  assert.deepEqual(marked(), [rowsSaid()[0]], "as opening it again does");
});

test("a row stays what it is and where it is while others come, so that no press on it is lost", async () => {
  const path = organization();
  await show("/website");
  await openRead();
  answers[path + "/issues"] = { issues: [issue(412, "Push")] };
  typeWords("push");
  const shown = options(), list = shown[0].parentElement, removed = [];
  for (const el of [list, ...shown]) { const { remove } = el; el.remove = () => { removed.push(el); remove.call(el); }; }
  el().querySelector(".palette-results").scrollTop = 40;
  await passed(searchRest);
  assert.equal(options().length, shown.length + 1);
  assert.ok(shown.every((row, i) => options()[i] === row));
  assert.deepEqual(removed, []);
  assert.equal(el().querySelector(".palette-results").scrollTop, 40, "nor does the list scroll by itself");
  assert.equal(new Set(options().map((row) => row.id)).size, options().length);
  typeWords("pus");
  assert.equal(el().querySelector(".palette-results").scrollTop, 0, "but typing on starts at its top");
});

test("the rows keep their height once a mouse or a finger is on one, since they stand on the field", async (t) => {
  const path = organization();
  await show("/website");
  answers[path + "/issues"] = { issues: [issue(412, "Push")] };
  for (const type of ["pointermove", "pointerdown"]) {
    await t.test(type, async () => {
      await openRead();
      typeWords("push");
      const results = el().querySelector(".palette-results");
      results.offsetHeight = 200;
      assert.equal(results.style.height || "", "");
      options()[1].dispatchEvent({ type, bubbles: true });
      results.offsetHeight = 240;
      options()[2].dispatchEvent({ type, bubbles: true });
      await passed(searchRest);
      assert.equal(results.style.height, "200px");
      assert.deepEqual(marked(), [rowsSaid()[2]]);
      typeWords("pus");
      assert.equal(results.style.height, "", "until its viewer types on");
    });
  }
});

test("opened again, it shows what it had, then what is new", async (t) => {
  const setUp = async () => {
    const path = organization();
    await show("/website");
    await openRead();
    pressShortcut();
    answers[path + "/repos/website/branches"] = { branches: [branch("main", 1), branch("feature/push-worker", 412, "ready", 3), branch("newer", 413, "ready", 4)] };
    pressShortcut();
    assert.equal(marked()[0], "feature/push-worker, #412, Branch, Blocked");
  };
  await t.test("the marked row stays the marked one", async () => {
    await setUp();
    await settled();
    await settled();
    assert.deepEqual(rowsSaid().slice(0, 2), ["newer, #413, Branch, Ready", "feature/push-worker, #412, Branch, Ready"]);
    assert.deepEqual(marked(), ["feature/push-worker, #412, Branch, Ready"], "as it stands by now");
  });
  for (const [name, move] of Object.entries({ "by the arrows": () => press("ArrowDown"), "by a mouse, on the marked row too": () => options()[0].dispatchEvent({ type: "pointermove", bubbles: true }) })) {
    await t.test("no row moves once its viewer is among them, " + name, async () => {
      await setUp();
      const before = rowsSaid().map((words) => words.split(",")[0]);
      move();
      await settled();
      await settled();
      assert.deepEqual(rowsSaid().map((words) => words.split(",")[0]), [...before, "newer"]);
    });
  }
});

test("what a screen reader is told of it", async () => {
  const path = organization({ permissions: ["org.read", "agents.assign"], agents: [agent("a1", "Builder", { model: "opus" })] });
  await show("/website");
  pressShortcut();
  await settled();
  await settled();
  const list = el().querySelector("[role=listbox]");
  assert.equal(el().getAttribute("role"), "dialog");
  assert.equal(el().getAttribute("aria-label"), "Jump to");
  for (const [name, value] of Object.entries({ role: "combobox", "aria-autocomplete": "list", "aria-controls": list.id, "aria-expanded": "true", "aria-label": "Jump to" })) assert.equal(field().getAttribute(name), value, name);
  assert.equal(list.getAttribute("aria-label"), "Jump to");
  assert.deepEqual([...list.children].map((group) => [group.getAttribute("role"), group.getAttribute("aria-label")]), [["group", "Lately"], ["group", "Give work"]]);
  assert.ok(options().every((row) => [...list.children].includes(row.parentElement) && row.getAttribute("tabindex") === "-1"));
  assert.deepEqual(options().map((row) => [row.tagName, row.hasAttribute("data-nav")]).slice(-2), [["A", true], ["BUTTON", false]], "what gives work goes nowhere");
  assert.equal(list.parentElement.getAttribute("tabindex"), "-1", "and what scrolls is no stop of Tab's");
  answers[path + "/issues"] = { issues: [] };
  typeWords("nothing like it");
  await passed(searchRest);
  assert.ok(el().querySelectorAll(".menu-heading, .menu-note").every((line) => line.getAttribute("role") === "presentation"), "neither is an option");
  assert.equal(field().getAttribute("aria-activedescendant"), options()[0].id);
  await passed(saidRest);
  assert.equal(status(), "Nothing here is called “nothing like it”. Jump to finds names, not code, messages or logs. One agent to give work to");
  answers[path + "/agents"] = { agents: [] };
  pressShortcut();
  await openRead();
  typeWords("nothing like it");
  await passed(searchRest);
  assert.equal(field().getAttribute("aria-expanded"), "false");
  assert.equal(field().getAttribute("aria-activedescendant"), null);
});

test("a visitor finds what the organization makes public, and is asked for nothing else", async (t) => {
  // Every list holds a closed item, as if the API had answered it to a member: one that shows here was asked for.
  const closed = { views: [{ id: "v1", name: "Secret view" }], agents: [agent("a1", "Secret agent")], artifacts: [artifact("d1", "Secret artifact")], issues: [issue(7, "Secret issue")] };
  const visitor = () => organization({ permissions: [], issuePermissions: [], repositories: [repository("website", "public")], branches: [branch("main", 1), branch("secretly-open", 3, "ready", 2)], ...closed });
  await t.test("on the organization's home: its public repositories", async () => {
    const path = visitor();
    await show("");
    pressShortcut();
    await settled();
    await settled();
    assert.deepEqual([heading(), rowsSaid()], ["Jump to", ["website, Repository"]]);
    typeWords("secret");
    await passed(searchRest);
    assert.deepEqual(rowsSaid(), []);
    assert.deepEqual(lists(path), [path + "/repos"], "no view, agent, artifact or issue is asked for");
    await passed(saidRest);
    assert.match(status(), /^Nothing here is called/, "nor counted");
  });
  await t.test("on a repository's page: its branches and its issues too", async () => {
    const path = visitor();
    await show("/website");
    pressShortcut();
    await settled();
    await settled();
    answers[path + "/issues"] = { issues: [issue(8, "A secret handshake")] };
    const queries = await queried(async () => {
      typeWords("secret");
      await passed(searchRest);
    });
    assert.deepEqual(rowsSaid(), ["secretly-open, #3, Branch, Ready", "ACME-8 A secret handshake, Issue, In progress"]);
    assert.deepEqual(new Set(lists(path)), new Set([path + "/repos", path + "/repos/website/branches", path + "/issues"]));
    assert.deepEqual(queries.map((query) => query.get("repository")), ["r-website"], "the issues of that repository alone");
  });
});

test("a member who reads no issue is asked for none, nor for the views", async () => {
  const path = organization({ issuePermissions: [] });
  await show("/website");
  pressShortcut();
  await settled();
  await settled();
  typeWords("push");
  await passed(searchRest);
  assert.deepEqual(rowsSaid(), ["push-relay, Repository", "Push times, November, Artifact", "feature/push-worker, #412, Branch, Blocked"]);
  assert.ok(!lists(path).some((one) => /\/issue/.test(one)));
});

test("a list that couldn't be read leaves the rest", async (t) => {
  await t.test("one of names", async () => {
    const path = organization();
    statuses[path + "/artifacts"] = 500;
    await show("/website");
    pressShortcut();
    await settled();
    await settled();
    assert.deepEqual([rowsSaid().at(-1), notes()], ["Builder, Agent", ["Couldn’t read the artifacts."]]);
    await passed(saidRest);
    assert.equal(status(), "Three results. Couldn’t read the artifacts.");
    pressShortcut();
    await openRead();
    pressShortcut();
    await passed(saidRest);
    assert.equal(status(), "", "nor does it say so once it closed");
  });
  await t.test("the views, which the issues come without", async () => {
    const path = organization();
    statuses[path + "/issue-views"] = 500;
    await show("/website");
    await openRead();
    assert.deepEqual([rowsSaid()[1], notes()], ["ACME-57 Annotation API, Issue, In progress", ["Couldn’t read the views."]]);
  });
  await t.test("one that its viewer may no longer read, with what it held", async () => {
    const path = organization();
    await show("/website");
    await openRead();
    assert.ok(rowsSaid().includes("Push times, November, Artifact"));
    pressShortcut();
    statuses[path + "/artifacts"] = 403;
    await openRead();
    assert.ok(!rowsSaid().includes("Push times, November, Artifact"));
    assert.deepEqual(notes(), ["Couldn’t read the artifacts."]);
    pressShortcut();
    delete statuses[path + "/artifacts"];
    pressShortcut();
    assert.deepEqual(notes(), [], "nor does it say so while it reads it again");
  });
  await t.test("the branches", async () => {
    const path = organization();
    statuses[path + "/repos/website/branches"] = 500;
    await show("/website");
    await openRead();
    assert.deepEqual(notes(), ["Couldn’t read the branches."]);
  });
  await t.test("the issues", async () => {
    const path = organization();
    await show("/website");
    pressShortcut();
    await settled();
    await settled();
    statuses[path + "/issues"] = 500;
    typeWords("relay");
    await passed(searchRest);
    assert.deepEqual([rowsSaid(), notes()], [["push-relay, Repository"], ["Couldn’t read the issues."]]);
  });
  await t.test("the branches of a repository that isn't there are none, and no failure", async () => {
    const path = organization();
    await show("/gone");
    pressShortcut();
    await settled();
    await settled();
    assert.ok(asked.includes(path + "/repos/gone/branches"));
    assert.deepEqual(notes(), []);
  });
  await t.test("nor does one that doesn't answer hold the rest back for long", async (t) => {
    const path = organization(), release = hold(path + "/artifacts"), answered = () => new Promise((resolve) => setImmediate(resolve));
    await show("/website");
    t.mock.timers.enable({ apis: ["setTimeout"] });
    pressShortcut();
    await answered();
    await answered();
    t.mock.timers.tick(1900);
    assert.deepEqual([rowsSaid(), notes()], [[], ["Reading…"]]);
    t.mock.timers.tick(200);
    assert.deepEqual([rowsSaid().length, notes()], [3, ["Couldn’t read the artifacts."]]);
    const went = [];
    el().addEventListener("click", (e) => went.push(e.target));
    typeWords("times");
    press("Enter");
    typeWords("");
    typeWords("times");
    release();
    await answered();
    assert.deepEqual(went, []);
    typeWords("");
    assert.deepEqual([rowsSaid().at(-1), notes()], ["Push times, November, Artifact", []], "and it shows once it did");
  });
  await t.test("and Enter waits for one that is late", async (t) => {
    const path = organization(), release = hold(path + "/artifacts"), answered = () => new Promise((resolve) => setImmediate(resolve)), went = [];
    await show("/website");
    t.mock.timers.enable({ apis: ["setTimeout"] });
    pressShortcut();
    el().addEventListener("click", (e) => went.push(e.target.closest("[role=option]").getAttribute("aria-label")));
    await answered();
    t.mock.timers.tick(2100);
    answers[path + "/issues"] = { issues: [] };
    typeWords("times");
    t.mock.timers.tick(searchRest);
    await answered();
    press("Enter");
    assert.deepEqual([went, rowsSaid()], [[], []]);
    release();
    await answered();
    assert.deepEqual(went, ["Push times, November, Artifact"]);
  });
});

test("it holds no page back, and no request", async () => {
  organization();
  const main = await show("/website");
  pressShortcut();
  await settled();
  await settled();
  assert.ok(!pageCovered());
  assert.ok(!main.contains(el()));
  main.replaceChildren(h("h1", {}, "Drawn again"));
  assert.ok(isOpen());
  assert.equal(document.activeElement, field());
});

// givers is an organization whose viewer may give work, with four agents: two busy, one of a repository's own, and two that
// can't take a task.
const givers = (more = {}) => {
  const path = organization({ permissions: ["org.read", "agents.assign"], agents: [agent("a1", "Builder", { model: "opus" }), agent("a2", "Planner", { model: "opus" }), agent("a3", "Researcher", { model: "opus", cap: "8.00" }), agent("a4", "Scribe", { model: "opus", repositoryID: "r-push-relay" }), agent("a5", "Newborn"), agent("a6", "Gone", { model: "opus", retiredAt: "2026-12-01T09:00:00Z" })], ...more });
  answers[path + "/tasks"] = { tasks: [{ number: 6, state: "queued", title: "Wait", agent: { id: "a1" } }, { number: 5, state: "waiting", title: "Ask", agent: { id: "a2" } }] };
  return path;
};
const work = () => [...(el().querySelector('[role=group][aria-label="Give work"]')?.querySelectorAll("[role=option]") ?? [])].map(said);

test("it offers agents to give work to, for what is typed", async (t) => {
  const path = givers();
  await show("/website");
  await t.test("the free ones first before a word is typed, by one read of the tasks", async () => {
    const requests = await queried(openRead);
    assert.deepEqual(work(), ["Give Researcher a task, free now", "Give Builder a task, busy", "Give Planner a task, busy"], "without the one that works in another repository, one without a model and a retired one");
    assert.equal(asked.filter((one) => one === path + "/tasks").length, 1);
    assert.deepEqual(requests.map((query) => query.getAll("state")).filter((states) => states.length), [["queued", "running", "waiting"]]);
    assert.deepEqual(marked(), ["feature/push-worker, #412, Branch, Blocked"], "and the first name stays the marked row");
  });
  await t.test("the one whose name is typed", async () => {
    await openRead();
    typeWords("scri");
    assert.deepEqual([rowsSaid(), marked()], [["Scribe, Agent", "Give Scribe a task, free now"], ["Scribe, Agent"]]);
  });
  answers[path + "/issues"] = { issues: [] };
  await t.test("the words as a task, at once for more than one, with none marked before the issues have come", async () => {
    await openRead();
    typeWords(" Compare queue times ");
    assert.deepEqual([rowsSaid(), marked()], [["Ask Researcher to Compare queue times, free now", "Ask Builder to Compare queue times, busy", "Ask Planner to Compare queue times, busy"], []]);
    await passed(searchRest);
    assert.deepEqual(marked(), ["Ask Researcher to Compare queue times, free now"]);
  });
  await t.test("one word that names nothing, once that is known", async () => {
    await openRead();
    typeWords("tidy");
    assert.deepEqual([work(), notes()], [[], ["Searching issues…"]]);
    await passed(searchRest);
    assert.equal(work()[0], "Ask Researcher to tidy, free now");
    typeWords("relay");
    await passed(searchRest);
    assert.deepEqual([rowsSaid(), work()], [["push-relay, Repository"], []]);
  });
  await t.test("none for an issue's identifier, whatever it finds", async () => {
    await openRead();
    typeWords("acme-99");
    await passed(searchRest);
    assert.deepEqual(rowsSaid(), []);
    typeWords("utf-8");
    await passed(searchRest);
    assert.equal(work()[0], "Ask Researcher to utf-8, free now", "whose key is the organization's");
  });
});

test("who may give no work is offered none", async () => {
  givers({ permissions: ["org.read"] });
  await show("/website");
  await openRead();
  assert.deepEqual(el().querySelectorAll("[role=group]").map((group) => group.getAttribute("aria-label")), ["Lately"]);
  typeWords("builder");
  assert.deepEqual(rowsSaid(), ["Builder, Agent"]);
  typeWords("compare queue times");
  assert.deepEqual(work(), []);
});

test("where the tasks can't be read, it doesn't say who is free", async () => {
  const path = givers();
  statuses[path + "/tasks"] = 500;
  await show("/website");
  await openRead();
  assert.deepEqual(work(), ["Give Builder a task", "Give Planner a task", "Give Researcher a task"]);
});

test("a row that gives work opens the agent's dialog, and nothing starts before Assign", async (t) => {
  const opened = async (typed, choose) => {
    const path = givers(), main = await show("/website"), button = h("button", {}, "On the page");
    main.append(button);
    button.focus();
    await openRead();
    answers[path + "/issues"] = { issues: [] };
    typeWords(typed);
    await passed(searchRest);
    asked.length = 0;
    choose();
    assert.ok(!isOpen());
    assert.equal(document.activeElement, button, "the focus is back for the dialog to give back");
    await settled();
    assert.deepEqual(asked, [path + "/repos", path + "/tasks"], "it reads the repositories and what waits before the task, and sends nothing");
    const dialog = document.querySelector("dialog"), [title, repository] = [dialog.querySelector("input"), dialog.querySelectorAll("select").at(-1)];
    return { dialog, title, repository, instructions: dialog.querySelector("textarea") };
  };
  await t.test("with the words as the title, in the repository on screen, by Enter", async () => {
    const { dialog, title, repository, instructions } = await opened("Compare queue times", () => press("Enter"));
    assert.match(dialog.textContent, /Give Researcher a task/);
    assert.match(dialog.textContent, /It may spend up to \$8\.00\./);
    assert.deepEqual([title.value, instructions.defaultValue], ["Compare queue times", ""]);
    assert.equal(repository.querySelectorAll("option").find((option) => option.selected)?.value, "r-website");
  });
  await t.test("without a title for an agent whose name is typed, in its own repository, by a press", async () => {
    const { dialog, title, repository } = await opened("scribe", () => options().at(-1).click());
    assert.match(dialog.textContent, /Give Scribe a task/);
    assert.equal(title.value, "");
    assert.deepEqual(repository.querySelectorAll("option").map((option) => option.value), ["r-push-relay"]);
  });
  await t.test("with words too long for a title as its instructions too", async () => {
    const words = "word ".repeat(60).trim(), { title, instructions } = await opened(words, () => press("Enter"));
    assert.deepEqual([title.value, instructions.defaultValue], [words.slice(0, 200), words]);
  });
});

test("Enter pressed before the issues came opens no dialog for words that one of them holds", async (t) => {
  const path = givers();
  await show("/website");
  const went = [];
  el().addEventListener("click", (e) => { const row = e.target.closest("[role=option]"); if (row) went.push(said(row)); });
  for (const [name, issues, want] of [["the issue, once it came", [issue(88, "Queue times grow")], "ACME-88 Queue times grow, Issue, In progress"], ["the task, once none did", [], "Ask Researcher to queue times, free now"]]) {
    await t.test(name, async () => {
      went.length = 0;
      if (!isOpen()) await openRead();
      answers[path + "/issues"] = { issues };
      typeWords("queue times");
      press("Enter");
      assert.deepEqual(went, []);
      await passed(searchRest);
      assert.deepEqual(went, [want]);
      await settled();
      if (isOpen()) pressShortcut();
    });
  }
});

test("the arrows and the mouse go from the names on to the agents, and around", async () => {
  givers();
  await show("/website");
  await openRead();
  const all = rowsSaid(), row = options().at(-3);
  for (const words of all) {
    assert.deepEqual(marked(), [words]);
    press("ArrowDown");
  }
  assert.deepEqual(marked(), [all[0]]);
  press("ArrowUp");
  press("ArrowUp");
  assert.deepEqual(marked(), [all.at(-2)]);
  row.dispatchEvent({ type: "pointermove", bubbles: true });
  assert.deepEqual(marked(), ["Give Researcher a task, free now"]);
  press("ArrowDown");
  assert.deepEqual(marked(), ["Give Builder a task, busy"]);
  const pressed = { type: "mousedown", bubbles: true };
  row.dispatchEvent(pressed);
  assert.ok(pressed.defaultPrevented, "and a press on one leaves the focus in the field");
  typeWords("compare queue times");
  press("ArrowUp");
  assert.deepEqual(marked(), [rowsSaid().at(-1)], "up from none is the last");
});

test("no agent's row moves as who is free changes, once words are typed or the viewer moved", async (t) => {
  const path = givers();
  await show("/website");
  await openRead();
  answers[path + "/tasks"] = { tasks: [{ number: 7, state: "queued", title: "Next", agent: { id: "a3" } }] };
  const ways = { "before that": [() => {}, ["Give Builder a task, free now", "Give Planner a task, free now", "Give Researcher a task, busy"]], "once moved": [() => press("ArrowDown"), ["Give Researcher a task, busy", "Give Builder a task, free now", "Give Planner a task, free now"]],
    "with words typed": [() => typeWords("queue times"), ["Ask Researcher to queue times, busy", "Ask Builder to queue times, free now", "Ask Planner to queue times, free now"]] };
  const tasks = answers[path + "/tasks"];
  for (const [name, [act, want]] of Object.entries(ways)) {
    await t.test(name, async () => {
      answers[path + "/tasks"] = { tasks: [{ number: 6, state: "queued", title: "Wait", agent: { id: "a1" } }, { number: 5, state: "waiting", title: "Ask", agent: { id: "a2" } }] };
      await openRead();
      pressShortcut();
      answers[path + "/tasks"] = tasks;
      pressShortcut();
      act();
      assert.match(work()[0], /Researcher .*free now$/, "what was read last shows at once");
      await settled();
      await settled();
      assert.deepEqual(work(), want);
    });
  }
});

test("Enter pressed early goes to no agent that nobody named, and waits for no list once one is marked", async (t) => {
  const went = [], answered = () => new Promise((resolve) => setImmediate(resolve));
  const watched = async (after, more) => {
    const path = givers(more);
    await show(after);
    went.length = 0;
    return path;
  };
  el().addEventListener("click", (e) => { const row = e.target.closest("[role=option]"); if (row) went.push(said(row)); });
  await t.test("before a word is typed", async () => {
    await watched("/agents/a1", { repositories: [], issues: [], artifacts: [], agents: [agent("a1", "Builder", { model: "opus" })] });
    pressShortcut();
    press("Enter");
    await settled();
    await settled();
    assert.deepEqual([rowsSaid(), went], [["Give Builder a task, busy"], []]);
  });
  await t.test("with a list still on its way after its time", async (t) => {
    const path = await watched("/website"), release = hold(path + "/artifacts");
    t.mock.timers.enable({ apis: ["setTimeout"] });
    pressShortcut();
    await answered();
    t.mock.timers.tick(2100); // the time that the lists have to answer
    answers[path + "/issues"] = { issues: [] };
    typeWords("queue times");
    t.mock.timers.tick(searchRest);
    await answered();
    assert.deepEqual(marked(), ["Ask Researcher to queue times, free now"]);
    press("Enter");
    assert.deepEqual(went, ["Ask Researcher to queue times, free now"]);
    release();
    await answered();
  });
});
