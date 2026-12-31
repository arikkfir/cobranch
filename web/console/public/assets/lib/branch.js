// A live branch's page, as the Branch screens draw it: its name and what it is for, how it stands on its way to live, in a
// sentence over its stops, and the part of the stop that shows: Push, its commits and its files; Checks
// (branchchecks.js); Preview, its environments; Review (branchreviews.js); Queue (branchqueue.js); and Live, main's
// environments. Its change is reviewed on a page of its own (change.js), and its activity stands beside. The default
// branch, which merges into nothing, has its checks, what runs it, what it asks of a merge and its latest commits instead.

import { api, apiPage } from "./api.js";
import { archivedNamed } from "./archived.js";
import { branchPath, historyOf } from "./branchdata.js";
import { archiveDialog, branchPill, editDescription, mayArchive } from "./branches.js";
import { checksPart } from "./branchchecks.js";
import { linkDialog } from "./branchissues.js";
import { branchActivity } from "./branchactivity.js";
import { addToQueue, mergeCard, mergeDialog, removeFromQueue } from "./branchmerge.js";
import { branchPart, branchReads, foldedText, partNote, said, sentenceAction } from "./branchparts.js";
import { queuePart } from "./branchqueue.js";
import { reviewPart } from "./branchreviews.js";
import { copyBranchName, copyBranchReference } from "./code.js";
import { isTornDown } from "./deliveries.js";
import { h } from "./dom.js";
import { archivedDeliveries, startDelivery } from "./environment.js";
import { commitLink, fromNow, plural, whenExactly } from "./format.js";
import { commitRowOf } from "./history.js";
import { icon } from "./icons.js";
import { holdsIssues } from "./issues.js";
import { readTagged } from "./live.js";
import { shownStatus } from "./mergequeue.js";
import { visiting } from "./organization.js";
import { arrival } from "./place.js";
import { author, principal } from "./principal.js";
import { go, redirect, render, unlessLeft } from "./router.js";
import { aheadWords, previewNote, purposeOf, pushSays, stopNamed, wayOf } from "./sentences/branch.js";
import { allCommits, environmentRow, hasChange, liveNote, wholeChange } from "./sentences/branchrows.js";
import { environmentStanding } from "./sentences/environments.js";
import { base, me } from "./state.js";
import { issueIcon } from "./statusicons.js";
import { branchStops } from "./stops.js";
import { plainSubject } from "./subjectline.js";
import { ghostButton, link, secondaryButton } from "./ui/actions.js";
import { commitRows, diffStat } from "./ui/code.js";
import { card, emptyCard, listOf, listRow, noticeWith, pageHeader, well } from "./ui/containers.js";
import { menuDivider, menuItem, moreButton } from "./ui/overlay.js";
import { pill, statusDisc } from "./ui/status.js";

// commitCount is how many of a branch's commits its page lists before the link to all of them, and fileCount how many of the
// files it changes.
const commitCount = 10, fileCount = 4;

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

// shownStop is the stop that a branch's page opened at, and the arrival (lib/place.js) it opened at: the page drawn again, as
// the branch moves on, stays at it.
let shownStop = { arrival: null, name: null };

// anchoredStops are the stops that hold what older links to a part of the page name.
const anchoredStops = { "#annotations": "checks", "#reviews": "review", "#reviewers": "review" };

// stopInAddress is the stop of b that the page's address names, if any.
export const stopInAddress = (b) => stopNamed(b, new URLSearchParams(location.search).get("tab") ?? "") ?? anchoredStops[location.hash];

// stopOf is the stop whose part b's page shows: the one that its address names, or else the one that b stood at as the page
// opened.
function stopOf(b) {
  const named = stopInAddress(b);
  if (named) return named;
  if (shownStop.arrival !== arrival) shownStop = { arrival, name: b.stops.at };
  return shownStop.name;
}

// partsOfStops draw what the page of a branch, live or archived, shows of each of its stops, from what branchReads reads.
export const partsOfStops = { push: pushPart, checks: checksPart, preview: previewPart, review: reviewPart, queue: queuePart, live: livePart };

