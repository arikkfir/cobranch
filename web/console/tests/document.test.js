// Tests of written documents: the frame that holds one, its tables and its diagrams (lib/ui/document.js), and the rules
// of theirs that a frame takes from the page (ui/document.css). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import "./support/dom.js";
import { blocksOf, rulesOf, sourceOf } from "./support/stylesheet.js";

const sheet = rulesOf(sourceOf("ui/document.css"));
// The page has the documents' sheet, rules of other components' and a sheet of another origin, which gives none.
const styleRule = (selectorText, declaration) => ({ selectorText, cssText: `${selectorText} { ${declaration} }` });
const media = (mediaText, rule) => ({ media: { mediaText }, cssRules: [rule], cssText: `@media ${mediaText} { ${rule.cssText} }` });
const keyframes = (name) => ({ name, cssRules: [{ keyText: "100%", cssText: "100% { rotate: 360deg; }" }], cssText: `@keyframes ${name} { 100% { rotate: 360deg; } }` });
const spinning = styleRule(".icon-spin svg", "animation: none"), button = styleRule(".button .icon", "color: inherit"), card = styleRule(".card-title", "margin: 0");
// A component's rule may list its class after another's, in :is() too; a class that only ends a selector is another component's part.
const listed = [styleRule(".menu-item, .facet:hover", "color: inherit"), styleRule(":is(.menu-item, .facet, .checkbox > input):focus-visible", "outline: none")];
const inside = [styleRule(".menu .facet", "margin: 0"), styleRule(".menu-item:is(.facet, .card)", "margin: 0"), styleRule(".menu-item .icon, .field .tag", "margin: 0")];
const mentionRules = rulesOf(sourceOf("ui/conversation.css")).filter(({ selectorText }) => selectorText.startsWith(".mention"));
const stepRules = rulesOf(sourceOf("ui/data.css")).filter(({ selectorText }) => selectorText.startsWith(".steps"));
const lessMotion = media("(prefers-reduced-motion: reduce)", spinning), onPaper = media("print", styleRule(".facets", "flex-wrap: wrap"));
const ownColours = media("(forced-colors: active)", styleRule(".facet[aria-selected]", "color: HighlightText"));
const otherRules = [button, ...inside, keyframes("terminal-cursor"), media("(prefers-reduced-motion: reduce)", button), media("print", button), media("(max-width: 768px)", card), { cssText: "@font-face {}" }];
document.styleSheets.push({ cssRules: [...sheet, ...mentionRules, ...stepRules, card, ...listed, keyframes("icon-spin"), lessMotion, onPaper, ownColours, ...otherRules] }, { get cssRules() { throw new Error("another origin's"); } });
globalThis.getComputedStyle = () => ({ getPropertyValue: (name) => (name === "--unset" ? "" : "the page's " + name), colorScheme: "dark" });
const { diagram, diagramDialog, diagramError, diagramRenderer, documentFrame, documentTables, documentTitles, drawInTheme, markShrunk, markWideTables } = await import("../public/assets/lib/ui/document.js");
const { h } = await import("../public/assets/lib/dom.js");

test("documentFrame", async (t) => {
  const cases = [
    { name: "a document", options: {}, title: "Rendered document", body: "document" },
    { name: "one on the canvas", options: { onCanvas: true }, title: "Rendered document", body: "document document-on-canvas" },
    { name: "one among a panel's words", options: { onCanvas: true, compact: true }, title: "Rendered document", body: "document document-on-canvas document-compact" },
    { name: "one with a change's marks", options: { change: true }, title: "Rendered document", body: "document document-change" },
    { name: "a changed one, before the change", options: { change: true, side: "old" }, title: "Rendered document, before", body: "document document-change document-old" },
    { name: "a changed one, after the change", options: { change: true, side: "new" }, title: "Rendered document, after", body: "document document-change document-new" },
    { name: "one that its caller names", options: { title: "Diagram at full size" }, title: "Diagram at full size", body: "document" },
    { name: "one whose caller has no name for it", options: { title: undefined, style: undefined }, title: "Rendered document", body: "document" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const frame = documentFrame("<p>Hi</p>", c.options), source = frame.getAttribute("srcdoc");
      assert.deepEqual([frame.tagName, frame.className, frame.getAttribute("title")], ["IFRAME", c.options.change ? "document-frame document-frame-change" : "document-frame", c.title]);
      assert.ok(source.endsWith(`<body class="${c.body}"><p>Hi</p>`), source.slice(-120));
    });
  }
});

