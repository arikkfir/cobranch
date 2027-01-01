// Tests of an issue's properties as its page shows them (lib/issuefacts.js): each value beside its icon, for a
// viewer who may change it and for a reader, and the icons of its menu's choices; of moving an issue to another repository; of the same menus in the issues
// table's cells (lib/issuetable.js cellOf); of the icons of the values a view's filter offers (lib/viewconditions.js
// valueChoices); and of where a table's row and a board's card link to, where they say the issue's agent stands, and the branches a card names. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const { body } = document, Element = body.constructor;
// all are an element and every element under it.
const all = (el) => [el, ...el.children.flatMap(all)];

globalThis.window = globalThis;
globalThis.innerHeight = 900;
globalThis.location = new URL("http://console.test/acme/issues/ACME-2");
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
// The status icons of a card's branches read their statuses (lib/statusicons.js). Those reads aren't found here.
let artifacts = null; // what the API lists of the files of an issue, null for a list it doesn't answer
globalThis.fetch = async (url) => ({ ok: !!artifacts && String(url).endsWith("/issues/2/artifacts"), status: artifacts ? 200 : 404, headers: { get: () => null }, json: async () => ({ artifacts }) });
const { factsRow, issueFacts } = await import("../public/assets/lib/issuefacts.js");
const { blockedByMark, issueCan } = await import("../public/assets/lib/issues.js");
const { cellOf, issueRow } = await import("../public/assets/lib/issuetable.js");
const { cardOf } = await import("../public/assets/lib/issueboard.js");
const { propertyWords } = await import("../public/assets/lib/issueviews.js");
const { valueChoices } = await import("../public/assets/lib/viewconditions.js");
const { icon } = await import("../public/assets/lib/icons.js");
const { setMe } = await import("../public/assets/lib/state.js");
setMe({ id: "u1" });

const choices = { members: [{ userID: "u1", displayName: "Alice" }], agents: [], labels: [],
  epics: [{ number: 7, identifier: "ACME-7", title: "Billing", open: true }, { number: 3, identifier: "ACME-3", title: "Dark mode", open: false }],
  repositories: [{ id: "r1", slug: "website", viewerPermissions: [], summary: { icon: "app-window" } }, { id: "r2", slug: "infra", viewerPermissions: [], summary: {} }] };
const org = { id: "o1", slug: "acme", name: "Acme" };
const issue = { id: "i2", identifier: "ACME-2", number: 2, kind: "issue", title: "Fix the footer", status: "in_review", priority: "high", estimate: "m", assignee: null, branches: [],
  repository: null, labels: [], createdAt: "2026-12-01T10:00:00Z", version: 1 };
// pageOf is the page of the issue, with changes, for a viewer who holds permissions, and what is saved there.
const pageOf = (permissions, changes = {}, { repositories = choices.repositories } = {}) => {
  const saved = [];
  const shown = { ...issue, ...changes };
  const can = issueCan((p) => permissions.includes(p), repositories);
  const page = { org, issue: shown, can: (p, other = shown) => can(p, other), choices: { ...choices, repositories }, save: async (patch) => { saved.push(patch); }, path: "/orgs/acme/issues/2", refresh() {} };
  return { page, saved };
};
// factsOf are its Facts by their label.
const factsOf = (...asked) => {
  const { page, saved } = pageOf(...asked), rows = issueFacts(page).filter(Boolean);
  body.replaceChildren(...rows);
  return { saved, rows: new Map(rows.map((row) => [row.children[0].textContent, row.children[1]])) };
};
// opened are the rows of the menu that button opens.
const opened = (button) => {
  button.click();
  return body.querySelectorAll("[role^=menuitem]");
};
// drawing is what an icon's name draws, its strokes, which tell it from the others; a person's initials, in capitals,
// are drawn as they are. leadOf is the first that el shows.
const drawing = (name) => (name === name.toUpperCase() ? name : icon(name).innerHTML);
const leadOf = (el) => (el ? all(el) : []).map((x) => x.innerMarkup || x.getAttribute("data-initials")).find(Boolean);

