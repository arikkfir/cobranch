// The activity of an issue, a branch or a delivery, as the page "Activity and agent chats" of the design's Figma file draws
// it (ui/activity.css): a function for each part, which lib/activity.js puts together. They answer elements and know nothing
// of the API. The threads among its entries, and the composer over them, are lib/ui/conversation.js's.

import { h } from "../dom.js";
import { icon } from "../icons.js";
import { ghostButton, iconButton } from "./actions.js";
import { agentMark, messageBody } from "./conversation.js";
import { menu, menuDivider } from "./overlay.js";
import { pill } from "./status.js";

// activityColumn is an Activity: its heading (activityHeading), the chips of its filter (activityChips), what writes in it,
// and list, which scrolls (activityList).
export const activityColumn = (...parts) => h("section", { class: "activity-column", "aria-label": "Activity" }, parts);

// activityHeading names it, and holds what opens its filter: a button, filter. showCount says after its name how many entries
// it holds, in words, and showFiltered on the button how many things the filter asks for.
export const activityHeading = (filter) => h("header", { class: "activity-heading" }, h("h2", { class: "activity-heading-words", tabindex: "-1" }, "Activity"), h("span", { class: "activity-heading-count" }), filter);
export const showCount = (heading, words) => heading.querySelector(".activity-heading-count").replaceChildren(words);
export const filterButton = () => ghostButton(h("span", {}, "Filter"), { size: "s", glyph: "list-filter" });
export const showFiltered = (button, count) => button.lastElementChild.replaceChildren(count ? "Filter · " + count : "Filter");

// activityChips are the chips of its filter, each { words, remove }, and after them what lets all of it go, clear. It holds
// none while nothing is filtered.
export const activityChips = () => h("div", { class: "activity-chips", role: "group", "aria-label": "Filter", hidden: true });
export function showChips(el, chips, clear) {
  el.hidden = !chips.length;
  el.replaceChildren(...chips.map(({ words, remove }) => h("span", { class: "activity-chip" }, h("span", { class: "activity-chip-words" }, words), iconButton("x", "Remove: " + words, { size: 24, onclick: remove }))),
    ...(chips.length ? [ghostButton("Show everything", { size: "xs", onclick: clear })] : []));
}

// activityList scrolls, and holds the entries of an activity, newest first, under activityNews, what came while its reader
// read, and over more, the button that reads older ones.
export const activityList = (...parts) => h("div", { class: "activity-list" }, parts);
export const activityEntries = () => h("ol", { class: "activity-entries" });
export const activityEntry = (...content) => h("li", { class: "activity-entry" }, content);

// activityNews is where activityPill floats over the top of the list: words that say what came and who wrote it, which a
// press shows.
export const activityNews = () => h("div", { class: "activity-news", role: "status" });
export const activityPill = (words, onclick) => h("button", { class: "activity-pill", type: "button", onclick }, icon("arrow-up"), h("span", {}, words));

// activityLine is an Activity line, something that happened: its icon, glyph, in its tone, if it has one, what it was, words,
// and when, a time.
export const activityLine = ({ glyph, tone = null, words, when }) => h("div", { class: "activity-line" + (tone ? " activity-line-" + tone : "") }, h("span", { class: "activity-line-mark" }, icon(glyph)),
  h("p", { class: "activity-line-words" }, words), when);

// activityFold is the line that others of a kind fold into, words, which open says are open or not, and toggle opens or folds.
export const activityFold = (words, open, toggle) => h("button", { class: "activity-fold", type: "button", "aria-expanded": String(open), onclick: toggle }, h("span", { class: "activity-line-mark" }, icon(open ? "chevron-down" : "chevron-right")), h("span", {}, words));

// activityReview is an Activity review result: who reviewed, an avatar and a name, which label says too, agent, whether that
// is one, when, a time, and on, the commit they read; verdict, how it ended, a pill's { word, tone, glyph }; content, the
// elements that say it, or those of note, in Cobranch's own words; and the comments they left, each an activityComment, under
// commentsNote.
export const activityReview = ({ avatar, name, label, agent, when, on, verdict: { word, ...look } }, { content = null, note = null, commentsNote, comments = [] } = {}) => h("article", { class: "activity-review", "aria-label": label },
  h("header", { class: "activity-review-head" }, avatar, h("div", { class: "activity-review-who" }, h("div", { class: "message-header" }, h("span", { class: "message-author" }, name), agent ? agentMark({}) : null, when), h("p", { class: "activity-review-on" }, "Reviewed ", on)), pill(word, look)),
  note ? h("p", { class: "activity-review-note" }, note) : null, content ? messageBody(content) : null,
  comments.length ? h("div", { class: "activity-review-comments" }, h("p", { class: "activity-review-count" }, commentsNote), comments) : null);

// activityComment is a row of it, a comment: the lines it is on, place, note, what became of it, and the first of its words;
// isResolved whether it is. A press shows it whole.
export const activityComment = ({ place, note, words, isResolved, onclick }) => h("button", { class: "activity-comment" + (isResolved ? " activity-comment-resolved" : ""), type: "button", onclick }, icon(isResolved ? "circle-check" : "circle-dot"),
  h("span", { class: "activity-comment-words" }, h("span", { class: "activity-comment-place" }, h("code", {}, place), h("span", {}, note)), h("span", { class: "activity-comment-text" }, words)), icon("chevron-right"));

// activityEmpty is what it says while its filter keeps nothing.
export const activityEmpty = (title, words) => h("div", { class: "activity-empty" }, h("p", { class: "activity-empty-title" }, title), h("p", {}, words));

// filterMenu is the menu of its filter: types, the rows of what it shows, authors, those of who wrote it, and note, on what
// one hides of the other. clear lets all of the filter go, where there is any.
export const filterMenu = (types, authors, { clear = null, note = null } = {}) => menu("Filter", [
  h("div", { class: "filter-menu-head", role: "presentation" }, h("span", { class: "filter-menu-title" }, "Show"), clear ? h("button", { class: "filter-menu-clear", type: "button", role: "menuitem", "data-keeps-open": "", onclick: clear }, "Show everything") : null),
  types, menuDivider(), h("div", { class: "filter-menu-title", role: "presentation" }, "Written by"), authors, note ? h("p", { class: "filter-menu-note" }, note) : null], { class: "filter-menu" });

// filterRow is a row of it, checked or not: words, after face, an avatar, if any, and count, how many there are, if known.
// One that isLocked stays as it is, and one that isUnder narrows the row over it.
export const filterRow = (words, { face = null, count, isChecked, isLocked = false, isUnder = false, onclick }) => h("button", { class: "filter-row" + (isUnder ? " filter-row-under" : ""), type: "button", role: "menuitemcheckbox", "aria-checked": String(isChecked),
  "aria-label": words, "aria-disabled": isLocked ? "true" : null, onclick }, h("span", { class: "filter-row-box" }, isChecked ? icon("check") : null), face, h("span", { class: "filter-row-words" }, words),
count === undefined ? null : h("span", { class: "filter-row-count" }, count.toLocaleString()));
