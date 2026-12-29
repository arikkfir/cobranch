// Tests of an organization's sections (lib/sections.js): what they keep of the items the viewer opened, when they read
// their items from the API, and whom they tell of a change. subItemsOf, which picks the items a section shows, is
// tested with Issues' (sidebarissues.test.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";

const stored = new Map();
globalThis.document = { getElementById: () => null };
globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) };
// The clock stands still but for a test that moves it.
mock.timers.enable({ apis: ["Date"] });
const { orgPages } = await import("../public/assets/lib/assets.js");
const { onSectionChange, readSection, readSectionAgain, remember, sectionEntry, subItems, visitsChanged } = await import("../public/assets/lib/sections.js");

const item = (key, label = "Item " + key) => ({ key, label, href: "/acme/things/" + key });
const labels = (org) => subItems(org, "things").map((i) => i.label);
// told are the changes the sections told of since the test began.
let told = [];
onSectionChange((org, part) => told.push(org.slug + "/" + part));

// begin starts a test of section Things, whose items answers reads, with an organization of its own and nothing opened
// yet; it answers the organization and what each read of the items was given.
let orgCount = 0;
function begin(answers = async () => ({ items: [] })) {
  const id = "o" + ++orgCount, asked = [];
  orgPages.set("things", { nav: { items: (ctx) => { asked.push({ visited: ctx.visited, again: ctx.again }); return answers(ctx); } } });
  told = [];
  return { org: { id, slug: id }, asked };
}

test("remember puts what the viewer opens first among a section's items", async (t) => {
  const cases = [
    { name: "the last opened first", opened: ["1", "2"], want: ["Item 2", "Item 1"] },
    { name: "one opened again once", opened: ["1", "2", "1"], want: ["Item 1", "Item 2"] },
    { name: "five of them show", opened: ["1", "2", "3", "4", "5", "6"], want: ["Item 6", "Item 5", "Item 4", "Item 3", "Item 2"] },
  ];
  for (const { name, opened, want } of cases) {
    await t.test(name, () => {
      const { org } = begin();
      opened.forEach((key) => remember(org, "things", item(key)));
      assert.deepEqual(labels(org), want);
      assert.deepEqual(told, opened.map(() => org.slug + "/things"));
    });
  }
  await t.test("each organization's section has its own, ten at most", () => {
    const { org } = begin(), { org: other } = begin();
    for (let n = 1; n <= 12; n++) remember(org, "things", item(String(n)));
    assert.equal(JSON.parse(stored.get("cobranch.recent." + org.id + ".things")).length, 10);
    assert.deepEqual([labels(other), subItems(org, "others")], [[], []]);
  });
  await t.test("what this browser kept of another shape is no item", () => {
    const { org } = begin();
    for (const kept of ["not JSON", '{"key":"1"}', '[null, {"key": 1, "href": "/"}, {"key": "1"}]']) {
      stored.set("cobranch.recent." + org.id + ".things", kept);
      assert.deepEqual(labels(org), []);
    }
  });
});

test("a browser that keeps nothing still tells of what the viewer opens", (t) => {
  t.mock.method(localStorage, "setItem", () => { throw new Error("full"); });
  const { org } = begin();
  remember(org, "things", item("1"));
  assert.deepEqual([labels(org), told], [[], [org.slug + "/things"]]);
});

test("readSection reads a section's items unless they were read less than a minute ago", async (t) => {
  const cases = [
    { name: "within a minute", afterMillis: 59999, wantReadCount: 1 },
    { name: "a minute later", afterMillis: 60000, wantReadCount: 2 },
    { name: "anew", afterMillis: 0, read: (org) => readSection(org, "things", true), wantReadCount: 2 },
    { name: "again, as a page asks that changed what the section lists", afterMillis: 0, read: (org) => readSectionAgain(org, "things"), wantReadCount: 2 },
  ];
  for (const { name, afterMillis, read = (org) => readSection(org, "things"), wantReadCount } of cases) {
    await t.test(name, async () => {
      const answers = [item("1", "Before"), item("1", "After")];
      const { org, asked } = begin(async () => ({ items: [answers[asked.length - 1]] }));
      await readSection(org, "things");
      mock.timers.tick(afterMillis);
      await read(org);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(asked.length, wantReadCount);
      assert.deepEqual([labels(org), told.length], [[wantReadCount > 1 ? "After" : "Before"], wantReadCount]);
    });
  }
});

test("a read is given what the viewer opened last, and whether to read anew", async () => {
  const { org, asked } = begin();
  await readSection(org, "things");
  ["1", "2"].forEach((key) => remember(org, "things", item(key)));
  await readSection(org, "things", true);
  assert.deepEqual(asked, [{ visited: [], again: false }, { visited: ["2", "1"], again: true }]);
});

test("a section that fails to read keeps its items, and says that it failed", async () => {
  const { org, asked } = begin(async () => { if (asked.length > 1) throw new Error("refused"); return { items: [item("1")], follow: [["/things", '"1"']] }; });
  assert.equal(sectionEntry(org, "things"), undefined);
  await readSection(org, "things");
  await readSection(org, "things", true);
  const { settled, failed, value } = sectionEntry(org, "things");
  assert.deepEqual({ settled, failed, follow: value.follow, labels: labels(org), told }, { settled: true, failed: true, follow: [["/things", '"1"']], labels: ["Item 1"], told: [org.slug + "/things"] });
});

test("a page without a section is asked for none", () => {
  const { org } = begin();
  orgPages.set("things", { nav: { label: "Things" } });
  readSectionAgain(org, "things");
  readSectionAgain(org, "nowhere");
  assert.equal(sectionEntry(org, "things"), undefined);
});

test("visitsChanged", async (t) => {
  const cases = [
    { name: "never read", want: false },
    { name: "a section that doesn't look for what the viewer opened", read: { items: [] }, opened: ["1"], want: false },
    { name: "nothing opened since", read: { items: [], sought: ["1"] }, opened: ["1"], want: false },
    { name: "one opened since", read: { items: [], sought: ["1"] }, opened: ["1", "2"], want: true },
    { name: "another in its place", read: { items: [], sought: ["1"] }, opened: ["2"], want: true },
  ];
  for (const { name, read, opened = [], want } of cases) {
    await t.test(name, async () => {
      const { org } = begin(async () => read);
      if (read) await readSection(org, "things");
      opened.forEach((key) => remember(org, "things", item(key)));
      assert.equal(visitsChanged(org, "things"), want);
    });
  }
});