test("each property's value follows its icon, but for a size, which is a letter", async (t) => {
  const cases = [
    { name: "status", label: "Status", icon: "eye", text: "In review" },
    { name: "priority", label: "Priority", icon: "signal-high", text: "High" },
    { name: "no priority", label: "Priority", changes: { priority: "none" }, icon: "minus", text: "No priority" },
    { name: "estimate", label: "Size", text: "M" },
    { name: "no estimate", label: "Size", changes: { estimate: "none" }, text: "No size" },
    { name: "assignee", label: "Assignee", changes: { assignee: { id: "u1", displayName: "Alice", username: "alice" } }, icon: "A", text: "Alice", avatar: "avatar avatar-20 avatar-person" },
    { name: "nobody", label: "Assignee", icon: "user", text: "Nobody yet", avatar: "avatar avatar-20 avatar-unclaimed" },
    { name: "an epic", label: "Epic", changes: { epic: { number: 7, identifier: "ACME-7", title: "Billing" } }, icon: "boxes", text: "Billing" },
    { name: "no epic", label: "Epic", icon: "boxes", text: "No epic" },
    { name: "a repository with an icon of its own", label: "Repository", changes: { repository: { id: "r1", slug: "website" } }, icon: "app-window", text: "website" },
    { name: "a repository with none", label: "Repository", changes: { repository: { id: "r2", slug: "infra" } }, icon: "folder-git-2", text: "infra" },
    { name: "a repository they can’t read", label: "Repository", icon: "folder-git-2", text: "One you can’t read" },
  ];
  for (const c of cases) {
    for (const [viewer, permissions] of [["a writer", ["issues.read", "issues.write"]], ["a reader", ["issues.read"]]]) {
      await t.test(c.name + ", for " + viewer, () => {
        const value = factsOf(permissions, c.changes).rows.get(c.label);
        assert.equal(value.textContent, c.text);
        assert.equal(leadOf(value), c.icon && drawing(c.icon));
        assert.equal(all(value).filter((x) => x.className.startsWith("avatar")).map((x) => x.className)[0], c.avatar);
        assert.equal(all(value).some((x) => x.tagName === "BUTTON"), viewer === "a writer");
      });
    }
  }
});

test("a property's menu offers each choice with its icon, and shows the one picked saving with its icon", async (t) => {
  const cases = [
    { label: "Status", icons: ["circle-dashed", "circle", "loader-circle", "octagon-alert", "eye", "git-merge", "circle-check", "circle-slash", "copy"], pick: 1, patch: { status: "todo" } },
    { label: "Priority", icons: ["triangle-alert", "signal-high", "signal-medium", "signal-low", "minus"], pick: 0, patch: { priority: "urgent" } },
    { label: "Size", icons: ["ruler", "ruler", "ruler", "ruler", "ruler", "ruler"], pick: 5, patch: { estimate: "xl" }, saving: "loader-circle" },
    { label: "Assignee", icons: ["user", "A"], pick: 1, patch: { assigneeID: "u1" } },
    { label: "Epic", icons: ["minus", "boxes"], pick: 1, patch: { epicNumber: 7 } },
  ];
  for (const c of cases) {
    await t.test(c.label, () => {
      const { rows, saved } = factsOf(["issues.read", "issues.write"]);
      const button = rows.get(c.label).children[0];
      const items = opened(button);
      assert.deepEqual(items.map(leadOf), c.icons.map(drawing));
      items[c.pick].click();
      assert.deepEqual(saved, [c.patch]);
      assert.equal(leadOf(button), drawing(c.saving ?? c.icons[c.pick]));
      assert.equal(button.getAttribute("aria-busy"), "true");
    });
  }
});

