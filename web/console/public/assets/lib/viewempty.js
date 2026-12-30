// What a view of issues says while it shows none (Figma "Issues", When there is nothing to show): that nothing matches,
// and which condition to take away; or what would fill it, New issue, and where an organization has no issue yet, how one
// goes. On an epic's page both are a card, under the bar and in place of all of the list (Figma "No issue matches" and "No issue yet").

import { api } from "./api.js";
import { h } from "./dom.js";
import { firstIssueButtons } from "./epic.js";
import { optionsOf } from "./issuegroups.js";
import { holdsIssues } from "./issues.js";
import { conditionWords, epicsAsked, groupsPath, listedKind } from "./issueviews.js";
import { newIssueLink } from "./newissue.js";
import { countOf, inWords } from "./sentences/words.js";
import { me } from "./state.js";
import { issueStatuses } from "./statusicons.js";
import { phoneWidth, pickedChoice, withConditions } from "./viewchange.js";
import { iconButton, primaryButton, secondaryButton } from "./ui/actions.js";
import { card, cardBody, emptyState, hero, hint, waysForward } from "./ui/containers.js";
import { lineOfStops } from "./ui/data.js";

// newIssue is New issue, or New epic over a list of epics, on the page or the tab of v: its words and its link, which opens it over v; null for a
// viewer who may write none there. A repository's tab makes one
// about it.
function newIssue(v) {
  const kind = listedKind(v.shown.filter);
  if (!(v.repository ? v.can("issues.write", { repository: v.repository }) : holdsIssues(v.org, "issues.write"))) return null;
  return { words: "New " + kind, link: newIssueLink(v, { kind, repositoryID: v.repository?.id }) };
}

// newIssueButton is newIssue in the head of v: a button of size and, on a phone, its icon alone.
export function newIssueButton(v, size) {
  const made = newIssue(v);
  return made && [primaryButton(made.words, { size, glyph: "plus", class: "view-new", ...made.link }), iconButton("plus", made.words, { type: "primary", size: 36, class: "view-new-phone", ...made.link })];
}

// keptConditions are the conditions that v keeps whatever is cleared, since they say what it is of: a view of epics stays
// one. isNarrowed is whether v's list has a condition besides them, or a search.
export const keptConditions = (v) => (listedKind(v.saved.filter) === "epic" ? v.shown.filter.conditions.filter(epicsAsked) : []);
export const isNarrowed = (v) => Boolean(v.q) || v.shown.filter.conditions.length > keptConditions(v).length;
// isEmpty is whether v's list held no issue though nothing narrowed it, as v last counted them (lib/viewhead.js), and
// isUnmatched whether no issue met its conditions and its search.
export const isEmpty = ({ standing }) => standing?.issueCount === 0 && !standing.isNarrowed;
export const isUnmatched = ({ standing }) => standing?.issueCount === 0 && standing.isNarrowed;

// noneSentence is what the head of v says while its list holds no issue: lead, and rest after it.
export function noneSentence(v) {
  const kind = listedKind(v.shown.filter);
  if (v.standing.isNarrowed) return { lead: "No " + kind + " matches.", rest: "Change the search or a condition, or clear them." };
  if (kind === "epic") return { lead: "No epics yet.", rest: "An epic holds the issues of one large piece of work, says why they exist, and shows how far the whole is." };
  return { lead: "No issues yet.", rest: "An issue says what should change " + (v.repository ? "in this repository " : "") + "and why. Assign one to an agent and it plans the work first." };
}

// issueStops are where an issue goes, from written down to live, on the page of an organization that has none.
const issueStops = [["backlog", "Written down"], ["todo", "Next, with a plan"], ["in_progress", "A branch is open"], ["in_review", "Someone reads it"], ["merged", "In main"], ["delivered", "Live"]];

