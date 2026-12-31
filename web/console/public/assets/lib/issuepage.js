// An issue's page, and an epic's (pages/org/issues.js showIssues): its parts (lib/issue.js), laid out, live, and with an epic's
// issues under it.

import { h, putChildren } from "./dom.js";
import { epicCard, readEpicIssues } from "./epicstanding.js";
import { descriptionView, issueContext, noDescription, readIssue } from "./issue.js";
import { issueActivity } from "./issueactivity.js";
import { filesOnPage } from "./issuefiles.js";
import { issueCrumbs, issueHead } from "./issuehead.js";
import { relationsOnPage } from "./issuerelations.js";
import { issueCan, issueChoices, issueItem } from "./issues.js";
import { standingCard } from "./issuestanding.js";
import { journeyParts, readJourney } from "./journey.js";
import { replaceKeeping } from "./keepstate.js";
import { recrumb } from "./layout.js";
import { drawAgain, followLists } from "./live.js";
import { visiting } from "./organization.js";
import { go, redirect, unlessLeft } from "./router.js";
import { remember } from "./sections.js";
import { statusHistory } from "./sentences/issue.js";
import { base } from "./state.js";
import { ghostButton, primaryButton, segmentedControl } from "./ui/actions.js";
import { failure, notice, pageHero } from "./ui/containers.js";
import { issuesView } from "./viewbar.js";
import { viewHref } from "./viewchange.js";

// showIssue is an issue's page: its subject line over its properties, where it is (standingCard), what its agent needs, does or
// left, or the agents that may take it (journeyParts), its description, its relations to other issues and its files, with its
// activity at their right, or in a tab of its own in a window with no room for both. Each part is changed where it stands by a
// viewer with issues.write, from the version the page shows. What is done with the issue as a whole is in its breadcrumbs
// (issueCrumbs). An epic's page says how far its issues are (epicCard) in place of where it is, and shows them under its
// description (epicSection), in the view of viewID. When the page draws itself again, message is what it has to say, words or a
// notice's title and text, and kept what stays: the epic's section, how many issues it has, whether its description is
// unfolded, its activity, which of the two tabs shows, and what journeyParts keeps. It opens the issue by the number its
// identifier ends in, so a link made before the organization changed its key still opens it. It follows the issue, its
// activity, its files, its relations and its branches, and draws itself again once one changes, or once the issue is deleted.
export async function showIssue(org, main, can, identifier, { viewID = "all", message = "", kept = {} } = {}) {
  const number = /^(?:[A-Za-z][A-Za-z0-9]*-)?(\d+)$/.exec(identifier);
  if (!number) return redirect("/" + org.slug + "/issues");
  let read, choices;
  try {
    [read, choices] = await unlessLeft(Promise.all([readIssue(org, number[1], !visiting(org)), issueChoices(org)]));
  } catch (err) {
    if (err.status !== 404) throw err;
    return main.replaceChildren(missing(org, identifier));
  }
  const { issue } = read;
  if (issue.identifier !== identifier) return redirect(viewHref(org, { epic: issue }, viewID));
  if (!visiting(org)) remember(org, "issues", issueItem(org, issue));
  const [journey, its] = await unlessLeft(Promise.all([readJourney(org, issue, read.path, read.drive), issue.kind === "epic" ? readEpicIssues(org, issue) : null]));
  const error = failure();
  const fail = (err) => {
    error.fail(err);
    error.el.scrollIntoView({ block: "nearest" });
  };
  const again = (says) => showIssue(org, main, can, issue.identifier, { viewID, message: says, kept });
  const page = issueContext(read, { org, can: issueCan(can, choices.repositories), choices, fail, refresh: again, onDelete: () => go("/" + org.slug + "/issues") });
  if (its) kept.issueCount = its.standing.allCount;
  const section = its ? kept.epic ??= await epicSection(page, viewID, kept) : null;
  const deliveredAt = issue.status === "delivered" ? statusHistory(issue, read.events).at(-1).at : null;
  const { els, actions } = section ? { els: [] } : journeyParts(page, journey, { branches: read.branches, deliveredAt }, kept);
  const tabs = kept.tabs ??= pageTabs(main);
  kept.activity = issueActivity(page, read.branches, "activity", { kept: kept.activity, show: () => tabs.show("activity"), onCount: tabs.count });
  recrumb(main, issueCrumbs(page, actions));
  // The section and the activity stay in the page while the rest is drawn again, with their scroll, a drag and what is written
  // there.
  putChildren(main, [issueHead(page, read.grants, tabs.el), message ? notice("warning", message.title ?? null, message.text ?? message) : null, error.el, its ? epicCard(page, read, its.standing) : standingCard(page, read, journey), ...els,
    issueText(descriptionView(org, issue, noDescription(page.can), { onCanvas: true }), its ? kept : null), section,
    relationsOnPage(page, read.relations), filesOnPage(page, read.files), kept.activity.box ??= h("div", { class: "issue-activity" }, kept.activity.el)].filter(Boolean));
  const still = () => error.el.isConnected;
  // An epic's page follows its issues too, by turns with the rest, so that it holds no more requests than an issue's.
  followLists([...read.lists, ...its?.lists ?? []], still, () => {
    kept.check?.();
    return drawAgain(() => again(), still);
  }, { gone: true, heldCount: read.lists.length });
}