test("the epic of an issue opens from its properties: from its menu for a writer, and for a reader as a link", async (t) => {
  const changes = { epic: { number: 7, identifier: "ACME-7", title: "Billing" } };
  const drawn = { "the side panel": (permissions) => factsOf(permissions, changes).rows.get("Epic"), "the page": (permissions) => {
    const row = factsRow(pageOf(permissions, changes).page, []);
    body.replaceChildren(row);
    return row;
  } };
  for (const [place, draw] of Object.entries(drawn)) {
    await t.test("a writer, " + place, () => {
      const last = opened(draw(["issues.read", "issues.write"]).querySelector('[aria-label="Epic: change it"]')).at(-1);
      assert.deepEqual([last.textContent, last.getAttribute("href"), last.hasAttribute("data-nav")], ["Open ACME-7", "/acme/issues/ACME-7", true]);
    });
    await t.test("a reader, " + place, () => {
      const [epic] = draw(["issues.read"]).querySelectorAll("a");
      assert.deepEqual([epic.textContent, epic.getAttribute("href"), epic.getAttribute("title")], ["Billing", "/acme/issues/ACME-7", "In epic ACME-7"]);
    });
  }
  await t.test("one in no epic opens none", () => assert.equal(opened(factsOf(["issues.read", "issues.write"]).rows.get("Epic").querySelector("button")).some((row) => row.textContent.startsWith("Open")), false));
});

test("the page has the properties side by side, those set and, for a writer, those to set", async (t) => {
  const set = { labels: [{ id: "l1", name: "bug", color: "red" }], assignee: { id: "u1", displayName: "Alice", username: "alice" }, epic: { number: 7, identifier: "ACME-7", title: "Billing" }, repository: { id: "r1", slug: "website" }, createdBy: { id: "u1", displayName: "Alice", username: "alice" } };
  const unset = { priority: "none", estimate: "none", repository: { id: "r2", slug: "infra" } }, year = new Date().getFullYear();
  const cases = [
    { name: "all set, a writer", permissions: ["issues.read", "issues.write"], changes: set, says: ["In review", "High", "SizeM", "Alice", "bug", "Billing", "website", "Opened Mar 9 by Alice"] },
    { name: "all set, a reader", permissions: ["issues.read"], changes: set, says: ["In review", "High", "SizeM", "Alice", "bug", "Billing", "website", "Opened Mar 9 by Alice"] },
    { name: "nothing set, a writer", permissions: ["issues.read", "issues.write"], changes: unset, says: ["In review", "No priority", "No size", "Nobody yet", "No labels", "No epic", "infra", "Opened Mar 9 by someone since gone"] },
    { name: "nothing set, a reader", permissions: ["issues.read"], changes: unset, says: ["In review", "infra", "Opened Mar 9 by someone since gone"] },
    { name: "an epic, which is in none", permissions: ["issues.read", "issues.write"], changes: { ...unset, kind: "epic" }, says: ["In review", "No priority", "No size", "Nobody leads it", "No labels", "infra", "Opened Mar 9 by someone since gone"] },
    { name: "an epic that somebody leads, a reader", permissions: ["issues.read"], changes: { ...set, kind: "epic", epic: null }, says: ["In review", "High", "SizeM", "Alice leads it", "bug", "website", "Opened Mar 9 by Alice"] },
  ];
  t.mock.timers.enable({ apis: ["Date"], now: new Date(year, 5, 1) });
  for (const { name, permissions, changes, says } of cases) {
    await t.test(name, () => {
      const row = factsRow(pageOf(permissions, { createdAt: new Date(year, 2, 9, 12).toISOString(), ...changes }).page, []);
      assert.deepEqual(row.children.map((part) => part.textContent), says);
      assert.equal(row.querySelectorAll("button").length > 0, permissions.includes("issues.write"));
    });
  }
});

