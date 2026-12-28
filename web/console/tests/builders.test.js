// Tests of the component builders as a whole (lib/ui/): each loads without the REST API's client, so a test draws it
// with the stand-in for the page's elements alone, and what a builder draws no page or module of lib/ writes by hand.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const assets = new URL("../public/assets/", import.meta.url);
const builders = readdirSync(new URL("lib/ui/", assets)).filter((f) => f.endsWith(".js")).map((f) => "lib/ui/" + f);

test("no builder loads the REST API's client", () => {
  // loadedBy are the modules module loads: those it imports, and those they do.
  const loadedBy = (module, seen = new Set()) => {
    if (seen.has(module)) return seen;
    seen.add(module);
    for (const [, path] of readFileSync(new URL(module, assets), "utf8").matchAll(/^import .*?"(\.[^"]+)";/gms)) loadedBy(new URL(path, new URL(module, assets)).href.slice(assets.href.length), seen);
    return seen;
  };
  for (const module of builders) assert.ok(!loadedBy(module).has("lib/api.js"), module);
});

// drawn are the classes that tell what a builder draws, by the builder a page calls instead of writing them. A frame
// draws with React, in a worker that can't import these (frames/starlight.js).
const drawn = [
  ["statusWord", "badge-quiet"], ["pill", "badge"], ["banner", "banner"], ["emptyState", "empty-(?:icon|title|description)"], ["cardNote", "card-note"],
  ["fileCard", "file-card(?:-[a-z]+)?"], ["codeLines", "code-line(?:s|-[a-z]+)?"], ["blameCell", "blame-[a-z]+"], ["treeRow", "tree-row(?:-[a-z]+)?"],
  ["diffStat", "diff-stat(?:-[a-z]+)?"], ["changedFile", "changed-files?(?:-(?:path|check|binary))?"], ["diffCard", "diff-card(?:-(?:header|path))?"], ["diffNote", "diff-note"],
  ["diffSides", "diff-sides(?:-empty)?"], ["diffLine", "diff-(?:lines?(?:-[a-z]+)?|number|sign|text|change|no-newline|comment)"], ["diffSplitLine", "diff-(?:split-line|half(?:-[a-z]+)?)"],
  ["diffGap", "diff-gap(?:-[a-z]+)?"], ["diffThread", "diff-threads?(?:-[a-z-]+)?"],
  ["logLine", "log-(?:line|label|text|note|muted|bold|italic|underline)"], ["terminalStep", "terminal-[a-z-]+"],
  ["documentFrame", "document-(?:frame|on-canvas|change|old|new|table)"], ["diagram", "diagram(?:-(?:shrunk|error|dialog(?:-body)?))?"],
].map(([builder, classes]) => [builder, new RegExp("[\"'`\\s]" + classes + "[\\s\"'`]")]);

// waiting are the modules that still write one: lib/icons.js its badgeOf, which nothing calls and which goes once its
// owner says so (docs/cobranch/designs/flow/functions.mdx, S83).
const waiting = { "lib/icons.js": ["pill"] };

test("only a builder writes the classes it draws", () => {
  const modules = readdirSync(assets, { recursive: true }).filter((path) => path.endsWith(".js") && !/^(frames|vendor|lib\/ui)\//.test(path));
  for (const module of modules) {
    const strings = readFileSync(new URL(module, assets), "utf8").replace(/^\s*\/\/.*$/gm, "").match(/"[^"\n]*"|'[^'\n]*'|`[^`]*`/g) || [];
    const byHand = drawn.filter(([, classes]) => strings.some((written) => classes.test(written))).map(([builder]) => builder);
    assert.deepEqual(byHand, waiting[module] || [], module + " writes by hand what these draw");
  }
});
