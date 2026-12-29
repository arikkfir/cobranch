// A live branch's page, as the Branch screens draw it. Its changes are a page of their own (change.js), under the same
// heading, merge status and Facets, and what its merge waits for is branchmerge.js's.

import { commitAnnotations } from "./annotations.js";
import { api, apiPage } from "./api.js";
import { archivedNamed } from "./archived.js";
import { autoMergedFor, autoMergedHow } from "./automerge.js";
import { archiveDialog, branchNumber, branchPill, descriptionCard, mayArchive } from "./branches.js";
import { linkDialog } from "./branchissues.js";
import { addToQueue, mergeCard, mergeDialog, mergeStatus, reviewTaskLink } from "./branchmerge.js";
import { copyBranchName } from "./code.js";
import { h } from "./dom.js";
import { environmentsOf } from "./environments.js";
import { commitLink, fromNow, plural, shortSHA, whenExactly } from "./format.js";
import { commitListRow } from "./history.js";
import { icon } from "./icons.js";
import { branchIssueLinks, holdsIssues } from "./issues.js";
import { readTagged } from "./live.js";
import { newestRuns, shownStatus } from "./mergequeue.js";
import { visiting } from "./organization.js";
import { author as authorPrincipal, principal } from "./principal.js";
import { requiredReviewers, reviewerStanding, reviewersOf } from "./reviewerdata.js";
import { commitReviews, reviewDrafting } from "./reviews.js";
import { go, redirect, render } from "./router.js";
import { branchJobs } from "./runs.js";
import { base } from "./state.js";
import { sectionFacets } from "./tabs.js";
import { ghostButton, link, secondaryButton, showBusy, showReady } from "./ui/actions.js";
import { card, cardBody, cardNote, emptyCard, listOf, listRow, noticeWith, pageHeader, well } from "./ui/containers.js";
import { menuDivider, menuItem, moreButton } from "./ui/overlay.js";
import { pill, statusIcon } from "./ui/status.js";

// branchTabs are a branch's tabs, by the name its page's tab= names: what it is and would merge, then its changes,
// the runs of its head and its environments; each counts as the page view it names. The default branch merges
// nothing, so it has no changes. An archived branch's page has them too (archived.js).
export const branchTabs = {
  "": { label: "Overview", view: "repository.branch" },
  changes: { label: "Files changed", view: "repository.changes" },
  jobs: { label: "Jobs", view: "repository.runs" },
  environment: { label: "Environment", view: "repository.environments" },
};

// tabShown is the branch's tab the page's address names, its overview when it names none it has.
export const tabShown = () => {
  const tab = new URLSearchParams(location.search).get("tab") || "";
  return Object.hasOwn(branchTabs, tab) ? tab : "";
};

// liveBranch reads the repository's live branch name, which the page follows, or answers null when no live branch has it.
export async function liveBranch(ctx, name) {
  const branchPath = ctx.path + "/branches/" + encodeURIComponent(name);
  try {
    const { data, tag } = await readTagged(branchPath);
    ctx.follow(branchPath, tag);
    return data;
  } catch (err) {
    if (err.status !== 404) throw err;
    return null;
  }
}

// branchPage is the page of the live branch b: what stands over every part of it (branchTop), and the tab the address
// names but its changes, which are a page of their own (change.js): its overview, with the agents reviewing its head,
// the runs of its head and the jobs it starts by hand, or its environments. It follows what its tab shows; b's own
// answer holds its head's annotations and reviews.
export async function branchPage(ctx, b) {
  const tab = tabShown() === "changes" ? "" : tabShown();
  const environments = branchEnvironments(ctx, b);
  return [...await branchTop(ctx, b, tab, environments), ...await tabContent(ctx, b, tab, environments)].filter(Boolean);
}

