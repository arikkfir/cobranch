// Tests of an MDX page's Preview in a diff (lib/diff.js): a page the diff changed shows its change, which the API marks
// from the page at the diff's base and at its head, on one document or, split, on two; one the diff added or deleted
// shows as its file's page shows it. A change that can't be marked shows its pages without marks and says why, and a
// page that can't be read goes back to Source. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// The browser renders an MDX page in a renderer frame of its own (lib/mdx.js), which a test run has none of. This
// stand-in renders a page as a paragraph of its source, and says it can't be shown when its source says so. A change
// compares the two pages' HTML, and one whose source says "restyled" changed its stylesheets.
registerHooks({ resolve: (specifier, context, next) => specifier === "./mdx.js" && /\/lib\/(mdxpage|diff)\.js$/.test(context.parentURL)
  ? { url: "data:text/javascript," + encodeURIComponent('export const sentence = (r) => r + ".";' +
    'export const renderMDX = async (source) => source.startsWith("broken") ? { error: "it is broken" } : { html: "<p>" + source + "</p>" };' +
    'export const documentOf = async (page) => ({ html: page.html, style: "" });' +
    'export const changeOf = async (before, after, compare) => ({ ...await compare(before.html, after.html), style: "", restyled: after.html.includes("restyled") });' +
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

// The fake REST API answers the diff, each file's blob as its commit and path, and a page's change as its two sides:
// a blob's text names both, one whose path starts with "binary" is binary, one that starts with "broken" can't be
// rendered, and one that starts with "same" reads the same at every commit. A path that ends in "-old.mdx" is so only
// at the base. broken is one more path that can't be rendered, and refusal is why the API marks no
// change, when it doesn't. blobs counts the blobs read, and comparisons
// the changes marked.
let diff = null, blobs = 0, comparisons = 0, refusal = null, broken = null;
const fold = '<details class="md-fold"></details>';
globalThis.fetch = async (url, { method = "GET", body: sent } = {}) => {
  const { pathname, searchParams } = new URL(url, "http://console.test");
  let body = diff;
  if (pathname.endsWith("/html-diff") && method === "POST") {
    comparisons++;
    if (refusal) return { status: 400, ok: false, headers: { get: () => null }, json: async () => ({ detail: refusal }) };
    const { oldHTML, newHTML } = JSON.parse(sent);
    body = { html: oldHTML + "|" + newHTML + fold, changed: oldHTML !== newHTML };
  }
  if (pathname.endsWith("/blob")) {
    blobs++;
    const [ref, path] = [searchParams.get("ref"), searchParams.get("path")];
    const is = (what) => path.startsWith(what) && (ref === "b0" || !path.endsWith("-old.mdx"));
    body = { kind: "blob", path, name: path, commitSHA: ref, binary: is("binary"), text: is("broken") || path === broken ? "broken" : is("same") ? path : ref + ":" + path };
  }
  return { status: 200, ok: true, headers: { get: () => null }, json: async () => body };
};
const { diffView } = await import("../public/assets/lib/diff.js");

const hunks = [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [{ kind: "removed", text: "a" }, { kind: "added", text: "b", newLine: 1 }] }];
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)); };

