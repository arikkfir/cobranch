// Tests of a rendered document as its page prints (lib/markdown.js): it wraps anew on the sheet, and its frame, which a
// browser prints no more of than it was tall before, gets its height there in time. What it draws with on paper is in
// document.test.js and documentscroll.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { app, settled, tellWindow } from "./support/shell.js";

let onPaper; // hears that the page is laid out for the sheet, or for the screen again
globalThis.matchMedia = (query) => ({ matches: false, addEventListener: (type, listener) => { if (query === "print") onPaper = listener; } });
Object.assign(globalThis, { ResizeObserver: class { observe() {} }, getComputedStyle: () => ({ getPropertyValue: () => "", colorScheme: "light" }) });
const { renderedFrame } = await import("../public/assets/lib/markdown.js");

test("a document's frame is as tall as the document on the sheet it prints on", async () => {
  const frame = renderedFrame("<p>a</p>");
  // The document's lines cover 288,000 pixels, and a rule for paper has it as tall again.
  let sheetWidth = 960;
  const printed = { media: { mediaText: "print" } }, forPhones = { media: { mediaText: "screen and (max-width: 767px)" } };
  const height = () => 288000 / (parseFloat(frame.style.width) || sheetWidth) * (printed.media.mediaText === "all" || sheetWidth < 960 ? 2 : 1);
  frame.contentDocument = { body: {}, documentElement: { getBoundingClientRect: () => ({ height: height() }) }, querySelectorAll: () => [], addEventListener() {},
    fonts: { ready: Promise.resolve() }, styleSheets: [{ cssRules: [{ selectorText: ".document" }, printed, forPhones] }] };
  app.append(frame);
  frame.dispatchEvent({ type: "load" });
  await settled();
  assert.equal(frame.style.height, "300px");
  tellWindow({ type: "beforeprint" });
  assert.deepEqual([frame.style.height, frame.style.width, printed.media.mediaText], ["1200px", "", "print"], "on a narrow sheet, before the page is laid out for one");
  assert.equal(forPhones.media.mediaText, "screen and (max-width: 767px)");
  sheetWidth = 720;
  onPaper();
  assert.equal(frame.style.height, "800px", "on its own sheet");
  sheetWidth = 960;
  tellWindow({ type: "afterprint" });
  assert.equal(frame.style.height, "300px");
});
