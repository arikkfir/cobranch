// Tests of lib/codemarks.js, which marks inline code in a Markdown text box from a backdrop that holds the same text.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { markCode } from "../public/assets/lib/codemarks.js";

globalThis.HTMLTextAreaElement = class { get value() { return this.typed; } set value(words) { this.typed = words; } };
globalThis.requestAnimationFrame = (draw) => draw();
globalThis.getComputedStyle = () => ({ borderLeftWidth: "1px", borderRightWidth: "1px" });

// The browser rounds a width it tells, and a line of the marks that wraps before the text's puts them under other words.
test("the marks end where the text box does, or at its scrollbar, without a width of their own", () => {
  for (const [clientWidth, right] of [[90, "0px"], [75, "15px"]]) {
    const text = Object.assign(h("textarea"), { typed: "Its `value`", offsetWidth: 92, clientWidth });
    Object.defineProperty(text, "classList", { value: { add() {} } });
    const box = markCode(text);
    document.body.replaceChildren(box);
    text.dispatchEvent(new Event("input"));
    const [marks] = box.children;
    assert.deepEqual([marks.style.right, marks.style.width, marks.querySelector(".code-marks-span").textContent], [right, undefined, "`value`"]);
  }
});
