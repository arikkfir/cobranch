import { api } from "../../lib/api.js";
import { issueSubject } from "../../lib/chat.js";
import { leadsTo } from "../../lib/island.js";
import { showIssue } from "../../lib/issuepage.js";
import { holdsIssues, issueCan, issueChoices, issueItem, issueStatuses, latestIssueOrder, latestIssuePaths } from "../../lib/issues.js";
import { openLabels } from "../../lib/labels.js";
import { readTagged } from "../../lib/live.js";
import { askedOf, openNewIssue } from "../../lib/newissue.js";
import { visiting } from "../../lib/organization.js";
import { base } from "../../lib/state.js";
import { issueStatusIcon } from "../../lib/statusicons.js";
import { subjectLine } from "../../lib/subjectline.js";
import { menuDivider, menuGroup, menuItem } from "../../lib/ui/overlay.js";
import { latestIssue } from "../../lib/ui/shell.js";
import { issuesView } from "../../lib/viewbar.js";
import { viewHref, viewIcons } from "../../lib/viewchange.js";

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
// namesIssue is whether sub, what follows issues/ in the address, names an issue, rather than the list or what shows over it.
const namesIssue = (sub) => !!sub && !["new", "labels", "views"].includes(sub);
// allowed opens the list and the labels to a member with issues.read at the organization or on any of its repositories,
// and an issue's page to anyone else too: a visitor reads the issues of the repositories it makes public, one by one, and the API answers no other.
export const allowed = (can, sub, org) => (!visiting(org) && holdsIssues(org, "issues.read")) || namesIssue(sub);
// crumbs names the list, whose own title says where the viewer is, New issue and the labels over it too, or an issue; a visitor's issue
// alone, until its page names its repository's issues before it (issueCrumbs), since a visitor has no list of the
// organization's.
export const crumbs = ({ org, sub }) => visiting(org) ? [{ label: sub, code: true }] : [{ label: "Issues", href: base + org.slug + "/issues", trailHidden: !namesIssue(sub) },
  ...(namesIssue(sub) ? [{ label: sub, code: true }] : [])];
// list is the issues that the page of an issue is under, or the epics.
export const list = ({ sub }) => namesIssue(sub) && "above";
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

export default ({ org, main, can, sub, rest }) => showIssues(org, main, can, sub, rest);

// viewItem is view v of org's issues as one that the section holds: with its icon, and where it shows.
const viewItem = (org, v) => ({ ...v, glyph: viewIcons[v.id] ?? (v.pinned ? "pin" : "layers"), href: base + viewHref(org, {}, v.id).slice(1) });
// showIssues is the Issues page's: a view of the issues, New issue or the labels over one, or an issue's page,
// by what follows issues/. Its address alone shows view All issues, and views/<id> another, as an epic's page does.
async function showIssues(org, main, can, sub, rest) {
  if (sub === "new" && holdsIssues(org, "issues.write")) return showNew(org, main, can);
  if (sub === "labels") return showOver(org, main, can, "all", openLabels);
  if (sub === "views" && rest?.[0]) return main.replaceChildren(...await issuesView({ org, can, viewID: rest[0] }));
  if (namesIssue(sub)) return showIssue(org, main, can, sub, { viewID: (rest?.[0] === "views" && rest[1]) || "all" });
  main.replaceChildren(...await issuesView({ org, can }));
}

// showNew opens New issue, with what its address fills in, over the view All issues, or New epic over Epics.
function showNew(org, main, can) {
  const asked = askedOf(new URLSearchParams(location.search));
  return showOver(org, main, can, asked.kind === "epic" ? "epics" : "all", (page) => openNewIssue(page, asked));
}
// showOver has open show a dialog over the view of viewID, given what the view is built from. The view names itself in the
// address as it draws (issuesView), so closed, the dialog leaves it at its own.
async function showOver(org, main, can, viewID, open) {
  const choicesRead = issueChoices(org);
  main.replaceChildren(...await issuesView({ org, can, viewID, choicesRead }));
  const choices = await choicesRead;
  if (main.isConnected) open({ org, can: issueCan(can, choices.repositories), choices });
}
