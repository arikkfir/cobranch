// The rules of one of the Console's stylesheets, as a browser reads them, for the tests of what the sheet promises.
import { readFileSync } from "node:fs";

const assets = new URL("../../public/assets/", import.meta.url);

// split parts text at each separator, a regular expression, that stands in no bracket.
export function split(text, separator) {
  const parts = [""];
  let depth = 0;
  for (const c of text) {
    depth += "([".includes(c) ? 1 : ")]".includes(c) ? -1 : 0;
    if (!depth && separator.test(c)) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts;
}

// sourceOf is the text of the stylesheet at path under the Console's assets, without its comments.
export const sourceOf = (path) => readFileSync(new URL(path, assets), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// ruledIn are the classes the selectors of css name.
export const ruledIn = (css) => new Set([...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)].flatMap(([, selectors]) => [...selectors.replace(/"[^"]*"/g, "").matchAll(/\.([a-z][\w-]*)/g)].map(([, name]) => name)));

// blocksOf are the blocks at the top of css: a rule, or an at-rule with the rules it holds.
export function blocksOf(css) {
  const blocks = [];
  let depth = 0, start = 0;
  for (const { 0: brace, index } of css.matchAll(/[{}]/g)) {
    depth += brace === "{" ? 1 : -1;
    if (depth) continue;
    blocks.push(css.slice(start, index + 1).trim());
    start = index + 1;
  }
  return blocks;
}

// rulesOf are the rules of css that hold no other, each with its selectors, its declarations by property, the last
// of a property alone, and its text.
export const rulesOf = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([cssText, selectorText, body]) => ({ selectorText: selectorText.trim(), cssText: cssText.trim(),
  declarations: Object.fromEntries(body.split(/;(?=\s|$)/).filter((part) => part.trim()).map((part) => [part.slice(0, part.indexOf(":")).trim(), part.slice(part.indexOf(":") + 1).trim()])) }));
