// Tests of the sidebar's rail (lib/sidebar.js): Collapse sidebar and Expand sidebar set whether the sidebar shows as its
// rail and keep the choice in this browser, a section's Nav item carries a hidden Working dot in its nav's tone, the
// dot shows while any of the section's items is working, and a row's tooltip says its label only while it doesn't show
// whole. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// Element is as much of a DOM element as lib/dom.js's h, lib/brand.js and lib/icons.js use, with a class list, the
// focus, and listeners that click runs.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className: "", title: "", innerHTML: "", children: [], attributes: new Map(), listeners: new Map(), style: { setProperty() {} } });
    const el = this;
    this.classList = {
      contains: (c) => el.className.split(" ").includes(c),
      toggle(c, on) {
        const classes = el.className.split(" ").filter((x) => x && x !== c);
        if (on) classes.push(c);
        el.className = classes.join(" ");
      },
    };
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  removeAttribute(k) { this.attributes.delete(k); }
  get textContent() { return this.children.map((child) => (child instanceof Element ? child.textContent : String(child))).join(""); }
  addEventListener(type, fn) { this.listeners.set(type, fn); }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  focus() { document.activeElement = this; }
  click() { this.listeners.get("click")?.({ preventDefault() {}, stopPropagation() {} }); }
}

const stored = new Map();
globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), createElementNS: (_, tag) => new Element(tag), addEventListener() {}, activeElement: null };
globalThis.window = globalThis;
globalThis.location = new URL("https://cobranch.test/acme");
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: (k) => (stored.has(k) ? stored.get(k) : null), setItem: (k, v) => stored.set(k, String(v)) };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { logoRow, navItem, railed, subItem, working } = await import("../public/assets/lib/sidebar.js");

// button finds the logo row's button with the label.
const button = (row, label) => row.children.find((e) => e.getAttribute && e.getAttribute("aria-label") === label);

test("railed", async (t) => {
  const cases = [
    { name: "nothing kept", kept: null, railed: false },
    { name: "kept collapsed", kept: "collapsed", railed: true },
    { name: "kept expanded", kept: "expanded", railed: false },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      stored.clear();
      if (c.kept !== null) stored.set("cobranch.sidebar", c.kept);
      assert.equal(railed(), c.railed);
    });
  }
});

test("logoRow", async (t) => {
  const cases = [
    { name: "Collapse sidebar", from: "app-sidebar", press: "Collapse sidebar", className: "app-sidebar app-sidebar-rail", kept: "collapsed", focused: "Expand sidebar" },
    { name: "Expand sidebar", from: "app-sidebar app-sidebar-rail", press: "Expand sidebar", className: "app-sidebar", kept: "expanded", focused: "Collapse sidebar" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      stored.clear();
      const aside = new Element("aside");
      aside.className = c.from;
      const row = logoRow(aside);
      button(row, c.press).click();
      assert.deepEqual({ className: aside.className, kept: stored.get("cobranch.sidebar"), railed: railed(), focused: document.activeElement.getAttribute("aria-label") },
        { className: c.className, kept: c.kept, railed: c.kept === "collapsed", focused: c.focused });
    });
  }
});

test("navItem", async (t) => {
  const org = { slug: "acme" };
  const cases = [
    { name: "a section, in the info tone", nav: { label: "Repositories", icon: "repo", items: true }, dot: "nav-item-dot nav-sub-item-dot nav-sub-item-dot-pulsing tone-info" },
    { name: "a section, in its own tone", nav: { label: "Agents", icon: "bot", items: true, workingTone: "ai" }, dot: "nav-item-dot nav-sub-item-dot nav-sub-item-dot-pulsing tone-ai" },
    { name: "a page", nav: { label: "Overview", icon: "home" }, dot: null },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const item = navItem(org, "x", { nav: c.nav }, false);
      const dot = item.children.find((e) => e && String(e.className).startsWith("nav-item-dot"));
      assert.deepEqual({ dot: dot ? dot.className : null, hidden: dot ? dot.hidden : null }, { dot: c.dot, hidden: c.dot ? true : null });
    });
  }
});

test("a row's tooltip says its label while it doesn't show whole", async (t) => {
  // On the rail a label takes no room, and a section's heads the rows that open beside it.
  const place = (items) => navItem({ slug: "acme" }, "x", { nav: { label: "Overview", icon: "home", items } }, false);
  const item = (title) => subItem({ key: "k", label: "Overview", href: "/acme/x", title });
  const cases = [
    { name: "a place", draw: () => place(), cut: false, title: null },
    { name: "a place on the rail", draw: () => place(), cut: true, title: "Overview" },
    { name: "a section on the rail", draw: () => place(() => []), cut: true, title: null },
    { name: "an item", draw: () => item(), cut: false, title: null },
    { name: "an item that is cut", draw: () => item(), cut: true, title: "Overview" },
    { name: "an item whose title says more", draw: () => item("Overview, now"), cut: false, title: "Overview, now" },
  ];
  for (const { name, draw, cut, title } of cases) {
    await t.test(name, () => {
      for (const reach of ["pointerenter", "focus"]) {
        const row = draw();
        Object.assign(row.children[1], { scrollWidth: 80, clientWidth: cut ? 1 : 80 });
        row.listeners.get(reach)?.({ currentTarget: row });
        assert.equal(row.getAttribute("title"), title, reach);
      }
    });
  }
});

test("working", async (t) => {
  const cases = [
    { name: "items not read yet", entry: undefined, working: false },
    { name: "no items", entry: { items: [] }, working: false },
    { name: "none working", entry: { items: [{ href: "/acme/a" }, { href: "/acme/b", pulsing: false }] }, working: false },
    { name: "one working", entry: { items: [{ href: "/acme/a" }, { href: "/acme/b", pulsing: true }] }, working: true },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(working(c.entry), c.working));
});