test("the Repository menu offers those where the viewer writes issues, and moves the issue once they agree", async (t) => {
  const plain = "Whoever may read the issues of infra reads it from then on. ";
  const open = (files) => "Anyone will read ACME-2 with its comments" + files + ", signed in or not.";
  const toPublic = { from: "r2", writes: ["r1", "r2"], offers: ["website", "infra"], pick: 0, title: "Move ACME-2 to website", action: "Move issue", patch: { repositoryID: "r1" }, warns: true };
  const cases = [
    { name: "to a private repository", from: "r1", writes: ["r1", "r2"], offers: ["website", "infra"], pick: 1, title: "Move ACME-2 to infra", says: [plain + "Whoever reads only those of website no longer does, unless it is shared with them. It stays ACME-2."],
      action: "Move issue", patch: { repositoryID: "r2" } },
    { name: "from none, which takes issues.write at the organization", permissions: ["issues.write"], writes: [], offers: ["website", "infra"], pick: 1, title: "Move ACME-2 to infra", says: [plain + "It stays ACME-2."], action: "Move issue", patch: { repositoryID: "r2" } },
    { name: "to a public one", ...toPublic, artifacts: [], says: ["website is public", open(" and activity"), "It leaves infra, and stays ACME-2."] },
    { name: "to a public one, with a closed file", ...toPublic, artifacts: [{ openToReaders: false }], says: [open(" and activity")] },
    { name: "to a public one, with an open file", ...toPublic, artifacts: [{ openToReaders: false }, { openToReaders: true }], says: [open(", activity and 1 open file")] },
    { name: "to a public one, whose files can't be read", ...toPublic, says: [open(", activity and open files")] },
    { name: "an epic", kind: "epic", from: "r1", writes: ["r1", "r2"], offers: ["website", "infra"], pick: 1, title: "Move ACME-2 to infra", says: ["It stays ACME-2. Its issues stay in their own repositories."],
      action: "Move epic", patch: { repositoryID: "r2" } },
    { name: "with nowhere else to move it", from: "r1", writes: ["r1"] },
    { name: "for who writes elsewhere alone", from: "r1", writes: ["r2"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      artifacts = c.artifacts || null;
      const repositories = choices.repositories.map((r) => ({ ...r, visibility: r.id === "r1" ? "public" : "private", viewerPermissions: c.writes.includes(r.id) ? ["issues.read", "issues.write"] : ["issues.read"] }));
      const { rows, saved } = factsOf(c.permissions || [], { kind: c.kind || "issue", repository: repositories.find((r) => r.id === c.from) || null }, { repositories });
      const button = all(rows.get("Repository")).find((x) => x.tagName === "BUTTON");
      assert.equal(Boolean(button), Boolean(c.offers));
      if (!button) return;
      const items = opened(button);
      assert.deepEqual(items.map((x) => x.textContent), c.offers);
      items[c.pick].click();
      assert.deepEqual(saved, []);
      const dialog = body.children.at(-1);
      await new Promise((resolve) => setTimeout(resolve, 0));
      for (const words of [c.title, ...c.says, c.action]) assert.ok(dialog.textContent.includes(words), dialog.textContent);
      assert.equal(dialog.textContent.includes("is public"), Boolean(c.warns));
      dialog.querySelector("form").dispatchEvent({ type: "submit" });
      assert.deepEqual(saved, [c.patch]);
    });
  }
});

test("a table cell's menu offers the choices of the issue's page", async (t) => {
  for (const p of ["status", "priority", "estimate", "assignee", "epic"]) {
    await t.test(p, () => {
      const permissions = ["issues.read", "issues.write"];
      const choicesOf = (el) => {
        body.append(el);
        return opened(el.children[0]).map((item) => [item.textContent, leadOf(item), item.getAttribute("aria-checked")]);
      };
      const cell = cellOf({ org, choices, can: (permission) => permissions.includes(permission) }, issue, p);
      assert.deepEqual(choicesOf(cell), choicesOf(factsOf(permissions).rows.get(propertyWords[p])));
    });
  }
});

