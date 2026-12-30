import { api, apiPage, apiPathOf } from "../lib/api.js";
import { h } from "../lib/dom.js";
import { separated } from "../lib/format.js";
import { branchHref, closedStatuses, issuePath, issuesPath } from "../lib/issues.js";
import { replaceKeeping } from "../lib/keepstate.js";
import { drawAgain, followLists } from "../lib/live.js";
import { redirect, unlessLeft } from "../lib/router.js";
import { branchStanding, commitsBrought, issueStanding, movingTitle, nobodyBy, nothingMoving, ownPage, readersNote, rolesHeld, waitingBranches } from "../lib/sentences/person.js";
import { base, me } from "../lib/state.js";
import { issueStatuses } from "../lib/statusicons.js";
import { branchStops } from "../lib/stops.js";
import { subjectLine } from "../lib/subjectline.js";
import { secondaryButton, showBusy, showReady } from "../lib/ui/actions.js";
import { emptyState, failure, hero, inkTile, listOf, listRow, rowAside, sectionHeader, sideNote, sideSection } from "../lib/ui/containers.js";
import { personAvatar } from "../lib/ui/people.js";
import { statusDisc, statusWord } from "../lib/ui/status.js";

// A username's address, /@username (docs/cobranch/designs/mentions.mdx, "A username's address"): a person's page
// (Figma "A person"), or the way to an agent's, in its organization. Whoever the viewer may not see, and a username nobody
// holds, read alike (Figma "Nobody by that name"), so the address never says that a name is held. The router opens it
// (lib/router.js), with draw rather than a default export, so it claims no path of its own among the Console's pages.
export const view = "person";
export const crumbs = ({ rest }) => [{ label: "@" + rest[0], trailHidden: true }];

// draw draws the address of username rest[0] into main: the person who holds it, or, for an agent, its page in its
// organization, in place of the address.
export async function draw({ main, rest }) {
  const username = rest[0];
  const holder = !username ? null : await unlessLeft(api("GET", "/principals/" + encodeURIComponent(username)).catch((err) => {
    if (err.status === 404) return null;
    throw err;
  }));
  const org = holder && holder.organizations[0];
  if (holder && holder.kind === "agent" && org) return redirect("/" + org.slug + "/agents/" + holder.id);
  if (!holder || holder.kind !== "user") return main.replaceChildren(nobody(username));
  await showPerson(main, holder);
}

// nobody is what the address of a username shows when the viewer may see no one by it.
function nobody(username) {
  const [title, text] = nobodyBy(username);
  return emptyState("user", title.map((part) => (part.code ? h("code", {}, part.code) : part)), text, null, { titleTag: "h1", large: true });
}

// showPerson draws the page of person p: who they are, over what they have moving in each organization of theirs that the
// viewer reads, beside those. It follows what it read while it shows. shown is what every draw of the page shares: pageCount,
// how many pages of each list the viewer asked for.
async function showPerson(main, p, shown = { pageCount: 1 }) {
  const isViewer = p.id === me.id, works = await worksOf(p, shown);
  const drawn = h("div", { class: "person" }, topOf(p, works, isViewer), h("div", { class: "person-columns" }, movingPart(main, p, works, { isViewer, shown }), organizationsPart(p, isViewer)));
  replaceKeeping(main, [drawn]);
  const still = () => drawn.isConnected;
  followLists(works.flatMap((work) => work.follow), still, () => drawAgain(() => showPerson(main, p, shown), still), { heldCount: followedCount });
}

// followedCount is how many lists the page asks about at a time, however many organizations it is of: a page may hold three
// requests open.
const followedCount = 3;

// worksOf reads what p has moving in each organization, and once more where the viewer asked for more pages meanwhile, so
// that a draw which a change began before doesn't take away what Show more brought.
async function worksOf(p, shown) {
  const { pageCount } = shown, works = await Promise.all(p.organizations.map((org) => workOf(org, p, pageCount)));
  return pageCount < shown.pageCount ? worksOf(p, shown) : works;
}

// workOf reads what p has moving in org: their branches, and their open issues, those furthest on first, or null for a viewer
// who reads none; needCount is how many of their branches wait for the viewer.
async function workOf(org, p, pageCount) {
  const openIssues = { filter: { conditions: [{ property: "assignee", operator: "any_of", values: [p.id] }, { property: "status", operator: "none_of", values: closedStatuses }] }, sort: "-status,-updated" };
  const [today, assigned] = await Promise.all([pagesOf("/orgs/" + org.slug + "/today?" + new URLSearchParams({ principal: p.id }), pageCount),
    pagesOf(issuesPath(org, openIssues), pageCount).catch((err) => { if (err.status !== 403) throw err; return null; })]);
  const reads = [today, assigned].filter(Boolean);
  return { org, branches: today.pages.flatMap((page) => page.moving.branches), needCount: today.pages[0].moving.needsViewerCount, issues: assigned && assigned.pages.flatMap((page) => page.issues),
    hasMore: reads.some((read) => read.hasMore), follow: reads.flatMap((read) => read.follow) };
}

