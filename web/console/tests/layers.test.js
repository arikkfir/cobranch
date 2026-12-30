// Tests of what lies over what: the layers of a page are one ladder, in ui/overlay.css, and every z-index is a step of
// it, so that a menu shows over whatever can hold the button that opens it, such as a place's over the island. Run
// with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { rulesOf, sourceOf } from "./support/stylesheet.js";

const sheets = readdirSync(new URL("../public/assets/", import.meta.url), { recursive: true }).filter((path) => path.endsWith(".css") && !/^(vendor|frames\/designs)\//.test(path));
const ladder = Object.entries(rulesOf(sourceOf("ui/overlay.css")).find(({ selectorText }) => selectorText === ":root").declarations);
const layerIndex = Object.fromEntries(ladder.map(([name, index]) => [`var(${name})`, Number(index)]));
// layered are the rules of the Console that set a z-index: where each is, its selector and its z-index.
const layered = sheets.flatMap((path) => rulesOf(sourceOf(path)).filter(({ declarations }) => declarations["z-index"]).map(({ selectorText, declarations }) => ({ path, selectorText, layer: declarations["z-index"] })));

test("the ladder of layers rises one step at a time, and each step holds something", () => {
  assert.deepEqual(ladder, ["part", "part-header", "panel", "ask-bar", "conversation", "island", "popover", "progress"].map((name, i) => ["--layer-" + name, String(i + 1)]));
  assert.deepEqual(Object.keys(layerIndex).filter((layer) => !layered.some((rule) => rule.layer === layer)), []);
});

test("every z-index is a step of the ladder", () => {
  // The mark behind a changed block's words lies in the block, in a frame that holds nothing else.
  const others = layered.filter(({ layer }) => !(layer in layerIndex)).map(({ path, layer }) => path + ": " + layer);
  assert.deepEqual(others, ["ui/document.css: -1"]);
});

test("the palette stands in the ask bar's place, which it hides, on a phone too", () => {
  const hidden = rulesOf(sourceOf("lib/shell.css")).filter(({ declarations }) => declarations.visibility === "hidden").map(({ selectorText }) => selectorText);
  for (const selector of [".app-body:has(> .app-palette:not([hidden])) > .app-ask-bar", ".app:has(.app-palette:not([hidden])) .app-phone-foot"]) assert.ok(hidden.some((one) => one.includes(selector)), selector);
});

test("what lies over what", async (t) => {
  // indexOf is the step of the rule whose selector is exactly selector, wherever it is.
  const indexOf = (selector) => layerIndex[layered.find(({ selectorText }) => selectorText === selector).layer];
  const cases = [
    { name: "a menu over the conversation, over the content", over: ".app-popover", under: ".app-conversation" },
    { name: "the way past the island over it", over: ".app-skip", under: ".island, .phone-header" },
    { name: "the ask bar over what a page opens over itself", over: ".app-ask-bar", under: ".issue-panel" },
    { name: "the conversation over the ask bar", over: ".app-conversation", under: ".app-ask-bar" },
    { name: "the palette over the conversation", over: ".app-palette", under: ".app-conversation" },
    ...[".island, .phone-header", ".app-phone-foot"].flatMap((bars) => [
      { name: bars + " over the header that a file's change pins under them", over: bars, under: ".diff-card-header" },
      { name: bars + " over the conversation", over: bars, under: ".app-conversation" },
      { name: "the palette over " + bars, over: ".app-palette", under: bars },
      { name: "a menu over " + bars, over: ".app-popover", under: bars },
    ]),
    { name: "the page's progress line over a menu", over: ".app-page-progress", under: ".app-popover" },
  ];
  for (const { name, over, under } of cases) await t.test(name, () => assert.ok(indexOf(over) > indexOf(under)));
});
