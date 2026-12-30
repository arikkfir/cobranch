// Tests of lib/codemarks.js, which marks inline code in a Markdown text box from a backdrop that holds the same text.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { markCode } from "../public/assets/lib/codemarks.js";
import { rulesOf, sourceOf } from "./support/stylesheet.js";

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

test("boxes drawn in one frame are all read before any is written, so that the page's styles are worked out once", async (t) => {
  const frames = [], observers = [], steps = [], globals = { requestAnimationFrame, getComputedStyle, ResizeObserver: globalThis.ResizeObserver };
  t.after(() => Object.assign(globalThis, globals));
  Object.assign(globalThis, {
    requestAnimationFrame: (draw) => frames.push(draw),
    getComputedStyle: (text) => { steps.push("read " + text.typed); return {}; },
    ResizeObserver: class { constructor(resized) { observers.push(resized); } observe() {} },
  });
  const drawFrame = () => { for (const draw of frames.splice(0)) draw(); };
  document.body.replaceChildren(...["one", "two"].map((typed) => {
    const text = Object.assign(h("textarea"), { typed });
    Object.defineProperty(text, "classList", { value: { add() {} } });
    const box = markCode(text), [marks] = box.children, { replaceChildren } = marks;
    marks.replaceChildren = (...nodes) => { steps.push("write " + typed); replaceChildren.apply(marks, nodes); };
    return box;
  }));
  const cases = [
    { name: "once they are on the page", change() {} },
    { name: "once their sizes changed", change: () => { for (const resized of observers) resized(); } },
    { name: "once a size changed twice before the frame", change: () => { for (const resized of [...observers, ...observers]) resized(); } },
  ];
  for (const { name, change } of cases) {
    await t.test(name, () => {
      change();
      drawFrame();
      assert.deepEqual(steps.splice(0), ["read one", "read two", "write one", "write two"]);
    });
  }
});

// drawnWith is value with each var() in place of what properties hold, or its fallback, as a browser reads it: nothing
// when it names one that has neither.
function drawnWith(value, properties) {
  for (let read = ""; read !== value; ) {
    read = value;
    value = read.replace(/var\((--[\w-]+)(?:, ([^()]*))?\)/, (_, name, fallback = "unset") => properties[name] ?? fallback);
  }
  return value.includes("unset") ? undefined : value;
}

test("drawnWith", async (t) => {
  const cases = [
    { name: "a property", value: "var(--ink)", want: "black" },
    { name: "a property without a value", value: "var(--paper)", want: undefined },
    { name: "a fallback", value: "var(--paper, var(--ink))", want: "black" },
    { name: "a fallback nobody needs", value: "var(--ink, var(--paper))", want: "black" },
    { name: "one of two without a value", value: "linear-gradient(var(--ink) 0 0), var(--paper)", want: undefined },
  ];
  for (const { name, value, want } of cases) await t.test(name, () => assert.equal(drawnWith(value, { "--ink": "black" }), want));
});

test("inline code shows in a Text area, whatever ground that stands on", async (t) => {
  const rules = rulesOf(sourceOf("components.css"));
  const cases = [
    { name: "a card", properties: {}, box: "sunken", mark: "surface" },
    { name: "a tinted ground, such as that of a message being edited", properties: { "--fill-bg": "surface" }, box: "surface", mark: "sunken" },
  ];
  for (const { name, properties, box, mark } of cases) {
    // topOf is the topmost colour of what selector's rule fills an element with.
    const topOf = (selector) => {
      const drawn = { "--color-bg-sunken": "sunken", "--color-bg-surface": "surface", ...properties };
      const { background, ...declared } = rules.find((rule) => rule.selectorText === selector).declarations;
      for (const [property, value] of Object.entries(declared)) if (property.startsWith("--")) drawn[property] = drawnWith(value, drawn);
      return drawnWith(background, drawn)?.match(/sunken|surface/)?.[0];
    };
    await t.test(name, () => assert.deepEqual([topOf(".code-marks-box:has(> .text-area)"), topOf(".code-marks:has(+ .text-area) > .code-marks-span")], [box, mark]));
  }
});
