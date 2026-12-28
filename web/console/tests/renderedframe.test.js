// Tests of the tokens a rendered document's frame gets from the page (lib/markdown.js renderedFrame): each one that its
// style or its markup draws with, since the frame has none of the page's own. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// The image's build adds the Console's DOMPurify, so a test run has none, and a frame uses none.
registerHooks({ resolve: (specifier, context, next) => specifier.endsWith("/vendor/mdx/dompurify.js")
  ? { url: "data:text/javascript,export default {}", shortCircuit: true } : next(specifier, context) });

// element is as much of a DOM element as a frame uses.
const element = () => ({ attributes: {}, dataset: {}, style: {}, append() {}, addEventListener() {}, setAttribute(k, v) { this.attributes[k] = v; } });
globalThis.document = { getElementById: () => null, createElement: element, addEventListener() {}, querySelectorAll: () => [], styleSheets: [], documentElement: element(), body: element() };
globalThis.window = globalThis;
globalThis.location = { href: "http://console.test/", origin: "http://console.test", pathname: "/", search: "", hash: "" };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
globalThis.ResizeObserver = class { observe() {} };
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
globalThis.getComputedStyle = () => ({ getPropertyValue: (name) => name === "--unset" ? "" : "the page's " + name, colorScheme: "light" });
const { renderedFrame } = await import("../public/assets/lib/markdown.js");

test("a rendered document's frame defines the tokens it draws with", async (t) => {
  const cases = [
    { name: "one its own style names", html: "<p>Hi</p>", token: "--color-fg-default", defined: true },
    { name: "one the style it is given names", html: "<p>Hi</p>", style: ".ramp{color:var(--color-fg-subtle)}", token: "--color-fg-subtle", defined: true },
    { name: "one only its markup names", html: '<span style="background:var(--gray-25)"></span>', token: "--gray-25", defined: true },
    { name: "one it doesn't name", html: "<p>Hi</p>", token: "--gray-25", defined: false },
    { name: "one the page has no value for", html: '<span style="background:var(--unset,red)"></span>', token: "--unset", defined: false },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const tokens = renderedFrame(c.html, c.style).attributes.srcdoc.match(/<style id="tokens">(.*?)<\/style>/)[1];
      assert.equal(tokens.includes(c.token + ":"), c.defined);
      assert.equal(tokens.includes(c.token + ":the page's " + c.token + ";"), c.defined);
    });
  }
});
