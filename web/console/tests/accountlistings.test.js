// Tests of the widths of Account's lists (pages/settings.js): a row's button shows only while no text makes its table wider
// than the card. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL("../public/assets/" + path, import.meta.url), "utf8");

test("a token's permissions, however many, never widen its list", () => {
  assert.match(read("pages/settings.js"), /cellLines\([^\n]*scope\(t\)\)\), \{ wide: true \}\)/, "the cell of a token's permissions takes the width that the others leave");
  const css = read("ui/data.css");
  const cases = [
    { name: "the cell asks for no width of its text's own", selector: ".table .cell-wide", want: /max-width: 0;/ },
    { name: "the cell fills the width it is given", selector: ".table .cell-wide", want: /(^|[;\s])width: 100%;/ },
    { name: "its lines end where it does", selector: ".table-fixed .cell-line, .cell-wide :is(.cell-line, .cell-line-more)", want: /overflow: hidden; text-overflow: ellipsis; white-space: nowrap;/ },
  ];
  for (const { name, selector, want } of cases) assert.match(css.split("\n").find((line) => line.startsWith(selector + " {")) ?? "", want, name);
});
