// Tests of lib/place.js, which brings the part of a page that its address names by a fragment, such as a branch's reviews
// (#reviews), into view: as the page opens, and in place, without drawing it again, for a link to a part of the page shown.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";

let parts = []; // the parts of the pages that have an ID
let scrolled; // what scrolls the page
document.getElementById = (id) => parts.find((part) => part.id === id && part.isConnected) || null;
const listeners = {}; // what the router hears of the window, by the event's type
globalThis.window = globalThis;
globalThis.addEventListener = (type, listener) => { listeners[type] = listener; };
globalThis.location = { pathname: "/", search: "", hash: "" };
globalThis.history = { state: null, replaceState() {}, pushState() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
const observers = new Set(); // the ResizeObservers at work, each with what it watches
globalThis.ResizeObserver = class {
  constructor(callback) { Object.assign(this, { callback, watched: [] }); }
  observe(el) { this.watched.push(el); observers.add(this); }
  disconnect() { observers.delete(this); }
};
let reads = []; // what the Console read, which it does to draw a page
globalThis.fetch = (url) => { reads.push(url); return new Promise(() => {}); };

const { goToPlace, openAtPlace } = await import("../public/assets/lib/place.js");
await import("../public/assets/lib/router.js");

// Part is a part of page with an ID, top pixels down the page; one that doesn't show has no place in it.
class Part {
  constructor(id, page, { top = 900, showing = true } = {}) {
    Object.assign(this, { id, page, top, showing, broughtCount: 0 });
    parts.push(this);
  }
  get isConnected() { return this.page.isConnected; }
  getClientRects() { return this.showing ? [{}] : []; }
  getBoundingClientRect() { return { top: this.top - scrolled.scrollTop }; }
  scrollIntoView({ block }) {
    assert.equal(block, "start");
    this.broughtCount++;
    scrolled.scrollTo({ top: this.top });
  }
}
// Page is a page's main element.
class Page {
  isConnected = true;
  contains(part) { return part.page === this; }
}
// resized is what a browser does once a page's size changes: it tells the observers that watch it.
const resized = (page) => [...observers].filter((o) => o.watched.includes(page)).forEach((o) => o.callback());

// opened is a page that opens at address, its parts not drawn yet.
function opened(address) {
  const url = new URL(address, "https://console.test");
  Object.assign(location, { pathname: url.pathname, search: url.search, hash: url.hash });
  parts = [];
  observers.clear();
  scrolled = new ScrolledPage({ height: 3000 });
  const page = new Page();
  openAtPlace(page);
  return page;
}

test("a page opens at the part its address names, once that shows", async (t) => {
  const cases = [
    { name: "a part of the page", address: "/acme/web/branches/x#reviews", want: 900 },
    { name: "a file's changes, on a tab", address: "/acme/web/branches/x?tab=changes#file-2", id: "file-2", want: 900 },
    { name: "no fragment", address: "/acme/web/branches/x", want: 0 },
    { name: "a part the page doesn't have", address: "/acme/web/branches/x#nothing", want: 0 },
    { name: "a part that doesn't show", address: "/acme/web/branches/x#reviews", showing: false, want: 0 },
    { name: "a part of the shell, not of the page", address: "/acme/web/branches/x#reviews", elsewhere: true, want: 0 },
    { name: "a message, which the conversation opens", address: "/acme/web/branches/x#message-m1", id: "message-m1", want: 0 },
    { name: "a thread, which the conversation opens", address: "/acme/web/branches/x#thread-t1", id: "thread-t1", want: 0 },
    { name: "a page its reader scrolled before the part drew", address: "/acme/web/branches/x#reviews", scrolledTo: 200, want: 200 },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const page = opened(c.address);
      resized(page);
      if (c.scrolledTo) scrolled.scrollTo({ top: c.scrolledTo });
      new Part(c.id || "reviews", c.elsewhere ? new Page() : page, { showing: c.showing });
      resized(page);
      assert.equal(scrolled.scrollTop, c.want);
    });
  }
});

test("a page stays at its place as the parts above it draw", async (t) => {
  const cases = [
    { name: "until they have", then: () => {}, want: 1400 },
    { name: "unless its reader scrolls", then: () => scrolled.scrollTo({ top: 880 }), want: 880 },
    { name: "unless another page opens", then: () => { openAtPlace(new Page()); }, want: 900 },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const page = opened("/acme/web/branches/x#reviews");
      const reviews = new Part("reviews", page);
      resized(page);
      assert.equal(scrolled.scrollTop, 900);
      c.then();
      reviews.top = 1400;
      resized(page);
      assert.equal(scrolled.scrollTop, c.want);
    });
  }
});

test("a page long drawn stays where it is read", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const page = opened("/acme/web/branches/x#reviews");
  const reviews = new Part("reviews", page);
  resized(page);
  t.mock.timers.tick(5000);
  reviews.top = 1400;
  resized(page);
  assert.equal(scrolled.scrollTop, 900);
  assert.equal(observers.size, 0, "nothing watches the page any more");
});

// A click on a link to a fragment, Back and Forward each fire popstate, once the address has changed.
test("a move to a part of the page shown brings it into view and draws nothing", async (t) => {
  const cases = [
    { name: "a part of the page", to: "/acme/web/branches/x?tab=changes#reviews", want: { drawn: false, top: 900 } },
    { name: "a part the page doesn't have", to: "/acme/web/branches/x?tab=changes#nothing", want: { drawn: true, top: 40 } },
    { name: "the page itself", to: "/acme/web/branches/x?tab=changes", want: { drawn: true, top: 40 } },
    { name: "a message of its conversation", to: "/acme/web/branches/x?tab=changes#message-m1", want: { drawn: true, top: 40 } },
    { name: "another of its tabs, with a part of that name", to: "/acme/web/branches/x#reviews", want: { drawn: true, top: 40 } },
    { name: "another page, with a part of that name", to: "/acme/web/branches/y?tab=changes#reviews", want: { drawn: true, top: 40 } },
    { name: "a page no longer shown", gone: true, to: "/acme/web/branches/x?tab=changes#reviews", want: { drawn: true, top: 40 } },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const page = opened("/acme/web/branches/x?tab=changes");
      new Part("reviews", page);
      new Part("message-m1", page);
      scrolled.scrollTo({ top: 40 });
      page.isConnected = !c.gone;
      const url = new URL(c.to, "https://console.test");
      Object.assign(location, { pathname: url.pathname, search: url.search, hash: url.hash });
      reads = [];
      listeners.popstate();
      assert.deepEqual({ drawn: reads.length > 0, top: scrolled.scrollTop }, c.want);
    });
  }
});
