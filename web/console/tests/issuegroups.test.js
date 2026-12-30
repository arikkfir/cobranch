// Tests of lib/issuegroups.js, which reads, follows, places and selects the issues of a view's groups for the issues
// table and the issues board. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";

// elementOf is an element that a layout draws, of the issue of number where it is one's.
function elementOf(tagName, number = null) {
  const el = document.createElement(tagName);
  if (number !== null) el.dataset.number = number;
  return el;
}
Object.assign(document, { hidden: false });
globalThis.window = globalThis;
globalThis.location = new URL("https://cobranch.test/acme/issues");
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;

// sights are what the IntersectionObservers under test watch, each element with the callback that hears of it, and
// lastSight is in what, and how far around it, the last one made looks.
const sights = new Map();
let lastSight;
globalThis.IntersectionObserver = class {
  constructor(callback, options) {
    this.callback = callback;
    lastSight = options;
  }
  observe(target) { sights.set(target, this.callback); }
  unobserve(target) { sights.delete(target); }
};
const setInSight = (target, isIntersecting) => sights.get(target)([{ target, isIntersecting }]);

const { h } = await import("../public/assets/lib/dom.js");
const { arrive, keepPlace, openAtPlace, settle } = await import("../public/assets/lib/place.js");
const { showPopover } = await import("../public/assets/lib/popovers.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const { clickedIssue, createGroups, isOpen, issueAPIPath, issueOf, keyedIssue, leafOf, moveItem, placeLeaves, showGroups, shownNumbers, stopGroups } = await import("../public/assets/lib/issuegroups.js");
setConfig({ restURL: "https://api.cobranch.test" });

const wait = (millis) => new Promise((resolve) => setTimeout(resolve, millis));

// until waits for done to answer true, and fails after three seconds.
async function until(done, what) {
  for (let n = 0; !done(); n++) {
    if (n > 300) assert.fail("never happened: " + what);
    await wait(10);
  }
}

// fakeAPI is the REST API of one group of issues. A read that waits is held until the issues change or it is
// abandoned. Its reads of the issues that don't wait are counted, and fail while failing is true.
function fakeAPI(issues) {
  const server = { issues, version: 1, readCount: 0, failing: false, held: new Set(),
    change(next) {
      server.issues = next;
      server.version++;
      for (const release of server.held) release();
      server.held.clear();
    } };
  globalThis.fetch = async (address, { signal, headers }) => {
    const url = new URL(address);
    const counts = url.pathname.endsWith("/groups");
    if (url.searchParams.get("waitSeconds") && headers["If-None-Match"] === `"${server.version}"`) {
      await new Promise((resolve, reject) => {
        server.held.add(resolve);
        signal.addEventListener("abort", () => reject(new Error("abandoned")), { once: true });
      });
    } else if (!counts && !url.searchParams.get("waitSeconds")) {
      server.readCount++;
      if (server.failing) return Response.json({ detail: "down" }, { status: 503 });
    }
    return Response.json(counts ? { count: server.issues.length } : { issues: server.issues }, { headers: { ETag: `"${server.version}"` } });
  };
  return server;
}

// layoutOf is a layout of one group, as the table and the board make theirs, with drawn, the numbers it drew an element
// for, in order.
function layoutOf(options = {}) {
  const drawn = [];
  const t = createGroups({ org: { slug: "acme" }, root: elementOf("section"), selectedClass: "selected", onCount() {}, fail() {}, box: () => elementOf("div"),
    itemOf: (_, issue) => {
      drawn.push(issue.number);
      return elementOf("article", issue.number);
    },
    sync: (t, first) => {
      const wanted = new Map();
      t.root.append(leafOf(t, wanted, [], t.answer.count).box);
      return placeLeaves(t, wanted, first);
    }, ...options });
  document.body.replaceChildren(t.root);
  return { t, drawn };
}

const shown = { filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: [] };

// Each group in sight holds a request open, so those that the page doesn't show yet hold none (tools/shots/budget.js).
test("a layout reads a group as it comes into sight, and ahead of that only in a part that scrolls by itself", async (t) => {
  const board = elementOf("div");
  const cases = [
    { name: "a table, in the page", scroller: undefined, want: { root: null, rootMargin: "0px" } },
    { name: "a board, in itself", scroller: board, want: { root: board, rootMargin: "600px 264px" } },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      layoutOf({ scroller: c.scroller });
      assert.deepEqual(lastSight, c.want);
    });
  }
});