// branchEnvironments are b's environments, being read: the path they are read at, and their answer.
function branchEnvironments({ path }, b) {
  const environmentsPath = path + "/environments?" + new URLSearchParams({ branch: b.name });
  return { path: environmentsPath, read: readTagged(environmentsPath) };
}

// branchTop is what stands over b's tab: its heading, with Queue when ready and its menu for a viewer who may, and with
// the address of its environment when exactly one has one; why its settings don't parse; how its merge stands,
// requirement by requirement; and the Facets of its tabs. environments are b's, which branchEnvironments reads.
export async function branchTop(ctx, b, tab, environments = branchEnvironments(ctx, b)) {
  const status = b.status ? await mergeStatus(ctx, b, tab) : null;
  return [branchHeader(ctx, b, environments.read.then((r) => r.data.environments)), settingsError(ctx.at, b), status,
    branchFacets(ctx, { name: b.name, shown: tab, hasChanges: b.base, hrefOf: (t) => ctx.at.branchPage(b.name, t), branchPath: ctx.path + "/branches/" + encodeURIComponent(b.name), runFilter: { sha: b.head } })];
}

// tabContent is what b's tab shows, its overview when tab is empty.
async function tabContent(ctx, b, tab, environments) {
  const { path, at, can, fail } = ctx;
  if (tab === "jobs") return branchJobs(path, at, b, can, fail, ctx.follow);
  if (tab === "environment") {
    const { data, tag } = await environments.read;
    ctx.follow(environments.path, tag);
    return environmentsOf(ctx, b, data.environments);
  }
  const annotations = b.commit ? commitAnnotations(path, b.commit, can, { pageOf: await annotationPages(ctx, b, environments), at }) : null;
  if (!b.status) return [await recentCommits(ctx, b), mergeCard(ctx, b), annotations];
  return [descriptionCard(path, b, can, true, render), b.status === "merged" ? null : await branchCommits(ctx, b), annotations, reviewersCard(ctx, b),
    b.commit ? commitReviews(path, b.commit, can, fail, { drafting: reviewDrafting(path, b, can), at }) : null];
}

// reviewersCard is Reviewers: each person and agent reviewing b's head, a row each (Pattern/Reviewer row), with how
// they stand, Required for one whose approval b's base requires, and, for an agent and a viewer who may push, Start
// review for a task that waits for a member or a required agent that hasn't reviewed the head, or Review again once it
// has; null when nobody reviews it.
function reviewersCard({ org, path, at, can, fail }, b) {
  const reviewers = reviewersOf(b);
  if (!reviewers.length || !b.commit) return null;
  const required = requiredReviewers(b);
  const ask = (username, button) => {
    showBusy(button);
    api("POST", path + "/branches/" + encodeURIComponent(b.name) + "/review", { agent: username })
      .then(render, (err) => { showReady(button); fail(err); });
  };
  const row = (item) => {
    const s = reviewerStanding(item, b.commit.reviews, commitLink(at, b.head));
    const label = !item.agent || !item.username ? null : s.waiting ? "Start review" : s.open ? null : "Review again";
    return listRow({ lead: statusIcon(s.tone, s.icon), title: principal({ ...item.reviewer, username: item.username }, { agent: item.agent, org }), line: true, wrapped: true,
      mark: required.has(item.reviewer.id) ? pill("Required") : null, meta: [s.words, item.task ? [" · ", reviewTaskLink(org, item.task)] : null] },
    label && can("repo.push") ? ghostButton(label, { size: "xs", onclick: (e) => ask(item.username, e.currentTarget) }) : null);
  };
  return card({ title: "Reviewers", meta: ["on ", h("code", {}, commitLink(at, b.head))], id: "reviewers" }, listOf(reviewers.map(row)));
}

