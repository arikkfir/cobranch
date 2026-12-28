// Tests of lib/scroll.js, which owns what scrolls the page: what shows of it, whether its end does, and each way of
// scrolling it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { endShows, onScroll, reveal, revealInPart, scrollTop, setScrollTop, showEnd, unanchored, viewport } from "../public/assets/lib/scroll.js";
import { ScrolledPage } from "./support/scrolledpage.js";

test("viewport is where the page shows in the window, scrolled or not", async (t) => {
  const cases = [
    { name: "a page that fills the window", page: { top: 0, bottom: 900 }, want: { top: 0, bottom: 900 } },
    { name: "a page under a bar", page: { top: 48, bottom: 900 }, want: { top: 48, bottom: 900 } },
    { name: "a page between two bars, scrolled", page: { top: 48, bottom: 820 }, scrolledTo: 300, want: { top: 48, bottom: 820 } },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      new ScrolledPage(c.page);
      if (c.scrolledTo) setScrollTop(c.scrolledTo);
      assert.deepEqual(viewport(), c.want);
    });
  }
});

test("endShows", async (t) => {
  // Each page is 2000 pixels tall and shows 600 of them, so its end shows from 1400 on.
  const cases = [
    { name: "at the end", top: 1400, want: true },
    { name: "a line of a log above the end", top: 1377, want: true },
    { name: "further above the end", top: 1376, want: false },
    { name: "at the top", top: 0, want: false },
    { name: "at the very end, asked for that alone", top: 1400, slack: 1, want: true },
    { name: "a pixel above the end, asked for the very end", top: 1399, slack: 1, want: false },
    { name: "a page shorter than the window", height: 400, top: 0, want: true },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      new ScrolledPage({ height: c.height });
      setScrollTop(c.top);
      assert.equal(endShows(c.slack), c.want);
    });
  }
});

test("showEnd scrolls down to the end, wherever the page was", async (t) => {
  const cases = [
    { name: "from the top", top: 0, height: 2000, want: 1400 },
    { name: "from the end the page had before it grew", top: 1400, height: 2100, want: 1500 },
    { name: "of a page shorter than the window", top: 0, height: 400, want: 0 },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const page = new ScrolledPage();
      setScrollTop(c.top);
      page.scrollHeight = c.height;
      showEnd();
      assert.equal(scrollTop(), c.want);
    });
  }
});

test("setScrollTop takes the page back to where scrollTop left it", () => {
  new ScrolledPage();
  setScrollTop(300);
  const top = scrollTop();
  setScrollTop(0);
  setScrollTop(top);
  assert.equal(scrollTop(), 300);
});

test("reveal scrolls all that el scrolls in, and revealInPart only the nearest", async (t) => {
  const cases = [
    { name: "reveal, at the top", how: reveal, block: "start", want: { block: "start", behavior: "auto" } },
    { name: "reveal, in the middle", how: reveal, block: "center", want: { block: "center", behavior: "auto" } },
    { name: "reveal, smoothly", how: reveal, block: "start", behavior: "smooth", want: { block: "start", behavior: "smooth" } },
    { name: "revealInPart, at the top", how: revealInPart, block: "start", want: { block: "start", container: "nearest" } },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const asked = [];
      c.how({ scrollIntoView: (options) => asked.push(options) }, c.block, c.behavior);
      assert.deepEqual(asked, [c.want]);
    });
  }
});

test("revealInPart leaves the page where it is, in a browser that scrolls every part too", async (t) => {
  // Each el is asked to show while the page is at 300. A browser that knows container reads it and moves no page; one
  // that doesn't moves the page to 900 as well.
  const list = { scrollHeight: 4000, clientHeight: 500, overflowY: "auto" };
  const row = { scrollHeight: 40, clientHeight: 40, overflowY: "visible" };
  const cases = [
    { name: "a browser that scrolls the nearest part alone", readsContainer: true, parents: [row, list], want: 300 },
    { name: "a message in a list beside the page", parents: [row, list], want: 300 },
    { name: "a message in a list inside the page", parents: [row, list, "page"], want: 300 },
    { name: "a part outside the page that nothing scrolls", parents: [row], want: 300 },
    { name: "a part that the page alone scrolls", parents: [row, "page"], want: 900 },
    { name: "a list short enough to show whole, in the page", parents: [{ ...list, scrollHeight: 500 }, "page"], want: 900 },
  ];
  globalThis.getComputedStyle = (part) => ({ overflowY: part.overflowY });
  t.after(() => { delete globalThis.getComputedStyle; });
  for (const c of cases) {
    await t.test(c.name, () => {
      const page = new ScrolledPage();
      setScrollTop(300);
      let parentElement = null;
      for (const part of [...c.parents].reverse()) parentElement = part === "page" ? page : { ...part, parentElement };
      const el = { parentElement, scrollIntoView: (options) => { if (!c.readsContainer || options.container !== "nearest") page.scrollTo({ top: 900 }); } };
      revealInPart(el, "start");
      assert.equal(scrollTop(), c.want);
    });
  }
});

test("onScroll tells its listener of each scroll until it is stopped", () => {
  const page = new ScrolledPage();
  const heard = [];
  const stop = onScroll(() => heard.push(scrollTop()));
  setScrollTop(100);
  page.scrollTo({ top: 250 }); // the viewer's own scroll
  stop();
  setScrollTop(0);
  assert.deepEqual(heard, [100, 250]);
  assert.equal(page.listeners.size, 0);
});

test("unanchored lays its change out with the page's scroll anchoring off, then turns it on again", () => {
  const events = [];
  class LaidOutPage extends ScrolledPage {
    get offsetHeight() {
      events.push("laid out, anchoring " + this.style.overflowAnchor);
      return this.clientHeight;
    }
  }
  const page = new LaidOutPage();
  unanchored(() => events.push("changed, anchoring " + page.style.overflowAnchor));
  assert.deepEqual(events, ["changed, anchoring none", "laid out, anchoring none"]);
  assert.equal(page.style.overflowAnchor, "");
});
