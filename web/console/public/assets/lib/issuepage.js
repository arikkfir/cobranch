// An issue's page, and an epic's (pages/org/issues.js showIssues): what lib/issue.js draws of the issue, laid out, live,
// and with an epic's issues under it.

import { agentAtWork, needsYouNotice } from "./agentatwork.js";
import { h, putChildren } from "./dom.js";
import { epicHead } from "./epic.js";
import { branchesCard, descriptionView, giveToAgent, issueActivity, issueContext, issueFacts, issueHeader, noDescription, readIssue, relationsCard,
  sharedCard } from "./issue.js";
import { filesCard } from "./issuefiles.js";
import { issueCan, issueChoices, issueItem } from "./issues.js";
import { recrumb } from "./layout.js";
import { drawAgain, followLists } from "./live.js";
import { visiting } from "./organization.js";
import { go, redirect, unlessLeft } from "./router.js";
import { remember } from "./sections.js";
import { base } from "./state.js";
import { secondaryButton } from "./ui/actions.js";
import { card, emptyCard, factsOf, failure, notice } from "./ui/containers.js";
import { issuesView } from "./viewbar.js";
import { viewHref } from "./viewchange.js";

// visitorCrumbs is an issue's breadcrumbs as a visitor reads it: under its repository's issues, where they found it.
const visitorCrumbs = (org, main, issue) => recrumb(main, [{ label: org.name, href: base + org.slug },
  ...(issue.repository ? [{ label: issue.repository.slug, href: base + org.slug + "/" + issue.repository.slug, code: true },
    { label: "Issues", href: base + org.slug + "/" + issue.repository.slug + "/issues" }] : []), { label: issue.identifier, code: true }]);

// showIssue is an issue's page: its key, status and title over its rendered description, its files, its relations to
// other issues, the branches linked to it and its activity, oldest first, under a notice while its agent waits for the
// viewer, without its comments, which the
// conversation holds; beside them, its properties, each changed from its menu for a viewer with issues.write on it, from the
// version the page shows, the agent that works on it (agentAtWork) or Give it to an agent, and for a member whom it is shared with. An epic's page shows its issues (epicSection), at the page's full
// width, in place of branches and of Give it to an agent, in the view of viewID; epic is the section that shows them
// already, when the page draws itself again, with message, what it has to say. It opens the issue by the number its
// identifier ends in, so a link made before the organization changed its key still opens it. It follows the issue, its
// activity, its files, its relations and its branches, and draws itself again once one changes, or once the issue is
// deleted. A visitor finds it under its repository's issues in the breadcrumbs.
export async function showIssue(org, main, can, identifier, { viewID = "all", message = "", epic = null } = {}) {
  const number = /^(?:[A-Za-z][A-Za-z0-9]*-)?(\d+)$/.exec(identifier);
  if (!number) return redirect("/" + org.slug + "/issues");
  let read, choices;
  try {
    [read, choices] = await unlessLeft(Promise.all([readIssue(org, number[1], !visiting(org)), issueChoices(org)]));
  } catch (err) {
    if (err.status !== 404) throw err;
    return main.replaceChildren(emptyCard("circle-dot", "No such issue",
      "There is no " + (visiting(org) ? "public issue " : "issue ") + identifier + " in " + org.name + ".",
      visiting(org) ? secondaryButton("Back to its repositories", { size: "m", href: base + org.slug, "data-nav": "" })
        : secondaryButton("Back to the issues", { size: "m", href: base + org.slug + "/issues", "data-nav": "" })));
  }
  const { issue } = read;
  if (issue.identifier !== identifier) return redirect(viewHref(org, { epic: issue }, viewID));
  if (visiting(org)) visitorCrumbs(org, main, issue);
  else remember(org, "issues", issueItem(org, issue));
  const error = failure();
  const again = (says) => showIssue(org, main, can, issue.identifier, { viewID, message: says, epic: section });
  const page = issueContext(read, { org, can: issueCan(can, choices.repositories), choices, fail: error.fail, refresh: again, onDelete: () => go("/" + org.slug + "/issues") });
  const section = issue.kind === "epic" ? epic || await epicSection(page, viewID) : null;
  section?.show(page);
  const columns = (...parts) => h("div", { class: "issue-columns" }, h("div", { class: "issue-main" }, issueHeader(page), needsYouNotice(page, read.drive), descriptionView(org, issue, noDescription(page.can), { onCanvas: true }), parts),
    h("aside", { class: "issue-side" }, card({}, factsOf(issueFacts(page))), agentAtWork(page, read.drive) || giveToAgent(page), sharedCard(page, read.grants)));
  const files = filesCard(page, read.files);
  const relations = relationsCard(page, read.relations);
  const activity = issueActivity(issue, read.events);
  // The section stays in the page while the rest is drawn again, with its scroll and a drag in it.
  putChildren(main, [message ? notice("warning", null, message) : null, error.el,
    ...(section ? [columns(), section.el, files, relations, activity] : [columns(files, relations, branchesCard(org, issue, read.branches), activity)])].filter(Boolean));
  const still = () => error.el.isConnected;
  followLists(read.lists, still, () => drawAgain(() => again(), still), { gone: true });
}

// epicSection is the issues of page's issue, an epic, on its page: how many are delivered, Add issue, and the view of
// viewID, as Issues shows it (lib/viewbar.js). show(page) draws the epic's progress as page has it. The view follows its
// issues itself, until the Console draws another page.
async function epicSection({ org, can, choices, issue }, viewID) {
  const head = h("div", { class: "epic-section-head" });
  const view = await issuesView({ org, can, choicesRead: choices, epic: issue, viewID });
  return { el: h("section", { class: "epic-section" }, head, view), show: (page) => head.replaceChildren(...epicHead(page, "section")) };
}
