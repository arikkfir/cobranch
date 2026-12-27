// Tests of an MDX page's Preview in a diff (lib/diff.js): it shows the page rendered as its file's page shows it, with
// no marks, read at the diff's head, at its base for a page the diff deleted, and, split, the old page beside the new.
// A page that can't be read says why and goes back to Source. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// The browser renders an MDX page in a renderer frame of its own (lib/mdx.js), which a test run has none of. This
// stand-in renders a page as a paragraph of its source, and says it can't be shown when its source says so.
registerHooks({ resolve: (specifier, context, next) => specifier === "./mdx.js" && context.parentURL.endsWith("/lib/code.js")
  ? { url: "data:text/javascript," + encodeURIComponent('export const sentence = (r) => r + ".";' +
    'export const renderMDX = async (source) => source.startsWith("broken") ? { error: "it is broken" } : { html: "<p>" + source + "</p>", style: "" };' +
    "export const selectTab = () => false;"), shortCircuit: true }
  : next(specifier, context) });

// Element is as much of a DOM element as lib/diff.js and the helpers it calls use to draw a diff.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className: "", hidden: false, disabled: false, textContent: "", children: [],
      attributes: new Map(), style: { setProperty() {} } });
    this.classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
    this.listeners = [];
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  removeAttribute(k) { this.attributes.delete(k); }
  addEventListener(type, fn) { this.listeners.push([type, fn]); }
  click() { for (const [type, fn] of this.listeners) if (type === "click") fn(); }
  append(...children) { this.children.push(...children); }
  prepend(...children) { this.children.unshift(...children); }
  replaceChildren(...children) { this.children = children; }
}
// all are an element and every element under it.
const all = (el) => (el instanceof Element ? [el, ...el.children.flatMap(all)] : []);
const textOf = (el) => (el instanceof Element ? el.textContent + el.children.map(textOf).join("") : String(el ?? ""));

// stored is what the fake storage keeps, by key: the layout and the view its viewer chose.
const stored = new Map();
globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), addEventListener() {}, documentElement: { dataset: {} }, styleSheets: [] };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.ResizeObserver = class { observe() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)) };
globalThis.location = { href: "http://console.test/acme/web/branches/b?tab=changes", hash: "" };
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;

// The fake REST API answers the diff, and each file's blob as its commit and path: its text names both, and a path
// that starts with "binary" is binary. blobs counts the blobs read.
let diff = null, blobs = 0;
globalThis.fetch = async (url) => {
  const { pathname, searchParams } = new URL(url, "http://console.test");
  let body = diff;
  if (pathname.endsWith("/blob")) {
    blobs++;
    const [ref, path] = [searchParams.get("ref"), searchParams.get("path")];
    body = { kind: "blob", path, name: path, commitSHA: ref, binary: path.startsWith("binary"), text: path.startsWith("broken") ? "broken" : ref + ":" + path };
  }
  return { status: 200, ok: true, headers: { get: () => null }, json: async () => body };
};
const { diffView } = await import("../public/assets/lib/diff.js");

const hunks = [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [{ kind: "removed", text: "a" }, { kind: "added", text: "b", newLine: 1 }] }];
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };

// preview draws a diff of file f, in layout, opened on Preview, and answers what its card shows: the titles and bodies
// of the pages its Preview draws, in order, with "filler" for an empty side, and why the preview couldn't be made, if
// it couldn't. With then, it switches the diff's layout to then, which draws its cards again, and answers what shows.
async function preview(f, layout, then) {
  stored.clear();
  stored.set("cobranch.diff.markdown", "preview");
  stored.set("cobranch.diff.layout", layout);
  diff = { base: "b0", head: "h1", additions: 1, deletions: 1, filesLeftOut: 0, files: [{ additions: 1, deletions: 1, object: "o1", hunks, ...f }] };
  const at = { blob: (sha, path) => "/acme/web/blob/" + sha + "/" + path, tree: () => "/t", raw: () => "/r" };
  const [parts] = await diffView("/orgs/acme/repos/web/diff?base=b0&head=h1", at, null, null, null, null, null);
  await settle();
  if (then) {
    all(parts).find((el) => el.className.includes("diff-layout")).children.find((b) => (b.value ?? b.getAttribute("value")) === then).click();
    await settle();
  }
  const card = all(parts).find((el) => el.className === "card diff-card");
  const pane = card.children.find((el) => el.className === "diff-preview");
  const pages = pane.hidden ? [] : all(pane).filter((el) => el.tagName === "IFRAME" || el.className === "diff-filler" || el.className.split(" ").includes("banner"))
    .map((el) => (el.tagName === "IFRAME" ? el.title + ": " + el.getAttribute("srcdoc").split("<body>")[1] : el.className === "diff-filler" ? "filler" : textOf(el)));
  const failed = card.children.find((el) => el.tagName === "P" && el.className === "diff-note" && !el.hidden);
  return { pages, failed: failed ? failed.textContent : null };
}

