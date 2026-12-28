// Test of the families' specimens on /help/components (lib/codespecimens.js and its like): they draw every
// class that the family's stylesheet styles, so that a state with a rule of its own is seen there. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";

new ScrolledPage();
Object.assign(globalThis, { window: globalThis, location: { href: "https://console.test/help/components", pathname: "/help/components", origin: "https://console.test", search: "", hash: "" }, addEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, getComputedStyle: () => ({ getPropertyValue: () => "", colorScheme: "light" }), setInterval: () => 0,
  requestAnimationFrame: () => 0, ResizeObserver: class { observe() {} }, HTMLTextAreaElement: class { get value() { return ""; } set value(text) {} }, Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
  DOMParser: class { parseFromString() { return { body: { childNodes: [] } }; } } });
Object.assign(document, { createTextNode: (text) => text, createElementNS: (namespace, tag) => document.createElement(tag) });

const { h } = await import("../public/assets/lib/dom.js");
const { codeSpecimens } = await import("../public/assets/lib/codespecimens.js");
const { conversationSpecimens } = await import("../public/assets/lib/conversationspecimens.js");
const { dataSpecimens } = await import("../public/assets/lib/dataspecimens.js");

// styledClasses are the classes that the stylesheet of family styles.
const styledClasses = (family) => new Set([...readFileSync(new URL(`../public/assets/ui/${family}.css`, import.meta.url), "utf8").replace(/\/\*.*?\*\//gs, "").matchAll(/\.([a-z][a-z0-9-]*)/g)].map((found) => found[1]));

// drawnClasses are the classes of every family's specimens: a thread on a line of a change shows in a Diff thread.
const page = h("div", {}, [codeSpecimens, conversationSpecimens, dataSpecimens].map((specimens) => specimens((title, says, names, ...drawn) => h("section", {}, drawn))));
const drawnClasses = new Set([...page.outerHTML.matchAll(/ class="([^"]*)"/g)].flatMap(([, classes]) => classes.split(" ")));

for (const family of ["code", "conversation", "data"]) {
  test(`the specimens draw every class that ui/${family}.css styles`, () => assert.deepEqual([...styledClasses(family)].filter((name) => !drawnClasses.has(name)), []));
}
