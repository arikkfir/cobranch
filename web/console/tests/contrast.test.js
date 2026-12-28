// Tests that a change reads: what a diff and a changed document write on a tint passes WCAG AA on it, light and dark,
// whatever ground the tint is laid on. The colours are those the stylesheets give, as tokens.css has them. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rulesOf, sourceOf } from "./support/stylesheet.js";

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

const sheets = { diff: rulesOf(sourceOf("ui/code.css")), document: rulesOf(sourceOf("ui/document.css")) };

// tokenOf is the token that a rule of sheet, by its selector, gives property.
function tokenOf(sheet, selector, property) {
  const value = sheets[sheet].find((rule) => rule.selectorText === selector && rule.declarations[property])?.declarations[property];
  assert.ok(value, selector + " sets " + property);
  return value.slice(4, -1);
}

test("light and dark are two themes", () => {
  for (const name of ["--color-bg-surface", "--color-fg-default", "--color-status-success-bg"]) assert.notDeepEqual(colour(name, light), colour(name, dark), name);
});

test("contrast", () => {
  assert.equal(contrast([0, 0, 0], [255, 255, 255]), 21);
  assert.equal(contrast([118, 118, 118], [255, 255, 255]).toFixed(2), "4.54");
  assert.deepEqual(laidOn([255, 0, 0, 0.5], [255, 255, 255]), [255, 127.5, 127.5]);
});

test("a change's text passes AA on its line and on its mark", async (t) => {
  const line = (kind) => ["diff", `:is(.diff-line-${kind}, .diff-half-${kind})`, "background"];
  const mark = (kind) => ["diff", `:is(.diff-line-${kind}, .diff-half-${kind}) .diff-change`, "background"];
  const sign = (kind) => ["diff", `:is(.diff-line-${kind}, .diff-half-${kind}) > .diff-sign`, "color"];
  const replaced = ["diff", ".diff-split-line-replaced > .diff-half", "background"];
  // A line's number stands on the card or a gap of it, never on a sunken ground.
  const number = ["diff", ".diff-number", "color"];
  const text = ["diff", ".diff-line, .diff-half", "color"], written = ["document", ":where(.document)", "color"], link = ["document", ":where(.document) a", "color"];
  const added = ["document", ".md-added", "--mark-bg"], removed = ["document", ".md-removed", "--mark-bg"], changed = ["document", "a.md-changed", "--mark-bg"];
  // A document in two columns: a changed block, and its words on the side before the change and on the one after it.
  const block = ["document", ":is(.document-old, .document-new) .md-changed", "--mark-bg"];
  const wordsBefore = ["document", ".document-old .md-changed :is(.md-removed, .md-changed)", "--mark-bg"], wordsAfter = ["document", ".document-new .md-changed :is(.md-added, .md-changed)", "--mark-bg"];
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
    { name: "a document's removed words", text: ["document", ".md-removed", "color"], tints: [removed] },
    { name: "a document's changed block in two columns", text: written, tints: [block] },
    { name: "a link of a document's changed block in two columns", text: link, tints: [block] },
    { name: "a changed block's words, before", text: ["document", ".md-removed", "color"], tints: [block, wordsBefore] },
    { name: "a changed block's words, after", text: written, tints: [block, wordsAfter] },
    { name: "a changed block's link whose address changed, before", text: written, tints: [block, wordsBefore] },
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
