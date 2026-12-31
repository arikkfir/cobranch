// Tests of lib/scroll.js, which owns what scrolls the page, the document: what shows of it, whether its end does, and each
// way of scrolling it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { endShows, holding, onScroll, pickedShower, reveal, revealInPart, scrollTop, setScrollTop, showEnd, startShows, viewport } from "../public/assets/lib/scroll.js";
import { ScrolledPage } from "./support/scrolledpage.js";

test("viewport is where the page shows in the window, scrolled or not", async (t) => {
  // The shell says what it covers at each end by the root element's scroll-padding.
  const cases = [
    { name: "a page that fills the window", scrollPadding: ["auto", "auto"], want: { top: 0, bottom: 900 } },
    { name: "a page under a bar", scrollPadding: ["52px", "0px"], want: { top: 52, bottom: 900 } },
    { name: "a page between two bars, scrolled", scrollPadding: ["52px", "74px"], scrolledTo: 300, want: { top: 52, bottom: 826 } },
  ];
  let scrollPadding;
  globalThis.getComputedStyle = (el) => el === document.documentElement ? { scrollPaddingTop: scrollPadding[0], scrollPaddingBottom: scrollPadding[1] } : {};
  t.after(() => { delete globalThis.getComputedStyle; });
  for (const c of cases) {
    await t.test(c.name, () => {
      ({ scrollPadding } = c);
      new ScrolledPage({ windowHeight: 900 });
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
  const list = { scrollHeight: 4000, clientHeight: 500, overflowY: "auto" }, shortList = { ...list, scrollHeight: 500 };
  const row = { scrollHeight: 40, clientHeight: 40, overflowY: "visible" };
  const conversation = { scrollHeight: 600, clientHeight: 600, overflowY: "visible", position: "fixed" };
  const cases = [
    { name: "a browser that scrolls the nearest part alone", readsContainer: true, parents: [row, list], want: 300 },
    { name: "a message in a list of the page", parents: [row, list], want: 300 },
    { name: "a message in the list of a conversation fixed beside the page", parents: [row, list, conversation], want: 300 },
    { name: "a list short enough to show whole, in the conversation", parents: [row, shortList, conversation], want: 300 },
    { name: "a part that the page alone scrolls", parents: [row], want: 900 },
    { name: "a list short enough to show whole, in the page", parents: [shortList], want: 900 },
  ];
  globalThis.getComputedStyle = ({ overflowY, position = "static" }) => ({ overflowY, position });
  t.after(() => { delete globalThis.getComputedStyle; });
  for (const c of cases) {
    await t.test(c.name, () => {
      const page = new ScrolledPage();
      setScrollTop(300);
      let parentElement = document.documentElement;
      for (const part of c.parents.toReversed()) parentElement = { ...part, parentElement };
      const el = { parentElement, scrollIntoView: (options) => { if (!c.readsContainer || options.container !== "nearest") page.scrollTo({ top: 900 }); } };
      revealInPart(el, "start");
      assert.equal(scrollTop(), c.want);
    });
  }
});

test("pickedShower brings the stop that is picked into view once, however often its line is drawn again", async (t) => {
  const { requestAnimationFrame } = globalThis;
  t.after(() => { globalThis.requestAnimationFrame = requestAnimationFrame; });
  globalThis.requestAnimationFrame = (frame) => frame();
  const line = h("div"), show = pickedShower(line);
  // drawn draws ten stops, 100 pixels wide each, in a line that has room for three, scrolled by scrollLeft, with one of them picked.
  const drawn = (picked, scrollLeft) => {
    const stops = Array.from({ length: 10 }, (_, i) => Object.assign(h("li", {}, h("a", { href: "?step=" + i, "aria-current": i === picked ? "true" : null })), { left: 100 * i - scrollLeft, offsetWidth: 100 }));
    line.replaceChildren(Object.assign(h("ol", {}, stops), { scrollWidth: 1000, clientWidth: 300, scrollLeft }));
    show();
    return line.querySelector("ol").scrollLeft;
  };
  assert.equal(drawn(5, 0), 0, "a line that isn't on the page yet");
  document.body.replaceChildren(line);
  const cases = [
    { name: "a stop out of sight comes to the middle", picked: 5, scrollLeft: 0, want: 400 },
    { name: "the same stop is left where its viewer scrolled away from it", picked: 5, scrollLeft: 100, want: 100 },
    { name: "another stop out of sight comes to the middle", picked: 6, scrollLeft: 100, want: 500 },
    { name: "another stop that shows whole stays where it is", picked: 7, scrollLeft: 500, want: 500 },
    { name: "a stop that shows in part comes to the middle", picked: 4, scrollLeft: 450, want: 300 },
  ];
  for (const c of cases) assert.equal(drawn(c.picked, c.scrollLeft), c.want, c.name);
});

// scrolledPart is a part that scrolls by itself, 100 pixels down from the window's top, and what it holds, at top in the
// window.
function scrolledPart(t, top) {
  const el = Object.assign(h("div"), { top }), part = Object.assign(h("div", {}, el), { top: 100 });
  document.body.replaceChildren(part);
  globalThis.getComputedStyle = (one) => (one === part ? { overflowY: "auto" } : one === document.documentElement ? { scrollPaddingTop: "80px" } : {});
  t.after(() => { delete globalThis.getComputedStyle; });
  return { el, part };
}

test("startShows is whether the start of something shows, in the page or in a part that scrolls by itself", async (t) => {
  const cases = [
    { name: "at the part's top", top: 100, want: true },
    { name: "further down it", top: 300, want: true },
    { name: "scrolled past, though the window shows it", top: 90, want: false },
    { name: "one that isn't drawn", top: 90, hidden: true, want: true },
    { name: "in the page, under the shell", top: 90, inPage: true, want: true },
    { name: "in the page, behind the shell", top: 70, inPage: true, want: false },
  ];
  for (const { name, top, hidden = false, inPage, want } of cases) {
    await t.test(name, (t) => {
      const { el } = scrolledPart(t, top);
      if (inPage) document.body.replaceChildren(el);
      el.hidden = hidden;
      assert.equal(startShows(el), want);
    });
  }
});

test("holding keeps something where it was in the window while what is over it changes", (t) => {
  const { el, part } = scrolledPart(t, 150);
  part.scrollTop = 40;
  holding(el, () => { el.top = 230; });
  assert.equal(part.scrollTop, 120);
  holding(el, () => el.remove());
  assert.equal(part.scrollTop, 120, "what went leaves it there");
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
});
