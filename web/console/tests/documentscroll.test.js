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
  const asked = "html:has(> body.app-body-shell .app-ask-bar:not([hidden]))";
  const wantByProperty = { "--inset-top": [shellPages, signedOut, phone], "--inset-bottom": [shellPages, phone, asked], "scroll-padding-block": [shellPages], "scrollbar-gutter": [shellPages] };
  for (const [property, want] of Object.entries(wantByProperty)) {
    // A menu and a dialog's body keep room for a focus ring in what they scroll.
    assert.deepEqual(setters(property).filter((selector) => property !== "scroll-padding-block" || selector.startsWith("html")), want, property);
  }
  const measuring = rules.filter(({ path, cssText }) => path !== "ui/shell.css" && path !== "pages/help.css" && /var\(--(island|phone|ask-bar)-/.test(cssText)).map(({ selectorText }) => selectorText);
  assert.deepEqual([...new Set(measuring)], [shellPages, signedOut, phone, asked, ".app-ask-bar", ".app-palette", ".app-phone-foot"], "whoever else needs a bar's height goes by what it covers");
});

test("every page is as wide as the window, and its running text has one width", () => {
  const pages = rules.filter(({ selectorText }) => /\.app-(content|conversation-page)$/.test(selectorText));
  assert.ok(pages.length > 0);
  assert.deepEqual(pages.filter(({ declarations }) => "max-width" in declarations || (declarations.width ?? "100%") !== "100%"), []);
  assert.deepEqual(setters("--text-width"), [":root"]);
  assert.deepEqual(rules.filter(({ selectorText }) => /^:where\(\.app-content.*\) :where\(p, dd\)$/.test(selectorText)).map(({ declarations }) => declarations["max-width"]), ["var(--text-width)"]);
});

test("what stays in the window as the page scrolls goes by what the shell covers", () => {
  const staying = rules.filter(({ declarations }) => declarations.position === "sticky" && "top" in declarations);
  assert.ok(staying.length > 0);
  // At 0 is what sticks in a part that scrolls by itself, as the activity does but where the page scrolls it.
  assert.deepEqual(rules.filter(({ declarations }) => "--activity-top" in declarations).map(({ declarations }) => declarations["--activity-top"]), ["var(--inset-top)"]);
  assert.deepEqual(staying.filter(({ declarations: { top } }) => top !== "0" && top !== "var(--activity-top, 0px)" && !/^(calc\()?var\(--inset-top\)/.test(top)).map(({ selectorText }) => selectorText), []);
});

// A sticky part moves with the page as far as a browser that brings its focused control into view can tell.
test("the focus moving into the shell leaves the page where it is", async (t) => {
  for (const selector of [".app-skip", ".island, .phone-header", ".app-ask-bar", ".app-palette", ".app-phone-foot", ".app-conversation"]) {
    await t.test(selector, () => {
      const positions = rules.filter(({ selectorText, declarations }) => selectorText === selector && "position" in declarations).map(({ declarations }) => declarations.position);
      assert.deepEqual(positions, ["fixed"]);
    });
  }
});

test("an issue's side panel stands clear of what the shell covers, above and below", () => {
  const [side, overPage, onPhone] = rules.filter(({ path, selectorText }) => path === "pages/org/issues.css" && selectorText === ".issue-side").map(({ declarations }) => declarations);
  assert.deepEqual([side.top, side.bottom], ["var(--inset-top)", "var(--inset-bottom)"]);
  assert.deepEqual([overPage.top, overPage.bottom], ["calc(var(--inset-top) + var(--space-8))", "calc(var(--inset-bottom) + var(--space-10))"]);
  assert.equal(onPhone.inset, "var(--inset-top) 0 var(--inset-bottom)");
});

// What is fixed takes no room by itself.
test("the page leaves the conversation its room beside it on a screen, and none on paper or once a narrow window has it over the page", () => {
  const roomMaking = blocksOf(sourceOf("lib/shell.css")).filter((block) => /:not\(\[hidden\]\)\)[^{]*\{ padding-right/.test(block));
  assert.deepEqual(roomMaking, [
    "@media screen { .app-body:has(> .app-conversation-beside:not([hidden])) > .app-content { padding-right: calc(var(--app-content-padding) + var(--conversation-width) + var(--space-40)); } }"]);
  assert.equal(rules.find(({ selectorText }) => selectorText === ".app-conversation").declarations.width, "var(--conversation-width)");
});

test("what is over the page isn't on its print", () => {
  const unprinted = ["ui/shell.css", "lib/shell.css"].flatMap((path) => blocksOf(sourceOf(path))).filter((block) => block.startsWith("@media print"))
    .flatMap((block) => rulesOf(block.slice(block.indexOf("{") + 1, -1))).filter(({ declarations }) => declarations.display === "none").flatMap(({ selectorText }) => selectorText.split(", "));
  assert.deepEqual(unprinted, [".island", ".phone-header", ".app-ask-bar", ".app-palette", ".app-phone-foot", ".app-conversation:not(.app-conversation-page)", ".app-popover"]);
});

// printed are the rules for paper alone.
const printed = sheets.flatMap((path) => blocksOf(sourceOf(path))).filter((block) => block.startsWith("@media print")).flatMap((block) => rulesOf(block.slice(block.indexOf("{") + 1, -1)));

test("paper keeps no room for the shell", () => {
  assert.equal(printed.find(({ selectorText }) => selectorText === ".app-body").declarations["padding-block"], "0");
});

test("what scrolls on a screen is whole on paper", () => {
  const whole = printed.filter(({ declarations }) => declarations.overflow === "visible").flatMap(({ selectorText }) => selectorText.split(", "));
  assert.deepEqual(whole.sort(), [".code-lines", ".columns-of-stops", ".diff-lines", ".document-table", ".issue-side", ".issues-board", ".issues-board-canvas", ".line-of-stops-medium > ol", ".message-body pre", ".message-body table", ".table", ".terminal-answer", ":where(.document) pre"]);
});

test("a board is as high on paper as its cards, wherever a screen gives it a height", () => {
  const heights = (these) => these.filter(({ selectorText, declarations }) => selectorText.endsWith(":has(.issues-board)") && "height" in declarations).map(({ selectorText, declarations }) => [selectorText, declarations.height]);
  const onPaper = heights(printed), onScreen = heights(rules).filter(([, height]) => height !== "auto");
  assert.ok(onScreen.length > 0);
  assert.deepEqual(onPaper, onScreen.map(([selector]) => [selector, "auto"]));
});

test("an issue's side panel, which floats over the ground, lies over nothing on paper", () => {
  assert.equal(printed.find(({ selectorText }) => selectorText === ".issue-side").declarations.position, "static");
});

// A sheet of A4 is 718px wide between its margins: a phone's width, but no phone.
test("paper is laid out as a wide window, whatever its width: a phone's rules are a screen's alone", () => {
  const phones = sheets.flatMap((path) => blocksOf(sourceOf(path)).filter((block) => Number(/^@media[^{]*\(max-width: (\d+)px\)/.exec(block)?.[1]) < 768).map((block) => path + ": " + block.slice(0, block.indexOf("{")).trim()));
  assert.ok(phones.length > 0);
  assert.deepEqual(phones.filter((phone) => !phone.includes("@media screen and ")), []);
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
  assert.deepEqual(opaque.map(({ selectorText, declarations }) => [selectorText, declarations]), [[".island, .phone-header, .phone-bar, .phone-actions", { background: "var(--color-bg-surface)", "backdrop-filter": "none" }]]);
});
