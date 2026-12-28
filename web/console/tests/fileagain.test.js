// Tests of a file's page drawn again (lib/code.js repositoryFiles), as a push to its branch does while someone reads
// it: it shows once it is rendered, in the view its reader picked, and a rendered document's frame (lib/markdown.js
// renderedFrame) gets no shorter while it loads. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// The image's build adds the Console's DOMPurify, so a test run has none. This stand-in keeps an MDX page's HTML as
// it is.
registerHooks({ resolve: (specifier, context, next) => specifier.endsWith("/vendor/mdx/dompurify.js")
  ? { url: "data:text/javascript,export default { sanitize: (html) => ({ innerHTML: html, querySelectorAll: () => [] }) }", shortCircuit: true }
  : next(specifier, context) });

// Element is as much of a DOM element as a file's page and its frames use.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className: "", hidden: false, textContent: "", children: [], parentElement: null, attributes: new Map(),
      listeners: {}, dataset: {}, isConnected: true, style: { setProperty() {}, removeProperty() {} } });
    this.classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
    if (this.tagName === "IFRAME") this.contentWindow = { postMessage() {} };
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  removeAttribute(k) { this.attributes.delete(k); }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  append(...children) { for (const c of children) { if (c instanceof Element) c.parentElement = this; this.children.push(c); } }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((c) => c !== this); }
  querySelectorAll(tag) { return all(this).filter((x) => x !== this && x.tagName === tag.toUpperCase()); }
  get lastChild() { return this.children.at(-1); }
  closest() { return null; }
}
// all are an element and every element under it.
const all = (el) => (el instanceof Element ? [el, ...el.children.flatMap(all)] : []);
const textOf = (el) => (el instanceof Element ? el.textContent + el.children.map(textOf).join("") : String(el));
const byClass = (sections, name) => sections.flatMap(all).find((x) => x.className.split(" ").includes(name));

let shown = []; // the sections of the page shown
const messageListeners = new Set();
globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), createElementNS: (_, tag) => new Element(tag), addEventListener() {}, querySelectorAll: () => [],
  // The one selector a file's page asks the page shown: the view it shows.
  querySelector: () => byClass(shown, "file-views")?.children.find((b) => b.getAttribute("aria-pressed") === "true") ?? null,
  styleSheets: [], documentElement: new Element("html"), body: new Element("body") };
globalThis.window = globalThis;
globalThis.location = { href: "http://console.test/acme/web/blob/main/a.mdx", origin: "http://console.test", pathname: "/acme/web/blob/main/a.mdx", search: "", hash: "" };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = (type, fn) => { if (type === "message") messageListeners.add(fn); };
globalThis.removeEventListener = (type, fn) => messageListeners.delete(fn);
let frameRequests = 0; // how many times the page asked for the browser's next frame, as it does to bring lines into view
globalThis.requestAnimationFrame = () => ++frameRequests;
let resized = () => {}; // what the newest rendered document's frame does once it gets a width
globalThis.ResizeObserver = class { constructor(fn) { resized = fn; } observe() {} };
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
const files = { "a.mdx": { text: "# A\n" }, "a.md": { text: "# A\n", html: "<h1>A</h1>" }, "a.go": { text: "package a\n\nvar A = 1\n" } };
globalThis.fetch = async (url) => {
  const { pathname, searchParams } = new URL(url, "http://console.test");
  const name = searchParams.get("path");
  const body = pathname.endsWith("/branches") ? { branches: [{ name: "main", head: "c1" }] } : pathname.endsWith("/tags") ? { tags: [] }
    : pathname.endsWith("/blob") ? { kind: "blob", name, path: name, size: 4, mode: "100644", commitSHA: "c1", ...files[name] } : { threads: [] };
  return { status: 200, ok: true, headers: { get: () => '"e1"' }, json: async () => body };
};
const { repositoryFiles } = await import("../public/assets/lib/code.js");
const { renderedFrame } = await import("../public/assets/lib/markdown.js");

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
const link = () => "/x";
const at = { blob: link, tree: link, raw: link, history: link, branchPage: link, commit: link };
// file draws the page of the file name, again when it is drawn in place of the one shown.
const file = (name, again) => repositoryFiles({ slug: "acme" }, { slug: "web", name: "Web" }, "/orgs/acme/repos/web", at, true, ["main", name], () => false, () => {}, again);
// render answers html from the frame that renders an MDX page, which starts hidden in the page.
const render = (html) => {
  const frame = document.body.children.findLast((x) => x.tagName === "IFRAME");
  for (const data of [{ ready: true }, { html, css: "" }]) messageListeners.forEach((fn) => fn({ source: frame.contentWindow, data }));
};

