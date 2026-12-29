// What Settings › Reviewers, an organization's (pages/org/settings/reviewers.js) and a repository's
// (pages/repo/settings/reviewers.js), draw alike: a reviewer's name over its instructions, and what it reviews.
import { h } from "./dom.js";
import { patternLists } from "./reviewerdata.js";
import { cell, cellLines } from "./ui/data.js";

// sectionHeader is a section's title over the line on what it holds.
export const sectionHeader = (title, description) => h("header", { class: "section-header" },
  h("div", { class: "section-header-text" }, h("h2", { class: "section-header-title" }, title), h("p", { class: "section-header-description" }, description)));

// reviewerCell is a reviewer's first cell: its agent's name, with its Pills, over a line about it.
export const reviewerCell = (name, pills, line) => cell(cellLines(h("span", { class: "reviewer-name" }, name, pills), h("span", { class: "reviewer-line", title: line }, line)));

// reviewsCell is what a reviewer reviews: every push, or the lists of patterns that narrow them, each beside its label
// with its patterns spaced apart.
export function reviewsCell(r) {
  const lists = patternLists(r);
  if (!lists.length) return cell("Every push");
  return cell(h("dl", { class: "reviewer-patterns" }, lists.map(([label, patterns]) => [h("dt", {}, label),
    h("dd", { title: patterns.join(" ") }, patterns.join("  "))])));
}
