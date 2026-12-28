// Tests of the table of an organization's repositories (pages/org/repos.js): the order of its rows, and the column that
// says so. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });
const { repositoriesTable } = await import("../public/assets/pages/org/repos.js");

const repository = (slug, lastPushAt) => ({ slug, name: slug, description: "", visibility: "internal", summary: { openBranches: 0, readyBranches: 0, mainStatus: "none", lastPushAt } });

test("the repositories' button changes their order, and the column that is marked with it", () => {
  const [filters, listing] = repositoriesTable({ slug: "acme" }, [repository("docs", "2026-12-20T09:00:00Z"), repository("api", "2026-12-18T09:00:00Z"), repository("web", "2026-12-21T09:00:00Z")]);
  const sort = filters.querySelector(".button-secondary");
  // shown is what the button says, the slugs of the rows in their order, and each sorted column with the way it runs.
  const shown = () => [sort.textContent, listing.querySelectorAll("a").map((link) => link.textContent), listing.querySelectorAll("th").filter((th) => th.getAttribute("aria-sort")).map((th) => th.textContent + " " + th.getAttribute("aria-sort"))];
  const byPush = ["Last push", ["web", "docs", "api"], ["Last push\u2193 descending"]], byName = ["Name", ["api", "docs", "web"], ["Repository\u2191 ascending"]];
  for (const want of [byPush, byName, byPush]) {
    assert.deepEqual(shown(), want);
    sort.click();
  }
});
