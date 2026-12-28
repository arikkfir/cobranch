// Tests of the search of a list whose rows are all drawn (lib/rowsearch.js): the rows it keeps for what is typed, and
// what it shows once it keeps none. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { rowSearch } from "../public/assets/lib/rowsearch.js";

test("rowSearch keeps the rows that hold the words typed, or says that none does", () => {
  const rows = ["npm_token olivia", "deploy_key max"].map((filter) => Object.assign(h("tr"), { dataset: { filter } }));
  const [list, none] = [h("table"), h("p", { hidden: true })];
  const field = rowSearch("Filter secrets", rows, list, none);
  const [, control] = field.children;
  for (const { typed, hidden, shown } of [
    { typed: "max", hidden: [true, false], shown: true },
    { typed: " NPM ", hidden: [false, true], shown: true },
    { typed: "website", hidden: [true, true], shown: false },
    { typed: "", hidden: [false, false], shown: true },
  ]) {
    control.value = typed;
    control.dispatchEvent(new Event("input"));
    assert.deepEqual([rows.map((row) => row.hidden), list.hidden, none.hidden], [hidden, !shown, shown], typed || "nothing");
  }
});