test("an MDX page says Rendering…, and is busy, when it opens, and shows only once rendered when it is drawn again", async () => {
  shown = await file("a.mdx", false);
  assert.equal(textOf(byClass(shown, "file-card-document")), "Rendering…");
  assert.equal(byClass(shown, "file-card-document").getAttribute("aria-busy"), "true");
  render("<p>one</p>");
  await settled();
  assert.equal(byClass(shown, "file-card-document").getAttribute("aria-busy"), null);
  assert.match(byClass(shown, "document-frame").getAttribute("srcdoc"), /<body class="document"><p>one<\/p>$/);
  let drawnAgain = null;
  const drawing = file("a.mdx", true).then((sections) => { drawnAgain = sections; });
  await settled();
  assert.equal(drawnAgain, null);
  render("<p>two</p>");
  await drawing;
  assert.match(byClass(drawnAgain, "document-frame").getAttribute("srcdoc"), /<body class="document"><p>two<\/p>$/);
});

test("a file drawn again keeps the view its reader picked", async (t) => {
  const cases = [
    { name: "Source picked, drawn again", hash: "", picked: "Source", again: true, want: "Source" },
    { name: "Preview shown, drawn again", hash: "", picked: "Preview", again: true, want: "Preview" },
    { name: "Preview picked at an address that names a line, drawn again", hash: "#L1", picked: "Preview", again: true, want: "Preview" },
    { name: "another file opened after Source was picked", hash: "", picked: "Source", again: false, want: "Preview" },
    { name: "a file opened at a line", hash: "#L1", picked: "Preview", again: false, want: "Source" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      location.hash = c.hash;
      shown = [];
      shown = await file("a.md", false);
      const button = byClass(shown, "file-views").children.find((b) => textOf(b) === c.picked);
      button.listeners.click({ currentTarget: button });
      // The page's view reads a button's text as a browser gives it, its children's.
      byClass(shown, "file-views").children.forEach((b) => { b.textContent = textOf(b); b.children = []; });
      const sections = await file("a.md", c.again);
      assert.equal(textOf(byClass(sections, "file-views").children.find((b) => b.getAttribute("aria-pressed") === "true")), c.want);
      assert.equal(byClass(sections, "file-card-document").hidden, c.want === "Source");
      assert.equal(byClass(sections, "code-lines").hidden, c.want === "Preview");
      location.hash = "";
    });
  }
});

test("the lines an address names come into view when a file opens, not when it is drawn again", async () => {
  location.hash = "#L3";
  frameRequests = 0;
  await file("a.go", false);
  assert.equal(frameRequests, 1);
  await file("a.go", true);
  assert.equal(frameRequests, 1);
  location.hash = "";
});

test("a rendered document's frame gets no shorter than it was until its document is drawn", async (t) => {
  const cases = [
    { name: "a frame in place of a taller one", before: "900px", loading: "900px", loaded: "900px", drawn: "300px" },
    { name: "a frame in place of a shorter one", before: "100px", loading: "100px", loaded: "300px", drawn: "300px" },
    { name: "a frame in place of none", before: undefined, loading: undefined, loaded: "300px", drawn: "300px" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const frame = renderedFrame("<p>a</p>");
      frame.style.height = c.before;
      // Before it loads, a frame holds an empty document, which its width says nothing of.
      frame.contentDocument = { body: {}, documentElement: { getBoundingClientRect: () => ({ height: 16 }) }, querySelectorAll: () => [] };
      resized([{ contentRect: { width: 800 } }]);
      assert.equal(frame.style.height, c.loading);
      frame.contentDocument = { body: {}, documentElement: { getBoundingClientRect: () => ({ height: 300 }) }, querySelectorAll: () => [], addEventListener() {},
        fonts: { ready: Promise.resolve() } };
      frame.listeners.load();
      assert.equal(frame.style.height, c.loaded);
      await settled();
      assert.equal(frame.style.height, c.drawn);
    });
  }
});
