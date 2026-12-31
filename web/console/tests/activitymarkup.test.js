// Tests of the parts of an activity (lib/ui/activity.js): the markup of each builder in each of its states. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { h } from "../public/assets/lib/dom.js";
import { icon } from "../public/assets/lib/icons.js";
import { ghostButton, iconButton } from "../public/assets/lib/ui/actions.js";
import { activityChips, activityColumn, activityEmpty, activityEntries, activityEntry, activityFold, activityHeading, activityLine, activityList, activityNews, activityPill, filterButton, filterMenu, filterRow, showChips, showCount,
  showFiltered } from "../public/assets/lib/ui/activity.js";

const glyph = (name) => icon(name).outerHTML;
const row = (isChecked, more) => filterRow("Messages", { count: 1204, isChecked, ...more });
const heading = () => { const el = activityHeading("Filter"); showCount(el, "18"); return el; };
const chips = () => { const el = activityChips(); showChips(el, [{ words: "Messages", remove() {} }], () => {}); return el; };

for (const { name, drawn, markup } of [
  { name: "an Activity", drawn: activityColumn("Heading", activityList(activityNews(), activityEntries())),
    markup: `<section class="activity-column" aria-label="Activity">Heading<div class="activity-list"><div class="activity-news" role="status"></div><ol class="activity-entries"></ol></div></section>` },
  { name: "its heading", drawn: heading(), markup: `<header class="activity-heading"><h2 class="activity-heading-words" tabindex="-1">Activity</h2><span class="activity-heading-count">18</span>Filter</header>` },
  { name: "the chips of its filter", drawn: chips(), markup: `<div class="activity-chips" role="group" aria-label="Filter"><span class="activity-chip"><span class="activity-chip-words">Messages</span>` +
    `${iconButton("x", "Remove: Messages", { size: 24 }).outerHTML}</span>${ghostButton("Show everything", { size: "xs" }).outerHTML}</div>` },
  { name: "none of them", drawn: activityChips(), markup: `<div class="activity-chips" role="group" aria-label="Filter" hidden></div>` },
  { name: "an entry", drawn: activityEntry("Said"), markup: `<li class="activity-entry">Said</li>` },
  { name: "New activity", drawn: activityPill("2 new, from Noa", () => {}), markup: `<button class="activity-pill" type="button">${glyph("arrow-up")}<span>2 new, from Noa</span></button>` },
  { name: "an Activity line", drawn: activityLine({ glyph: "pencil", words: "Noa renamed it", when: h("time", {}, "now") }),
    markup: `<div class="activity-line"><span class="activity-line-mark">${glyph("pencil")}</span><p class="activity-line-words">Noa renamed it</p><time>now</time></div>` },
  { name: "an Activity line with a tone", drawn: activityLine({ glyph: "rocket", tone: "success", words: "Delivered", when: null }),
    markup: `<div class="activity-line activity-line-success"><span class="activity-line-mark">${glyph("rocket")}</span><p class="activity-line-words">Delivered</p></div>` },
  { name: "actions that fold", drawn: activityFold("5 more actions", false, () => {}), markup: `<button class="activity-fold" type="button" aria-expanded="false"><span class="activity-line-mark">${glyph("chevron-right")}</span><span>5 more actions</span></button>` },
  { name: "what a filter that keeps nothing says", drawn: activityEmpty("Nothing here", "No changes."), markup: `<div class="activity-empty"><p class="activity-empty-title">Nothing here</p><p>No changes.</p></div>` },
  { name: "a row of its menu", drawn: row(true), markup: `<button class="filter-row" type="button" role="menuitemcheckbox" aria-checked="true" aria-label="Messages"><span class="filter-row-box">${glyph("check")}</span>` +
    `<span class="filter-row-words">Messages</span><span class="filter-row-count">1,204</span></button>` },
  { name: "a row of its menu for a person, which stays as it is", drawn: row(false, { face: h("i", {}, "NL"), count: undefined, isLocked: true }),
    markup: `<button class="filter-row" type="button" role="menuitemcheckbox" aria-checked="false" aria-label="Messages" aria-disabled="true"><span class="filter-row-box"></span><i>NL</i><span class="filter-row-words">Messages</span></button>` },
]) {
  test(name, () => assert.equal(drawn.outerHTML, markup));
}

test("its menu offers to let all of the filter go where there is any, and says what one part hides", () => {
  const words = (options) => { const el = filterMenu("Types", "Authors", options); return [el.querySelector(".filter-menu-clear")?.textContent, el.querySelector(".filter-menu-note")?.textContent]; };
  assert.deepEqual([words(), words({ clear() {}, note: "Actions hide." })], [[undefined, undefined], ["Show everything", "Actions hide."]]);
});

test("its button says how many things its filter asks for", () => {
  const button = filterButton(), says = (count) => { showFiltered(button, count); return button.textContent; };
  assert.deepEqual([button.textContent, says(2), says(0)], ["Filter", "Filter · 2", "Filter"]);
});
