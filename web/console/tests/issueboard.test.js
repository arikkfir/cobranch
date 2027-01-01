// Tests of lib/issueboard.js and lib/issuedrag.js: a card dropped on another cell, and a card or a table's row dropped on
// another place of its epic, and where each ends when the API refuses the change. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import "./support/dom.js";

const { body } = document, Element = body.constructor;
// Every issue is 10px high, under the one before it.
Element.prototype.getBoundingClientRect = function () {
  const top = 10 * Math.max(0, this.parentElement?.children.filter((el) => el.dataset.number).indexOf(this) ?? 0);
  return { top, bottom: top + 10 };
};
Object.defineProperty(Element.prototype, "draggable", { get() { return this.getAttribute("draggable") === "true"; }, set(isDraggable) { this.setAttribute("draggable", isDraggable); } });
Object.assign(document, { hidden: false });
globalThis.window = globalThis;
globalThis.location = new URL("https://cobranch.test/acme/issues");
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
globalThis.ResizeObserver = class { observe() {} };
// Every cell is in sight as soon as the board shows it.
globalThis.IntersectionObserver = class {
  constructor(callback) { this.callback = callback; }
  observe(target) { queueMicrotask(() => this.callback([{ target, isIntersecting: true }])); }
  unobserve() {}
};

const { setConfig } = await import("../public/assets/lib/state.js");
const { issueCan } = await import("../public/assets/lib/issues.js");
const { issueBoard } = await import("../public/assets/lib/issueboard.js");
const { issueTable } = await import("../public/assets/lib/issuetable.js");
setConfig({ restURL: "https://api.cobranch.test" });