// branchPage is the page of the live branch b. It follows b, whose answer holds its stops, its annotations and its reviews,
// and what the part that shows reads besides.
export async function branchPage(ctx, b) {
  const reads = branchReads(ctx, b);
  if (!b.base) return mainPage(ctx, b, reads);
  // What a part shows of the activity it shows once pressed, when the activity is there.
  const own = { ...ctx, activity: { show: (filter) => activity.show(filter) } };
  const stop = stopOf(b), [way, part] = await Promise.all([wayCard(ctx, b, stop, reads), partsOfStops[stop](own, b, reads)]), activity = branchActivity(ctx, b);
  return [h("div", { class: "branch-page" }, branchTop(ctx, b, branchPill(shownStatus(b)), branchTools(ctx, b), activity.tabs), settingsError(ctx.at, b), way, part), activity.box];
}

// branchTop is the top of b's page: its name, its number and status, the pill of how it stands, what it says of itself, and who
// wants what of it, with tools, what can be done with it, and tabs, those of its activity (lib/pageactivity.js).
export function branchTop(ctx, b, status, tools, tabs) {
  return h("div", { class: "branch-top" },
    pageHeader({ large: true, marksOver: true, title: b.name, mark: [h("span", { class: "branch-copy" }, copyBranchName(b.name)),
      b.base ? h("span", { class: "branch-number" }, "#" + b.number, copyBranchReference(ctx.org, ctx.repo, b.number)) : null, h("span", { class: "branch-status" }, status)] }),
    tabs, h("div", { class: "branch-tools" }, tools), b.base ? descriptionOf(ctx, b) : null, h("p", { class: "branch-facts" }, b.base ? branchFacts(ctx, b) : mainFacts(ctx, b)));
}

// branchTools are Preview, which opens the address of b's one environment that has one, what moves b on for a viewer who may,
// Merge when ready, Don't merge it or, once merged, Archive it, and b's menu, for a member: a visitor reaches its history
// from its commits.
function branchTools(ctx, b) {
  const open = (b.stops?.preview.environments ?? []).filter((e) => e.url), onArchived = () => go(ctx.at.branchPage(b.name).slice(base.length - 1));
  return [open.length === 1 ? secondaryButton(["Preview", icon("external-link")], { size: "l", href: open[0].url, target: "_blank", rel: "noopener", title: "Open " + open[0].url }) : null,
    addToQueue(ctx, b), removeFromQueue(ctx, b),
    b.status === "merged" && mayArchive(b, ctx.can) ? secondaryButton("Archive it", { size: "l", glyph: "archive", onclick: () => archiveDialog(ctx, b, onArchived) }) : null,
    visiting(ctx.org) ? null : moreButton("More", () => branchItems(ctx, b), { type: "outlined", size: 40 })];
}

// branchItems are the rows of b's menu: its description and its links to issues, for a viewer who may change them; its
// history; Merge now, skipping the queue, for one who may bypass its requirements, whatever b's status; and Archive it.
function branchItems(ctx, b) {
  const { at, can } = ctx, mayDescribe = b.base && b.description && can("repo.push");
  const maySkip = b.base && b.status !== "merged" && b.ahead && can("repo.merge") && can("repo.bypass");
  return [mayDescribe ? menuItem("Edit the description", { glyph: "pencil", onclick: () => editDescription(ctx, b, render) }) : null,
    b.base && holdsIssues(ctx.org, "issues.write") ? menuItem("Link to an issue", { glyph: "circle-dot", onclick: () => linkDialog(ctx, b) }) : null,
    menuItem("Its history", { glyph: "history", href: at.history(b.name), "data-nav": "" }),
    maySkip ? [menuDivider(), menuItem("Merge now, skipping the queue", { glyph: "git-merge", onclick: () => mergeDialog(ctx, b) })] : null,
    mayArchive(b, can) ? [menuDivider(), menuItem("Archive it", { glyph: "archive", onclick: () => archiveDialog(ctx, b, () => go(at.branchPage(b.name).slice(base.length - 1))) })] : null];
}

