// Tests of how the Console shows an environment of tags: a delivery's page names the tag it runs where a
// branch's environment names the branch, and names neither before its first tag; the Targets card says what each target
// delivers. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";

// Element is as much of a DOM element as lib/dom.js's h, lib/icons.js's icon and lib/statusicons.js use.
class Element {
  constructor(tagName) {
    Object.assign(this, { tagName: tagName.toUpperCase(), className: "", title: "", innerHTML: "", children: [], attributes: new Map(), dataset: {}, style: { setProperty() {} } });
    this.classList = { add: (...names) => { this.className += " " + names.join(" "); } };
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
  addEventListener() {}
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
}

globalThis.document = { getElementById: () => null, createElement: (tag) => new Element(tag), addEventListener() {}, querySelectorAll: () => [] };
globalThis.window = globalThis;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
// A branch's icon asks for its status, which fails here, and asks again later: those timers must not keep it running.
const { setTimeout: realTimeout } = globalThis;
globalThis.setTimeout = (...args) => realTimeout(...args).unref();
const { targetsCard } = await import("../public/assets/lib/environments.js");
const { icon } = await import("../public/assets/lib/icons.js");
const { whatItDelivered } = await import("../public/assets/lib/deliveryside.js");
const { branchIcon } = await import("../public/assets/lib/statusicons.js");

// textOf is what an element says: its text and its children's, in order.
const textOf = (el) => (typeof el === "string" ? el : el.children.map(textOf).join(""));
// all are an element and every element under it.
const all = (el) => (typeof el === "string" ? [] : [el, ...el.children.flatMap(all)]);
// at makes the links the cards draw.
const at = { environment: (id) => "/environments/" + id, delivery: (id, n) => "/environments/" + id + "/" + n, commit: (sha) => "/commit/" + sha,
  branchPage: (name, tab) => "/branches/" + name + (tab ? "?tab=" + tab : ""), history: (ref) => "/commits/" + ref, blob: (ref, path) => "/blob/" + ref + "/" + path, tree: (ref) => "/tree/" + ref,
  branchIcon: (b) => branchIcon("acme", "web", b) };

// copyLabels are the Copy buttons' labels under an element.
const copyLabels = (el) => all(el).map((x) => x.getAttribute("aria-label")).filter((label) => label && label.startsWith("Copy"));
// glyphs are the globe, branch and tag icons under an element, by the icon each draws, and "status" for a branch's
// live status icon, whose own icon isn't one of them.
const glyphs = (el) => {
  const live = all(el).filter((x) => x.dataset?.statusKey);
  return all(el).filter((x) => !live.some((status) => status.children.includes(x))).map((x) => (x.className === "icon" ? ["git-branch", "tag", "globe"].find((name) => icon(name).innerHTML === x.innerHTML)
    : live.includes(x) ? "status" : null)).filter(Boolean);
};

test("a delivery's page names its branch, or the tag it delivers, or neither", async (t) => {
  const delivery = { number: 3, kind: "deliver", trigger: "retry", state: "succeeded", subject: "Release 1.2.0", queuedAt: "2026-12-22T10:00:00Z" };
  const cases = [
    { name: "a branch's delivery", d: { branch: "main", sha: "a".repeat(40) }, glyph: ["status"], text: /main/, copy: ["Copy branch name main"] },
    { name: "a tag's delivery", d: { tag: "v1.2.0", sha: "a".repeat(40) }, glyph: ["tag"], text: /v1\.2\.0/, copy: ["Copy tag name v1.2.0"] },
    { name: "the teardown of an environment no tag reached", d: { kind: "teardown" }, glyph: [], text: /^What it took down/, copy: [] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const side = whatItDelivered(at, { ...delivery, ...c.d }, null);
      assert.deepEqual(glyphs(side), c.glyph);
      assert.deepEqual(copyLabels(side), c.copy);
      assert.match(textOf(side), c.text);
      assert.doesNotMatch(textOf(side), /undefined/);
    });
  }
});

test("the Targets card says what each target delivers", async (t) => {
  const target = { name: "release", branches: [], tags: [], namespace: "shop", url: "" };
  const cases = [
    { name: "branches", target: { ...target, branches: ["feature/**", "fix/**"] }, want: "feature/**, fix/**" },
    { name: "tags", target: { ...target, tags: ["v*.*.*", "!v*-*"] }, want: "tags v*.*.*, !v*-*" },
    { name: "tags of commits a branch reaches", target: { ...target, tags: ["v*"], reachableFrom: "main" }, want: "tags v* on main" },
    { name: "images or files alone, in no namespace", target: { ...target, branches: ["main"], namespace: "" }, want: "main", namespace: "\u2013" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const els = all(targetsCard(at, [c.target], true));
      assert.deepEqual(els.filter((el) => el.tagName === "TH").map(textOf), ["Target", "Delivers", "Namespace", "Address"]);
      assert.deepEqual(els.filter((el) => el.tagName === "TD").slice(1, 3).map(textOf), [c.want, c.namespace || "shop"]);
    });
  }
});
