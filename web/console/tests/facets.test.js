// Tests of the row of Facets in ui/actions.css: on a phone it scrolls sideways when its Facets don't fit, and never up or
// down, so a wheel turned with the pointer on a page's sections scrolls the page; and the one that shows stands out in
// forced colours. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blocksOf, rulesOf, sourceOf } from "./support/stylesheet.js";

const blocks = blocksOf(sourceOf("ui/actions.css"));
// rowIn is what the rules of a block of the stylesheet, or of all those that hold everywhere, say of the row.
const rowIn = (css) => Object.assign({}, ...rulesOf(css).filter(({ selectorText }) => selectorText === ".facets").map(({ declarations }) => declarations));
const everywhere = rowIn(blocks.filter((block) => !block.startsWith("@")).join("\n"));
const onPhone = rowIn(blocks.filter((block) => block.startsWith("@media screen and (max-width: 767px)")).map((block) => block.slice(block.indexOf("{") + 1, -1)).join("\n"));

test("the Facets that don't fit go on to another line", () => assert.equal(everywhere["flex-wrap"], "wrap"));

test("on a phone a row of Facets scrolls sideways and never up or down", () => {
  assert.equal(onPhone["flex-wrap"], "nowrap");
  assert.equal(onPhone["overflow-x"], "auto", "a row whose Facets don't fit no longer scrolls sideways");
  // A box that scrolls sideways scrolls up and down too unless it says otherwise, so it would take the wheel from the page.
  assert.match(onPhone["overflow-y"] ?? "", /^(hidden|clip)$/, "the row scrolls up and down, taking the wheel from the page");
});

test("the row keeps the 4px of a focus ring around its Facets, which its scroll would cut", () => {
  assert.deepEqual([everywhere.padding, everywhere.margin, onPhone["scroll-padding-inline"]], ["var(--space-4)", "calc(-1 * var(--space-4))", "var(--space-4)"]);
});

test("the Facet that shows stands out for whoever set colours of their own", () => {
  const forced = blocks.filter((block) => block.startsWith("@media (forced-colors: active)")).join("\n");
  const [rule] = rulesOf(forced.slice(forced.indexOf("{") + 1, -1)).filter(({ selectorText }) => selectorText.includes(".facet") && selectorText.includes("[aria-current]"));
  assert.deepEqual([rule?.declarations["--action-ground"], rule?.declarations.color], ["Highlight", "HighlightText"]);
});
