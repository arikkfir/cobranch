// Tests of what the stylesheets promise of a document that scrolls under the shell (lib/shell.css): the shell says once
// what it covers of the window, no part of its frame scrolls or cuts what sticks to the window, and what is over the page
// stops it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { rulesOf, sourceOf } from "./support/stylesheet.js";

const sheets = readdirSync(new URL("../public/assets/", import.meta.url), { recursive: true }).filter((path) => path.endsWith(".css") && !/^(vendor|frames)\//.test(path));
const rules = sheets.flatMap((path) => rulesOf(sourceOf(path)).map((rule) => ({ path, ...rule })));
// setters are the selectors of the rules that set property, but for the catalogue's, whose specimens of the island stand in
// boxes in the window's place.
const setters = (property) => rules.filter(({ path, declarations }) => path !== "pages/help.css" && property in declarations).map(({ selectorText }) => selectorText);

test("the shell says once what it covers of the window, on its own pages alone", () => {
  const shellPages = ["html:has(> body.app-body-shell)"];
  for (const property of ["--inset-top", "--inset-bottom", "--sticky-top", "scroll-padding-block", "scrollbar-gutter"]) {
    // A menu and a dialog's body keep room for a focus ring in what they scroll.
    assert.deepEqual(setters(property).filter((selector) => property !== "scroll-padding-block" || selector.startsWith("html")), shellPages, property);
  }
  const measuring = rules.filter(({ cssText }) => cssText.includes("var(--topbar-height)")).map(({ selectorText }) => selectorText);
  assert.deepEqual(measuring, [...shellPages, ".app-main", ".app-topbar"], "whoever else needs the bar's height goes by what it covers");
});

test("what stays in the window as the page scrolls goes by what the shell covers", () => {
  const staying = rules.filter(({ declarations }) => declarations.position === "sticky" && "top" in declarations);
  assert.ok(staying.length > 0);
  // At 0 is what sticks in a part that scrolls by itself.
  assert.deepEqual(staying.filter(({ declarations: { top } }) => top !== "0" && !/^(calc\()?var\(--sticky-top\)/.test(top)).map(({ selectorText }) => selectorText), []);
});

// A sticky part moves with the page as far as a browser that brings its focused control into view can tell.
test("the focus moving into the shell leaves the page where it is", async (t) => {
  for (const selector of [".app-sidebar-slot", ".app-topbar", ".app-pane"]) {
    await t.test(selector, () => {
      const positions = rules.filter(({ selectorText, declarations }) => selectorText === selector && "position" in declarations).map(({ declarations }) => declarations.position);
      assert.deepEqual(positions, ["fixed"]);
    });
  }
});

// What is fixed takes no room by itself.
test("the page leaves the conversation its room beside it, and none once a narrow window has it over the page", () => {
  const room = rules.filter(({ selectorText }) => selectorText === ".app-body:has(> .app-pane:not([hidden]))").map(({ declarations }) => declarations["padding-right"]);
  assert.deepEqual(room, ["var(--pane-width)", "0"]);
  assert.equal(rules.find(({ selectorText }) => selectorText === ".app-pane").declarations.width, "var(--pane-width)");
});

test("nothing of the shell's frame scrolls, or is as high as the window at most", () => {
  const frame = ["body.app-body-shell", ".app", ".app-main", ".app-body", ".app-content"];
  const found = rules.filter(({ selectorText, declarations }) => frame.includes(selectorText) && Object.keys(declarations).some((name) => /^(overflow.*|height|max-height|contain|transform)$/.test(name)));
  assert.deepEqual(found.map(({ cssText }) => cssText), []);
});

test("the page stands still behind what covers it", async (t) => {
  const cases = [
    { name: "a dialog, but not one drawn in the page as the catalogue draws them", selector: "html:has(dialog:modal)" },
    { name: "the sidebar that slides in on a phone", selector: "html:has(.app.app-sidebar-open)" },
  ];
  for (const { name, selector } of cases) {
    await t.test(name, () => assert.equal(rules.find(({ selectorText }) => selectorText === selector)?.declarations.overflow, "hidden"));
  }
});

test("what scrolls beside or over the page doesn't scroll the page at its end", async (t) => {
  for (const selector of [".app-sidebar", ".app-popover", ".conversation-messages"]) {
    await t.test(selector, () => assert.equal(rules.find(({ selectorText }) => selectorText === selector).declarations["overscroll-behavior"], "contain"));
  }
});