test("a filter's values each lead with their icon", async (t) => {
  const cases = [
    { property: "status", icons: ["circle-dashed", "circle", "loader-circle", "octagon-alert", "eye", "git-merge", "circle-check", "circle-slash", "copy"] },
    { property: "priority", icons: ["triangle-alert", "signal-high", "signal-medium", "signal-low", "minus"] },
    { property: "estimate", icons: ["ruler", "ruler", "ruler", "ruler", "ruler", "ruler"] },
    { property: "repository", icons: ["app-window", "folder-git-2"] },
    { property: "kind", icons: ["circle-dot", "boxes"] },
    { property: "epic", icons: ["boxes", "boxes"] },
    { property: "agent", icons: Array(5).fill(null) }, // their Status words lead with an icon of their own
  ];
  for (const c of cases) {
    await t.test(c.property, () => {
      assert.deepEqual(valueChoices({ choices }, c.property).map((choice) => leadOf(choice.lead)), c.icons.map((name) => (name ? drawing(name) : undefined)));
    });
  }
});

test("an issue's key opens its page, as nothing else of its row or card does, and is copied beside it", async (t) => {
  const layouts = { "table's row": issueRow, "board's card": cardOf };
  const cases = [
    { name: "with its key", properties: ["identifier", "priority"], want: [["ACME-2", "/acme/issues/ACME-2"]], copies: ["Copy issue key ACME-2"] },
    { name: "without its key", properties: ["priority"], want: [], copies: [] },
  ];
  for (const c of cases) {
    for (const [layout, draw] of Object.entries(layouts)) {
      await t.test(layout + " " + c.name, () => {
        const el = draw({ org, choices, shown: { properties: c.properties, groupBy: [] }, can: () => true }, issue);
        assert.deepEqual(all(el).filter((x) => x.tagName === "A").map((x) => [x.textContent, x.getAttribute("href")]), c.want);
        assert.deepEqual(all(el).map((x) => x.getAttribute("aria-label")).filter((label) => label?.startsWith("Copy")), c.copies);
        assert.match(el.textContent, /Fix the footer/);
      });
    }
  }
});

test("a table's row and a board's card say where the issue's agent stands", async (t) => {
  const layouts = { "table's row": issueRow, "board's card": cardOf };
  const cases = [
    { name: "no agent", drive: undefined, state: [], title: null },
    { name: "one that writes its plan", drive: { state: "planning", paused: false }, state: ["Planning"], title: "Its agent writes a plan" },
    { name: "one that waits for a person", drive: { state: "needs_you", needs: "approval", paused: false }, state: ["Needs you"], title: "Its agent waits for a person" },
    { name: "one that waited when it was paused", drive: { state: "needs_you", needs: "approval", paused: true }, state: ["Paused"], title: "Its agent is paused" },
    { name: "one whose work ended", drive: { state: "ended", paused: false }, state: [], title: null },
  ];
  for (const c of cases) {
    for (const [layout, draw] of Object.entries(layouts)) {
      await t.test(layout + ": " + c.name, () => {
        const shows = (properties) => draw({ org, choices, shown: { properties, groupBy: [] }, can: () => true }, { ...issue, drive: c.drive });
        const marks = (el) => el.querySelectorAll(".issue-mark").map((x) => [x.textContent, x.getAttribute("title")]);
        const shown = shows(["agent"]), said = shown.querySelectorAll(".cell-led").map((x) => x.textContent), mark = c.state.map((word) => [word, c.title]);
        assert.deepEqual([said, marks(shown)], layout === "table's row" ? [c.state, []] : [[], mark], "a table's column says it alone");
        assert.deepEqual(marks(shows([])), mark, "a mark, without one");
      });
    }
  }
});