// until waits for done to answer true, and fails after three seconds.
async function until(done, what) {
  for (let n = 0; !done(); n++) {
    if (n > 300) assert.fail("never happened: " + what);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const [ui, api] = ["ui", "api"].map((name) => ({ id: name, name, color: "gray", repositoryID: "r1" }));
const al = { id: "al", displayName: "Al" };
const issue = (number, more) => ({ number, version: 1, identifier: "ACME-" + number, title: "Issue " + number, status: "todo", priority: "none", estimate: "none",
  assignee: null, repository: null, labels: [], branches: [], ...more });
// groupsOfIssue are the groups an issue is in, by the property of a grouping.
const groupsOfIssue = {
  status: (i) => [{ value: i.status }], priority: (i) => [{ value: i.priority }],
  assignee: (i) => [{ value: i.assignee?.id || "none", principal: i.assignee }],
  repository: (i) => [{ value: i.repository.id, repository: i.repository }],
  epic: (i) => [i.epic ? { value: i.epic.id, epic: i.epic } : { value: "none" }],
  labels: (i) => (i.labels.length ? i.labels.map((label) => ({ value: label.id, label })) : [{ value: "none" }]),
};

// countsOf are the API's groups of issues by each property of groupBy.
function countsOf(issues, [property, ...inner]) {
  if (!property) return undefined;
  const groups = new Map();
  for (const i of issues) for (const g of groupsOfIssue[property](i)) groups.set(g.value, { ...g, issues: [...(groups.get(g.value)?.issues || []), i] });
  return [...groups.values()].map(({ issues: held, ...g }) => ({ ...g, count: held.length, groups: countsOf(held, inner) }));
}

// serveIssues answers the board's reads with issues, holds those that wait for a change, and holds each change until
// the function it answers is called with the status to answer it with.
function serveIssues(issues, groupBy) {
  let answerChange;
  globalThis.fetch = async (address, { method, body, signal }) => {
    const url = new URL(address);
    if (method === "PATCH") {
      const status = await new Promise((resolve) => { answerChange = resolve; });
      const changed = issues.find((i) => url.pathname.endsWith("/" + i.number));
      return status === 200 ? Response.json({ ...changed, ...JSON.parse(body) }) : Response.json({ detail: "refused" }, { status });
    }
    if (url.searchParams.get("waitSeconds")) await new Promise((_, reject) => { signal.addEventListener("abort", () => reject(new Error("abandoned")), { once: true }); });
    const values = url.searchParams.get("group")?.split(",") || [];
    const answer = url.pathname.endsWith("/groups") ? { count: issues.length, groups: countsOf(issues, groupBy) }
      : { issues: issues.filter((i) => values.every((value, n) => groupsOfIssue[groupBy[n]](i).some((g) => g.value === value))) };
    return Response.json(answer, { headers: { ETag: '"1"' } });
  };
  return (status) => answerChange(status);
}

// cardsOf are the numbers of the cards in each cell of a board that holds some, by the cell's name, one being saved with
// an ellipsis after it.
const cardsOf = (board) => Object.fromEntries(board.querySelectorAll(".board-cell").filter((box) => box.querySelector("[data-number]"))
  .map((box) => [box.getAttribute("aria-label"), box.querySelectorAll("[data-number]").map((el) => el.dataset.number + (el.getAttribute("aria-busy") ? "…" : "")).join(" ")]));
// countsShown are the counts of a board's columns and lanes that hold cards, by their names.
const countsShown = (board) => Object.fromEntries(board.querySelectorAll(".board-column, .board-lane")
  .map((el) => [el.querySelector(".board-name").textContent, el.querySelector(".board-count").textContent]).filter(([, count]) => count !== "0"));

test("a dropped card moves at once, and goes back when the API refuses the change", async (t) => {
  const cases = [
    { name: "from a cell that holds others", groupBy: ["status"], issues: [issue(1), issue(2), issue(3, { status: "merged" })], from: "Todo", to: "Merged",
      wantMoved: { cards: { Todo: "2", Merged: "1… 3" }, counts: { Todo: "1", Merged: "2" } } },
    { name: "the only card of its lane", groupBy: ["status", "priority"], issues: [issue(1, { priority: "high" }), issue(2, { status: "merged", priority: "low" })],
      from: "Todo, High", to: "Merged, Low", wantMoved: { cards: { "Merged, Low": "1… 2" }, counts: { Merged: "2", Low: "2" } } },
    { name: "the only card of someone who left", groupBy: ["assignee"], issues: [issue(1, { assignee: al }), issue(2)], from: "Al", to: "Unassigned",
      wantMoved: { cards: { "Unassigned": "1… 2" }, counts: { "Unassigned": "2" } } },
    { name: "onto a label the issue has too", groupBy: ["labels"], issues: [issue(1, { labels: [ui, api], repository: { id: "r1", slug: "web" } }), issue(2, { labels: [api] }), issue(3, { labels: [ui] })],
      from: "ui", to: "api", wantMoved: { cards: { ui: "3", api: "1… 2" }, counts: { ui: "1", api: "2" } } },
  ];
  for (const c of cases) {
    for (const status of [200, 412]) {
      await t.test(`${c.name}, answered ${status}`, async () => {
        const answerChange = serveIssues(c.issues, c.groupBy);
        const failures = [];
        const board = issueBoard({ org: { slug: "acme" }, choices: { members: [], agents: [], labels: [ui, api], repositories: [] }, can: () => true, onCount() {},
          empty: () => document.createElement("p"), fail: (err) => failures.push(err) });
        await board.show({ filter: { match: "all", conditions: [] }, groupBy: c.groupBy, sort: [], properties: [] }, "");
        const box = (name) => board.el.querySelectorAll(".board-cell").find((b) => b.getAttribute("aria-label") === name);
        await until(() => [c.from, c.to].every((name) => box(name)?.querySelector("[data-number]")), "the cards show");
        const before = { cards: cardsOf(board.el), counts: countsShown(board.el) };

        const event = (type, target) => ({ type, target, preventDefault() {}, dataTransfer: { setData() {} } });
        board.el.dispatchEvent(event("dragstart", box(c.from).children[0]));
        board.el.dispatchEvent(event("drop", box(c.to)));
        assert.deepEqual({ cards: cardsOf(board.el), counts: countsShown(board.el) }, c.wantMoved);

        answerChange(status);
        await until(() => failures.length || !JSON.stringify(cardsOf(board.el)).includes("…"), "the change is answered");
        const want = status === 200 ? { ...c.wantMoved, cards: JSON.parse(JSON.stringify(c.wantMoved.cards).replace("…", "")) } : before;
        await until(() => isDeepStrictEqual(cardsOf(board.el), want.cards), "the cards are " + JSON.stringify(want.cards));
        assert.deepEqual(countsShown(board.el), want.counts);
        assert.deepEqual(failures, status === 200 ? [] : [{ title: "ACME-1 didn’t move", message: "Someone changed it meanwhile: here it is as they left it." }]);
        board.stop();
      });
    }
  }
});

// showBoard shows a board of groupBy's columns and lanes on the page.
async function showBoard(groupBy) {
  const board = issueBoard({ org: { slug: "acme" }, choices: { members: [], agents: [], labels: [], epics: [], repositories: [] }, can: () => true, onCount() {},
    empty: () => document.createElement("p"), fail: (err) => assert.fail(err.message) });
  const show = (more = {}) => board.show({ filter: { match: "all", conditions: [] }, groupBy, sort: [], properties: ["identifier"], ...more }, "");
  body.replaceChildren(board.el);
  await show();
  return { board, show };
}
const costs = { id: "e64", identifier: "ACME-64", title: "What agents cost" };
// lanesOf are the lanes of a board: the name of each, and whether it is open.
const lanesOf = (board) => board.el.querySelectorAll(".board-lane").map((el) => [el.querySelector(".board-name").textContent, el.querySelector("button").getAttribute("aria-expanded") === "true"]);
const laneButton = (board, name) => board.el.querySelectorAll(".board-lane-toggle").find((el) => el.getAttribute("aria-label") === name);

test("a lane closes and opens, and stays as its viewer left it while the grouping stays", async () => {
  serveIssues([issue(1, { epic: costs }), issue(2, { epic: costs, status: "merged" }), issue(3)], ["status", "epic"]);
  const { board, show } = await showBoard(["status", "epic"]), name = "ACME-64 What agents cost";
  const all = { ["Todo, " + name]: "1", ["Merged, " + name]: "2", "Todo, No epic": "3" };
  await until(() => isDeepStrictEqual(cardsOf(board.el), all), "the cards show");

  laneButton(board, name).focus();
  laneButton(board, name).click();
  assert.deepEqual([lanesOf(board), cardsOf(board.el)], [[[name, false], ["No epic", true]], { "Todo, No epic": "3" }]);
  assert.equal(document.activeElement, laneButton(board, name));
  assert.equal(countsShown(board.el)[name], "2");

  board.el.dispatchEvent({ type: "keydown", key: "ArrowDown", target: board.el, preventDefault() {} });
  assert.equal(board.el.querySelector(".issue-card-picked").dataset.number, "3");

  await show({ properties: [] });
  await until(() => isDeepStrictEqual(cardsOf(board.el), { "Todo, No epic": "3" }), "the open lane's cards show");
  assert.deepEqual(lanesOf(board), [[name, false], ["No epic", true]]);
  laneButton(board, name).click();
  await until(() => isDeepStrictEqual(cardsOf(board.el), all), "the lane's cards show again");

  laneButton(board, name).click();
  await show({ groupBy: ["epic", "status"] });
  await show();
  assert.deepEqual(lanesOf(board), [[name, true], ["No epic", true]]);
  board.stop();
});

test("the name of an epic's lane is the link to it, and no other lane's is one", async (t) => {
  const cases = [
    { lanes: "epic", want: [["ACME-64 What agents cost", "/acme/issues/ACME-64"], ["No epic", undefined]] },
    { lanes: "priority", want: [["No priority", undefined]] },
  ];
  for (const { lanes, want } of cases) {
    await t.test("by " + lanes, async () => {
      serveIssues([issue(1, { epic: costs }), issue(2)], ["status", lanes]);
      const { board } = await showBoard(["status", lanes]);
      assert.deepEqual(board.el.querySelectorAll(".board-lane").map((el) => [el.querySelector(".board-name").textContent, el.querySelector("a")?.getAttribute("href")]), want);
      board.stop();
    });
  }
});

// serveEpic answers the reads of an epic's issues by status, as serveIssues does, and each change at once with status,
// keeping in writes what each asked for.
function serveEpic(issues, statuses) {
  const writes = [];
  serveIssues(issues, ["status"]);
  const read = globalThis.fetch;
  globalThis.fetch = async (address, options) => {
    if (!["PATCH", "PUT"].includes(options.method)) return read(address, options);
    const { pathname } = new URL(address);
    writes.push([options.method, pathname.replace("/v1/orgs/acme/issues/", ""), JSON.parse(options.body)]);
    const status = statuses[options.method] || 200;
    if (status >= 400) return Response.json({ detail: "refused" }, { status });
    return options.method === "PUT" ? new Response(null, { status: 204 }) : Response.json({ ...issues.find((i) => pathname.endsWith("/" + i.number)), ...JSON.parse(options.body) });
  };
  return writes;
}

test("an issue dropped beside another of its epic takes its place there", async (t) => {
  const issues = [issue(1), issue(2), issue(3), issue(8, { status: "merged" }), issue(9, { status: "merged" })];
  const place = (number, more) => ["PUT", "70/order/" + number, more];
  const cases = [
    { name: "up", drag: 3, to: "Todo", y: 2, want: { Todo: "3 1 2" }, writes: [place(3, { beforeNumber: 1 })] },
    { name: "to the end", drag: 1, to: "Todo", y: 99, want: { Todo: "2 3 1" }, writes: [place(1, { afterNumber: 3 })] },
    { name: "where it stands", drag: 2, to: "Todo", y: 12, want: {}, writes: [] },
    { name: "refused", drag: 3, to: "Todo", y: 2, statuses: { PUT: 422 }, want: {}, writes: [place(3, { beforeNumber: 1 })], failureCount: 1 },
    { name: "under a sort", drag: 3, to: "Todo", y: 2, shown: { sort: ["priority"] }, want: {}, writes: [] },
    { name: "by a reader", drag: 3, to: "Todo", y: 2, writable: [], want: {}, writes: [] },
    { name: "by who may change the issue and not the epic", drag: 3, to: "Todo", y: 2, writable: [3], want: {}, writes: [] },
    { name: "by who may change the epic and not the issue", drag: 3, to: "Todo", y: 2, writable: [70], want: { Todo: "3 1 2" }, writes: [place(3, { beforeNumber: 1 })] },
    { name: "in another group, by who may not change the issue", layouts: ["board"], drag: 3, to: "Merged", y: 12, writable: [70], want: {}, writes: [] },
    { name: "in another group, by who may not change the epic", layouts: ["board"], drag: 3, to: "Merged", y: 12, writable: [3], want: { Todo: "1 2", Merged: "3 8 9" },
      writes: [["PATCH", "3", { status: "merged" }]] },
    { name: "in no epic", drag: 3, to: "Todo", y: 2, epic: null, want: {}, writes: [] },
    { name: "in another group", layouts: ["board"], drag: 3, to: "Merged", y: 12, want: { Todo: "1 2", Merged: "8 3 9" }, writes: [["PATCH", "3", { status: "merged" }], place(3, { beforeNumber: 9 })] },
    { name: "in another group, its place refused", layouts: ["board"], drag: 3, to: "Merged", y: 12, statuses: { PUT: 422 }, want: { Todo: "1 2", Merged: "8 3 9" },
      writes: [["PATCH", "3", { status: "merged" }], place(3, { beforeNumber: 9 })], failureCount: 1 },
    { name: "in another group of a table, which takes none", layouts: ["table"], drag: 3, to: "Merged", y: 12, want: {}, writes: [] },
  ];
  for (const c of cases) {
    for (const layout of c.layouts || ["table", "board"]) {
      await t.test(c.name + ", on a " + layout, async () => {
        const writes = serveEpic(issues, c.statuses || {});
        const failures = [];
        const view = { table: issueTable, board: issueBoard }[layout]({ org: { id: "o1", slug: "acme" }, viewID: "all", epic: c.epic === undefined ? { number: 70 } : c.epic,
          choices: { members: [], agents: [], labels: [], epics: [], repositories: [] }, can: (p, i) => p === "issues.write" && (c.writable || [70, 1, 2, 3, 8, 9]).includes(i?.number), onCount() {},
          empty: () => document.createElement("p"), fail: (err) => failures.push(err) });
        await view.show({ filter: { match: "all", conditions: [] }, groupBy: ["status"], groupLayout: "grids", sort: [], properties: [], ...c.shown }, "");
        // The groups' boxes by the names that assistive technology hears, and the issues in each. A table's box
        // holds the group's name too.
        const boxes = () => Object.fromEntries((layout === "board" ? view.el.querySelectorAll(".board-cell").map((el) => [el.getAttribute("aria-label"), el])
          : view.el.querySelectorAll("tbody").map((el) => [el.querySelector(".table-group-label").textContent, el]))
          .filter(([, el]) => el.querySelector("[data-number]")));
        const shownIssues = () => Object.fromEntries(Object.entries(boxes()).map(([name, el]) => [name, el.querySelectorAll("[data-number]").map((x) => x.dataset.number).join(" ")]));
        await until(() => Object.keys(shownIssues()).length === 2, "the issues show");
        const before = shownIssues();

        const event = (type, target) => ({ type, target, clientY: c.y, preventDefault() {}, dataTransfer: { setData() {} } });
        const dragged = view.el.querySelectorAll("[data-number]").find((el) => el.dataset.number === String(c.drag));
        const lines = () => ["drop-line-before", "drop-line-after"].flatMap((name) => view.el.querySelectorAll("." + name).map((el) => [name, Number(el.dataset.number)]));
        view.el.dispatchEvent(event("dragstart", dragged));
        view.el.dispatchEvent(event("dragover", boxes()[c.to]));
        const { beforeNumber, afterNumber } = c.writes.at(-1)?.[2] || {};
        assert.deepEqual(lines(), beforeNumber ? [["drop-line-before", beforeNumber]] : afterNumber ? [["drop-line-after", afterNumber]] : [], "the line shows the place");
        view.el.dispatchEvent(event("drop", boxes()[c.to]));
        view.el.dispatchEvent(event("dragend", dragged));
        assert.deepEqual(lines(), [], "the line goes");
        await until(() => writes.length === c.writes.length && failures.length === (c.failureCount || 0), "the drop is saved");
        assert.deepEqual(writes, c.writes);
        await until(() => isDeepStrictEqual(shownIssues(), { ...before, ...c.want }), "the issues are " + JSON.stringify({ ...before, ...c.want }) + ", not " + JSON.stringify(shownIssues()));
        view.stop();
      });
    }
  }
});

test("a card dropped on another repository moves once the viewer agrees, and only where they write issues", async (t) => {
  const repositories = ["web", "api", "docs"].map((slug) => ({ id: slug, slug, name: slug, visibility: "private", viewerPermissions: slug === "docs" ? [] : ["issues.write"] }));
  const [web, shared, docs] = repositories;
  for (const c of [{ to: "api", asks: true }, { to: "docs", asks: false }]) {
    await t.test(c.to, async () => {
      const answerChange = serveIssues([issue(1, { repository: web }), issue(2, { repository: shared }), issue(3, { repository: docs })], ["repository"]);
      const board = issueBoard({ org: { slug: "acme" }, choices: { members: [], agents: [], labels: [], repositories }, can: issueCan(() => false, repositories), onCount() {},
        empty: () => document.createElement("p"), fail: (err) => assert.fail(err) });
      await board.show({ filter: { match: "all", conditions: [] }, groupBy: ["repository"], sort: [], properties: [] }, "");
      const box = (name) => board.el.querySelectorAll(".board-cell").find((b) => b.getAttribute("aria-label") === name);
      await until(() => ["web", "api", "docs"].every((name) => box(name)?.querySelector("[data-number]")), "the cards show");
      const event = (type, target) => ({ type, target, preventDefault() {}, dataTransfer: { setData() {} } });
      const dialogs = () => body.querySelectorAll("dialog");
      board.el.dispatchEvent(event("dragstart", box("web").children[0]));
      board.el.dispatchEvent(event("drop", box(c.to)));
      assert.deepEqual(cardsOf(board.el), { web: "1", api: "2", docs: "3" });
      assert.equal(dialogs().length, c.asks ? 1 : 0);
      if (!c.asks) return board.stop();
      dialogs()[0].querySelector("form").dispatchEvent({ type: "submit" });
      assert.deepEqual(cardsOf(board.el), { api: "1… 2", docs: "3" });
      answerChange(200);
      await until(() => cardsOf(board.el).api === "1 2", "the change is answered");
      board.stop();
    });
  }
});
