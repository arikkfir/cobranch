// Tests of an MDX page's change as one document (lib/mdx.js changeOf): both pages cleaned before the API compares them
// and what it answers cleaned again, each side's links pointed where that side's page is, and the pages' stylesheets.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// The image's build adds the Console's DOMPurify, so a test run has none. This stand-in hands the HTML to bodyOf.
registerHooks({ resolve: (specifier, context, next) => specifier.endsWith("/vendor/mdx/dompurify.js")
  ? { url: "data:text/javascript,export default { sanitize: (html) => globalThis.bodyOf(html) }", shortCircuit: true }
  : next(specifier, context) });
const { changeOf } = await import("../public/assets/lib/mdx.js");

// Element is as much of a DOM element as changeOf uses. A text node is one without a localName.
class Element {
  constructor(localName, attributes = {}, ...childNodes) {
    Object.assign(this, { localName, childNodes, parent: null, map: new Map(Object.entries(attributes)) });
    for (const child of childNodes) child.parent = this;
    this.classList = { contains: (name) => (this.getAttribute("class") ?? "").split(" ").includes(name), remove() {} };
  }
  get attributes() { return [...this.map].map(([name, value]) => ({ name, value })); }
  hasAttribute(name) { return this.map.has(name); }
  getAttribute(name) { return this.map.get(name) ?? null; }
  setAttribute(name, value) { this.map.set(name, value); }
  removeAttribute(name) { this.map.delete(name); }
  closest(selector) { return this.classList.contains(selector.slice(1)) ? this : this.parent && this.parent.closest(selector); }
}
const text = () => new Element(null);
const all = (el) => (el.localName === null ? [] : [el, ...el.childNodes.flatMap(all)]);

// page is what lib/mdx.js renderMDX answers for the page at path, whose links name the side they are on.
const page = (side, path, css) => ({ html: "<p>" + side + "</p>", css, title: "Title " + side, path,
  images: new Map([["https://api.test/raw?ref=" + side, "img/a b.png"]]),
  links: { blob: (p) => "/" + side + "/" + p, tree: (p) => "/" + side + "/" + p + "/", raw: (p) => "/" + side + "-raw/" + p } });

// changed is changeOf from a page at docs/a.mdx to one at guide/b.mdx, whose marked document holds elements: what it
// answers, the HTML that was cleaned, in order, what compare got, and the images' addresses in it.
async function changed(elements, oldCSS, newCSS) {
  const cleaned = [];
  let compared, srcs;
  globalThis.bodyOf = (html) => {
    cleaned.push(html);
    const body = { innerHTML: "clean " + html, querySelectorAll: () => elements.flatMap(all), prepend(h1) { this.innerHTML = h1.textContent + ": " + this.innerHTML; } };
    return Object.assign(body, { ownerDocument: { createElement: () => ({}) } });
  };
  const answer = await changeOf(page("old", "docs/a.mdx", oldCSS), page("new", "guide/b.mdx", newCSS), async (...sides) => {
    compared = sides;
    srcs = elements.flatMap(all).map((el) => el.getAttribute("src")).filter(Boolean);
    return { html: "marked", changed: true };
  });
  return { answer, cleaned, compared, srcs };
}

test("changeOf compares both pages cleaned, under their titles, and cleans what the API answers", async () => {
  const { answer, cleaned, compared } = await changed([], "a{}", "a{}");
  assert.deepEqual(compared, ["Title old: clean <p>old</p>", "Title new: clean <p>new</p>"]);
  assert.deepEqual(cleaned, ["<p>old</p>", "<p>new</p>", "marked"]);
  assert.deepEqual(answer, { html: "clean marked", style: "a{}", changed: true, restyled: false });
});

test("changeOf draws with both pages' stylesheets when they differ, none ending its style element", async () => {
  const { answer } = await changed([], "a{}</style>", "b{}");
  assert.equal(answer.style, "a{}\\3c /style>b{}");
  assert.equal(answer.restyled, true);
});

test("changeOf compares an image a page imported by its path, not by its address at the page's commit", async (t) => {
  for (const [name, side, mark, want] of [["the old page's, removed", "old", "md-removed", "/old-raw/img/a b.png"], ["the new page's, added", "new", "md-added", "/new-raw/img/a b.png"]]) {
    await t.test(name, async () => {
      const el = new Element("img", { src: "https://api.test/raw?ref=" + side });
      const { srcs } = await changed([new Element("p", { class: mark }, el)], "", "");
      assert.deepEqual([srcs, el.getAttribute("src")], [["/img/a%20b.png"], want]);
    });
  }
});

test("changeOf points what was removed at the old page's files, and the rest at the new one's", async (t) => {
  const link = (attributes, ...childNodes) => new Element("a", { href: "c.mdx", ...attributes }, ...childNodes);
  const word = (tag, mark) => new Element(tag, { class: mark }, text());
  const cases = [
    { name: "a link that stays", el: () => link({}, text()), want: "/new/guide/c.mdx" },
    { name: "an added link", el: () => link({ class: "md-added" }, text()), want: "/new/guide/c.mdx" },
    { name: "a link in a removed block", el: () => link({}, text()), inside: { class: "md-removed" }, want: "/old/docs/c.mdx" },
    { name: "a link whose words were all removed", el: () => link({}, word("del", "md-removed")), want: "/old/docs/c.mdx" },
    { name: "a link whose words, one bold, were all removed", el: () => link({}, word("del", "md-removed"), new Element("strong", {}, word("del", "md-removed"))), want: "/old/docs/c.mdx" },
    { name: "a link whose bold word stays", el: () => link({}, word("del", "md-removed"), new Element("strong", {}, text())), want: "/new/guide/c.mdx" },
    { name: "a link some of whose words were removed", el: () => link({}, word("del", "md-removed"), text()), want: "/new/guide/c.mdx" },
    { name: "a link whose words were replaced", el: () => link({}, word("del", "md-removed"), word("ins", "md-added")), want: "/new/guide/c.mdx" },
    { name: "a link the page itself struck through", el: () => link({}, word("del", "")), want: "/new/guide/c.mdx" },
    { name: "a link that holds nothing", el: () => link({}), want: "/new/guide/c.mdx" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const el = c.el();
      await changed([new Element("p", c.inside, el)], "", "");
      assert.equal(el.getAttribute("href"), c.want);
    });
  }
});