// A page awaits more than its issues before it shows them, as an issue in its side panel.
test("a layout that the page shows a while after its first read follows its counts", async () => {
  const server = fakeAPI([{ number: 1 }]);
  const { t } = layoutOf();
  t.root.remove();
  let syncCount = 0;
  const { sync } = t;
  t.sync = (...args) => { syncCount++; return sync(...args); };
  await showGroups(t, shown, "");
  await wait(50);
  document.body.replaceChildren(t.root);
  await until(() => server.held.size, "the layout follows its counts");
  server.change([{ number: 1 }, { number: 2 }]);
  await until(() => syncCount === 2, "the layout draws its new counts");
  stopGroups(t);
});

// The page then fails, which its viewer sees and the check of every page too (tools/shots/check.js).
test("an issue that the layout can't draw is no read that failed", async () => {
  fakeAPI([{ number: 1 }]);
  const failures = [];
  const { t } = layoutOf({ fail: (err) => failures.push(err), itemOf() { throw new TypeError("It has no stage."); } });
  await assert.rejects(showGroups(t, shown, ""), /It has no stage/);
  assert.deepEqual([failures, [...t.leaves.values()].map((leaf) => leaf.failure)], [[], [null]]);
  stopGroups(t);
});

test("isOpen", async (t) => {
  const cases = [
    { name: "a group with issues", count: 1, values: ["todo"], closed: [], want: true },
    { name: "an empty group", count: 0, values: ["todo"], closed: [], want: false },
    { name: "a group the viewer closed", count: 1, values: ["todo"], closed: ["todo"], want: false },
    { name: "a group within a closed one", count: 1, values: ["todo", "high"], closed: ["todo"], want: false },
    { name: "a group beside a closed one", count: 1, values: ["todo", "high"], closed: ["todo,low", "backlog"], want: true },
  ];
  for (const c of cases) {
    await t.test(c.name, () => assert.equal(isOpen({ closed: new Set(c.closed) }, { count: c.count, values: c.values, key: c.values.join(",") }), c.want));
  }
});

test("issueAPIPath", () => assert.equal(issueAPIPath({ org: { slug: "acme" } }, { number: 42 }), "/orgs/acme/issues/42"));

test("issueOf", async (t) => {
  const leaves = new Map([["todo", { items: new Map([[1, { issue: { number: 1 } }]]) }], ["done", { items: new Map([[2, { issue: { number: 2 } }]]) }]]);
  for (const c of [{ number: "1", want: { number: 1 } }, { number: "2", want: { number: 2 } }, { number: "3", want: null }]) {
    await t.test(c.number, () => assert.deepEqual(issueOf({ leaves }, elementOf("tr", c.number)), c.want));
  }
});

test("shownNumbers", async (t) => {
  const cases = [
    { name: "none", items: [], want: [] },
    { name: "in their order", items: [[7], [3]], want: ["7", "3"] },
    { name: "without those hidden", items: [[7], [3, true], [5]], want: ["7", "5"] },
    { name: "an issue in two groups once", items: [[7], [3], [7]], want: ["7", "3"] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const root = elementOf("section");
      root.append(...c.items.map(([number, hidden = false]) => Object.assign(elementOf("article", number), { hidden })));
      assert.deepEqual(shownNumbers(root), c.want);
    });
  }
});

test("moveItem", async (t) => {
  for (const c of [{ index: 0, want: [3, 1, 2] }, { index: 1, want: [1, 3, 2] }, { index: 2, want: [1, 2, 3] }]) {
    await t.test("to " + c.index, () => {
      const leaf = { head: elementOf("tr"), box: elementOf("tbody"), items: new Map([1, 2, 3].map((number) => [number, { el: elementOf("tr", number) }])) };
      moveItem(leaf, 3, c.index);
      assert.deepEqual([[...leaf.items.keys()], leaf.box.children.map((el) => Number(el.dataset.number) || "head")], [c.want, ["head", ...c.want]]);
    });
  }
});

