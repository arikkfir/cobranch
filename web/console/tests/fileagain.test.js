// Tests of a file's page drawn again (lib/code.js repositoryFiles), as a push to its branch does while someone reads
// it: it shows once it is rendered, in the view its reader picked, and a rendered document's frame (lib/markdown.js
// renderedFrame) gets no shorter while it loads. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import "./support/dom.js";

// The image's build adds the Console's DOMPurify, so a test run has none. This stand-in keeps an MDX page's HTML as
// it is.
registerHooks({ resolve: (specifier, context, next) => specifier.endsWith("/vendor/mdx/dompurify.js")
  ? { url: "data:text/javascript,export default { sanitize: (html) => ({ innerHTML: html, querySelectorAll: () => [] }) }", shortCircuit: true }
  : next(specifier, context) });

const messageListeners = new Set();
const create = document.createElement;
document.createElement = (tag) => Object.assign(create(tag), tag === "iframe" ? { contentWindow: { postMessage() {} } } : {});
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
    : pathname.endsWith("/blob") ? { kind: "blob", name, path: name, size: 4, mode: "100644", commitSHA: "c1", ...files[name] }
      : pathname.endsWith("/commits") ? { commits: [] } : { threads: [] };
  return { status: 200, ok: true, headers: { get: () => '"e1"' }, json: async () => body };
};
const { repositoryFiles } = await import("../public/assets/lib/code.js");
const { h } = await import("../public/assets/lib/dom.js");
const { renderedFrame } = await import("../public/assets/lib/markdown.js");

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
const link = () => "/x";
const at = { blob: link, tree: link, raw: link, history: link, branchPage: link, commit: link };
// file draws the page of the file name, again when it is drawn in place of the one shown, and show shows it.
const file = async (name, again) => h("main", {}, await repositoryFiles({ org: { slug: "acme" }, repo: { slug: "web", name: "Web" }, path: "/orgs/acme/repos/web", at, rest: ["main", name], can: () => false, follow() {}, recrumb() {}, again }, true));
const show = (page) => document.body.replaceChildren(page);
// render answers html from the frame that renders an MDX page, which starts hidden in the page.
const render = (html) => {
  const frame = document.body.children.findLast((el) => el.tagName === "IFRAME");
  for (const data of [{ ready: true }, { html, css: "" }]) messageListeners.forEach((fn) => fn({ source: frame.contentWindow, data }));
};

test("an MDX page says that it renders, and is busy, when it opens, and shows only once rendered when it is drawn again", async () => {
  const page = await file("a.mdx", false), body = page.querySelector(".file-card-document");
  assert.equal(body.textContent, "Rendering the page");
  assert.equal(body.getAttribute("aria-busy"), "true");
  render("<p>one</p>");
  await settled();
  assert.equal(body.getAttribute("aria-busy"), null);
  assert.match(body.querySelector(".document-frame").getAttribute("srcdoc"), /<body class="document"><p>one<\/p>$/);
  let drawnAgain = null;
  const drawing = file("a.mdx", true).then((next) => { drawnAgain = next; });
  await settled();
  assert.equal(drawnAgain, null);
  render("<p>two</p>");
  await drawing;
  assert.match(drawnAgain.querySelector(".document-frame").getAttribute("srcdoc"), /<body class="document"><p>two<\/p>$/);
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
      show(await file("a.md", false));
      document.querySelectorAll(".file-views button").find((button) => button.textContent === c.picked).click();
      const page = await file("a.md", c.again);
      assert.equal(page.querySelector('.file-views [aria-pressed="true"]').textContent, c.want);
      assert.equal(page.querySelector(".file-card-document").hidden, c.want === "Source");
      assert.equal(page.querySelector(".code-lines").hidden, c.want === "Preview");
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
      frame.dispatchEvent({ type: "load" });
      assert.equal(frame.style.height, c.loaded);
      await settled();
      assert.equal(frame.style.height, c.drawn);
    });
  }
});
