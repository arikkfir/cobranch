// Tests of what a task's spend says against its cap (lib/task.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });
const { spendCard } = await import("../public/assets/lib/task.js");

// trackOf is the tone and the share of el's meter's track, unless it has none.
function trackOf(el) {
  const track = el.querySelector(".meter-track");
  return [track && track.className, track && track.getAttribute("aria-valuetext")];
}

test("a task's Spend says how much of its cap is spent", async (t) => {
  const cases = [
    { name: "well under it", task: { spentUSD: "1.20", cap: "5.00" }, want: ["$1.20 of $5.00", "meter-track tone-ai", "24%"] },
    { name: "near it", task: { spentUSD: "4.50", cap: "5.00" }, want: ["$4.50 of $5.00", "meter-track tone-warning", "90%"] },
    { name: "past it", task: { spentUSD: "5.10", cap: "5.00" }, want: ["$5.10 of $5.00", "meter-track tone-danger", "102%"] },
    { name: "without a cap", task: { spentUSD: "1.20" }, want: ["$1.20, without a cap", null, null] },
  ];
  const saidBy = (el) => [el.querySelector(".side-card-amount").textContent, ...trackOf(el)];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(saidBy(spendCard({ inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, ...c.task }, null, null)), c.want));
});
