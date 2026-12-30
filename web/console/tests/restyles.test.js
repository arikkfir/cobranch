// Tests of the Console's stylesheets: none makes the browser restyle the whole page each time something is added to it.
// A :has() before a selector's last part has the browser restyle, inside the elements it may concern, all that the last
// part may be, and something added anywhere concerns the page's own :has(). So that part says what it is by a class, an
// ID or an attribute. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { rulesOf, sourceOf, split } from "./support/stylesheet.js";

const assets = new URL("../public/assets/", import.meta.url);
const call = String.raw`\(((?:[^()]|\([^()]*\))*)\)`; // the brackets of a pseudo-class, which may hold others

// isNamed says whether a class, an ID or an attribute names the elements that a selector's part may be, whichever
// option of its :is() they take. What :not() or :has() says names none.
const isNamed = (part) => /[.#[]/.test(part.replace(new RegExp(":[\\w-]+" + call, "g"), ""))
  || [...part.matchAll(new RegExp(":(?:is|where)" + call, "g"))].some(([, options]) => split(options, /,/).every(isNamed));

// restylingSelectors are the selectors of css with a :has() before a last part that nothing names.
const restylingSelectors = (css) => rulesOf(css).flatMap(({ selectorText }) => split(selectorText, /,/)).map((selector) => selector.trim()).filter((selector) => {
  const parts = split(selector, /[\s>+~]/).filter(Boolean);
  return parts.slice(0, -1).some((part) => part.includes(":has(")) && !isNamed(parts.at(-1));
});

test("restylingSelectors", async (t) => {
  const cases = [
    { name: "anything but a class", css: ".button:has(> .icon) > :not(.icon) { opacity: 0; }", want: [".button:has(> .icon) > :not(.icon)"] },
    { name: "a tag", css: ".cell:has(.icon) svg { width: 0; }", want: [".cell:has(.icon) svg"] },
    { name: "any element", css: ".card:has(.icon) * { margin: 0; }", want: [".card:has(.icon) *"] },
    { name: "a place among others", css: ".list:has(.icon) > :only-child { margin: 0; }", want: [".list:has(.icon) > :only-child"] },
    { name: "a tag beside a class in :is", css: ".card:has(.icon) > :is(.link, a) { margin: 0; }", want: [".card:has(.icon) > :is(.link, a)"] },
    { name: "a :has in :not", css: ".card:not(:has(.icon)) > p { margin: 0; }", want: [".card:not(:has(.icon)) > p"] },
    { name: "one of a list, in a media query", css: "@media print { .card, .card:has(.icon) p { margin: 0; } }", want: [".card:has(.icon) p"] },
    { name: "a class, an attribute or an ID", css: ".card:has(.icon) > .link, .card:has(.icon) > [hidden], .card:has(.icon) + #last { margin: 0; }", want: [] },
    { name: "classes in :is", css: ".card:has(.icon) > :is(.link, .title:hover) { margin: 0; }", want: [] },
    { name: "a :has in the last part", css: ".card > a:has(.icon), main:has(> form) { margin: 0; }", want: [] },
    { name: "no :has", css: ".card > :not(.icon), .cell svg { margin: 0; }", want: [] },
  ];
  for (const { name, css, want } of cases) await t.test(name, () => assert.deepEqual(restylingSelectors(css), want));
});

test("no stylesheet of the Console's pages restyles a whole page for something added to it", async (t) => {
  const sheets = readdirSync(assets, { recursive: true }).filter((path) => path.endsWith(".css") && !path.startsWith("frames/"));
  assert.ok(sheets.includes("console.css"), "console.css isn't among the stylesheets");
  for (const path of sheets) await t.test(path, () => assert.deepEqual(restylingSelectors(sourceOf(path)), []));
});