// annotationPages answers the Console's page of each annotation on b's head that has one: a job's latest run there, or
// the environment of b whose target set it. What fails to arrive leaves those names to their links.
async function annotationPages({ path, at }, b, environments) {
  const [runs, list] = await Promise.all([
    api("GET", path + "/runs?" + new URLSearchParams({ sha: b.commit.sha, limit: "100" })).then((p) => p.runs, () => []),
    environments.read.then((r) => r.data.environments, () => [])]);
  const pages = new Map();
  for (const [jobID, r] of newestRuns(runs)) pages.set(jobID, at.run(r.number));
  for (const e of list) if (e.target && !pages.has(e.target.id)) pages.set(e.target.id, at.environment(e.id));
  return (a) => (a.principal && pages.get(a.principal.id)) || null;
}

// branchFacets are the Facets of a branch's tabs, which name says whose they are, each a link to its page at hrefOf(tab),
// the shown one current: Files changed, which a branch with changes to show has (hasChanges), with the files that the diff
// at branchPath changes, and Jobs with the runs that runFilter finds.
export const branchFacets = ({ path }, { name, shown, hasChanges, hrefOf, branchPath, runFilter }) => {
  const counts = {
    changes: () => api("GET", branchPath + "/diff-counts").then((c) => c.fileCount || null),
    jobs: () => api("GET", path + "/runs?" + new URLSearchParams({ ...runFilter, limit: "1" })).then((page) => page.total || null),
  };
  return sectionFacets(name, Object.entries(branchTabs).filter(([t]) => hasChanges || t !== "changes")
    .map(([t, { label }]) => ({ words: label, href: hrefOf(t), current: t === shown, count: counts[t] }))).el;
};

// branchHeader is b's heading: its name and status, who wants to merge what into its base, when it was created and the
// issues it works on; and Environment, which opens the address of its one environment that has one, then Queue when
// ready, until b is in the queue, and the branch's menu, for a viewer who may use them: a member, since a visitor
// reaches its history from its commits.
// Copy branch name follows the name.
function branchHeader(ctx, b, environments) {
  const more = visiting(ctx.org) ? null : moreButton("More", () => branchItems(ctx, b), { type: "outlined", size: 36 });
  const environment = h("span", { hidden: true });
  // Environments that fail to arrive leave the header without the button.
  environments.then((list) => {
    const open = list.filter((e) => e.url);
    if (open.length === 1) environment.replaceWith(secondaryButton(["Environment", icon("external-link")], { size: "m", href: open[0].url, target: "_blank", rel: "noopener", title: "Open " + open[0].url }));
  }, () => {});
  return pageHeader({ glyph: "git-branch", title: b.name, code: true, mark: [copyBranchName(b.name), b.status ? branchPill(shownStatus(b)) : pill("Default branch")],
    description: [branchNumber(b), branchMeta(ctx, b)], actions: [environment, addToQueue(ctx, b), more] });
}

// branchMeta is the line under b's name: whose head it is and what it would merge, or what it is, when it was created,
// and the issues it works on that the viewer reads.
function branchMeta({ org, at }, b) {
  const author = b.commit && b.commit.author;
  const who = author ? [authorPrincipal(author)] : [];
  const into = [" into ", h("code", {}, b.base)];
  const head = link(h("code", {}, shortSHA(b.head)), at.commit(b.head), { inSentence: true, "data-nav": "" });
  const holder = autoMergedFor(b);
  let what;
  if (!b.status) what = [...who, author ? " pushed " : "At ", head, " · updated ", fromNow(b.updatedAt)];
  else if (b.status === "merged") what = ["Merged", ...into, holder ? [" " + autoMergedHow(b) + ", for ", principal(holder)] : b.merge && b.merge.by ? [" by ", principal(b.merge.by)] : "", " ",
    fromNow(b.merge ? b.merge.at : b.updatedAt)];
  else if (b.ahead === undefined) what = [...who, " pushed ", head, "; Cobranch is working out what it would merge", ...into];
  else if (!b.ahead) what = ["Nothing to merge: every commit of it is in ", h("code", {}, b.base), " already"];
  else what = [...who, " wants to merge ", plural(b.ahead, "commit"), ...into];
  const issues = b.issues ? branchIssueLinks(org, b.issues) : null;
  return [...what, b.status ? [" · created ", h("span", { title: whenExactly(b.createdAt) }, fromNow(b.createdAt))] : null, issues];
}