test("a document's frame runs nothing, and loads only images and the Console's typefaces", () => {
  const frame = documentFrame("<p>Hi</p>"), source = frame.getAttribute("srcdoc");
  assert.equal(frame.getAttribute("sandbox"), "allow-same-origin");
  assert.match(source, /^<!doctype html><html data-theme="dark"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src \* data:; style-src 'unsafe-inline' [^;]+; font-src [^;"]+">/);
});

test("a document draws with the rules of the page around it, then with its own", () => {
  assert.deepEqual(mentionRules.map(({ selectorText }) => selectorText), [".mention.mention", ".mention.mention-agent", ".mention:focus-visible"]);
  assert.ok(stepRules.length);
  const style = "h1{color:var(--ink)}", source = documentFrame("<p>Hi</p>", { style }).getAttribute("srcdoc");
  for (const { cssText } of [...sheet, ...mentionRules, ...stepRules, card, ...listed, keyframes("icon-spin"), lessMotion, onPaper, ownColours]) assert.ok(source.includes(cssText), cssText);
  for (const { cssText } of otherRules) assert.ok(!source.includes(cssText), cssText);
  assert.ok(source.indexOf(style) > source.indexOf(sheet.at(-1).cssText));
});

test("a document's frame defines the tokens it draws with", async (t) => {
  const cases = [
    { name: "one the page's rules name", html: "<p>Hi</p>", token: "--color-fg-default", defined: true },
    { name: "one its own style names", html: "<p>Hi</p>", style: ".ramp{color:var(--gray-300)}", token: "--gray-300", defined: true },
    { name: "one only its markup names", html: '<span style="background:var(--gray-25)"></span>', token: "--gray-25", defined: true },
    { name: "one it doesn't name", html: "<p>Hi</p>", token: "--gray-25", defined: false },
    { name: "one the page has no value for", html: '<span style="background:var(--unset,red)"></span>', token: "--unset", defined: false },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const tokens = documentFrame(c.html, { style: c.style }).getAttribute("srcdoc").match(/<style id="tokens">(.*?)<\/style>/)[1];
      assert.equal(tokens.includes(c.token + ":"), c.defined);
      assert.equal(tokens.includes(c.token + ":the page's " + c.token + ";"), c.defined);
    });
  }
});

