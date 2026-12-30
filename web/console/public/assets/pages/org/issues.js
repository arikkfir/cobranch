import { api } from "../../lib/api.js";
import { issueSubject } from "../../lib/chat.js";
import { leadsTo } from "../../lib/island.js";
import { showIssue } from "../../lib/issuepage.js";
import { holdsIssues, issueCan, issueItem, issueStatuses, latestIssueOrder, latestIssuePaths } from "../../lib/issues.js";
import { showLabels } from "../../lib/labels.js";
import { pageHeading } from "../../lib/layout.js";
import { readTagged } from "../../lib/live.js";
import { newKind, showNewIssue } from "../../lib/newissue.js";
import { visiting } from "../../lib/organization.js";
import { base } from "../../lib/state.js";
import { issueStatusIcon } from "../../lib/statusicons.js";
import { subjectLine } from "../../lib/subjectline.js";
import { primaryButton } from "../../lib/ui/actions.js";
import { menuDivider, menuGroup, menuItem } from "../../lib/ui/overlay.js";
import { latestIssue } from "../../lib/ui/shell.js";
import { issuesView, viewHref, viewIcons } from "../../lib/viewbar.js";

// nav is the island's Issues, whose menu holds the views, then five issues at most, from those the viewer opened last and
// the open ones that changed last (lib/issues.js latestIssueOrder), then New issue. It follows the open ones; the views
// have no ETag to follow, so the pages that pin, rename or delete one read the section again. Views that couldn't be read are
// null, and the menu shows without them.
export const nav = { label: "Issues", order: 10, icon: "circle-dot", itemOrder: latestIssueOrder, items: readLatest, rows: issueRows };
async function readLatest({ org, visited }) {
  const paths = latestIssuePaths(org, visited);
  const views = visiting(org) ? Promise.resolve([]) : api("GET", "/orgs/" + org.slug + "/issue-views").then((d) => d.views.map((v) => viewItem(org, v))).catch(() => null);
  const lists = await Promise.all(paths.map((path) => readTagged(path)));
  const listed = new Map(lists.flatMap((l) => l.data.issues).map((i) => [i.number, issueItem(org, i)]));
  return { items: [...listed.values()], views: await views, sought: visited, follow: [paths[0], lists[0].tag] };
}
function issueRows({ org, href, read, latest }) {
  return [
    menuGroup("Views", [menuItem("All issues", { glyph: viewIcons.all, ...leadsTo(href, { exact: true }) }), ...pinnedViews(read?.views ?? []).map((v) =>
      menuItem(v.id === "mine" ? "My issues" : v.name, { glyph: v.glyph, ...leadsTo(v.href, { exact: true }) }))]),
    latest((i) => latestIssue(i.identifier, subjectLine(i.title), { lead: issueStatusIcon(issueStatuses[i.status]), ...leadsTo(i.href) }), { heading: "Lately", nothing: "No issue yet." }),
    holdsIssues(org, "issues.write") ? [menuDivider(), menuItem("New issue", { glyph: "plus", ...leadsTo(href + "/new") })] : null];
}
// pinnedViews are the ones of views that the menu shows under All issues: Board, My issues and Epics, built in, then those
// the viewer pinned, by name.
function pinnedViews(views) {
  const builtInIDs = Object.keys(viewIcons), builtIn = views.filter((v) => v.builtIn && v.id !== "all" && viewIcons[v.id]);
  return [...builtIn.sort((a, b) => builtInIDs.indexOf(a.id) - builtInIDs.indexOf(b.id)), ...views.filter((v) => !v.builtIn && v.pinned).sort((a, b) => a.name.localeCompare(b.name))];
}
// allowed opens the list and the labels to a member with issues.read at the organization or on any of its repositories,
// and an issue's page to anyone else too: a visitor reads the issues of the repositories it makes public, one by one, and the API answers no other.
export const allowed = (can, sub, org) => (!visiting(org) && holdsIssues(org, "issues.read")) || (!!sub && sub !== "new" && sub !== "labels" && sub !== "views");
// crumbs names the list, its labels, its form or an issue; a visitor's issue alone, until its page names its repository's
// issues before it (visitorCrumbs), since a visitor has no list of the organization's.
export const crumbs = ({ org, sub }) => sub === "labels" ? [{ label: "Labels" }] : visiting(org) ? [{ label: sub, code: true }] : [{ label: "Issues", href: base + org.slug + "/issues" },
  ...(sub === "new" ? [{ label: "New" }] : sub === "views" ? [] : sub ? [{ label: sub, code: true }] : [])];
