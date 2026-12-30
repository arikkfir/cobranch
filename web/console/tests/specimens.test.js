// Test of the families' specimens on /help/components (pages/help.js): they draw every class that a family's stylesheet
// styles, so that a state with a rule of its own is seen there. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";
import { ruledIn, sourceOf } from "./support/stylesheet.js";

new ScrolledPage();
Object.assign(globalThis, { window: globalThis, location: { href: "https://console.test/help/components", pathname: "/help/components", origin: "https://console.test", search: "", hash: "" }, addEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, getComputedStyle: () => ({ getPropertyValue: () => "", colorScheme: "light" }), setInterval: () => 0,
  requestAnimationFrame: () => 0, ResizeObserver: class { observe() {} }, HTMLTextAreaElement: class { get value() { return ""; } set value(text) {} }, Node: class { static TEXT_NODE = 3; static ELEMENT_NODE = 1; },
  DOMParser: class { parseFromString() { return { body: { childNodes: [] } }; } } });
document.createTextNode = (text) => text;

const { h } = await import("../public/assets/lib/dom.js");
const { default: show } = await import("../public/assets/pages/help.js");

const page = h("main");
show({ main: page, rest: ["components"] });
const drawnClasses = new Set([...page.outerHTML.matchAll(/ class="([^"]*)"/g)].flatMap(([, classes]) => classes.split(" ")));

test("the rows of each grid of specimens fill its columns", () => assert.deepEqual(page.querySelectorAll(".specimens-grid")
  .filter((grid) => grid.children.length % Number(/--columns: (\d+)/.exec(grid.getAttribute("style"))[1])).map((grid) => grid.children[0].textContent), []));

// document.css is left out: most of its classes are inside a document's frame, which nothing loads here.
const stylesheets = readdirSync(new URL("../public/assets/ui/", import.meta.url)).filter((name) => name !== "document.css");
for (const name of stylesheets) {
  test(`the specimens draw every class that ui/${name} styles`, () => assert.deepEqual([...ruledIn(sourceOf("ui/" + name))].filter((styled) => !drawnClasses.has(styled)), []));
}