test("an MDX page's Preview in a diff", async (t) => {
  const cases = [
    { name: "a changed page shows its page at the head", f: { path: "docs/a.mdx", status: "modified" }, layout: "unified",
      want: ["Rendered document, after: <p>h1:docs/a.mdx</p>"] },
    { name: "an added page shows its page at the head", f: { path: "a.mdx", status: "added" }, layout: "unified", want: ["Rendered document, after: <p>h1:a.mdx</p>"] },
    { name: "a deleted page shows its page at the base", f: { path: "a.mdx", status: "deleted" }, layout: "unified", want: ["Rendered document, before: <p>b0:a.mdx</p>"] },
    { name: "split, a changed page shows the old page beside the new", f: { path: "a.mdx", status: "modified" }, layout: "split",
      want: ["Rendered document, before: <p>b0:a.mdx</p>", "Rendered document, after: <p>h1:a.mdx</p>"] },
    { name: "split, a renamed page reads the old page at its old path", f: { path: "b.MDX", oldPath: "a.mdx", status: "renamed" }, layout: "split",
      want: ["Rendered document, before: <p>b0:a.mdx</p>", "Rendered document, after: <p>h1:b.MDX</p>"] },
    { name: "split, an added page has nothing beside it", f: { path: "a.mdx", status: "added" }, layout: "split", want: ["filler", "Rendered document, after: <p>h1:a.mdx</p>"] },
    { name: "split, a deleted page has nothing beside it", f: { path: "a.mdx", status: "deleted" }, layout: "split", want: ["Rendered document, before: <p>b0:a.mdx</p>", "filler"] },
    { name: "a page that can't be rendered says why, as its file's page does", f: { path: "broken.mdx", status: "modified" }, layout: "unified",
      want: ["This page can't be shownit is broken."] },
    { name: "a page that can't be read says why and goes back to Source", f: { path: "binary.mdx", status: "modified" }, layout: "unified",
      want: [], failed: "The preview couldn't be made: binary.mdx can't be read: it is binary" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const got = await preview(c.f, c.layout);
      assert.deepEqual(got.pages, c.want);
      assert.equal(got.failed, c.failed ?? null);
    });
  }
});

test("an MDX page's Preview reads and renders each page once, however often the diff draws it", async () => {
  blobs = 0;
  const got = await preview({ path: "a.mdx", status: "modified" }, "split", "unified");
  assert.deepEqual(got.pages, ["Rendered document, after: <p>h1:a.mdx</p>"]);
  assert.equal(blobs, 2);
});

test("a diff renders its MDX pages one at a time, in its cards' order", async () => {
  const order = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const name = new URL(url, "http://console.test").searchParams.get("path");
    if (name) order.push(name);
    return realFetch(url);
  };
  try {
    stored.clear();
    stored.set("cobranch.diff.markdown", "preview");
    diff = { base: "b0", head: "h1", additions: 2, deletions: 2, filesLeftOut: 0,
      files: ["a.mdx", "b.mdx", "c.mdx"].map((path) => ({ path, status: "modified", additions: 1, deletions: 1, object: path, hunks })) };
    await diffView("/orgs/acme/repos/web/diff?base=b0&head=h1", { blob: () => "/b", tree: () => "/t", raw: () => "/r" }, null, null, null, null, null);
    // Before any page renders, only the first is read.
    assert.deepEqual(order, ["a.mdx"]);
    await settle();
    assert.deepEqual(order, ["a.mdx", "b.mdx", "c.mdx"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
