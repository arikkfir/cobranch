// Test that whatever moves without end in the Console stands still for whoever asks for less motion: the rule that
// starts such an animation has one after it, in the same stylesheet, which stops it. And that what opens over a page
// moves only for whoever doesn't. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { blocksOf, sourceOf } from "./support/stylesheet.js";

const assets = new URL("../public/assets/", import.meta.url);

// endlessIn are the selectors in css whose animation never ends, and stoppedIn those whose animation less motion stops
// or replaces by another.
const endlessIn = (css) => [...css.matchAll(/([^{}]+)\{[^{}]*\banimation:[^;{}]*\binfinite\b/g)].map(([, selector]) => selector.trim());
const stoppedIn = (css) => [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{\s*([^{}]+)\{[^{}]*\banimation: (?![^;{}]*\binfinite\b)/g)].map(([, selector]) => selector.trim());

test("endlessIn and stoppedIn", async (t) => {
  const spin = ".wheel { animation: spin 1s linear infinite; }";
  const cases = [
    { name: "one that nothing stops", css: spin, endless: [".wheel"], stopped: [] },
    { name: "one that stops", css: spin + " @media (prefers-reduced-motion: reduce) { .wheel { animation: none; } }", endless: [".wheel"], stopped: [".wheel"] },
    { name: "one that less motion leaves moving", css: spin + " @media (prefers-reduced-motion: reduce) { .wheel { animation: fade 1s infinite; } }", endless: [".wheel", ".wheel"], stopped: [] },
    { name: "one that ends by itself", css: ".sheet { animation: rise 200ms; }", endless: [], stopped: [] },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual([endlessIn(c.css), stoppedIn(c.css)], [c.endless, c.stopped]));
});

test("whatever moves without end stands still for whoever asks for less motion", () => {
  const sheets = readdirSync(assets, { recursive: true }).filter((path) => path.endsWith(".css") && !/^(vendor|frames\/designs)\//.test(path))
    .map((path) => ({ path, css: readFileSync(new URL(path, assets), "utf8").replace(/\/\*[\s\S]*?\*\//g, "") }));
  const moving = sheets.flatMap(({ path, css }) => endlessIn(css).filter((selector) => !stoppedIn(css).includes(selector)).map((selector) => path + ": " + selector));
  assert.ok(sheets.some(({ css }) => endlessIn(css).length), "no stylesheet has an animation without end");
  assert.deepEqual(moving, []);
});

test("what opens over a page moves only for whoever doesn't ask for less motion", () => {
  const moving = blocksOf(sourceOf("ui/overlay.css")).filter((block) => /\b(animation|transition):/.test(block));
  assert.equal(moving.length, 1);
  assert.match(moving[0], /^@media \(prefers-reduced-motion: no-preference\) \{/);
});