// descriptionOf is what b says of itself, by its first paragraph, which unfolds to the whole; or, of a b that says nothing,
// that it doesn't, to a viewer who may describe it.
function descriptionOf(ctx, b) {
  const { can } = ctx, d = b.description, edit = () => editDescription(ctx, b, render);
  if (!d) return null;
  if (d.description.trim()) return foldedText("description", d.descriptionHTML, can("repo.push") ? ghostButton("Edit", { size: "xs", glyph: "pencil", onclick: edit }) : null);
  return can("repo.push") ? h("p", { class: "branch-text-lead" }, "It doesn’t say what it changes, or why. ", sentenceAction("Describe it", edit)) : null;
}

// branchFacts are who is behind b, what they want of it, or did, and the issues it works on, which a viewer who may link one
// finds a way to where a live one works on none. A visitor who can't read its commit isn't told who wrote it.
function branchFacts(ctx, b) {
  const { org } = ctx, { lead, principal: merger, words } = purposeOf(b), isMerged = b.status === "merged";
  const who = isMerged ? merger && principal(merger, { org }) : b.commit && author(b.commit.author, { org });
  const issues = b.issues?.length ? issueChips(org, b.issues) : b.issues && !isMerged && !b.archivedAt && holdsIssues(org, "issues.write") ? sentenceAction("Link it to an issue", () => linkDialog(ctx, b)) : null;
  return [h("span", { class: "branch-purpose", title: "Created " + whenExactly(b.createdAt) }, lead ? said(ctx, b, lead) : null, who || (isMerged ? "Someone since gone" : "It"), lead ? null : " ", said(ctx, b, words)), issues ? [h("span", { class: "branch-facts-dot", "aria-hidden": "true" }, "·"), issues] : null];
}

// issueChips are the issues that a branch works on, each a link to its page after its live status icon: the only one with its
// title, and several by their keys, those that it is part of after the others.
function issueChips(org, issues) {
  const chip = (i) => h("a", { class: "branch-issue", href: base + org.slug + "/issues/" + i.identifier, "data-nav": "", title: plainSubject(i.title) }, issueIcon(org.slug, i, { size: 14 }),
    h("span", { class: "branch-issue-key" }, i.identifier), issues.length === 1 ? h("span", { class: "branch-issue-title" }, plainSubject(i.title)) : null);
  const parts = issues.filter((i) => i.verb === "part-of");
  return [issues.filter((i) => i.verb !== "part-of").map(chip), parts.length ? [h("span", { class: "branch-part-of" }, "Part of"), parts.map(chip)] : null];
}

// settingsError says why the /cobranch.yaml at b's head doesn't parse, and that its jobs run nothing until it does; null when
// it parses.
function settingsError(at, b) {
  if (!b.settingsError) return null;
  return noticeWith({ tone: "danger", lead: icon("octagon-alert"), title: [h("code", {}, "/cobranch.yaml"), " doesn’t parse at ", commitLink(at, b.head)], text: "None of its jobs run until it does.",
    beneath: well(b.settingsError, { code: true }) });
}

// wayCard is how b stands on its way to live, in a sentence, over its stops, of which shown is the one whose part shows. What
// can't be read of why leaves the sentence without it.
async function wayCard(ctx, b, shown, reads) {
  const { stops } = b, isMerged = b.status === "merged", unread = () => undefined;
  const failedAt = stops[stops.at]?.state === "failed" && { preview: reads.previews, live: reads.lives }[stops.at];
  const [commit, environments, failedRun] = await Promise.all([isMerged ? reads.commit().catch(unread) : undefined, failedAt ? failedAt().then((r) => r.environments, unread) : undefined, stops.at === "queue" ? reads.failedRun().catch(unread) : undefined]);
  const way = wayOf(b, { viewerID: me?.id, mayLink: holdsIssues(ctx.org, "issues.write"), mayArchive: mayArchive(b, ctx.can), mergeSHA: commit?.landing?.commitSHA, environments, failedRun });
  return wayOver(ctx, b, way, shown);
}

// wayOver is the card that says way, how b stands (wayOf) or ended, over its stops, of which shown is the one whose part shows;
// without the stops, which a visitor may not read, it says that alone.
export const wayOver = (ctx, b, { tone, lead, rest }, shown) => card({ tag: "section", class: "branch-way", "aria-label": "Its way to main" }, waySentence(tone, lead, said(ctx, b, rest)),
  b.stops ? branchStops("The stops of #" + b.number, b.stops, { size: "large", selected: shown, linkOf: (name) => ({ href: ctx.at.branchPage(b.name, name), "data-nav": "" }) }) : null);