// pageTabs are Details and Activity, of which a window with no room for both shows one (pages/org/issue.css): el, show(part),
// which shows one of them, and count(entryCount), which says how much is in the activity.
function pageTabs(main) {
  const el = h("div", { class: "issue-tabs" });
  let entryCount;
  const pick = (part) => { main.dataset.part = part; };
  const draw = () => replaceKeeping(el, [segmentedControl("Show", [{ value: "details", words: "Details" }, { value: "activity", words: "Activity", count: entryCount }], main.dataset.part, pick)]);
  pick("details");
  draw();
  return { el, show: (part) => { pick(part); draw(); }, count: (count) => {
    if (count === entryCount) return;
    entryCount = count;
    draw();
  } };
}

// missing is what stands for an issue that org has none of by identifier, for this viewer.
const missing = (org, identifier) => pageHero(identifier + " isn\u2019t there.", "It was deleted, or you may not see it. Cobranch doesn\u2019t say which.",
  visiting(org) ? primaryButton("Back to the repositories", { size: "l", href: base + org.slug, "data-nav": "" }) : primaryButton("Back to the issues", { size: "l", href: base + org.slug + "/issues", "data-nav": "" }));

// epicSection is the issues of page's issue, an epic, on its page: the view of viewID, as Issues shows it (lib/viewbar.js), which
// follows its issues itself, until the Console draws another page. kept says how many issues the epic has.
const epicSection = async ({ org, can, choices, issue }, viewID, kept) =>
  h("section", { class: "epic-section", "aria-label": "Its issues" }, await issuesView({ org, can, choicesRead: choices, epic: issue, epicIssueCount: () => kept.issueCount, viewID }));

// issueText is text, what an issue says of itself. An epic's folds after eight lines, so that its issues stay near, until its reader
// unfolds it, which kept holds from one draw of the page to the next; for an issue kept is null. What it folds is at least half a
// line, since a description's frame ends a little under its words.
function issueText(text, kept) {
  if (!kept || kept.isTextOpen) return h("div", { class: "issue-text" }, text);
  const box = h("div", { class: "issue-text-folded" }, text), el = h("div", { class: "issue-text" }, box);
  const rest = ghostButton("Read the rest", { size: "s", glyph: "chevron-down", hidden: true, onclick: () => {
    kept.isTextOpen = true;
    box.className = ""; // it stays in its place: a frame that moves loads again
    rest.remove();
  } });
  el.append(rest);
  new ResizeObserver(() => { rest.hidden = box.scrollHeight - box.clientHeight < 12; }).observe(text);
  return el;
}