// firstIssue is the head of v where its organization has no issue at all: what one is, where it goes and New issue, which a
// phone shows first, since the stops run down it.
export function firstIssue(v) {
  const { lead, rest } = noneSentence(v), made = newIssue(v), isPhone = phoneWidth.matches;
  const stops = issueStops.map(([status, note], n) => ({ state: n ? "next" : "done", word: issueStatuses[status].word, note, glyph: issueStatuses[status].icon, says: n ? "Not yet" : "Where one starts" }));
  const line = card({ class: "view-stops" }, lineOfStops("Where an issue goes", stops, { size: isPhone ? "vertical" : "large" }));
  const step = made ? h("div", { class: "view-first-step" }, waysForward(emptyState("circle-dot", "Write the first one", "A line is enough. Its repository, priority and assignee can come later.",
    primaryButton(made.words, { size: "l", glyph: "plus", ...made.link }), { tone: "info" }))) : null;
  return h("div", { class: "view-first" }, hero(lead, rest), isPhone ? [step, line] : [line, step]);
}

// noneOfChoice is what a phone says where a quick choice (lib/sentences/issues.js) leaves none of the list's issues.
const noneOfChoice = (choice, kind) => ({ "needs-you": "None of these " + kind + "s waits for a person.", mine: "None of these " + kind + "s is yours.", working: "No agent works on these " + kind + "s." })[choice.id];

// noneHint is what stands in the place of v's issues while it shows none: a Hint, or nothing. It says that a phone's quick
// choice leaves none, or which one condition, taken away, brings the most back, once it has counted them.
export function noneHint(v) {
  if (v.epic) return epicNone(v);
  const el = h("div", { class: "view-none" }), picked = pickedChoice(v), kind = listedKind(v.shown.filter);
  if (picked) el.append(hint("lightbulb", noneOfChoice(picked, kind)));
  else if (isNarrowed(v)) mostWithout(v).then((most) => {
    if (most) el.append(hint("lightbulb", "Without ", h("strong", {}, most.words), ", " + countOf(most.count, kind) + (most.count === 1 ? " matches." : " match.")));
  }, () => {}); // the head has said that nothing matches, and the hint is only help
  return el;
}

// epicPageOf is v, a view on an epic's page, as what adds an issue to the epic takes it (lib/epic.js). The page and the view follow the
// epic's issues, so nothing is left to draw again.
export const epicPageOf = (v) => ({ ...v, issue: v.epic, refresh: () => null });

// epicNone is what an epic's page says in place of its issues: that none of them matches, which one press undoes, or that there is
// none yet, with the ways to the first one.
function epicNone(v) {
  if (!isNarrowed(v)) {
    const ways = firstIssueButtons(epicPageOf(v));
    return epicCard("No issue yet", ways.length ? "An epic holds the issues of one large piece of work. Its first one sets its status, and each gets a part of the bar." : "Nobody has put an issue in this epic.", ways);
  }
  const count = v.epicIssueCount(), what = v.shown.filter.conditions.length ? "filter" : "search";
  return epicCard("No issue of this epic matches", "The epic has " + inWords(count) + ". The " + what + " leaves " + (count === 1 ? "it" : count === 2 ? "both" : "them all") + " out.", [secondaryButton("Clear the " + what, { size: "l", onclick: () => v.bar.clear() })]);
}
const epicCard = (title, words, actions) => card({ large: true, title, class: "view-epic-card" }, cardBody([h("p", { class: "view-epic-none" }, words), actions.length ? h("div", { class: "view-epic-ways" }, actions) : null].filter(Boolean), { class: "view-epic-says" }));

// hintConditionCount is how many conditions a hint counts without, at most, a read of the API each.
const hintConditionCount = 6;

// mostWithout is what brings the most issues of v back when it alone is taken away, a condition or the search, with how
// many; null where none does, and where an issue meets any condition, so that one less brings none.
async function mostWithout(v) {
  const { match, conditions } = v.shown.filter, kept = keptConditions(v);
  if (match === "any" && conditions.length + (v.q ? 1 : 0) > 1) return null;
  const less = conditions.filter((c) => !kept.includes(c)).map((c) => ({ words: conditionWords(c, v.choices, me?.id).join(" "), shown: withConditions(v, conditions.filter((other) => other !== c)), q: v.q }));
  if (v.q) less.push({ words: "“" + v.q + "”", shown: v.shown, q: "" });
  const counts = await Promise.all(less.slice(0, hintConditionCount).map(({ words, shown, q }) => api("GET", groupsPath(v.org, { ...shown, groupBy: [] }, { ...optionsOf(v), q })).then(({ count }) => ({ words, count }))));
  const most = counts.sort((a, b) => b.count - a.count)[0];
  return most?.count ? most : null;
}