test("clickedIssue and keyedIssue", async (t) => {
  const cases = [
    { name: "on the issue", at: (item) => item, wantSelected: ["2"], wantKeyed: "2" },
    { name: "on its text", at: (item) => item.children[0], wantSelected: ["2"], wantKeyed: "2" },
    { name: "on its link", at: (item) => item.children[1], wantSelected: [], wantKeyed: undefined },
    { name: "on no issue", at: (item) => item.parentElement, wantSelected: [], wantKeyed: null },
    { name: "with Ctrl, adding it", at: (item) => item, modifiers: { ctrlKey: true }, before: ["1"], wantSelected: ["1", "2"], wantKeyed: "2" },
    { name: "with Shift, up to it", at: (item) => item, modifiers: { shiftKey: true }, before: ["4"], wantSelected: ["2", "3", "4"], wantKeyed: "2" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const before = c.before || [];
      const { t: layout } = layoutOf({ selection: { numbers: new Set(before), anchor: before[0] || null } });
      const items = [1, 2, 3, 4].map((number) => elementOf("article", number));
      items[1].append(elementOf("span"), elementOf("a"));
      layout.root.append(...items);
      const target = c.at(items[1]);
      const keyed = keyedIssue({ target });
      assert.equal(keyed ? keyed.dataset.number : keyed, c.wantKeyed);
      clickedIssue(layout, { target, shiftKey: false, metaKey: false, ctrlKey: false, ...c.modifiers });
      assert.deepEqual([...layout.selection.numbers].toSorted(), c.wantSelected);
      assert.deepEqual(items.filter((item) => item.classList.contains("selected")).map((item) => item.dataset.number), c.wantSelected);
    });
  }
});

// issue is an issue as the API answers it, at version 1 whatever else of it changed.
const issue = (number, more = {}) => ({ number, version: 1, labels: [], branches: [], ...more });

test("a change draws again only the issues that changed", async (t) => {
  const cases = [
    { name: "a label, which leaves the version", after: [issue(1), issue(2, { labels: ["ui"] })], wantDrawn: [2], wantShown: ["1", "2"] },
    { name: "a branch, which leaves the version", after: [issue(1, { branches: ["ship"] }), issue(2)], wantDrawn: [1], wantShown: ["1", "2"] },
    { name: "another order", after: [issue(2), issue(1)], wantDrawn: [], wantShown: ["2", "1"] },
    { name: "one gone and one new", after: [issue(3), issue(1)], wantDrawn: [3], wantShown: ["3", "1"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const server = fakeAPI([issue(1), issue(2)]);
      const { t: layout, drawn } = layoutOf();
      await showGroups(layout, shown, "");
      const [leaf] = layout.leaves.values();
      const before = new Map(leaf.box.children.map((el) => [el.dataset.number, el]));
      setInSight(leaf.box, true);
      await until(() => server.held.size === 2, "the layout follows its counts and its group");
      drawn.length = 0;
      server.change(c.after);
      await until(() => leaf.pages[0][1] === '"2"', "the group is read again");
      assert.deepEqual(shownNumbers(layout.root), c.wantShown);
      assert.deepEqual(drawn, c.wantDrawn);
      for (const el of leaf.box.children) {
        const { number } = el.dataset;
        assert.equal(el === before.get(number), before.has(number) && !c.wantDrawn.includes(Number(number)), "issue " + number);
      }
      layout.stop.abort();
    });
  }
});

test("a group's read that failed is tried again only while the group shows", async (t) => {
  const cases = [
    { name: "in sight", leave() {}, wantRetried: true },
    { name: "out of sight", leave: (_, leaf) => setInSight(leaf.box, false), wantRetried: false },
    { name: "closed", leave: (layout, leaf) => {
      layout.closed.add(leaf.key);
      layout.sync(layout);
    }, wantRetried: false },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const server = fakeAPI([issue(1)]);
      const { t: layout } = layoutOf();
      await showGroups(layout, shown, "");
      const [leaf] = layout.leaves.values();
      setInSight(leaf.box, true);
      await until(() => server.held.size === 2, "the layout follows its counts and its group");
      server.failing = true;
      const { readCount } = server;
      server.change([issue(1, { labels: ["ui"] })]);
      await until(() => server.readCount > readCount, "the group's read fails");
      await until(() => server.held.size > 0, "the counts are followed again");
      server.failing = false;
      c.leave(layout, leaf);
      const failedCount = server.readCount;
      await wait(1200);
      assert.equal(server.readCount > failedCount, c.wantRetried);
      layout.stop.abort();
    });
  }
});

