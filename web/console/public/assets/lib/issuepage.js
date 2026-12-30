// An issue's page, and an epic's (pages/org/issues.js showIssues): its parts (lib/issue.js), laid out, live, and with an epic's
// issues under it.

import { h, putChildren } from "./dom.js";
import { epicHead } from "./epic.js";
import { descriptionView, issueContext, noDescription, readIssue } from "./issue.js";
import { happenedOnPage } from "./issueevents.js";
import { filesOnPage } from "./issuefiles.js";
import { issueCrumbs, issueHead } from "./issuehead.js";
import { relationsOnPage } from "./issuerelations.js";
import { issueCan, issueChoices, issueItem } from "./issues.js";
import { standingCard } from "./issuestanding.js";
import { journeyParts, readJourney } from "./journey.js";
import { recrumb } from "./layout.js";
import { drawAgain, followLists } from "./live.js";
import { visiting } from "./organization.js";
import { go, redirect, unlessLeft } from "./router.js";
import { remember } from "./sections.js";
import { statusHistory } from "./sentences/issue.js";
import { base } from "./state.js";
import { primaryButton } from "./ui/actions.js";
import { failure, notice, pageHero } from "./ui/containers.js";
import { issuesView } from "./viewbar.js";
import { viewHref } from "./viewchange.js";

// showIssue is an issue's page: its subject line over its properties, where it is (standingCard), what its agent needs, does or
// left, or the agents that may take it (journeyParts), its description, its relations to other issues, its files and what happened to it. Each part is changed where it stands by a viewer
// with issues.write, from the version the page shows. What is done with the issue as a whole is in its breadcrumbs (issueCrumbs),
// and its comments are the page's conversation. An epic's page shows its issues (epicSection) under its description, in place of
// where it is, in the view of viewID. When the page draws itself again, message is what it has to say, words or a notice's title and
// text, and kept what stays: the epic's section and what journeyParts keeps. It opens the issue by the number its identifier ends in, so a link made before the organization changed
// its key still opens it. It follows the issue, its activity, its files, its relations and its branches, and draws itself again
// once one changes, or once the issue is deleted.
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
  const journey = await unlessLeft(readJourney(org, issue, read.path, read.drive));
  const error = failure();
  const fail = (err) => {
    error.fail(err);
    error.el.scrollIntoView({ block: "nearest" });
  };
  const again = (says) => showIssue(org, main, can, issue.identifier, { viewID, message: says, kept });
  const page = issueContext(read, { org, can: issueCan(can, choices.repositories), choices, fail, refresh: again, onDelete: () => go("/" + org.slug + "/issues") });
  const section = issue.kind === "epic" ? kept.epic ??= await epicSection(page, viewID) : null;
  section?.show(page);
  const deliveredAt = issue.status === "delivered" ? statusHistory(issue, read.events).at(-1).at : null;
  const { els, actions } = section ? { els: [] } : journeyParts(page, journey, { branches: read.branches, deliveredAt }, kept);
  recrumb(main, issueCrumbs(page, actions));
  // The section stays in the page while the rest is drawn again, with its scroll and a drag in it.
  putChildren(main, [issueHead(page, read.grants), message ? notice("warning", message.title ?? null, message.text ?? message) : null, error.el, section ? null : standingCard(page, read, journey), ...els,
    h("div", { class: "issue-text" }, descriptionView(org, issue, noDescription(page.can), { onCanvas: true })), section?.el,
    relationsOnPage(page, read.relations), filesOnPage(page, read.files), happenedOnPage(issue, read.events)].filter(Boolean));
  const still = () => error.el.isConnected;
  followLists(read.lists, still, () => {
    kept.check?.();
    return drawAgain(() => again(), still);
  }, { gone: true });
}

// missing is what stands for an issue that org has none of by identifier, for this viewer.
const missing = (org, identifier) => pageHero(identifier + " isn\u2019t there.", "It was deleted, or you may not see it. Cobranch doesn\u2019t say which.",
  visiting(org) ? primaryButton("Back to the repositories", { size: "l", href: base + org.slug, "data-nav": "" }) : primaryButton("Back to the issues", { size: "l", href: base + org.slug + "/issues", "data-nav": "" }));

// epicSection is the issues of page's issue, an epic, on its page: how many are delivered, Add issue, and the view of
// viewID, as Issues shows it (lib/viewbar.js). show(page) draws the epic's progress as page has it. The view follows its
// issues itself, until the Console draws another page.
async function epicSection({ org, can, choices, issue }, viewID) {
  const head = h("div", { class: "epic-section-head" });
  const view = await issuesView({ org, can, choicesRead: choices, epic: issue, viewID });
  return { el: h("section", { class: "epic-section" }, head, view), show: (page) => head.replaceChildren(...epicHead(page, "section")) };
}