// visitorsSeeSubject says that a visitor reads an issue's comments on its page; subject is that conversation, where what
// the viewer may do is what the issue says, unless they may do everything at the organization, or only visit it.
export const visitorsSeeSubject = true;
export const placement = "beside";
export const hint = "Ask about these issues, or give an agent work";
export const subject = ({ org, can, sub }) => {
  const number = sub && /^(?:[A-Za-z][A-Za-z0-9]*-)?(\d+)$/.exec(sub);
  if (!number) return null;
  const subjectFor = (canHere) => issueSubject(org, Number(number[1]), sub, canHere);
  if (visiting(org) || can("issues.manage")) return subjectFor(can);
  return api("GET", "/orgs/" + org.slug + "/issues/" + number[1]).then((issue) => subjectFor((p) => issueCan(can, [])(p, issue)));
};

// heading is the issues' Page header, with New issue, or New epic over the view Epics, for a viewer with issues.write
// on any repository, over the view the page shows; New issue's, New epic's and Labels'; and none on an issue's page, which heads itself.
export const heading = ({ org, sub, rest }) => {
  if (sub === "new" && newKind() === "epic") return pageHeading({ title: "New epic", description: "Say what the work is for, and when it is done. Its issues say how, one by one." });
  if (sub === "new") return pageHeading({ title: "New issue", description: "Say what should change and why. Assign it to an agent to have it plan the work first." });
  if (sub === "labels") return pageHeading({ title: "Labels", description: org.name + "'s labels, shared by every repository's issues. A label an issue names that doesn't exist yet is created here.", actions: [] });
  if (sub && sub !== "views") return null;
  return pageHeading({ title: "Issues", description: "What " + org.name + " has decided to do, across its repositories. Assign an issue to an agent and it plans the work first.",
    actions: holdsIssues(org, "issues.write") ? [newIssueButton(org, sub === "views" && rest?.[0] === "epics" ? "epic" : "issue")] : [] });
};
export default ({ org, main, can, sub, rest, head }) => showIssues(org, main, can, sub, rest, head);

const newIssueButton = (org, kind) => primaryButton("New " + kind, { size: "m", glyph: "plus", href: base + org.slug + "/issues/new" + (kind === "epic" ? "?kind=epic" : ""), "data-nav": "" });

// viewItem is view v of org's issues as one that the section holds: with its icon, and where it shows.
const viewItem = (org, v) => ({ ...v, glyph: viewIcons[v.id] ?? (v.pinned ? "pin" : "layers"), href: base + viewHref(org, {}, v.id).slice(1) });
// showIssues is the Issues page's: a view of the issues, the form that creates one, the labels, or an issue's page,
// by what follows issues/. Its address alone shows view All issues, and views/<id> another, as an epic's page does.
async function showIssues(org, main, can, sub, rest, head) {
  if (sub === "new" && holdsIssues(org, "issues.write")) return showNewIssue(org, main, can);
  if (sub === "labels") return showLabels(org, main, can, head);
  if (sub === "views" && rest?.[0]) return main.replaceChildren(...await issuesView({ org, can, viewID: rest[0] }));
  if (sub && sub !== "new" && sub !== "views") return showIssue(org, main, can, sub, { viewID: (rest?.[0] === "views" && rest[1]) || "all" });
  main.replaceChildren(...await issuesView({ org, can }));
}