// waySentence is how a branch stands: lead in tone, null for one that asks for nothing, then rest.
const waySentence = (tone, lead, rest) => h("p", { class: "branch-way-words" + (tone ? " tone-" + tone : "") }, h("strong", {}, lead), " ", rest);

// pushPart is what b would merge: how far it is from its base, how much it changes, its commits, the first of its
// first-parent history, as many as it is ahead, which are exactly those while none of them is a merge, and its files.
async function pushPart({ path, at, can }, b) {
  if (!b.ahead) return branchPart("Push", { note: aheadWords(b) }, partNote(pushSays(b, mayArchive(b, can))), hasChange(b) ? link(wholeChange(), at.changes(b.name), { "data-nav": "" }) : null);
  const [page, counts, change] = await Promise.all([apiPage(path + "/commits?" + new URLSearchParams({ ...historyOf(b), limit: Math.min(b.ahead, commitCount) })),
    ...["/diff-counts", "/diff"].map((read) => api("GET", branchPath(path, b) + read).catch(() => null))]);
  const changes = counts && [" · " + plural(counts.fileCount, "file"), counts.additions + counts.deletions ? [" · ", diffStat(counts.additions, counts.deletions)] : null];
  return branchPart("Push", { note: [aheadWords(b), changes] }, commitsCard(at, page.data.commits, b), b.ahead > commitCount ? moreCommits(allCommits(b.ahead), at.history(b.name)) : null,
    counts?.fileCount === 0 ? null : filesOf(at.changes(b.name), change?.files ?? [], counts));
}

// filesOf are the files that a branch changes the most of files, a row each, which leads to its change on the page at href,
// where the whole change is read. counts are the change's own, or null where they weren't read.
const filesOf = (href, files, counts) => h("div", { class: "branch-files" },
  files.toSorted((a, b) => b.additions + b.deletions - a.additions - a.deletions).slice(0, fileCount).map((f) => h("a", { class: "branch-file", href: href + "&path=" + encodeURIComponent(f.path), "data-nav": "" },
    icon("file"), h("code", {}, f.path), f.additions + f.deletions ? diffStat(f.additions, f.deletions) : null)),
  link(wholeChange(counts?.fileCount), href, { "data-nav": "" }));

// commitsCard lists commits of branch b, a row each, and moreCommits, called words, leads to the history that holds the rest.
const commitsCard = (at, commits, b) => card({ class: "branch-commits" }, commitRows(commits.map((c) => commitRowOf(at, c, b))));
const moreCommits = (words, href) => h("div", {}, ghostButton([words, icon("arrow-right")], { href, "data-nav": "" }));

// environmentsCard is a card of environments, a row each: how it stands, with its address or what it waits for, and what leads
// further: Start, for a delivery that waits for a member who may start it, the delivery that failed, the environment's own
// page and its address, until a teardown deletes what answers there. isLive is for main's, whose rows say which commit they run.
function environmentsCard(ctx, b, environments, { isLive = false } = {}) {
  const row = (e) => {
    const standing = environmentStanding(e), { title, note } = environmentRow(e, { isLive }), d = e.latestDelivery;
    return listRow({ lead: statusDisc(standing.tone, standing.icon, { size: 40 }), title: said(ctx, b, title), meta: said(ctx, b, note), wrapped: true },
      d?.state === "waiting" && ctx.can("delivery.run") ? startDelivery(ctx, e, d, "Start", "s") : null,
      d?.state === "failed" ? ghostButton("See the delivery", { size: "s", href: ctx.at.delivery(d.environmentID, d.number), "data-nav": "" }) : null,
      ghostButton("What runs there", { size: "s", href: ctx.at.environment(e.id), "data-nav": "" }),
      e.url && !isTornDown(d) ? secondaryButton(["Open", icon("external-link")], { size: "s", href: e.url, target: "_blank", rel: "noopener", title: "Open " + e.url }) : null);
  };
  return card({}, listOf(environments.map(row)));
}