test("what blocks an issue is a red mark that names it, or names it in its title where there is no room", async (t) => {
  const cases = [
    { name: "one", blockedBy: ["ACME-5"], want: ["Blocked by ACME-5", "Blocked by ACME-5"] },
    { name: "several", blockedBy: ["ACME-5", "ACME-6"], want: ["Blocked by ACME-5 +1", "Blocked by ACME-5, ACME-6"] },
    { name: "several, briefly", blockedBy: ["ACME-5", "ACME-6"], brief: true, want: ["Blocked", "Blocked by ACME-5, ACME-6"] },
  ];
  for (const { name, blockedBy, brief, want } of cases) {
    await t.test(name, () => {
      const mark = blockedByMark({ blockedBy }, { brief });
      assert.deepEqual([mark.textContent, mark.getAttribute("title")], want);
      assert.deepEqual([mark.classList.contains("pill-danger"), leadOf(mark)], [true, drawing("octagon-alert")]);
    });
  }
});

test("a table's row says which epic an issue is in, and what blocks it, where no column or group does", async (t) => {
  const held = { ...issue, epic: { number: 7, identifier: "ACME-7", title: "Billing" }, blockedBy: ["ACME-5", "ACME-6"], drive: { state: "working" } };
  const cases = [
    { name: "no column does", properties: ["blocked_by"], epics: ["In epic ACME-7 Billing"], marks: ["Blocked", "Working"], status: true },
    { name: "columns do", properties: ["epic", "agent", "status"], epics: [], marks: [], status: false },
    { name: "its groups do", groupBy: ["epic", "agent"], properties: ["epic", "blocked_by"], epics: [], marks: ["Blocked"], status: true },
    { name: "its group says the status", groupBy: ["status"], properties: ["status"], epics: ["In epic ACME-7 Billing"], marks: ["Working"], status: false },
    { name: "on the epic's page", epic: { number: 7 }, sort: [], properties: ["identifier"], epics: [], marks: ["Working"], status: true },
  ];
  for (const { name, epic, sort, groupBy = [], properties, epics, marks, status } of cases) {
    await t.test(name, () => {
      const [, cell] = issueRow({ org, choices, epic, shown: { properties, sort, groupBy }, can: () => true }, held).children;
      assert.deepEqual([cell.querySelectorAll(".issue-epic-link").map((x) => x.getAttribute("title")), cell.querySelectorAll(".issue-mark").map((x) => x.textContent), Boolean(cell.querySelector(".status-icon"))], [epics, marks, status]);
    });
  }
});

test("a table's cells say what an issue lacks", async (t) => {
  const cases = [
    { property: "assignee", want: "Unassigned" }, { property: "branches", want: "No branch yet" }, { property: "branches", of: { kind: "epic" }, want: "–" }, { property: "agent", want: "–" },
    { property: "closed", want: "–" }, { property: "priority", of: { priority: "none" }, want: "No priority" }, { property: "estimate", of: { estimate: "none" }, want: "–" },
  ];
  for (const { property, of, want } of cases) {
    await t.test(property + (of ? " " + Object.values(of) : ""), () => assert.equal(cellOf({ org, choices, shown: { properties: [property] }, can: () => true }, { ...issue, ...of }, property).textContent, want));
  }
});

test("a board's card shows the numbers of three branches, then says how many more there are", async (t) => {
  for (const c of [{ count: 3, want: "" }, { count: 4, want: "+1 more branch" }, { count: 5, want: "+2 more branches" }]) {
    await t.test(String(c.count), () => {
      const branches = Array.from({ length: c.count }, (_, n) => ({ number: 10 + n, name: "b" + n, repository: { id: "r1", slug: "website" }, stage: "active", deleted: false }));
      const card = cardOf({ org, choices, shown: { properties: ["branches"], groupBy: [] }, can: () => true }, { ...issue, repository: { id: "r1", slug: "website" }, branches });
      assert.deepEqual(all(card).filter((x) => x.className === "issue-card-branch").map((x) => x.textContent), ["#10", "#11", "#12"]);
      assert.equal(all(card).filter((x) => x.className === "issue-card-more").map((x) => x.textContent).join(), c.want);
    });
  }
});