// pagesOf reads the first pageCount pages of the list at path, and says whether it has more, and what follows them.
async function pagesOf(path, pageCount) {
  const pages = [], follow = [];
  let next = path;
  while (next && pages.length < pageCount) {
    const page = await apiPage(next);
    pages.push(page.data);
    follow.push([apiPathOf(next), page.tag]);
    next = page.next;
  }
  return { pages, hasMore: Boolean(next), follow };
}

// topOf says who p is, what they are in the organizations that the viewer reads, and how many of their branches wait for the
// viewer. The viewer's own page leads to what they may change of it.
function topOf(p, works, isViewer) {
  const needCount = works.reduce((sum, work) => sum + work.needCount, 0), needs = works.flatMap(({ branches }) => branches.map(({ need }) => need).filter(Boolean));
  return hero(p.displayName, h("code", {}, "@" + p.username), { lead: personAvatar(p.displayName, { size: 88 }), under: [rolesHeld(p.organizations), isViewer ? ownPage : null].filter(Boolean).join(" ") || null,
    underWaits: !isViewer && needCount ? waitingBranches(p.displayName, needCount, needs) : null, end: isViewer ? secondaryButton("Edit your profile", { size: "l", glyph: "settings", href: base + "settings", "data-nav": "" }) : null });
}

// needOrder is the order of the branches that wait for the viewer, by why, before those that wait for nobody.
const needOrder = ["fix", "review", "merge", undefined];
const byNeed = (a, b) => needOrder.indexOf(a.need) - needOrder.indexOf(b.need) || new Date(b.branch.updatedAt) - new Date(a.branch.updatedAt);

// movingPart is what p has moving: their branches, those that wait for the viewer first, as the API orders them in one
// organization, then their open issues, or that there is nothing, over a note on who reads it.
function movingPart(main, p, works, { isViewer, shown }) {
  const branches = works.flatMap(({ org, branches }) => branches.map((moved) => ({ ...moved, org }))).sort(byNeed), issues = works.flatMap(({ org, issues }) => (issues ?? []).map((issue) => ({ issue, org })));
  const { el: failed, fail } = failure();
  const more = works.some((work) => work.hasMore) ? secondaryButton("Show more", { size: "m", "data-key": "more", onclick: () => {
    showBusy(more);
    shown.pageCount++;
    showPerson(main, p, shown).catch((err) => { shown.pageCount--; showReady(more); fail(err); });
  } }) : null;
  const rows = [...branches.map((moved) => branchRow(moved, works.length > 1)), ...issues.map(({ issue, org }) => issueRow(org, issue, p, isViewer))];
  const [title, text] = nothingMoving(p.displayName, isViewer, works.every(({ issues }) => issues));
  return h("section", { class: "person-moving" }, sectionHeader(movingTitle(p.displayName, isViewer)), failed,
    rows.length ? h("div", { class: "person-list" }, listOf(rows, { onPage: true })) : emptyState("git-branch", title, text, null, { titleTag: "h3", large: true }), more ? h("div", {}, more) : null, sideNote(readersNote(isViewer)));
}

// branchRow is a branch of theirs: its name and number, over its repository, with its organization's where the page is of
// several, and what it waits for, with its stops and how it stands.
function branchRow({ org, repository, branch, need }, isOfSeveral) {
  const { tone, glyph, word, says } = branchStanding(branch, need);
  return listRow({ lead: statusDisc(tone, glyph), title: branch.name, number: "#" + branch.number, code: true, href: branchHref(org, repository, branch.name),
    meta: separated([(isOfSeveral ? org.slug + "/" : "") + repository, says, commitsBrought(branch.stops)]), dots: branchStops("#" + branch.number, branch.stops) }, rowAside(statusWord(tone, null, word), { width: "state" }));
}

// issueRow is an issue assigned to p.
function issueRow(org, issue, p, isViewer) {
  const { tone, glyph, word, says } = issueStanding(issueStatuses[issue.status], p.displayName, isViewer);
  return listRow({ lead: statusDisc(tone, glyph), title: subjectLine(issue.title), number: issue.identifier, href: base + issuePath(org, issue).slice(1), meta: says }, rowAside(statusWord(tone, null, word), { width: "state" }));
}

// organizationsPart are the organizations of p that the viewer reads, each with what p is there; none on the page of a viewer
// who is in none.
const organizationsPart = (p, isViewer) => (p.organizations.length ? h("aside", {}, sideSection(isViewer ? "Your organizations" : "Organizations you share", listOf(p.organizations.map((org) =>
  listRow({ lead: inkTile({ name: org.name, small: true }), title: org.name, href: base + org.slug }, rowAside(org.roles.map((role) => role.name).join(", ") || "Member"))), { flush: true }))) : null);
