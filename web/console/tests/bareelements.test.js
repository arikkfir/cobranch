// Tests of the Console's stylesheets: a form control, a heading, a paragraph, a link or a table takes its look from a
// class, never from its tag alone, so a component looks the same wherever it stands and undoes nothing first. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const assets = new URL("../public/assets/", import.meta.url);
const tags = /(?<![\w.#-])(form|label|input|select|textarea|button|h[1-6]|p|a|table|th|td)(?![\w-])/;

// selectorsOf are a rule's selectors, whose own lists, as in :is(a, b), stay whole.
function selectorsOf(list) {
  const selectors = [""];
  let depth = 0;
  for (const c of list) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && !depth) selectors.push("");
    else selectors[selectors.length - 1] += c;
  }
  return selectors.map((selector) => selector.trim());
}

// bareSelectors are the selectors of css that name one of tags and neither a class nor an ID to hold it to.
const bareSelectors = (css) => [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{[^{}]*\}/g)].flatMap(([, list]) => selectorsOf(list))
  .filter((selector) => !selector.startsWith("@") && tags.test(selector) && !/[.#]/.test(selector.replace(/:not\([^)]*\)/g, "")));

test("bareSelectors", async (t) => {
  const cases = [
    { name: "a tag", css: "p { margin: 0; }", want: ["p"] },
    { name: "tags in a list", css: "input, .input,\ntextarea { width: 100%; }", want: ["input", "textarea"] },
    { name: "a tag in another", css: "label span { font: var(--text-caption); }", want: ["label span"] },
    { name: "a tag's state, part or attribute", css: "a:hover, input::placeholder, input[type=text] { color: red; }", want: ["a:hover", "input::placeholder", "input[type=text]"] },
    { name: "a tag without a class", css: "a:not(.btn) { color: red; }", want: ["a:not(.btn)"] },
    { name: "tags in :is", css: ":is(h1, h2) { margin: 0; }", want: [":is(h1, h2)"] },
    { name: "a tag in a media query", css: "@media (max-width: 640px) { td { padding: 0; } }", want: ["td"] },
    { name: "a class, on a tag or around it", css: ".link, a.link, .dialog-body p, :is(.menu, .tab) > a { color: red; }", want: [] },
    { name: "a class whose state names a tag", css: ".input:is(:disabled, :has(> input:disabled)) { color: red; }", want: [] },
    { name: "another tag", css: "body, code, main { margin: 0; } @font-face { font-family: a; }", want: [] },
    { name: "a comment", css: "/* p { margin: 0; } */ .paragraph { margin: 0; }", want: [] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(bareSelectors(c.css), c.want));
});

test("no stylesheet of the Console's pages styles a bare form control, heading, paragraph, link or table", async (t) => {
  const sheets = readdirSync(assets, { recursive: true }).filter((path) => path.endsWith(".css") && !path.startsWith("frames/"));
  assert.ok(sheets.includes("console.css"), "console.css isn't among the stylesheets");
  for (const path of sheets) await t.test(path, () => assert.deepEqual(bareSelectors(readFileSync(new URL(path, assets), "utf8")), []));
});
