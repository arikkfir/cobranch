// Tests of the anchors of a rendered document (lib/markdown.js), which shows in a frame of its own: a link to one, or an
// address that names one, brings it into view. They ask for the heading itself to scroll into view, which a browser does
// in whatever part holds the frame: the page, a side panel or a dialog. Run with `node --test web/console/tests/`.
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

globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), addEventListener() {}, styleSheets: [], documentElement: { dataset: { theme: "light" } } };
globalThis.window = globalThis;
globalThis.location = { href: "https://console.test/acme/web/blob/main/a.md", hash: "" };
globalThis.history = { state: null };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
globalThis.ResizeObserver = class { observe() {} };
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { follow, renderedFrame } = await import("../public/assets/lib/markdown.js");
const { arrive, goesBack } = await import("../public/assets/lib/place.js");

// documentIn is the frame of a rendered document in page, its page's main element, or in none, as in a dialog. top is
// where the frame is in the window, asked is how its heading "usage" was asked into view each time, and whole draws the
// document whole: its typefaces are in.
function documentIn(page, heading = "usage") {
  const asked = [], fonts = Promise.withResolvers();
  const frame = renderedFrame("<h2 id=" + heading + ">Usage</h2>");
  const document = { frame, asked, top: 148, whole: async () => { fonts.resolve(); await new Promise(setImmediate); } };
  frame.closest = (selector) => selector === "main" ? page : null;
  frame.getBoundingClientRect = () => ({ top: document.top });
  frame.contentDocument = { body: {}, documentElement: { getBoundingClientRect: () => ({ height: 3000 }) }, addEventListener() {}, querySelectorAll: () => [],
    fonts: { ready: fonts.promise }, getElementById: (id) => id === heading ? { scrollIntoView: (options) => asked.push(options) } : null };
  return document;
}

test("a link to an anchor of its document brings it into view, smoothly, wherever the document shows", async (t) => {
  const smoothly = [{ block: "start", behavior: "smooth" }];
  const cases = [
    { name: "in a page", page: {}, href: "#usage", want: smoothly },
    { name: "in a dialog", page: null, href: "#usage", want: smoothly },
    { name: "with the anchor percent-encoded", page: {}, href: "#us%61ge", want: smoothly },
    { name: "with an anchor the document lacks", page: {}, href: "#none", want: [] },
    { name: "with an anchor that isn't percent-encoded right", page: {}, href: "#100%", want: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const { frame, asked } = documentIn(c.page);
      follow({ target: { closest: () => ({ getAttribute: () => c.href }) }, preventDefault() {} }, frame);
      assert.deepEqual(asked, c.want);
    });
  }
});

test("a page opens at the anchor its address names, once", async (t) => {
  const redrawn = {}, twofold = {};
  // A page with a part of its own that has the heading's name, such as a branch's reviews over a description's Reviews.
  const parted = { contains: () => true };
  // Each document loads in turn, and the reader arrives at the address before the first, or before each; opened says for
  // each whether it takes the page to its heading.
  const cases = [
    { name: "a page's document", hash: "#usage", documents: [documentIn({})], opened: [true] },
    { name: "a heading named as its document writes it, whose id is prefixed", hash: "#usage", documents: [documentIn({}, "user-content-usage")], opened: [true] },
    { name: "a heading named by its prefixed id", hash: "#user-content-usage", documents: [documentIn({}, "user-content-usage")], opened: [true] },
    { name: "a heading whose name a part of the page has as its ID", hash: "#usage", part: { getClientRects: () => [{}] }, documents: [documentIn(parted, "user-content-usage")], opened: [false] },
    { name: "without an anchor", hash: "", documents: [documentIn({})], opened: [false] },
    { name: "a document outside the page, as a dialog's", hash: "#usage", documents: [documentIn(null)], opened: [false] },
    { name: "a document drawn again, after a line in its place", hash: "#usage", documents: [documentIn(redrawn), documentIn(redrawn)], opened: [true, false] },
    { name: "the second document of a page, when only it has the anchor", hash: "#usage", documents: [documentIn(twofold, "other"), documentIn(twofold)], opened: [false, true] },
    { name: "the page drawn again at the address, as after an action on it", hash: "#usage", documents: [documentIn({}), documentIn({})], opened: [true, false] },
    { name: "the page of another arrival at the address", hash: "#usage", arrivesAgain: true, documents: [documentIn({}), documentIn({})], opened: [true, true] },
    { name: "a page its reader scrolled before the document loaded", hash: "#usage", scrolledTo: 200, documents: [documentIn({})], opened: [false] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      location.hash = c.hash;
      document.getElementById = () => c.part || null;
      new ScrolledPage().scrollTo({ top: c.scrolledTo || 0 });
      c.documents.forEach(({ frame }, i) => {
        if (!i || c.arrivesAgain) arrive();
        frame.listeners.load();
      });
      assert.deepEqual(c.documents.map(({ asked }) => asked), c.opened.map((opened) => opened ? [{ block: "start", behavior: "auto" }] : []));
    });
  }
});

test("the heading that an address names wins over the place its page was left at", () => {
  location.hash = "#usage";
  history.state = { place: { scrollTop: 200, atEnd: false, pageCounts: {} } };
  arrive();
  new ScrolledPage().scrollTo({ top: 200 });
  const { frame, asked } = documentIn({});
  frame.listeners.load();
  history.state = null;
  assert.deepEqual({ asked, goesBack: goesBack() }, { asked: [{ block: "start", behavior: "auto" }], goesBack: false });
});

test("a page that opened at an anchor goes back to it once its document is drawn whole, unless its reader has scrolled", async (t) => {
  const cases = [
    { name: "left where it opened", scrolledBy: 0, want: 2 },
    { name: "scrolled meanwhile", scrolledBy: 40, want: 1 },
    { name: "scrolled meanwhile under a part that sticks, whose frame stays put", scrolledBy: 0, pageScrolledTo: 40, want: 1 },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      location.hash = "#usage";
      arrive();
      const page = new ScrolledPage();
      const opened = documentIn({});
      opened.frame.listeners.load();
      assert.equal(opened.asked.length, 1);
      opened.top -= c.scrolledBy;
      page.scrollTo({ top: c.pageScrolledTo || 0 });
      await opened.whole();
      assert.equal(opened.asked.length, c.want);
    });
  }
});

test("the page hears an Escape pressed in a document's frame, and no other key", async (t) => {
  globalThis.KeyboardEvent = class { constructor(type, options) { Object.assign(this, { type, ...options }); } };
  for (const { name, key, want } of [{ name: "Escape", key: "Escape", want: [{ type: "keydown", key: "Escape", repeat: false, bubbles: true, cancelable: true }] }, { name: "a letter", key: "t", want: [] }]) {
    await t.test(name, () => {
      const { frame } = documentIn(null), handed = [], heard = {};
      frame.contentDocument.addEventListener = (type, listener) => { heard[type] = listener; };
      frame.dispatchEvent = (event) => handed.push({ ...event });
      frame.listeners.load();
      heard.keydown({ key, repeat: false, target: { closest: () => null } });
      assert.deepEqual(handed, want);
    });
  }
});