test("a board's card leaves out the property that its lane says, and nothing else", async (t) => {
  const held = { ...issue, status: "todo", assignee: { id: "u1", displayName: "Alice", username: "alice" }, epic: { number: 7, identifier: "ACME-7", title: "Billing" }, labels: [{ id: "l1", name: "ui", color: "gray" }],
    repository: { id: "r1", slug: "website" }, createdBy: { id: "u2", displayName: "Bo" }, drive: { state: "working" } };
  const properties = ["identifier", "priority", "estimate", "assignee", "labels", "epic", "repository", "creator"];
  const found = {
    priority: (el) => el.querySelector('[aria-label="High priority"]'), estimate: (el) => el.querySelector('[title="Size"]'), assignee: (el) => el.querySelector(".avatar"), agent: (el) => el.querySelector(".issue-mark"),
    labels: (el) => el.textContent.includes("ui"), epic: (el) => el.textContent.includes("Billing"), repository: (el) => el.textContent.includes("website"), creator: (el) => el.textContent.includes("By Bo"),
  };
  for (const lanes of [undefined, ...Object.keys(found)]) {
    await t.test(lanes ? "in lanes by " + lanes : "without lanes", () => {
      const card = cardOf({ org, choices, shown: { properties, groupBy: lanes ? ["status", lanes] : ["status"] }, can: () => true }, held);
      assert.deepEqual(Object.keys(found).filter((p) => !found[p](card)), lanes ? [lanes] : []);
    });
  }
});

test("an epic shows its icon and its progress where an issue shows its epic", async (t) => {
  const billing = { ...issue, epic: { number: 7, identifier: "ACME-7", title: "Billing" } };
  const epic = { ...issue, kind: "epic", progress: { deliveredCount: 2, issueCount: 5 } };
  const layouts = { "table's row": issueRow, "board's card": cardOf };
  const cases = [
    { name: "an issue in an epic", of: billing, icon: false, says: "Billing", width: undefined },
    { name: "an epic", of: epic, icon: true, says: "2 of 5", width: "width: 40.0%" },
    { name: "an epic without issues", of: { ...epic, progress: undefined }, icon: true, width: undefined },
  ];
  for (const c of cases) {
    for (const [layout, draw] of Object.entries(layouts)) {
      await t.test(c.name + ", in a " + layout, () => {
        const els = all(draw({ org, choices, shown: { properties: ["identifier", "epic", "progress"], groupBy: [] }, can: () => true }, c.of));
        assert.equal(els.some((x) => x.className.includes("epic-icon")), c.icon);
        assert.equal(els.find((x) => x.className === "meter-bar")?.getAttribute("style"), c.width);
        if (c.says) assert.ok(els[0].textContent.includes(c.says), els[0].textContent);
        assert.equal(els.some((x) => x.className === "issue-epic-link"), false);
      });
    }
  }
  await t.test("an epic is in none, so its properties say no epic", () => assert.equal(factsOf(["issues.write"], epic).rows.has("Epic"), false));
});

test("an issue's Labels, before there is one, opens the labels to whoever makes them, and says who does to anyone else", async (t) => {
  const cases = [
    { name: "a manager", permissions: ["issues.write", "issues.manage"], says: "No labels yet: make one", opens: "Labels of Acme" },
    { name: "a writer", permissions: ["issues.write"], says: "No labels yet. Whoever manages issues makes them.", opens: undefined },
  ];
  for (const { name, permissions, says, opens } of cases) {
    await t.test(name, () => {
      const [row] = opened(factsOf(permissions).rows.get("Labels").querySelector("button"));
      assert.equal(body.querySelector(".menu").textContent, says);
      row?.click();
      assert.equal(body.querySelector(".dialog-title")?.textContent, opens);
    });
  }
});