test("drawInTheme gives a loaded document the page's tokens and theme as they are now", () => {
  const frame = documentFrame("<p>Hi</p>"), tokens = h("style"), root = h("html");
  frame.contentDocument = { getElementById: (id) => (id === "tokens" ? tokens : null), documentElement: root };
  document.documentElement.dataset.theme = "light";
  drawInTheme(frame);
  delete document.documentElement.dataset.theme;
  assert.equal(root.dataset.theme, "light");
  assert.match(tokens.textContent, /^:root\{.*--color-fg-default:the page's --color-fg-default;.*color-scheme:dark\}$/);
});

test("documentTables gives each table a box to scroll in, which takes the marks of a table that a change added or removed", () => {
  const doc = h("body", {}, h("p", {}, "Paths"), h("table", { class: "md-added" }, h("tr", {}, h("td", {}, "web"))), h("table", {}, h("tr", { class: "md-removed" })));
  documentTables(doc);
  assert.equal(doc.innerHTML, '<p>Paths</p><div class="document-table md-added"><table><tr><td>web</td></tr></table></div><div class="document-table"><table><tr class="md-removed"></tr></table></div>');
});

test("markWideTables marks the tables that are wider than their box, as it is now", () => {
  const doc = h("body", {}, h("table"), h("table"));
  documentTables(doc);
  const [wide, fits] = doc.querySelectorAll(".document-table"), marked = () => [wide, fits].map((box) => box.matches(".document-table-wide"));
  Object.assign(wide, { scrollWidth: 1100, clientWidth: 718 });
  Object.assign(fits, { scrollWidth: 718, clientWidth: 718 });
  markWideTables(doc);
  assert.deepEqual(marked(), [true, false]);
  wide.clientWidth = 1200;
  markWideTables(doc);
  assert.deepEqual(marked(), [false, false]);
});

test("a diagram, and the line that says why one can't be drawn", () => {
  assert.equal(diagram(h("svg")).outerHTML, '<figure class="diagram"><svg></svg></figure>');
  assert.equal(diagram(h("svg"), ["md-removed"]).outerHTML, '<figure class="diagram md-removed"><svg></svg></figure>');
  assert.equal(diagramError("parse error on line 2").outerHTML, '<p class="diagram-error">This diagram can\'t be drawn: parse error on line 2.</p>');
});

test("the frame Mermaid draws in runs script alone, and no one reaches it", () => {
  assert.equal(diagramRenderer("<p>Hi").outerHTML, '<iframe class="diagram-renderer" sandbox="allow-scripts" aria-hidden="true" tabindex="-1" srcdoc="&lt;p>Hi"></iframe>');
});

test("markShrunk makes a diagram a button while it is narrower than its drawing", () => {
  const figure = Object.assign(diagram(h("svg")), { clientWidth: 800 });
  markShrunk(figure, 1512);
  assert.deepEqual([figure.className, figure.tabIndex, figure.getAttribute("role"), figure.getAttribute("aria-label")], ["diagram diagram-shrunk", 0, "button", "Diagram. Open it at full size"]);
  markShrunk(figure, 800);
  assert.deepEqual([figure.className, figure.getAttribute("role"), figure.getAttribute("aria-label")], ["diagram", null, null]);
});

test("diagramDialog is named after its frame, and closes on a click outside its panel alone", () => {
  let closedCount = 0;
  const frame = documentFrame("", { title: "Diagram at full size" }), dialog = diagramDialog(frame, 640, () => closedCount++);
  assert.deepEqual([dialog.tagName, dialog.className, dialog.getAttribute("aria-label")], ["DIALOG", "dialog dialog-full-size", "Diagram at full size"]);
  assert.equal(frame.style.getPropertyValue("--document-width"), "640px");
  dialog.showModal();
  const click = (target) => { for (const type of ["pointerdown", "click"]) dialog.dispatchEvent({ type, target }); };
  click(dialog.firstChild);
  assert.equal(closedCount, 0);
  click(dialog);
  assert.equal(closedCount, 1);
});

test("Escape closes a diagram at full size, whether the panel or the drawing in it has the focus", async (t) => {
  for (const { name, key, closed } of [{ name: "Escape", key: "Escape", closed: true }, { name: "another key", key: "ArrowDown", closed: false }]) {
    await t.test(name, () => {
      let onclosed = false;
      const frame = documentFrame(""), dialog = diagramDialog(frame, 640, () => { onclosed = true; });
      assert.deepEqual(["tabindex", "autofocus"].map((attribute) => dialog.firstChild.getAttribute(attribute)), ["-1", ""]);
      dialog.showModal();
      frame.contentDocument = new EventTarget();
      frame.dispatchEvent({ type: "load" });
      frame.contentDocument.dispatchEvent(Object.assign(new Event("keydown"), { key }));
      assert.equal(onclosed, closed);
    });
  }
});

test("a side's frame is named after it", () => assert.deepEqual(Object.keys(documentTitles), ["", "old", "new"]));

// partsOf are the properties that set a part of what property, a shorthand, sets.
const partsOf = { font: /^(font-|line-height$)/, background: /^background-/, margin: /^margin-/, padding: /^padding-/, "border-radius": /^border-.*-radius$/, outline: /^outline-(color|style|width)$/ };

test("every rule a document draws with can be taken from the page", async (t) => {
  // A frame takes the rules at the top of a sheet, and those for paper, so one inside another at-rule or another rule would
  // stay behind.
  await t.test("each stands by itself", () => {
    const blocks = [...blocksOf(sourceOf("ui/document.css")), ...blocksOf(sourceOf("ui/conversation.css")).filter((block) => block.includes(".mention")), ...blocksOf(sourceOf("ui/data.css")).filter((block) => block.includes(".steps"))];
    for (const block of blocks) assert.match(block, /^([^@{}]+\{[^{}]*\}|@media print \{([^@{}]+\{[^{}]*\})+\s*\})$/);
  });
  // A browser writes a rule without a shorthand's var() when the rule sets a part of the shorthand again.
  await t.test("none sets a shorthand from a token and a part of it again", () => {
    for (const { selectorText, declarations } of [...sheet, ...mentionRules, ...stepRules]) {
      for (const [property, part] of Object.entries(partsOf)) {
        if (declarations[property]?.includes("var(")) assert.deepEqual(Object.keys(declarations).filter((name) => part.test(name)), [], selectorText);
      }
    }
  });
  await t.test("each draws with tokens alone", () => {
    for (const { selectorText, declarations } of sheet) assert.doesNotMatch(Object.values(declarations).join(" ").replace(/url\("[^"]*"\)/g, ""), /#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(/i, selectorText);
  });
});

// The API writes the box, so no builder draws it.
test("a task's box in a document and in a message looks as a Checkbox does", async (t) => {
  const forms = rulesOf(sourceOf("ui/forms.css"));
  const declared = (rules, selector, property) => rules.filter((rule) => rule.selectorText === selector && rule.declarations[property]).map((rule) => rule.declarations[property]).at(-1);
  const box = ':where(.document, .message-body) li input[type="checkbox"]';
  const cases = [
    { name: "its outline", property: "border", selector: box, checkboxSelector: ".checkbox, .radio, .switch" },
    { name: "its corners", property: "border-radius", selector: box, checkboxSelector: ".checkbox" },
    { name: "its check", property: "mask", selector: box + ":checked::before", checkboxSelector: ".checkbox:checked::before" },
    { name: "its check's colour", property: "background", selector: box + ":checked::before", checkboxSelector: ".checkbox:checked::before" },
  ];
  for (const { name, property, selector, checkboxSelector } of cases) {
    await t.test(name, () => {
      const look = declared(forms, checkboxSelector, property);
      assert.ok(look);
      assert.equal(declared(sheet, selector, property), look);
    });
  }
});

test("every mark that the API writes has its look", async (t) => {
  const written = ["diff", "diff_fold"].flatMap((file) => [...readFileSync(new URL(`../../../internal/adapters/markdown/${file}.go`, import.meta.url), "utf8").matchAll(/^\s*(?:const )?class\w+\s*= "(md-[a-z]+)"/gm)].map(([, name]) => name));
  assert.deepEqual(written, ["md-added", "md-removed", "md-changed", "md-fold"]);
  // lookOf is what the rules of selector declare together.
  const lookOf = (selector) => Object.assign({}, ...sheet.filter(({ selectorText }) => selectorText.split(/,\s*(?![^(]*\))/).includes(selector)).map(({ declarations }) => declarations));
  const tones = (tone, tint) => ({ "--mark-fg": `var(--color-status-${tone}-fg)`, "--mark-bg": tint });
  const cases = [
    { name: "what a change added is on green", selector: ".md-added", look: tones("success", "var(--color-status-success-bg)") },
    { name: "an added word is not underlined, as a browser's ins is", selector: "ins.md-added", look: { "text-decoration": "none" } },
    { name: "what a change removed is on red, struck through", selector: ".md-removed", look: { ...tones("danger", "var(--color-status-danger-bg)"), "text-decoration": "line-through" } },
    { name: "a block changed inside has the bar alone", selector: ".md-changed", look: tones("info", "transparent") },
    { name: "a link whose address changed is on blue", selector: "a.md-changed", look: { "--mark-bg": "var(--color-status-info-bg)" } },
    { name: "the document before a change hides what it added", selector: ".document-old .md-added", look: { display: "none" } },
    { name: "the document after a change hides what it removed", selector: ".document-new .md-removed", look: { display: "none" } },
    { name: "a changed cell of a table is on its tint in two columns", selector: ":is(.document-old, .document-new) :is(td, th).md-changed", look: { background: "var(--mark-bg)" } },
    { name: "a changed code block shows its tint in two columns, not its own ground", selector: ":is(.document-old, .document-new) pre.md-changed", look: { background: "none" } },
    { name: "what didn't change folds to a row", selector: ".md-fold > summary", look: { display: "flex", cursor: "pointer" } },
  ];
  for (const { name, selector, look } of cases) {
    await t.test(name, () => {
      const declared = lookOf(selector);
      assert.deepEqual(Object.fromEntries(Object.keys(look).map((property) => [property, declared[property]])), look);
    });
  }
});