test("a change waits while the layout is busy", async () => {
  const server = fakeAPI([issue(1), issue(2)]);
  const { t: layout } = layoutOf();
  await showGroups(layout, shown, "");
  const [leaf] = layout.leaves.values();
  setInSight(leaf.box, true);
  await until(() => server.held.size === 2, "the layout follows its counts and its group");
  layout.busyCount++;
  server.change([issue(2)]);
  await wait(600);
  assert.deepEqual(shownNumbers(layout.root), ["1", "2"]);
  layout.busyCount--;
  await until(() => shownNumbers(layout.root).join() === "2", "the change shows once the layout is idle");
  layout.stop.abort();
});

test("a change waits for a menu of the page, and for none of the shell's", async (t) => {
  const cases = [
    { name: "the page's", part: h("main", { class: "page" }), wantWaits: true },
    { name: "the shell's", part: h("aside", { class: "app-conversation" }), wantWaits: false },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const server = fakeAPI([issue(1), issue(2)]);
      const { t: layout } = layoutOf();
      await showGroups(layout, shown, "");
      const [leaf] = layout.leaves.values();
      setInSight(leaf.box, true);
      await until(() => server.held.size === 2, "the layout follows its counts and its group");
      const menu = elementOf("div");
      document.body.append(c.part);
      showPopover(menu, c.part);
      try {
        server.change([issue(2)]);
        await wait(600);
        assert.deepEqual(shownNumbers(layout.root), c.wantWaits ? ["1", "2"] : ["2"]);
        menu.remove();
        await until(() => shownNumbers(layout.root).join() === "2", "the change shows once no menu is open");
      } finally {
        menu.remove();
        layout.stop.abort();
      }
    });
  }
});

// groupedAPI is the REST API of a view of groups, each by its value with the numbers of its issues. A read that waits is
// held until what it reads changes, and the most of the groups' that it held at once is mostHeldCount.
function groupedAPI(groups) {
  const server = { groups, mostHeldCount: 0, held: new Set(), change(next) {
    server.groups = next;
    for (const answered of [...server.held]) answered();
  } };
  globalThis.fetch = async (address, { signal, headers }) => {
    const url = new URL(address), group = url.searchParams.get("group");
    const read = () => (group ? server.groups[group].join() : JSON.stringify(Object.entries(server.groups).map(([value, numbers]) => [value, numbers.length])));
    if (url.searchParams.has("waitSeconds")) {
      while (headers["If-None-Match"] === `"${read()}"`) {
        await new Promise((resolve, reject) => {
          if (signal.aborted) return reject(new Error("abandoned"));
          const answered = () => { server.held.delete(answered); resolve(); };
          answered.isGroup = Boolean(group);
          server.held.add(answered);
          server.mostHeldCount = Math.max(server.mostHeldCount, [...server.held].filter(({ isGroup }) => isGroup).length);
          signal.addEventListener("abort", () => { server.held.delete(answered); reject(new Error("abandoned")); }, { once: true });
        });
      }
    }
    const headersRead = { ETag: `"${read()}"` };
    return group ? Response.json({ issues: server.groups[group].map((number) => issue(number)) }, { headers: headersRead })
      : Response.json({ counts: Object.fromEntries(Object.entries(server.groups).map(([value, numbers]) => [value, numbers.length])) }, { headers: headersRead });
  };
  return server;
}

