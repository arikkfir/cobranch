// Tests of lib/tabs.js, which finds a page's tabs and draws the Facets of its sections: once, with their counts in place,
// hidden until those were read once, then at once with the counts read last. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const { tabPages } = await import("../public/assets/lib/assets.js");
const { recount, sectionFacets, tabFacets, tabsOf } = await import("../public/assets/lib/tabs.js");

// deferred is a promise with the functions that settle it.
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

// settle lets the promises already settled run what waits on them.
const settle = () => new Promise((r) => setTimeout(r, 0));

// draw draws the Facets of General and Members, whose count is answered by the promise count gives, under root, on the
// page.
function draw(root, count) {
  const tabs = [["", { tab: { label: "General", order: 0 } }], ["members", { tab: { label: "Members", order: 10 }, count }]];
  const row = tabFacets(tabs, "", (p) => root + "/settings" + (p ? "/" + p : ""), {}, "Settings");
  document.body.replaceChildren(row);
  return row;
}

// shown is what a row shows: busy (hidden) or its Members' count, "" for none.
const shown = (row) => (row.getAttribute("aria-busy") ? "busy" : row.children[1].querySelector(".facet-count")?.textContent ?? "");

test("tabsOf answers the tabs that the viewer may open, in their order", () => {
  const tab = (label, order, allowed) => ({ tab: { label, order }, allowed });
  tabPages.set("org/shop", new Map([["roles", tab("Roles", 20, (can) => can("org.manage"))], ["members", tab("Members", 10, (can) => can("org.read"))], ["", tab("General", 0)], ["parts", {}]]));
  const partsFor = (...held) => tabsOf("org/shop", (permission) => held.includes(permission)).map(([part]) => part);
  assert.deepEqual([partsFor("org.read", "org.manage"), partsFor("org.read"), partsFor()], [["", "members", "roles"], ["", "members"], [""]]);
});

test("each tab is a link to its address, in the Console, and the one shown is current", () => {
  const row = draw("/a", () => 1);
  assert.equal(row.getAttribute("aria-label"), "Settings");
  assert.deepEqual(row.children.map((facet) => [facet.tagName, facet.childNodes[0], facet.href, facet.getAttribute("aria-current"), facet.hasAttribute("data-nav")]),
    [["A", "General", "/a/settings", "page", true], ["A", "Members", "/a/settings/members", null, true]]);
});

test("tabFacets", async (t) => {
  await t.test("a row without counts shows at once", () => {
    const row = tabFacets([["", { tab: { label: "General", order: 0 } }]], "", (p) => "/a/settings" + p, {}, "Settings");
    assert.equal(row.getAttribute("aria-busy"), null);
  });

  const cases = [
    { name: "a first count answered shows the row with it", root: "/b", first: (d) => d.resolve(3), want: "3" },
    { name: "a first count that fails shows the row without it", root: "/c", first: (d) => d.reject(new Error("refused")), want: "" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const count = deferred();
      const row = draw(c.root, () => count.promise);
      assert.equal(shown(row), "busy");
      c.first(count);
      await settle();
      assert.equal(shown(row), c.want);
    });
  }

  await t.test("a row drawn again shows the count read last at once, then the one it reads", async () => {
    draw("/d", () => 3);
    await settle();
    const again = deferred();
    const row = draw("/d", () => again.promise);
    assert.equal(shown(row), "3");
    again.resolve(4);
    await settle();
    assert.equal(shown(row), "4");
  });

  await t.test("a count that fails on a later draw keeps the one before it", async () => {
    draw("/e", () => 3);
    await settle();
    const row = draw("/e", () => Promise.reject(new Error("refused")));
    await settle();
    assert.equal(shown(row), "3");
  });

  await t.test("a count answered none hides", async () => {
    draw("/g", () => 3);
    await settle();
    const row = draw("/g", () => null);
    assert.equal(shown(row), "3");
    await settle();
    assert.equal(shown(row), "");
  });

  await t.test("recount shows its count and keeps it for the next draw", async () => {
    const row = draw("/f", () => 3);
    await settle();
    recount("members", 7);
    assert.equal(shown(row), "7");
    assert.equal(shown(draw("/f", () => new Promise(() => {}))), "7");
  });
});

test("readAgain counts the sections again in place, as a page drawn again does", async () => {
  let count = 1;
  const { el, readAgain } = sectionFacets("web", [{ words: "Branches", href: "/h/web", current: true, count: () => count }]);
  await settle();
  const [facet] = el.children;
  count = 2;
  await Promise.all(readAgain());
  assert.deepEqual([el.children[0] === facet, facet.textContent], [true, "Branches2"]);
});
