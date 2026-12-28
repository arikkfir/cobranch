// Tests of the anchors of a rendered document (lib/markdown.js), which shows in a frame of its own: a link to one, or an
// address that names one, scrolls the page to it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ScrolledPage } from "./support/scrolledpage.js";

// Element is as much of a DOM element as a rendered document's frame uses.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName, style: {}, listeners: {}, isConnected: true });
  }
  setAttribute() {}
  append() {}
  addEventListener(type, listener) { this.listeners[type] = listener; }
}

globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), addEventListener() {}, documentElement: { dataset: { theme: "light" } } };
globalThis.window = globalThis;
globalThis.location = { href: "https://console.test/acme/web/blob/main/a.md", hash: "" };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
globalThis.ResizeObserver = class { observe() {} };
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { follow, renderedFrame } = await import("../public/assets/lib/markdown.js");

// opened is a page under a bar 48 pixels high, scrolled down by scrollTop, and the frame of its document: 3000 pixels
// tall, 100 pixels under the page's top, with heading "usage" 1000 pixels down it.
function opened(scrollTop) {
  const page = new ScrolledPage({ height: 3200, top: 48, bottom: 648 });
  page.scrollTo({ top: scrollTop });
  const frame = renderedFrame("<h2 id=usage>Usage</h2>");
  frame.getBoundingClientRect = () => ({ top: 48 + 100 - page.scrollTop });
  frame.contentDocument = { body: {}, documentElement: { getBoundingClientRect: () => ({ height: 3000 }) }, addEventListener() {}, querySelectorAll: () => [],
    fonts: { ready: Promise.resolve() }, getElementById: (id) => id === "usage" ? { getBoundingClientRect: () => ({ top: 1000 }) } : null };
  return { page, frame };
}

test("a link to an anchor of its document scrolls to it, 16 pixels under the page's top", async (t) => {
  const cases = [
    { name: "from the page's top", scrollTop: 0, href: "#usage", want: 1084 },
    { name: "from under the anchor", scrollTop: 2000, href: "#usage", want: 1084 },
    { name: "with an anchor the document lacks", scrollTop: 300, href: "#none", want: 300 },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { page, frame } = opened(c.scrollTop);
      follow({ target: { closest: () => ({ getAttribute: () => c.href }) }, preventDefault() {} }, frame);
      assert.equal(page.scrollTop, c.want);
      if (c.want !== c.scrollTop) assert.equal(page.scrollBehavior, "smooth");
    });
  }
});

test("a document whose anchor the address names opens at it, and stays where it is read when drawn again", async (t) => {
  const cases = [
    { name: "opened", hash: "#usage", scrollTop: 0, want: 1084 },
    { name: "opened without an anchor", hash: "", scrollTop: 0, want: 0 },
    { name: "drawn again in place of a frame 3000 pixels tall", hash: "#usage", scrollTop: 500, height: "3000px", want: 500 },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { page, frame } = opened(c.scrollTop);
      location.hash = c.hash;
      if (c.height) frame.style.height = c.height;
      frame.listeners.load();
      assert.equal(page.scrollTop, c.want);
    });
  }
});