// settingsError says why the /cobranch.yaml at b's head doesn't parse, and that its jobs run nothing until it does;
// null when it parses.
function settingsError(at, b) {
  if (!b.settingsError) return null;
  return noticeWith({ tone: "danger", lead: icon("octagon-alert"), title: ["/cobranch.yaml doesn't parse at ", commitLink(at, b.head)], text: "Its jobs run nothing at this head until it does:",
    beneath: well(b.settingsError, { code: true }) });
}

// branchCommits is the card of the commits b would merge: the first of its first-parent history, as many as it is
// ahead of its base, which are exactly those while none of them is a merge; at most a page of them.
async function branchCommits({ path, at }, b) {
  const commits = card({ title: "Commits", meta: b.ahead === undefined ? null : b.ahead + " ahead of " + b.base + (b.behind ? " · " + b.behind + " behind" : "") });
  if (!b.ahead) {
    commits.append(cardNote(b.ahead === 0 ? "None to merge."
      : "Cobranch counts them once it has processed the push that last moved the branch."));
    return commits;
  }
  const limit = Math.min(b.ahead, 100);
  const page = await apiPage(path + "/commits?" + new URLSearchParams({ branch: b.name, limit }));
  commits.append(listOf(page.data.commits.map(commitListRow(at, b.name))));
  if (b.ahead > limit) commits.append(cardBody(secondaryButton("All its history", { size: "xs", href: at.history(b.name), "data-nav": "" })));
  return commits;
}

// recentCommits is the card of the default branch's newest commits, with a link to all its history.
async function recentCommits({ path, at }, b) {
  const page = await apiPage(path + "/commits?" + new URLSearchParams({ branch: b.name, limit: 10 }));
  return card({ title: "Commits", actions: link("History", at.history(b.name), { "data-nav": "" }) }, listOf(page.data.commits.map(commitListRow(at, b.name))));
}

// noLiveBranch is what a name no live branch has shows: the page of the branch archived last under it, which it opens
// in its place, on the tab the address names and with its anchor, such as a message's link, or that the repository has
// had none.
export async function noLiveBranch({ path, at, root }, name) {
  const archived = await archivedNamed(path, name);
  if (archived) {
    redirect(at.archived(archived.id).slice(base.length - 1));
    return [];
  }
  return [emptyCard("git-branch", "No branch " + name, "No branch of this repository has had that name.",
    secondaryButton("Branches", { size: "m", href: root + "/branches", "data-nav": "" }), { titleTag: "h1" })];
}

// branchItems are the rows of b's menu (Branch more-menu): its links to issues, for a viewer who may link one; its
// history; Merge now, skipping the queue, for one who may bypass its requirements, whatever b's status; and Archive
// branch.
function branchItems(ctx, b) {
  const { at, can } = ctx;
  const live = b.base && b.status !== "merged";
  const skip = live && b.ahead && can("repo.merge") && can("repo.bypass");
  return [b.base && holdsIssues(ctx.org, "issues.write") ? menuItem("Link to an issue", { glyph: "circle-dot", onclick: () => linkDialog(ctx, b) }) : null,
    menuItem("History", { glyph: "history", href: at.history(b.name), "data-nav": "" }),
    skip ? [menuDivider(), menuItem("Merge now, skipping the queue", { glyph: "git-merge", onclick: () => mergeDialog(ctx, b) })] : null,
    mayArchive(b, can) ? [menuDivider(), menuItem("Archive branch", { glyph: "archive", onclick: () => archiveDialog(ctx, b, () => go(at.branchPage(b.name).slice(base.length - 1))) })] : null];
}
