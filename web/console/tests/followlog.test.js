// Tests of how a run's page (lib/run.js addLines) and a delivery's page (lib/delivery.js addRootLines) follow a log that
// their streams fill: whoever reads the page's end stays at it as lines come, and whoever scrolled up, or comes back to
// a place above the end, stays where they are. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ScrolledPage } from "./support/scrolledpage.js";

// lineHeight is how much taller the page gets with a line of a log it shows.
const lineHeight = 20;
let page = null; // the page the log is on

// Element is as much of a DOM element as a log and its lines use. A log on the page (isConnected) makes it taller.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName, className: "", children: [], isConnected: false });
  }
  setAttribute() {}
  addEventListener() {}
  append(...children) {
    this.children.push(...children);
    if (this.isConnected) page.scrollHeight += lineHeight * children.length;
  }
  replaceChildren(...children) { this.children = children; }
}

globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), addEventListener() {} };
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
globalThis.location = { hash: "" };
globalThis.history = { state: null };
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { addLines } = await import("../public/assets/lib/run.js");
const { addRootLines } = await import("../public/assets/lib/delivery.js");
const { arrive } = await import("../public/assets/lib/place.js");

// pages are the pages that follow a log: what adds lines from fromLine on to the log that live keeps at key.
const pages = [
  { name: "a run's", key: "main", add: (live, fromLine, lines) => addLines({ r: { state: "running", definition: { kind: "script" } }, live, steps: [] }, { container: "main", fromLine, lines, times: lines.map(() => "2026-12-28T10:00:00Z") }) },
  { name: "a delivery's", key: "network/apply", add: (live, fromLine, lines) => addRootLines(live, { root: "network", container: "apply", fromLine, lines }) },
];

test("a page follows the log its stream fills", async (t) => {
  // The page is 2000 pixels tall and shows 600 of them, so its end shows from 1400 on. Two lines come.
  const cases = [
    { name: "read at its end stays at its end", top: 1400, want: 1440 },
    { name: "read a line above its end goes to its end", top: 1380, want: 1440 },
    { name: "scrolled up stays where it is", top: 900, want: 900 },
    { name: "that shows another log stays where it is", top: 1390, hidden: true, want: 1390 },
    { name: "still shorter than the place its reader left above the end stays where it is", place: { scrollTop: 3000, atEnd: false }, top: 1400, want: 1400 },
    { name: "whose reader left it at its end stays at its end", place: { scrollTop: 3000, atEnd: true }, top: 1400, want: 1440 },
  ];
  for (const { name, key, add } of pages) {
    for (const c of cases) {
      await t.test(name + " page " + c.name, () => {
        page = new ScrolledPage();
        history.state = c.place ? { place: c.place } : null;
        arrive();
        const live = new Map();
        add(live, 1, ["first"]);
        const log = live.get(key);
        log.el.isConnected = !c.hidden;
        page.scrollTo({ top: c.top });
        add(live, 2, ["second", "third"]);
        assert.equal(log.el.children.length, 3);
        assert.equal(page.scrollTop, c.want);
      });
    }
  }
});