test("however many groups are in sight, a layout asks about two at a time, and about those whose count changed at once", async () => {
  const server = groupedAPI({ backlog: [1], todo: [2, 3], in_progress: [4], in_review: [5], delivered: [6] });
  const { t: layout } = layoutOf({ sync: (t, first) => {
    const wanted = new Map();
    for (const [value, count] of Object.entries(t.answer.counts)) t.root.append(leafOf(t, wanted, [value], count).box);
    return placeLeaves(t, wanted, first);
  } });
  await showGroups(layout, shown, "");
  for (const leaf of layout.leaves.values()) setInSight(leaf.box, true);
  await until(() => server.held.size === 3, "the layout follows its counts and two groups");
  const numbersOf = (value) => [...layout.leaves.get(value).items.keys()].join();
  server.change({ backlog: [1], todo: [2], in_progress: [4], in_review: [5], delivered: [6, 3] });
  await until(() => numbersOf("todo") === "2" && numbersOf("delivered") === "6,3", "the issue moves to the group it is now in");
  assert.equal(server.mostHeldCount, 2);
  layout.stop.abort();
});

// pagedAPI is the REST API of a view whose groups hold as many issues as counts says, by their value, a page at a time.
// A read that waits for a change waits for good. It answers the other reads of issues, each as its group's value and how
// many of the group's issues come before the page.
function pagedAPI(counts) {
  const reads = [];
  globalThis.fetch = async (address) => {
    const url = new URL(address), group = url.searchParams.get("group");
    if (url.searchParams.has("waitSeconds")) return new Promise(() => {});
    if (url.pathname.endsWith("/groups")) return Response.json({ count: Object.values(counts).reduce((sum, count) => sum + count) }, { headers: { ETag: '"1"' } });
    const [from, limit] = ["cursor", "limit"].map((name) => Number(url.searchParams.get(name)));
    reads.push(group + " " + from);
    const first = 1000 * Object.keys(counts).indexOf(group) + from + 1;
    url.searchParams.set("cursor", from + limit);
    return Response.json({ issues: Array.from({ length: Math.min(limit, counts[group] - from) }, (_, i) => issue(first + i)) },
      { headers: { ETag: '"1"', ...(from + limit < counts[group] ? { Link: `<${url}>; rel="next"` } : {}) } });
  };
  return reads;
}

// The place itself is lib/place.js's, whose tests open whole pages.
test("a table shows as much of each group as its reader had read of it, once they go back to its page", async (t) => {
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  document.body.constructor.prototype.getClientRects = () => [{}];
  const counts = { triage: 1, backlog: 1, todo: 1, in_progress: 1, done: 60 };
  const sync = (layout, first) => {
    const wanted = new Map();
    layout.root.append(...Object.entries(counts).map(([value, count]) => leafOf(layout, wanted, [value], count).box));
    return placeLeaves(layout, wanted, first);
  };
  const firstReads = ["triage 0", "backlog 0", "todo 0", "in_progress 0"]; // a layout's, before it shows
  const cases = [
    { name: "a table", wantReads: [...firstReads, "in_review 0", "in_review 50", "in_review 100", "done 0", "done 50"] },
    { name: "a table with a group that holds fewer issues by then", inReviewCount: 40, wantReads: [...firstReads, "in_review 0", "done 0", "done 50"] },
    { name: "a table, but not by a link to its page", linked: true, wantReads: firstReads },
    { name: "a board, whose groups scroll in it", scroller: elementOf("div"), wantReads: firstReads },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      counts.in_review = 170;
      const reads = pagedAPI(counts);
      // opened is the layout once its page shows, whose address's entry in the history has state.
      const opened = async (state) => {
        reads.length = 0;
        globalThis.history = { state, replaceState(next) { this.state = structuredClone(next); } };
        const main = h("main", {});
        new ScrolledPage();
        arrive();
        openAtPlace(main);
        const { t: layout } = layoutOf({ scroller: c.scroller, sync });
        main.append(layout.root);
        document.body.replaceChildren(main);
        await showGroups(layout, { ...shown, groupBy: ["status"] }, "");
        return layout;
      };
      const left = await opened(null);
      for (const [value, readCount] of [["in_review", 150], ["done", 60]]) {
        const leaf = left.leaves.get(value);
        while (leaf.items.size < readCount) {
          setInSight(leaf.box.lastElementChild ?? leaf.box, true);
          await until(() => !leaf.loading, "the group's next page is read");
        }
      }
      settle();
      keepPlace();
      left.stop.abort();
      counts.in_review = c.inReviewCount ?? 170;
      const back = await opened(c.linked ? null : history.state);
      assert.deepEqual(reads.toSorted(), c.wantReads.toSorted());
      back.stop.abort();
    });
  }
});
