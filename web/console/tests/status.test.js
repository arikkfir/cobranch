// Tests of how a status shows (lib/ui/status.js): the markup of a status word and of a pill, in every tone. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { pill, statusWord } from "../public/assets/lib/ui/status.js";

const checkGlyph = icon("check").outerHTML;

for (const { name, drawn, markup } of [
  ...["neutral", "info", "success", "warning", "danger", "ai"].map((tone) => (
    { name: `a ${tone} status word`, drawn: statusWord(tone, "Live"), markup: `<span class="badge-quiet tone-${tone}">Live</span>` })),
  { name: "a status word that says more", drawn: statusWord("warning", "Can't start", "Queued: no runner"),
    markup: `<span class="badge-quiet tone-warning" title="Queued: no runner">Can't start</span>` },
  { name: "a status word whose reason is empty", drawn: statusWord("danger", "Failed", ""), markup: `<span class="badge-quiet tone-danger">Failed</span>` },
  { name: "a status word that holds a link", drawn: statusWord("neutral", ["at ", h("a", { href: "/c/1" }, "1f3c")]),
    markup: `<span class="badge-quiet tone-neutral">at <a href="/c/1">1f3c</a></span>` },
  ...["neutral", "info", "success", "warning", "danger", "ai", "inverse"].map((tone) => (
    { name: `a pill, ${tone}`, drawn: pill(tone, "check", "Passed"), markup: `<span class="badge tone-${tone}">${checkGlyph}Passed</span>` })),
  { name: "a pill that says more", drawn: pill("success", "check", "Passed", "Succeeded"),
    markup: `<span class="badge tone-success" title="Succeeded">${checkGlyph}Passed</span>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

test("a pill's icon is hidden from assistive technology, so its name is its word", () => {
  const [glyph] = pill("success", "check", "Passed").children;
  assert.equal(glyph.getAttribute("aria-hidden"), "true");
});
