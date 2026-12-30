// Tests of what lib/dom.js does with elements that others drew. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { putChildren } from "../public/assets/lib/dom.js";

// namesOf are the tags of what el holds, in lower case.
const namesOf = (el) => el.children.map(({ tagName }) => tagName.toLowerCase());

test("putChildren", async (t) => {
  const cases = [
    { name: "the same children", before: ["a", "b"], after: ["a", "b"] },
    { name: "one more", before: ["a", "c"], after: ["a", "b", "c"] },
    { name: "one gone", before: ["a", "b", "c"], after: ["a", "c"] },
    { name: "another order", before: ["a", "b", "c"], after: ["c", "a", "b"] },
    { name: "all others", before: ["a", "b"], after: ["c"] },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const nodes = Object.fromEntries(["a", "b", "c"].map((name) => [name, document.createElement(name)]));
      const el = document.createElement("div");
      el.append(...c.before.map((name) => nodes[name]));
      putChildren(el, c.after.map((name) => nodes[name]));
      assert.deepEqual(namesOf(el), c.after);
    });
  }
});

test("putChildren leaves in place what stays, when what was before it goes", () => {
  const [gone, stays, fresh] = ["gone", "stays", "fresh"].map((name) => document.createElement(name));
  const el = document.createElement("div");
  el.append(gone, stays);
  const inserted = [];
  const { insertBefore } = el;
  el.insertBefore = (node, at) => { inserted.push(node.tagName.toLowerCase()); insertBefore.call(el, node, at); };
  putChildren(el, [fresh, stays]);
  assert.deepEqual([namesOf(el), inserted], [["fresh", "stays"], ["fresh"]]);
});
