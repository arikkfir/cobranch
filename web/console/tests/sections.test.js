// Tests of what the menus of the island's places hold (lib/sections.js): which of a section's items they show, what this
// browser keeps of those the viewer opened, and when they read the section from the API. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, asked, change, settled } from "./support/shell.js";

const { orgPages } = await import("../public/assets/lib/assets.js");
const { latestIssueOrder } = await import("../public/assets/lib/issues.js");
const { readTagged } = await import("../public/assets/lib/live.js");
const { followSection, latestItems, latestOf, openedKeys, readSection, remember, sectionEntry } = await import("../public/assets/lib/sections.js");

const item = (key, title = "Item " + key) => ({ key, title, href: "/acme/things/" + key });
const titles = (org) => latestItems(org, "things").map((i) => i.title);
const keys = (items) => items.map((i) => i.key);

// organization is an organization of its own for a test, whose section Things reads with items.
let orgCount = 0;
function organization(items = async () => ({ items: [] })) {
  const id = "o" + ++orgCount;
  orgPages.set("things", { nav: { items } });
  return { id, slug: id };
}

test("remember puts what the viewer opens first among a section's items", async (t) => {
  const cases = [
    { name: "the last opened first", opened: ["1", "2"], want: ["Item 2", "Item 1"] },
    { name: "one opened again once", opened: ["1", "2", "1"], want: ["Item 1", "Item 2"] },
    { name: "five of them show", opened: ["1", "2", "3", "4", "5", "6"], want: ["Item 6", "Item 5", "Item 4", "Item 3", "Item 2"] },
  ];
  for (const { name, opened, want } of cases) {
    await t.test(name, () => {
      const org = organization();
      opened.forEach((key) => remember(org, "things", item(key)));
      assert.deepEqual(titles(org), want);
      assert.deepEqual(openedKeys(org, "things").slice(0, 5).map((key) => "Item " + key), want);
    });
  }
  await t.test("each organization's section has its own, ten at most", () => {
    const org = organization(), other = organization();
    for (let n = 1; n <= 12; n++) remember(org, "things", item(String(n)));
    assert.equal(JSON.parse(localStorage.getItem("cobranch.recent.2." + org.id + ".things")).length, 10);
    assert.deepEqual(titles(other), []);
  });
  await t.test("what the sidebar kept, under its own key, is no item", () => {
    const org = organization();
    localStorage.setItem("cobranch.recent." + org.id + ".things", JSON.stringify([{ key: "1", label: "ACME-1", href: "/acme/issues/ACME-1" }]));
    assert.deepEqual(titles(org), []);
  });
  await t.test("what this browser kept of another shape is no item", () => {
    const org = organization();
    for (const kept of ["not JSON", '{"key":"1"}', '[null, {"key": 1, "href": "/"}, {"key": "1"}]']) {
      localStorage.setItem("cobranch.recent.2." + org.id + ".things", kept);
      assert.deepEqual(titles(org), []);
    }
  });
  await t.test("a browser that keeps nothing shows the section's own", (t) => {
    t.mock.method(localStorage, "setItem", () => { throw new Error("full"); });
    const org = organization();
    remember(org, "things", item("1"));
    assert.deepEqual(titles(org), []);
  });
});