// preview draws a diff of file f, in layout, opened on Preview, and answers what its card shows: the titles and bodies
// of the pages its Preview draws, in order, with "filler" for an empty side; the notes above them; whether Full file
// can open their folds; and why the preview couldn't be made, if it couldn't. With then, it switches the diff's layout to then, which draws its cards again, and answers what shows.
async function preview(f, layout, then) {
  stored.clear();
  stored.set("cobranch.diff.markdown", "preview");
  stored.set("cobranch.diff.layout", layout);
  diff = { base: "b0", head: "h1", additions: 1, deletions: 1, filesLeftOut: 0, files: [{ additions: 1, deletions: 1, object: "o1", hunks, ...f }] };
  const at = { blob: (sha, path) => "/acme/web/blob/" + sha + "/" + path, tree: () => "/t", raw: () => "/r" };
  const [parts] = await diffView("/orgs/acme/repos/web/diff?base=b0&head=h1", at, null, null, null, null, null);
  await settle();
  if (then) {
    all(parts).find((el) => el.getAttribute("aria-label") === "Layout").children.find((b) => (b.value ?? b.getAttribute("value")) === then).click();
    await settle();
  }
  const card = all(parts).find((el) => el.className === "diff-card");
  const pane = card.children.find((el) => el.className === "diff-preview");
  const pages = pane.hidden ? [] : all(pane).filter((el) => el.tagName === "IFRAME" || el.className === "diff-sides-empty" || el.className.split(" ").includes("notice"))
    .map((el) => (el.tagName === "IFRAME" ? (el.title ?? el.getAttribute("title")) + ": " + el.getAttribute("srcdoc").split(/<body class="[^"]*">/)[1] : el.className === "diff-sides-empty" ? "filler" : textOf(el)));
  const failed = card.children.find((el) => el.tagName === "P" && el.className === "diff-note" && !el.hidden);
  const notes = pane.hidden ? [] : all(pane).filter((el) => el.className === "diff-note").map(textOf);
  const folds = all(card).some((el) => el.tagName === "BUTTON" && (el.title || el.getAttribute("title")) === "Show full file" && !el.hidden);
  return { pages, notes, folds, failed: failed ? failed.textContent : null };
}

// marked is the document of the change of a page at oldPath, and then at path, as the fake API marks it.
const marked = (oldPath, path = oldPath) => "<p>b0:" + oldPath + "</p>|<p>h1:" + path + "</p>" + fold;

test("an MDX page's Preview in a diff", async (t) => {
  const cases = [
    { name: "a changed page shows its change, whose folds Full file opens", f: { path: "docs/a.mdx", status: "modified" }, layout: "unified",
      want: ["Rendered document: " + marked("docs/a.mdx")], folds: true },
    { name: "an added page shows its page at the head", f: { path: "a.mdx", status: "added" }, layout: "unified", want: ["Rendered document, after: <p>h1:a.mdx</p>"] },
    { name: "a deleted page shows its page at the base", f: { path: "a.mdx", status: "deleted" }, layout: "unified", want: ["Rendered document, before: <p>b0:a.mdx</p>"] },
    { name: "split, a changed page shows its change on both sides", f: { path: "a.mdx", status: "modified" }, layout: "split",
      want: ["Rendered document, before: " + marked("a.mdx"), "Rendered document, after: " + marked("a.mdx")], folds: true },
    { name: "a renamed page's change is from its old path", f: { path: "b.MDX", oldPath: "a.mdx", status: "renamed" }, layout: "unified",
      want: ["Rendered document: " + marked("a.mdx", "b.MDX")], folds: true },
    { name: "a change that leaves the page as it was says so", f: { path: "same.mdx", status: "modified" }, layout: "unified", want: [],
      notes: ["No visible changes. See Source."] },
    { name: "a change of the page's styles alone shows the page, and says so", f: { path: "same-restyled.mdx", status: "modified" }, layout: "unified",
      want: ["Rendered document, after: <p>same-restyled.mdx</p>"], notes: ["The change isn't marked: only the page's styles changed."] },
    { name: "split, an added page has nothing beside it", f: { path: "a.mdx", status: "added" }, layout: "split", want: ["filler", "Rendered document, after: <p>h1:a.mdx</p>"] },
    { name: "split, a deleted page has nothing beside it", f: { path: "a.mdx", status: "deleted" }, layout: "split", want: ["Rendered document, before: <p>b0:a.mdx</p>", "filler"] },
    { name: "a page that can't be rendered says why, as its file's page does", f: { path: "broken.mdx", status: "added" }, layout: "unified",
      want: ["This page can't be shownit is broken."] },
    { name: "a changed page that can't be rendered says why", f: { path: "new.mdx", oldPath: "a.mdx", status: "renamed" }, layout: "unified", broken: "new.mdx",
      want: ["This page can't be shownit is broken."], notes: ["The change isn't marked: the page can't be shown."] },
    { name: "a page whose old version can't be rendered shows without marks, and says why", f: { path: "broken-old.mdx", status: "modified" }, layout: "unified",
      want: ["Rendered document, after: <p>h1:broken-old.mdx</p>"], notes: ["The change isn't marked: the page before it can't be shown. it is broken."] },
    { name: "split, its old side says why too", f: { path: "broken-old.mdx", status: "modified" }, layout: "split",
      want: ["This page can't be shownit is broken.", "Rendered document, after: <p>h1:broken-old.mdx</p>"],
      notes: ["The change isn't marked: the page before it can't be shown. it is broken."] },
    { name: "a page whose old version can't be read shows without marks, and says why", f: { path: "binary-old.mdx", status: "modified" }, layout: "unified",
      want: ["Rendered document, after: <p>h1:binary-old.mdx</p>"], notes: ["The change isn't marked: binary-old.mdx can't be read: it is binary."] },
    { name: "a change the API doesn't mark shows its pages, and says why", f: { path: "a.mdx", status: "modified" }, layout: "split", refusal: "a page is at most 1 MiB of HTML",
      want: ["Rendered document, before: <p>b0:a.mdx</p>", "Rendered document, after: <p>h1:a.mdx</p>"], notes: ["The change isn't marked: a page is at most 1 MiB of HTML."] },
    { name: "a page that can't be read says why and goes back to Source", f: { path: "binary.mdx", status: "modified" }, layout: "unified",
      want: [], failed: "The preview couldn't be made: binary.mdx can't be read: it is binary" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      [refusal, broken] = [c.refusal ?? null, c.broken ?? null];
      const got = await preview(c.f, c.layout);
      assert.deepEqual(got, { pages: c.want, notes: c.notes ?? [], folds: c.folds ?? false, failed: c.failed ?? null });
    });
  }
  [refusal, broken] = [null, null];
});

test("an MDX page's Preview reads, renders and compares each page once, however often the diff draws it", async () => {
  [blobs, comparisons] = [0, 0];
  const got = await preview({ path: "a.mdx", status: "modified" }, "split", "unified");
  assert.deepEqual(got.pages, ["Rendered document: " + marked("a.mdx")]);
  assert.deepEqual([blobs, comparisons], [2, 1]);
});

test("a change the API didn't mark is asked for again when the diff draws it again", async () => {
  [refusal, comparisons] = ["try later", 0];
  await preview({ path: "a.mdx", status: "modified" }, "split", "unified");
  refusal = null;
  assert.equal(comparisons, 2);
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
    // Then each file's page, before the change and after it, before the next file's.
    assert.deepEqual(order, ["a.mdx", "a.mdx", "b.mdx", "b.mdx", "c.mdx", "c.mdx"]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
