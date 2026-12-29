// Tests of what the stylesheets promise of a document that scrolls under the shell (lib/shell.css): the shell says once
// what it covers of the window, no part of its frame scrolls or cuts what sticks to the window, and what is over the page
// stops it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { blocksOf, rulesOf, sourceOf } from "./support/stylesheet.js";

const sheets = readdirSync(new URL("../public/assets/", import.meta.url), { recursive: true }).filter((path) => path.endsWith(".css") && !/^(vendor|frames)\//.test(path));
const rules = sheets.flatMap((path) => rulesOf(sourceOf(path)).map((rule) => ({ path, ...rule })));
// setters are the selectors of the rules that set property, but for the catalogue's, whose specimens of the island stand in
// boxes in the window's place.
const setters = (property) => rules.filter(({ path, declarations }) => path !== "pages/help.css" && property in declarations).map(({ selectorText }) => selectorText);

test("the shell says once what it covers of the window, on its own pages alone", () => {
  const shellPages = "html:has(> body.app-body-shell)", signedOut = "html:has(> body.app-body-shell .app-signed-out)", phone = "html:has(> body.app-body-shell .app)";
  const wantByProperty = { "--inset-top": [shellPages, signedOut, phone], "--inset-bottom": [shellPages, phone], "scroll-padding-block": [shellPages], "scrollbar-gutter": [shellPages] };
  for (const [property, want] of Object.entries(wantByProperty)) {
    // A menu and a dialog's body keep room for a focus ring in what they scroll.
    assert.deepEqual(setters(property).filter((selector) => property !== "scroll-padding-block" || selector.startsWith("html")), want, property);
  }
  const measuring = rules.filter(({ path, cssText }) => path !== "ui/shell.css" && path !== "pages/help.css" && /var\(--(island|phone)-/.test(cssText)).map(({ selectorText }) => selectorText);
  assert.deepEqual(measuring, [shellPages, signedOut, phone], "whoever else needs a bar's height goes by what it covers");
});

test("the shell says once how wide a page is, and no page goes past it", () => {
  assert.deepEqual(setters("--page-width"), [":root"]);
  const wide = rules.filter(({ cssText }) => cssText.includes("var(--page-width)")).map(({ selectorText, declarations }) => [selectorText, declarations["max-width"], declarations["margin-inline"]]);
  assert.deepEqual(wide, [[".app-content", "var(--page-width)", "auto"]]);
  assert.equal(rules.filter(({ selectorText, declarations }) => /\.app-content$/.test(selectorText) && "max-width" in declarations).length, 1);
});

test("what stays in the window as the page scrolls goes by what the shell covers", () => {
  const staying = rules.filter(({ declarations }) => declarations.position === "sticky" && "top" in declarations);
  assert.ok(staying.length > 0);
  // At 0 is what sticks in a part that scrolls by itself.
  assert.deepEqual(staying.filter(({ declarations: { top } }) => top !== "0" && !/^(calc\()?var\(--inset-top\)/.test(top)).map(({ selectorText }) => selectorText), []);
});

// A sticky part moves with the page as far as a browser that brings its focused control into view can tell.
test("the focus moving into the shell leaves the page where it is", async (t) => {
  for (const selector of [".app-skip", ".island, .phone-header, .phone-bar", ".app-pane"]) {
    await t.test(selector, () => {
      const positions = rules.filter(({ selectorText, declarations }) => selectorText === selector && "position" in declarations).map(({ declarations }) => declarations.position);
      assert.deepEqual(positions, ["fixed"]);
    });
  }
});

// What is fixed takes no room by itself.
test("the page leaves the conversation its room beside it on a screen, and none on paper or once a narrow window has it over the page", () => {
  const roomMaking = blocksOf(sourceOf("lib/shell.css")).filter((block) => block.includes("padding-right: var(--pane-width)"));
  assert.deepEqual(roomMaking, ["@media screen and (min-width: 1101px) { .app-body:has(> .app-pane:not([hidden])) { padding-right: var(--pane-width); } }"]);
  assert.equal(rules.find(({ selectorText }) => selectorText === ".app-pane").declarations.width, "var(--pane-width)");
});

test("what is over the page isn't on its print", () => {
  const unprinted = ["ui/shell.css", "lib/shell.css"].flatMap((path) => blocksOf(sourceOf(path))).filter((block) => block.startsWith("@media print"))
    .flatMap((block) => rulesOf(block.slice(block.indexOf("{") + 1, -1))).filter(({ declarations }) => declarations.display === "none").flatMap(({ selectorText }) => selectorText.split(", "));
  assert.deepEqual(unprinted, [".island", ".phone-header", ".phone-bar", ".app-pane", ".app-popover"]);
});

test("paper keeps no room for the shell, and is laid out as a wide window whatever its width", () => {
  const blocks = blocksOf(sourceOf("lib/shell.css"));
  const printed = blocks.filter((block) => block.startsWith("@media print")).flatMap((block) => rulesOf(block.slice(block.indexOf("{") + 1, -1)));
  assert.equal(printed.find(({ selectorText }) => selectorText === ".app-body").declarations["padding-block"], "0");
  assert.deepEqual(blocks.filter((block) => block.includes("max-width: 767px")).map((block) => block.slice(0, block.indexOf("{")).trim()),
    ["@media screen and (max-width: 767px)", "@media screen and (max-width: 767px)"]);
});

test("nothing of the shell's frame scrolls, or is as high as the window at most", () => {
  const frame = ["body.app-body-shell", ".app", ".app-wide", ".app-phone", ".app-body", ".app-content"];
  const found = rules.filter(({ selectorText, declarations }) => frame.includes(selectorText) && Object.keys(declarations).some((name) => /^(overflow.*|height|max-height|contain|transform)$/.test(name)));
  assert.deepEqual(found.map(({ cssText }) => cssText), []);
});

test("the page stands still behind a dialog, but not behind one drawn in it as the catalogue draws them", () => {
  assert.equal(rules.find(({ selectorText }) => selectorText === "html:has(dialog:modal)")?.declarations.overflow, "hidden");
});

test("what scrolls beside or over the page doesn't scroll the page at its end", async (t) => {
  for (const selector of [".app-popover", ".conversation-messages"]) {
    await t.test(selector, () => assert.equal(rules.find(({ selectorText }) => selectorText === selector).declarations["overscroll-behavior"], "contain"));
  }
});

test("what floats over the page lets none of it through for whoever asked for less transparency", () => {
  const opaque = blocksOf(sourceOf("ui/shell.css")).filter((block) => /^@media [^{]*prefers-reduced-transparency: reduce/.test(block)).flatMap((block) => rulesOf(block.slice(block.indexOf("{") + 1, -1)));
  assert.deepEqual(opaque.map(({ selectorText, declarations }) => [selectorText, declarations]), [[".island, .phone-header, .phone-bar", { background: "var(--color-bg-surface)", "backdrop-filter": "none" }]]);
});