test("latestOf", async (t) => {
  // issue is an issue as the section Issues holds it, which last changed at a minute of the hour.
  const issue = (number, status = "todo", minute = 30) => ({ key: String(number), status, updatedAt: "2026-12-25T12:" + String(minute).padStart(2, "0") + ":00Z" });
  const ordered = { itemOrder: latestIssueOrder };
  const cases = [
    { name: "nothing read yet: those opened, in the order of visits", visited: [issue(3), issue(1)], nav: ordered, want: ["3", "1"] },
    { name: "five at most, open first, the latest change first", read: { items: [issue(1, "todo", 1), issue(2, "merged", 59), issue(3, "todo", 3), issue(4, "todo", 4), issue(5, "todo", 5), issue(6, "todo", 6)], sought: [] }, nav: ordered, want: ["6", "5", "4", "3", "1"] },
    { name: "a tie goes to the issue opened last", read: { items: [issue(1), issue(2), issue(3)], sought: ["2", "3"] }, visited: [issue(2), issue(3)], nav: ordered, want: ["2", "3", "1"] },
    { name: "an issue opened takes its status as read now", read: { items: [issue(1, "delivered"), issue(2)], sought: ["1"] }, visited: [issue(1)], nav: ordered, want: ["2", "1"] },
    { name: "an issue looked for and not found is gone", read: { items: [issue(2)], sought: ["1"] }, visited: [issue(1)], nav: ordered, want: ["2"] },
    { name: "an issue opened since the read stays", read: { items: [issue(2, "todo", 1)], sought: [] }, visited: [issue(1, "todo", 2)], nav: ordered, want: ["1", "2"] },
    { name: "a section with no order keeps those opened first", read: { items: [issue(1), issue(2)] }, visited: [issue(2)], want: ["2", "1"] },
    { name: "a section that reads all its items drops one gone", read: { items: [issue(1)], whole: true }, visited: [issue(2)], want: ["1"] },
    { name: "a section that shows them all", read: { items: [1, 2, 3, 4, 5, 6, 7].map((n) => issue(n)), whole: true }, nav: { shownCount: Infinity }, want: ["1", "2", "3", "4", "5", "6", "7"] },
  ];
  for (const { name, read, visited = [], nav, want } of cases) await t.test(name, () => assert.deepEqual(keys(latestOf(read, visited, nav)), want));
});

test("a read is given what the viewer opened last", async () => {
  const given = [], org = organization(async ({ visited }) => { given.push(visited); return { items: [] }; });
  await readSection(org, "things");
  ["1", "2"].forEach((key) => remember(org, "things", item(key)));
  await readSection(org, "things");
  assert.deepEqual(given, [[], ["2", "1"]]);
});

test("a section that fails to read keeps its items, and says that it failed", async () => {
  let readCount = 0;
  const org = organization(async () => { if (readCount++) throw new Error("refused"); return { items: [item("1")] }; });
  assert.equal(sectionEntry(org, "things"), undefined);
  await readSection(org, "things");
  await readSection(org, "things");
  assert.deepEqual([sectionEntry(org, "things").failed, titles(org)], [true, ["Item 1"]]);
});

test("followSection", async (t) => {
  // things reads one list with an ETag, and follows it.
  const things = async () => { const { data, tag } = await readTagged("/things"); return { items: data.things.map((key) => item(key)), whole: true, follow: ["/things", tag] }; };
  beforeEach(() => { asked.length = 0; answers["/things"] = { things: ["1"] }; change("/things"); });
  // begin follows a section of an organization of its own, and answers it, what it showed at each change and what stops it.
  function begin(items) {
    const org = organization(items), seen = [], stop = new AbortController();
    const followed = followSection(org, "things", () => seen.push(titles(org).join()), stop.signal);
    return { org, seen, stop, followed };
  }
  await t.test("reads the section, and again each time its list changes", async () => {
    const { seen, stop } = begin(things);
    await settled();
    for (const all of [["1", "2"], ["2"]]) {
      answers["/things"] = { things: all };
      assert.ok(change("/things"), "nothing follows the list");
      await settled();
    }
    assert.deepEqual(seen, ["Item 1", "Item 1,Item 2", "Item 2"]);
    stop.abort();
  });
  await t.test("lets go of the list as it is stopped, and says nothing more", async () => {
    const { seen, stop, followed } = begin(things);
    await settled();
    stop.abort();
    await followed;
    assert.deepEqual([seen, asked], [["Item 1"], ["/things"]]);
  });
  await t.test("stopped before it read, follows nothing", async () => {
    const { seen, stop, followed } = begin(things);
    stop.abort();
    await followed;
    assert.deepEqual([seen, change("/things")], [[], false]);
  });
  await t.test("ends after a read that failed, once it said so", async () => {
    const { org, seen, followed } = begin(async () => { throw new Error("refused"); });
    await followed;
    assert.deepEqual([seen, sectionEntry(org, "things").failed], [[""], true]);
  });
  await t.test("ends after one that failed too where an earlier read said what to follow, whose items stay", async () => {
    let readCount = 0;
    const { seen, followed } = begin(async () => { if (readCount++) throw new Error("refused"); return things(); });
    await settled();
    change("/things");
    await followed;
    assert.deepEqual([seen, change("/things")], [["Item 1", "Item 1"], false]);
  });
  await t.test("ends after a read of no list that can be followed", async () => {
    const { seen, followed } = begin(async () => ({ items: [item("1")] }));
    await followed;
    assert.deepEqual(seen, ["Item 1"]);
  });
});
