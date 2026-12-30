// Tests of lib/tabs.js, which finds a page's tabs and draws the Tiles of a page's sections: once, with their notes in place,
// hidden until those were read once, then at once with the notes read last. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const { tabPages } = await import("../public/assets/lib/assets.js");
const { sectionTiles, tabsOf } = await import("../public/assets/lib/tabs.js");

// deferred is a promise with the functions that settle it.
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

// settle lets the promises already settled run what waits on them.
const settle = () => new Promise((r) => setTimeout(r, 0));

// draw draws the Tiles of a page's General and Members, whose note is answered by the promise note gives, at root, on
// the page.
function draw(root, note) {
  const told = async () => ({ note: await note() });
  const { el } = sectionTiles("Sections", [{ words: "General", href: root, chosen: true, "data-nav": "" }, { words: "Members", href: root + "/members", "data-nav": "", told }]);
  document.body.replaceChildren(el);
  return el;
}

// shown is what a row shows: busy (hidden) or its Members' note, "" for none.
const shown = (row) => (row.getAttribute("aria-busy") ? "busy" : row.children[1].children[1]?.textContent ?? "");

test("tabsOf answers the tabs that the viewer may open, in their order", () => {
  const tab = (label, order, allowed) => ({ tab: { label, order }, allowed });
  tabPages.set("org/shop", new Map([["roles", tab("Roles", 20, (can) => can("org.manage"))], ["members", tab("Members", 10, (can) => can("org.read"))], ["", tab("General", 0)], ["parts", {}]]));
  const partsFor = (...held) => tabsOf("org/shop", (permission) => held.includes(permission)).map(([part]) => part);
  assert.deepEqual([partsFor("org.read", "org.manage"), partsFor("org.read"), partsFor()], [["", "members", "roles"], ["", "members"], [""]]);
});

test("each section is a link to its address, in the Console, and the one shown is current", () => {
  const row = draw("/a", () => "1");
  assert.equal(row.getAttribute("aria-label"), "Sections");
  assert.deepEqual(row.children.map((tile) => [tile.tagName, tile.children[0].textContent, tile.href, tile.getAttribute("aria-current"), tile.hasAttribute("data-nav")]),
    [["A", "General", "/a", "page", true], ["A", "Members", "/a/members", null, true]]);
});

test("sectionTiles", async (t) => {
  await t.test("a row without notes shows at once", () => {
    const { el } = sectionTiles("Sections", [{ words: "General", href: "/a", chosen: true }]);
    assert.equal(el.getAttribute("aria-busy"), null);
  });

  const cases = [
    { name: "a first note answered shows the row with it", root: "/b", first: (d) => d.resolve("3"), want: "3" },
    { name: "a first note that fails shows the row without it", root: "/c", first: (d) => d.reject(new Error("refused")), want: "" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const note = deferred();
      const row = draw(c.root, () => note.promise);
      assert.equal(shown(row), "busy");
      c.first(note);
      await settle();
      assert.equal(shown(row), c.want);
    });
  }

  await t.test("a row drawn again shows the note read last at once, then the one it reads", async () => {
    draw("/d", () => "3");
    await settle();
    const again = deferred();
    const row = draw("/d", () => again.promise);
    assert.equal(shown(row), "3");
    again.resolve("4");
    await settle();
    assert.equal(shown(row), "4");
  });

  await t.test("a note that fails on a later draw keeps the one before it", async () => {
    draw("/e", () => "3");
    await settle();
    const row = draw("/e", () => Promise.reject(new Error("refused")));
    await settle();
    assert.equal(shown(row), "3");
  });

  await t.test("a note answered none hides", async () => {
    draw("/g", () => "3");
    await settle();
    const row = draw("/g", () => null);
    assert.equal(shown(row), "3");
    await settle();
    assert.equal(shown(row), "");
  });
});

test("readAgain reads the sections' notes again in place, as a page drawn again does", async () => {
  let note = "7 branches";
  const { el, readAgain } = sectionTiles("web", [{ words: "Branches", href: "/h/web", chosen: true, told: () => ({ note }) }]);
  await settle();
  const [tile] = el.children;
  note = "8 branches";
  await Promise.all(readAgain());
  assert.deepEqual([el.children[0] === tile, tile.textContent], [true, "Branches8 branches"]);
});