// previewPart is b's own environments, which the page follows.
async function previewPart(ctx, b, reads) {
  if (b.archivedAt) return pastPreviews(ctx, b);
  const { path, tag, environments } = await reads.previews();
  ctx.follow(path, tag);
  if (environments.length) return branchPart("Preview", { note: said(ctx, b, previewNote(environments, b.head)) }, environmentsCard(ctx, b, environments));
  const { tornDown, state } = b.stops.preview;
  if (!tornDown && state !== "skipped") return branchPart("Preview", { note: "Not delivered yet" }, partNote("No delivery has made it an environment."));
  return branchPart("Preview", { note: tornDown ? "Torn down" : "This stop is skipped" }, partNote(tornDown ? "Its environments were torn down" + (b.status === "merged" ? " once it merged." : ".")
    : ["No target under ", h("code", {}, "delivery"), " in ", h("code", {}, "/cobranch.yaml"), " on main matches this branch."]));
}

// pastPreviews is what the environments of b, an archived branch, took, and the teardowns that its archiving queued.
async function pastPreviews(ctx, b) {
  const deliveries = await archivedDeliveries(ctx, b);
  return deliveries ? branchPart("Preview", { note: "Torn down" }, card({}, deliveries)) : branchPart("Preview", {}, partNote("Nothing delivered it while it lived."));
}

// livePart is main's environments, which the page follows, and how they stand with b, once it merged.
async function livePart(ctx, b, reads) {
  if (b.archivedAt && b.status !== "merged") return branchPart("Live", { note: "Not merged" }, partNote("main never took it."));
  const [{ path, tag, environments }, commit] = await Promise.all([reads.lives(), b.status === "merged" ? reads.commit().catch(() => undefined) : undefined]);
  ctx.follow(path, tag);
  return branchPart("Live", { note: said(ctx, b, liveNote(b, environments, commit?.landing?.commitSHA)) },
    environments.length ? environmentsCard(ctx, b, environments, { isLive: true }) : partNote(b.stops.live.state === "skipped" ? "No target delivers main, so the merge is the end of its way." : "main has no environment now."));
}

// mainPage is the page of the default branch b, which merges into nothing: the checks of its newest commit, what runs it, what
// it asks of a merge, and its latest commits.
async function mainPage(ctx, b, reads) {
  const { path, at } = ctx;
  const lives = await reads.lives();
  const [checks, page] = await Promise.all([checksPart(ctx, b, { environments: lives.environments }), apiPage(path + "/commits?" + new URLSearchParams({ branch: b.name, limit: commitCount }))]);
  ctx.follow(lives.path, lives.tag);
  const activity = branchActivity(ctx, b);
  return [h("div", { class: "branch-page" }, branchTop(ctx, b, pill("Default branch"), branchTools(ctx, b), activity.tabs), settingsError(at, b), checks,
    lives.environments.length ? branchPart("Live", { note: said(ctx, b, previewNote(lives.environments, b.head)) }, environmentsCard(ctx, b, lives.environments, { isLive: true })) : null,
    b.requirements ? branchPart("What it asks of a merge", {}, mergeCard(ctx, b, null)) : null,
    branchPart("Latest commits", {}, commitsCard(at, page.data.commits, b), moreCommits("All its commits", at.history(b.name)))), activity.box];
}

// mainFacts say who wrote the default branch b's head, by a merge or a push, and when it moved there.
const mainFacts = ({ org, at }, b) => (b.commit ? h("span", { class: "branch-purpose" }, author(b.commit.author, { org }), b.commit.parents?.length > 1 ? " merged " : " pushed ", h("code", {}, commitLink(at, b.head)), " into it ", h("span", { title: whenExactly(b.updatedAt) }, fromNow(b.updatedAt))) : null);

// noLiveBranch is what a name no live branch has shows: the page of the branch archived last under it, which it opens in its
// place, on the tab the address names and with its anchor, such as a message's link, or that the repository has had none.
export async function noLiveBranch({ path, at, root }, name) {
  const archived = await unlessLeft(archivedNamed(path, name));
  if (archived) {
    redirect(at.archived(archived.id).slice(base.length - 1));
    return [];
  }
  return [emptyCard("git-branch", ["No branch is called ", h("code", {}, name)], "No branch of this repository has had that name, live or archived.",
    secondaryButton("All branches", { size: "m", href: root + "/branches", "data-nav": "" }), { titleTag: "h1", large: true })];
}
