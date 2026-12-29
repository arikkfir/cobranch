// Tests of what lies over what: the layers of a page are one ladder, in ui/overlay.css, and every z-index is a step of
// it, so that a menu shows over whatever can hold the button that opens it, such as the organization switcher's over the
// sidebar that slides in on a phone. Run with `node --test web/console/tests/`.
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
  assert.deepEqual(ladder, ["part", "part-header", "page-header", "panel", "conversation", "island", "scrim", "sidebar", "popover", "progress"].map((name, i) => ["--layer-" + name, String(i + 1)]));
  assert.deepEqual(Object.keys(layerIndex).filter((layer) => !layered.some((rule) => rule.layer === layer)), []);
});

test("every z-index is a step of the ladder", () => {
  // The mark behind a changed block's words lies in the block, in a frame that holds nothing else.
  const others = layered.filter(({ layer }) => !(layer in layerIndex)).map(({ path, layer }) => path + ": " + layer);
  assert.deepEqual(others, ["ui/document.css: -1"]);
});

test("what lies over what", async (t) => {
  // indexOf is the step of the rule whose selector is exactly selector, wherever it is.
  const indexOf = (selector) => layerIndex[layered.find(({ selectorText }) => selectorText === selector).layer];
  const cases = [
    { name: "a menu over the conversation pane, over the content", over: ".app-popover", under: ".app-pane" },
    { name: "the top bar over what a page pins under it", over: ".app-topbar", under: ".diff-stats-pinned" },
    { name: "the sidebar, whose rail opens menus over the page, over the top bar", over: ".app-sidebar-slot", under: ".app-topbar" },
    { name: "the island and the phone's bars over the conversation pane", over: ".island, .phone-header, .phone-bar", under: ".app-pane" },
    { name: "a menu over the island and the phone's bars", over: ".app-popover", under: ".island, .phone-header, .phone-bar" },
    { name: "a menu over the scrim behind a phone's sidebar", over: ".app-popover", under: ".app.app-sidebar-open .app-scrim" },
    { name: "a menu over a phone's sidebar", over: ".app-popover", under: ".app-sidebar-slot" },
    { name: "a phone's sidebar over its scrim", over: ".app-sidebar-slot", under: ".app.app-sidebar-open .app-scrim" },
    { name: "the page's progress line over a menu", over: ".app-page-progress", under: ".app-popover" },
  ];
  for (const { name, over, under } of cases) await t.test(name, () => assert.ok(indexOf(over) > indexOf(under)));
});
