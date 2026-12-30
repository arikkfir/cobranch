// Tests that a change reads: what a diff and a changed document write on a tint passes WCAG AA on it, light and dark,
// whatever ground the tint is laid on, and each tint tells what happened to what stands on it; that a code chip shows
// on whatever holds it; and that what lies over a page reads whatever is under it. The colours are those the stylesheets
// give, as tokens.css has them. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blocksOf, rulesOf, sourceOf } from "./support/stylesheet.js";

// light and dark are the tokens' values in each theme: :root's own, and those that the system's preference or the person's
// choice puts over them.
const light = {}, dark = {};
for (const { selectorText, declarations } of rulesOf(sourceOf("tokens.css"))) Object.assign(selectorText === ":root" ? light : dark, declarations);

// colour is what name, a custom property, is in theme, as red, green, blue and alpha.
function colour(name, theme) {
  let value = `var(${name})`;
  for (let reference; (reference = /^var\((--[\w-]+)\)$/.exec(value)); ) value = theme[reference[1]] ?? light[reference[1]];
  assert.match(value ?? "", /^#([0-9a-f]{2}){3,4}$/, name);
  const [red, green, blue, alpha = 255] = value.slice(1).match(/../g).map((channel) => parseInt(channel, 16));
  return [red, green, blue, alpha / 255];
}

// laidOn is a colour as it looks on an opaque ground.
const laidOn = ([red, green, blue, alpha], ground) => [red, green, blue].map((channel, i) => channel * alpha + ground[i] * (1 - alpha));

// contrast is the ratio of two opaque colours, as WCAG 2.2 defines it: 4.5 is what text of a line's size needs.
function contrast(...colours) {
  const luminances = colours.map((channels) => channels.map((channel) => channel / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0));
  return (Math.max(...luminances) + 0.05) / (Math.min(...luminances) + 0.05);
}

const sheets = { actions: rulesOf(sourceOf("ui/actions.css")), containers: rulesOf(sourceOf("ui/containers.css")), diff: rulesOf(sourceOf("ui/code.css")), document: rulesOf(sourceOf("ui/document.css")), overlay: rulesOf(sourceOf("ui/overlay.css")), shell: rulesOf(sourceOf("ui/shell.css")), askBar: rulesOf(sourceOf("ui/askbar.css")), palette: rulesOf(sourceOf("ui/palette.css")) };

// tokenOf is the token that a rule of sheet, by its selector, gives property, alone or in a gradient of nothing else; for
// one that inherits it, the token of around, the rule of what the element stands in.
function tokenOf(sheet, selector, property, around) {
  const value = sheets[sheet].find((rule) => rule.selectorText === selector && rule.declarations[property])?.declarations[property];
  assert.ok(value, selector + " sets " + property);
  return value === "inherit" ? tokenOf(...around) : /var\((--[\w-]+)\)/.exec(value)[1];
}

// The rules that tell a change, each as tokenOf takes it: a line's, by its kind, its changed words' and its sign's, and
// those of a line that was replaced, in two columns.
const line = (kind) => ["diff", `:is(.diff-line-${kind}, .diff-half-${kind})`, "background"];
const mark = (kind) => ["diff", `:is(.diff-line-${kind}, .diff-half-${kind}) .diff-change`, "background"];
const sign = (kind) => ["diff", `:is(.diff-line-${kind}, .diff-half-${kind}) > .diff-sign`, "color"];
const replaced = ["diff", ".diff-split-line-replaced > .diff-half", "background"];
// A document's: a block, words or a link that a change added, removed or changed; and in two columns a changed block, and
// its words on the side before the change and on the one after it.
const added = ["document", ".md-added", "--mark-bg"], removed = ["document", ".md-removed", "--mark-bg"], changed = ["document", "a.md-changed", "--mark-bg"];
const block = ["document", ":is(.document-old, .document-new) .md-changed", "--mark-bg"];
const wordsBefore = ["document", ".document-old .md-changed :is(.md-removed, .md-changed)", "--mark-bg"], wordsAfter = ["document", ".document-new .md-changed :is(.md-added, .md-changed)", "--mark-bg"];

test("light and dark are two themes", () => {
  for (const name of ["--color-bg-surface", "--color-fg-default", "--color-status-success-bg"]) assert.notDeepEqual(colour(name, light), colour(name, dark), name);
});

test("contrast", () => {
  assert.equal(contrast([0, 0, 0], [255, 255, 255]), 21);
  assert.equal(contrast([118, 118, 118], [255, 255, 255]).toFixed(2), "4.54");
  assert.deepEqual(laidOn([255, 0, 0, 0.5], [255, 255, 255]), [255, 127.5, 127.5]);
});

test("a change's tint tells what happened", async (t) => {
  const cases = [
    { name: "a removed line is red", rule: line("removed"), token: "--color-status-danger-bg" },
    { name: "an added line is green", rule: line("added"), token: "--color-status-success-bg" },
    { name: "a removed line's changed words are marked red", rule: mark("removed"), token: "--color-status-danger-mark" },
    { name: "an added line's changed words are marked green", rule: mark("added"), token: "--color-status-success-mark" },
    { name: "a replaced line is blue on both sides", rule: replaced, token: "--color-status-info-bg" },
    { name: "a document's changed block is blue on both sides", rule: block, token: "--color-status-info-bg" },
    { name: "a changed block's words are marked red before the change", rule: wordsBefore, token: "--color-status-danger-mark" },
    { name: "a changed block's words are marked green after the change", rule: wordsAfter, token: "--color-status-success-mark" },
  ];
  for (const { name, rule, token } of cases) await t.test(name, () => assert.equal(tokenOf(...rule), token));
});

test("a change's text passes AA on its line and on its mark", async (t) => {
  // A line's number stands on the card or a gap of it, never on a sunken ground.
  const number = ["diff", ".diff-number", "color"];
  const text = ["diff", ".diff-line, .diff-half", "color"], written = ["document", ":where(.document)", "color"], link = ["document", ":where(.document) a", "color"];
  const removedText = ["document", ".md-removed", "color"];
  // A marked link of a changed block in two columns has the colour of what it stands in: the document's, or its words'.
  const markedLink = (around) => ["document", ":is(.document-old, .document-new) .md-changed :is(a.md-changed, :is(.md-added, .md-removed) a)", "color", around];
  const cases = [
    { name: "an added line", text, tints: [line("added")] },
    { name: "an added line's changed words", text, tints: [line("added"), mark("added")] },
    { name: "an added line's sign", text: sign("added"), tints: [line("added")] },
    { name: "an added line's number", text: number, tints: [line("added")], grounds: ["surface", "canvas"] },
    { name: "a removed line", text, tints: [line("removed")] },
    { name: "a removed line's changed words", text, tints: [line("removed"), mark("removed")] },
    { name: "a removed line's sign", text: sign("removed"), tints: [line("removed")] },
    { name: "a removed line's number", text: number, tints: [line("removed")], grounds: ["surface", "canvas"] },
    { name: "a replaced line", text, tints: [replaced] },
    { name: "a replaced line's changed words, before", text, tints: [replaced, mark("removed")] },
    { name: "a replaced line's changed words, after", text, tints: [replaced, mark("added")] },
    { name: "a replaced line's sign, before", text: sign("removed"), tints: [replaced] },
    { name: "a replaced line's sign, after", text: sign("added"), tints: [replaced] },
    { name: "a replaced line's number", text: number, tints: [replaced], grounds: ["surface", "canvas"] },
    { name: "a document's added words", text: written, tints: [added] },
    { name: "an added link of a document", text: link, tints: [added] },
    { name: "a link of a document whose address changed", text: link, tints: [changed] },
    { name: "a document's removed words", text: removedText, tints: [removed] },
    { name: "a document's changed block in two columns", text: written, tints: [block] },
    { name: "a link of a document's changed block in two columns", text: link, tints: [block] },
    { name: "a changed block's words, before", text: removedText, tints: [block, wordsBefore] },
    { name: "a changed block's words, after", text: written, tints: [block, wordsAfter] },
    { name: "a changed block's link whose address changed, before", text: markedLink(written), tints: [block, wordsBefore] },
    { name: "a changed block's link whose address changed, after", text: markedLink(written), tints: [block, wordsAfter] },
    { name: "a link among a changed block's words, before", text: markedLink(removedText), tints: [block, wordsBefore] },
    { name: "a link among a changed block's words, after", text: markedLink(written), tints: [block, wordsAfter] },
  ];
  for (const c of cases) {
    for (const [themeName, theme] of Object.entries({ light, dark })) {
      for (const ground of c.grounds ?? ["surface", "canvas", "sunken"]) {
        await t.test(`${c.name}, ${themeName}, on the ${ground}`, () => {
          const tinted = c.tints.reduce((under, tint) => laidOn(colour(tokenOf(...tint), theme), under), colour("--color-bg-" + ground, theme));
          const ratio = contrast(laidOn(colour(tokenOf(...c.text), theme), tinted), tinted);
          assert.ok(ratio >= 4.5, "is " + ratio.toFixed(2) + " to 1");
        });
      }
    }
  }
});

test("a file's text passes AA on a line that was picked or brought, and a commit's on its stop, pointed at and picked", async (t) => {
  const lineGrounds = [null, ".code-line-picked", ".code-line-brought", ".code-line-commented"], stopGrounds = [null, ".commit-stop:has(> * > button:hover)", '.commit-stop:has(> * > button[aria-pressed="true"])'];
  const cases = [
    ...["comment", "string", "keyword"].map((kind) => ({ name: "a " + kind, text: ".code-" + kind, on: lineGrounds, grounds: ["surface"] })),
    ...["title", "by"].map((part) => ({ name: "a commit's " + part, text: ".commit-stop-" + part, on: stopGrounds, grounds: ["canvas"] })),
  ];
  for (const { name, text, on, grounds } of cases) {
    for (const [themeName, theme] of Object.entries({ light, dark })) {
      for (const ground of grounds) {
        await t.test(`${name}, ${themeName}`, () => {
          for (const holder of on) {
            const page = colour("--color-bg-" + ground, theme), under = holder ? laidOn(colour(tokenOf("diff", holder, "background"), theme), page) : page.slice(0, 3);
            const ratio = contrast(laidOn(colour(tokenOf("diff", text, "color"), theme), under), under);
            assert.ok(ratio >= 4.5, (holder ?? "at rest") + " is " + ratio.toFixed(2) + " to 1");
          }
        });
      }
    }
  }
});

test("a code chip shows on the ground of what holds it, light and dark", async (t) => {
  const cases = [...["neutral", "info", "success", "warning", "danger", "ai"].map((tone) => ({ name: `a notice in ${tone}`, holder: ".notice", ground: [".notice-" + tone, "--notice-ground"] })),
    ...[["a well", ".well"], ["a well in a notice", ".notice .well"], ["a row pointed at", '.list-row:hover, .list-row[data-held="hover"]'], ["a picked row", '.list-row[aria-current="true"]']]
      .map(([name, holder]) => ({ name, holder, ground: [holder, "background"] })),
    { name: "a card of a document that stands in one", sheet: "document", holder: ".document:not(.document-on-canvas) .card", ground: [".document:not(.document-on-canvas) .card", "background"] }];
  for (const { name, sheet = "containers", holder, ground } of cases) {
    await t.test(name, () => {
      for (const theme of [light, dark]) assert.notDeepEqual(colour(tokenOf(sheet, holder, "--fill-bg"), theme), colour(tokenOf(sheet, ...ground), theme));
    });
  }
});

test("what opens over a page lies on an opaque ground, so that nothing beneath it shows through", async (t) => {
  for (const holder of [".menu", ".popover", ".tooltip", ".dialog"]) {
    await t.test(holder, () => {
      for (const theme of [light, dark]) assert.equal(colour(tokenOf("overlay", holder, "background"), theme)[3], 1);
    });
  }
});

test("the text of what opens over a page passes AA, on a row pointed at or pressed too", async (t) => {
  const enabled = ':not([aria-disabled="true"])', veil = [`.menu-item:active${enabled}`, "background-image"];
  // The grounds of a row, each as what lies on the menu's own, the lowest first.
  const pointed = [[`.menu-item:is(:hover, :active, [aria-selected="true"], [aria-current])${enabled}`, "background-color"]], pressed = [...pointed, veil];
  const pointedDanger = [[`.menu-item-danger:is(:hover, :active)${enabled}`, "background-color"]], pressedDanger = [...pointedDanger, veil];
  const cases = [
    { name: "a menu's row", text: ".menu-item", holder: ".menu", on: [pointed, pressed] },
    { name: "a row for what can't be undone", text: ".menu-item-danger", holder: ".menu", on: [pointedDanger, pressedDanger] },
    { name: "what a row ends in", text: ".menu-item-tail", holder: ".menu", on: [pointed, pointedDanger] },
    { name: "what a pressed row ends in", text: `.menu-item:active${enabled} > .menu-item-tail`, holder: ".menu", on: [pressed, pressedDanger] },
    { name: "a file's path", text: ".menu-item-path", holder: ".menu", on: [pointed, pressed] },
    { name: "the letters typed in it", text: ".menu-item-typed", holder: ".menu", on: [pointed, pressed] },
    { name: "why a row can't be taken", text: ".menu-item-why", holder: ".menu" },
    { name: "a menu's heading", text: ".menu-heading", holder: ".menu" },
    { name: "a menu's note", text: ".menu-note", holder: ".menu" },
    { name: "a popover", text: ".popover", holder: ".popover" },
    { name: "a tooltip", text: ".tooltip", holder: ".tooltip" },
    { name: "a dialog's title", text: ".dialog-title", holder: ".dialog" },
    { name: "a dialog's body", text: ".dialog-body", holder: ".dialog" },
    { name: "what a dialog asks", text: ".dialog-body > p", holder: ".dialog" },
  ];
  for (const { name, text, holder, on = [] } of cases) {
    for (const [themeName, theme] of Object.entries({ light, dark })) {
      await t.test(name + ", " + themeName, () => {
        const ground = colour(tokenOf("overlay", holder, "background"), theme).slice(0, 3);
        const layered = (layers) => layers.reduce((under, layer) => laidOn(colour(tokenOf("overlay", ...layer), theme), under), ground);
        for (const under of [ground, ...on.map(layered)]) {
          const ratio = contrast(laidOn(colour(tokenOf("overlay", text, "color"), theme), under), under);
          assert.ok(ratio >= 4.5, "is " + ratio.toFixed(2) + " to 1");
        }
      });
    }
  }
});

test("what is written on glass passes AA whatever scrolls under it, and so does an icon", async (t) => {
  const glass = [".island, .phone-header, .phone-bar, .phone-actions", "background"];
  const cases = [
    { name: "an organization's name", text: ["shell", ".island-start > .island-name", "color"] },
    { name: "the button of an organization's name, a place pointed at and an icon button", text: ["actions", ".button, .icon-button, .title-menu, .segment, .facet, .tile, .settings-tile, .link-card", "color"] },
    { name: "a place", text: ["actions", ".button-ghost, .icon-button-soft", "color"] },
    { name: "what a phone's page is in", text: ["shell", ".phone-header-parent", "color"] },
    { name: "a place's icon on the phone's bar", text: ["shell", '.phone-bar-place:not([aria-current="page"])', "color"], needs: 3 },
    { name: "an icon button", text: ["actions", ".icon-button-ghost", "color"], needs: 3 },
  ];
  for (const { name, text, needs = 4.5 } of cases) {
    for (const [themeName, theme] of Object.entries({ light, dark })) {
      await t.test(name + ", " + themeName, () => {
        for (const beneath of [[0, 0, 0], [255, 255, 255]]) {
          const ground = laidOn(colour(tokenOf("shell", ...glass), theme), beneath);
          const ratio = contrast(laidOn(colour(tokenOf(...text), theme), ground), ground);
          assert.ok(ratio >= needs, "is " + ratio.toFixed(2) + " to 1");
        }
      });
    }
  }
});

test("the words of the ask bar and of the palette, which lie over any page, pass AA on their grounds, and so do their icons", async (t) => {
  const field = ["palette", ".palette-field", "background"], results = ["palette", ".palette-results", "background"];
  const bar = ["askBar", ".ask-bar > .composer", "background"], mark = ["askBar", ".ask-bar-mark", "background"], button = ["askBar", ".ask-button", "background"];
  const cases = [
    { name: "who reads", text: ["askBar", ".ask-bar-mark", "color"], ground: mark },
    { name: "the name of what they read", text: ["askBar", ".ask-bar-mark-name", "color"], ground: mark },
    { name: "the sparkles", text: ["askBar", ".ask-bar-lead-agent > .icon", "color"], ground: bar, needs: 3 },
    { name: "the icon of who writes to people alone", text: ["askBar", ".ask-bar-lead", "color"], ground: bar, needs: 3 },
    { name: "a phone's button", text: ["askBar", ".ask-button", "color"], ground: button, needs: 3 },
    { name: "what is typed to jump to", text: ["palette", ".palette-text", "color"], ground: field },
    { name: "what may be typed there", text: ["palette", ".palette-text::placeholder", "color"], ground: field },
    { name: "the magnifier", text: ["palette", ".palette-field > .icon", "color"], ground: field, needs: 3 },
    { name: "a branch that is blocked", text: ["palette", ".palette-blocked", "color"], ground: results },
  ];
  for (const { name, text, ground, needs = 4.5 } of cases) {
    for (const [themeName, theme] of Object.entries({ light, dark })) {
      await t.test(name + ", " + themeName, () => {
        const laid = colour(tokenOf(...ground), theme);
        assert.equal(laid[3], 1, "nothing shows through it");
        const ratio = contrast(laidOn(colour(tokenOf(...text), theme), laid), laid.slice(0, 3));
        assert.ok(ratio >= needs, "is " + ratio.toFixed(2) + " to 1");
      });
    }
  }
});

test("what has the focus is told in the colours that a viewer sets, which draw no shadow", () => {
  const [forced] = blocksOf(sourceOf("console.css")).filter((block) => block.startsWith("@media (forced-colors: active)"));
  assert.match(forced, /:focus-visible:not\(h1, main\) \{ outline: 2px solid Highlight !important; \}/);
  const [marked] = blocksOf(sourceOf("ui/overlay.css")).filter((block) => block.startsWith("@media (forced-colors: active)"));
  assert.match(marked, /\.menu-item\[aria-selected="true"\] \{ outline: 2px solid Highlight;/, "nor a ground, under the row that a field's Enter takes");
});
