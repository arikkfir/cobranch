// Tests that whatever draws with the design system's tokens names only custom properties that exist: a var() of one
// that doesn't draws nothing and says nothing, so a token renamed in Figma would lose its colour unseen. The other way
// round, one a stylesheet sets for a component to draw with is drawn with. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../../", import.meta.url);
// source is a file's text, without a design page's code spans: prose that names a property there draws nothing with it.
const source = (path) => {
  const text = readFileSync(new URL(path, root), "utf8");
  return path.endsWith(".mdx") ? text.replace(/`[^`\n]*`/g, "") : text;
};
const tokens = "web/console/public/assets/tokens.css";

// matches are what pattern's group matches in text.
const matches = (text, pattern) => [...text.matchAll(pattern)].map(([, name]) => name);

// withoutComments is text without its block comments, which neither draw nor set anything.
const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "");

// uses are the custom properties text draws with, once each: in a var(), whether or not it has a fallback, which would
// hide a wrong name, or as a script reads one's value.
const uses = (text) => [...new Set(matches(withoutComments(text), /(?:\bvar\(|\btoken\("|\bgetPropertyValue\(")\s*(--[a-z][\w-]*)/g))];

// definitions are the custom properties texts set, in a rule or an inline style, or from a script.
const definitions = (...texts) => new Set(texts.map(withoutComments).flatMap((text) => [...matches(text, /(?<![\w-])(--[a-z][\w-]*)\s*:/g), ...matches(text, /\bsetProperty\("(--[a-z][\w-]*)"/g)]));

// undefinedIn are the custom properties text draws with that aren't among defined.
const undefinedIn = (text, defined) => uses(text).filter((name) => !defined.has(name));

test("undefinedIn", async (t) => {
  const css = ":root { --ink: #000; --space-8: 8px; }";
  const cases = [
    { name: "a token", text: "p { color: var(--ink); }", want: [] },
    { name: "a name no rule sets", text: "p { color: var(--ink); background: var(--paper); }", want: ["--paper"] },
    { name: "a name that starts as another does", text: "p { margin: var(--space-80); padding: var(--space); }", want: ["--space-80", "--space"] },
    { name: "a fallback", text: "p { color: var(--paper, var(--ink)); }", want: ["--paper"] },
    { name: "a var in a shorthand, twice", text: "p { border: 1px solid var(--line); margin: 0 var( --line ); }", want: ["--line"] },
    { name: "a property of the text's own", text: ".card { --width: 1px; width: var(--width); }", want: [] },
    { name: "a property an inline style sets", text: `h("div", { style: "--columns:" + n }); ".grid{columns:var(--columns)}"`, want: [] },
    { name: "a property a script sets", text: `el.style.setProperty("--top", y); ".menu{top:var(--top)}"`, want: [] },
    { name: "a property a script reads", text: `token("--ink"); token("--paper"); style.getPropertyValue("--line");`, want: ["--paper", "--line"] },
    { name: "a comment", text: "/* var(--paper) */ p { color: var(--ink); }", want: [] },
    { name: "a property only a comment sets", text: "/* --paper: white */ p { background: var(--paper); }", want: ["--paper"] },
    { name: "a class with two dashes", text: ".menu--open:hover { color: var(--open); }", want: ["--open"] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(undefinedIn(c.text, definitions(css, c.text)), c.want));
});

test("nothing draws with a custom property that isn't defined", async (t) => {
  const trees = [
    { name: "the Console", directory: "web/console/public/", without: /^assets\/(vendor|frames\/designs)\// },
    { name: "the design pages' components, as the Console serves them", directory: "web/console/public/assets/frames/designs/" },
    { name: "the Back-office", directory: "web/back-office/public/" },
    { name: "the design pages", directory: "docs/cobranch/designs/" },
  ];
  for (const { name, directory, without = /^$/ } of trees) {
    await t.test(name, async (t) => {
      const paths = readdirSync(new URL(directory, root), { recursive: true }).filter((path) => /\.(css|js|html|mdx|svg)$/.test(path) && !without.test(path)).map((path) => directory + path);
      const drawing = paths.filter((path) => uses(source(path)).length);
      assert.ok(drawing.length, "nothing in " + directory + " draws with a custom property");
      const defined = definitions(...[tokens, ...paths].map(source));
      for (const path of drawing) await t.test(path, () => assert.deepEqual(undefinedIn(source(path), defined), []));
    });
  }
});

test("a stylesheet sets no custom property that nothing draws with", () => {
  const directory = "web/console/public/";
  const paths = readdirSync(new URL(directory, root), { recursive: true }).filter((path) => /\.(css|js|html)$/.test(path) && !/^assets\/(vendor|frames\/designs)\//.test(path)).map((path) => directory + path);
  const drawn = new Set(paths.flatMap((path) => uses(source(path))));
  const sheets = paths.filter((path) => path.endsWith(".css") && path !== tokens);
  assert.deepEqual(sheets.flatMap((path) => [...definitions(source(path))].filter((name) => !drawn.has(name)).map((name) => path + ": " + name)), []);
});
