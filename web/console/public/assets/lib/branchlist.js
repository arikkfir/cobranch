// The repository's branches, which Branches lists (pages/repo/branches.js): each a request to merge into main, on its way there.

import { api } from "./api.js";
import { archivedCount, archivedPart } from "./archived.js";
import { archiveDialog, mayArchive } from "./branches.js";
import { branchStatuses } from "./branchdata.js";
import { firstPush } from "./clone.js";
import { h } from "./dom.js";
import { replaceKeeping } from "./keepstate.js";
import { keepInAddress, listPath } from "./listpath.js";
import { readTagged } from "./live.js";
import { isTakenOut, shownStatus } from "./mergequeue.js";
import { visiting } from "./organization.js";
import { authorFace } from "./principal.js";
import { go, render } from "./router.js";
import { archivedCaption, branchBrings, branchWords, branchesNow, hideQuiet, noBranchMatches, queueLimit, quietBranches } from "./sentences/branches.js";
import { archiveWords, mergeWords } from "./sentences/merging.js";
import { agents, base, me } from "./state.js";
import { branchStopStates } from "./stops.js";
import { ghostButton, link, secondaryButton, segmentedControl } from "./ui/actions.js";
import { emptyCard, hint, leadSentence, showLead } from "./ui/containers.js";
import { stopRow, stopRows } from "./ui/data.js";
import { searchField } from "./ui/forms.js";
import { menuButton, menuDivider, menuItem, moreButton } from "./ui/overlay.js";
import { statusWord } from "./ui/status.js";
import { actionsOf, waitingBranch } from "./waitingcards.js";

const quietMillis = 7 * 24 * 60 * 60 * 1000;

// repositoryBranches is the repository's Branches page: a sentence that says how main stands and what is on its way to it; which
// branches it lists, with how many each choice has; the branches, the nearest to main first, each on its line of stops with
// what the viewer may do about it; and what a merge into main needs. With state=archived in its address it lists the
// archived branches in their place (lib/archived.js). A repository that nothing was pushed to shows how to push instead. The
// page follows its branches, and how the repository stands.
export async function repositoryBranches(ctx) {
  const { org, repo, path, can, fail, follow, standing } = ctx, isArchive = new URLSearchParams(location.search).get("state") === "archived";
  const [{ data, tag }, { data: stands, tag: standsTag }, needs, policy] = await Promise.all([readTagged(path + "/branches"), standing.read(), needsOf(org, repo), policyOf(org, path)]);
  follow(path + "/branches", tag);
  const main = data.branches.find((b) => !b.status), listed = { branches: data.branches.filter((b) => b.status).sort(nearestFirst), needs };
  const archived = isArchive ? await archivedPart(ctx, policy) : { count: await archivedCount(path) };
  if (!data.branches.length && !archived.count && !isArchive) return firstPush(org, repo, can("repo.push"));
  const lead = leadSentence(...branchesNow(stands), { tag: "h2" });
  if (!isArchive) follow(standing.path, standsTag, (now) => (showLead(lead, ...branchesNow(now)), true));
  const shown = isArchive ? { filters: [], parts: archived.parts } : branchesPart(ctx, listed, archived.count);
  return [h("div", { class: "branches-page" }, h("div", { class: "branches-now" }, lead), h("div", { class: "filters branches-filters" }, choices(listed, isArchive, shown.draw), shown.filters, archiveChoice(archived.count, isArchive)),
    shown.parts, main?.requirements && !isArchive ? rules(ctx, main.requirements, policy) : null)];
}

// policyOf reads when the repository at path archives its branches, which a visitor may not.
const policyOf = async (org, path) => (visiting(org) ? null : api("GET", path + "/settings-summary").then(({ archivePolicy }) => archivePolicy, () => null));

// needsOf reads why branches of repo wait for the viewer, by their IDs: to fix, review or merge them. The organization's list
// leaves out those that nobody waits for, and a visitor, for whom nothing waits, reads none.
const needsOf = async (org, repo) => new Map(visiting(org) ? [] : await api("GET", "/orgs/" + org.slug + "/attention").then(({ branches }) => branches
  .filter(({ repository, need }) => repository === repo.slug && need !== "watch").map(({ branch, need }) => [branch.id, need]), () => []));

// nearestFirst sorts branches by how close each is to main: those in it, those in its merge queue, in their order, then by the
// stop that each stands at, the latest moved first.
const stopNames = ["push", "checks", "preview", "review", "queue", "live"];
const placeOf = ({ stops }) => stops.queue?.position ?? Number.MAX_SAFE_INTEGER;
const nearestFirst = (a, b) => stopNames.indexOf(b.stops.at) - stopNames.indexOf(a.stops.at) || placeOf(a) - placeOf(b) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt);

// choicesOf are the kinds of branches that the page lists, each by the name its address has for it, its words and which it
// keeps: all, those that wait for the viewer, those whose head an agent of the organization's wrote, where the viewer reads which
// they are and there is one, and those whose head the viewer did.
const headWriter = (b) => b.commit?.author.principal;
const choicesOf = (needs) => [["", "All", () => true], me ? ["needs", "Need you", (b) => needs.has(b.id)] : null, agents.size ? ["agents", "By agents", (b) => agents.has(headWriter(b)?.id)] : null,
  me ? ["yours", "Yours", (b) => headWriter(b)?.id === me.id] : null].filter(Boolean);

// choices is the control that picks one of them, with how many branches each has, for the list that shows (draw), or, on the
// archived ones' page, to leave for it. archiveChoice leads to the archived ones.
function choices({ branches, needs }, isArchive, draw) {
  const current = isArchive ? null : new URLSearchParams(location.search).get("show") || "";
  return segmentedControl("Branches shown", choicesOf(needs).map(([value, words, keeps]) => ({ value, words, count: branches.filter(keeps).length })), current, (show) => {
    if (isArchive) return go(listPath({ ...Object.fromEntries([...new URLSearchParams(location.search).keys()].map((name) => [name, ""])), show }));
    keepInAddress({ show });
    draw();
  });
}
const archiveChoice = (count, isArchive) => segmentedControl("Archived branches", [{ value: "archived", words: archivedCaption(count), glyph: "archive" }], isArchive ? "archived" : null,
  () => go("/" + location.pathname.slice(base.length) + "?state=archived"));

// branchesPart is the list of the branches that its filters keep, a part of a name and a status besides what choices picks, all in
// the page's address: filters, their fields, parts, what stands under them, and draw, which lists what they keep now. Those that
// nobody pushed to for a week are folded away under the others until the viewer opens them, or looks for one.
function branchesPart(ctx, { branches, needs }, archivedCount) {
  if (!branches.length) return { filters: [], parts: noBranches(archivedCount), draw() {} };
  const list = h("div", { class: "branches-list" }), filterOf = (name) => new URLSearchParams(location.search).get(name) || "", isQuiet = (b) => !needs.has(b.id) && !b.stops.queue?.position && Date.now() - Date.parse(b.stops.push.pushedAt) > quietMillis;
  const keep = (changes) => { keepInAddress(changes); draw(); };
  // The list waits for a pause in the typing, since a browser limits how often an address may change.
  let typing = 0;
  const search = (q) => {
    clearTimeout(typing);
    typing = setTimeout(() => { if (list.isConnected) keep({ q }); }, 250);
  };
  const draw = () => {
    const show = filterOf("show"), status = filterOf("status"), words = filterOf("q"), keeps = choicesOf(needs).find(([value]) => value === show)?.[2] ?? (() => true);
    const found = branches.filter((b) => keeps(b) && (!status || shownStatus(b) === status) && b.name.toLowerCase().includes(words.toLowerCase()));
    const isFolding = !status && !words && found.some((b) => !isQuiet(b)), quietCount = isFolding ? found.filter(isQuiet).length : 0, isOpen = filterOf("quiet") === "shown";
    const rows = quietCount ? [...found.filter((b) => !isQuiet(b)), ...(isOpen ? found.filter(isQuiet) : [])] : found;
    replaceKeeping(list, !found.length ? [emptyCard("search", "No branch matches", noBranchMatches({ show, status: branchStatuses[status]?.word ?? status, words }), secondaryButton("Show all", { size: "m", onclick: () => go(listPath({ show: "", status: "", q: "" }), true) }))]
      : [rowsOf(ctx, rows, needs), quietCount ? ghostButton(isOpen ? hideQuiet : quietBranches(quietCount), { size: "m", glyph: isOpen ? "chevron-down" : "chevron-right", "data-key": "quiet", "aria-expanded": String(isOpen), onclick: () => keep({ quiet: isOpen ? "" : "shown" }) }) : null].filter(Boolean));
  };
  draw();
  return { filters: [searchField("Find a branch", search, { size: "m", value: filterOf("q"), class: "filters-search" }), statusFilter(branches, filterOf("status"))], parts: list, draw };
}

// statusFilter is the button that opens a menu of the statuses that branches have, and reads as the one that the list keeps.
function statusFilter(branches, current) {
  const item = ([value, word]) => menuItem(word, { checked: value === current, onclick: () => go(listPath({ status: value }), true) });
  const statuses = Object.entries(branchStatuses).filter(([status]) => status === current || branches.some((b) => shownStatus(b) === status)).map(([status, { word }]) => [status, word]);
  return menuButton(secondaryButton(branchStatuses[current]?.word ?? "Any status", { size: "m", menu: true }), () => [item(["", "Any status"]), menuDivider(), statuses.map(item)], { name: "Status" });
}

// rowsOf is branches as Rows of stops on their way to main. The first of them that the viewer may merge has the page's primary
// button.
function rowsOf(ctx, branches, needs) {
  const first = branches.find((b) => needs.get(b.id) === "merge" && !isTakenOut(b.stops)), waitingCount = branches.filter((b) => needs.has(b.id)).length;
  return stopRows("Branches", ["Push", "Checks", "Preview", "Review", "Queue", h("code", {}, "main")], branches.map((b) => branchRow(ctx, b, needs.get(b.id), b === first)),
    { toMain: { caption: ["Sorted by how close each branch is to ", h("code", {}, "main")], others: waitingCount && waitingCount < branches.length ? "Moving without you" : null } });
}

// branchRow is branch b in a row: who wrote its head, its name and number over what it brings, how far it is, how it stands and
// what it waits for; what settles that, where it waits for the viewer; and a menu that copies its name, opens its previews
// and archives it, for a viewer who may.
function branchRow({ org, repo, path, at, can, fail }, b, need, isFirst) {
  const { word, tone, glyph, says } = branchWords(b, need), author = b.commit?.author;
  const previews = b.stops.preview.environments.filter(({ url }) => url), menu = () => [
    menuItem("Copy the name", { glyph: "copy", onclick: () => navigator.clipboard.writeText(b.name).catch(fail) }),
    previews.map(({ name, url }) => menuItem(previews.length > 1 ? "Open " + name : "Open its preview", { glyph: "external-link", href: url, target: "_blank", rel: "noopener noreferrer" })),
    mayArchive(b, can) ? menuItem("Archive", { glyph: "archive", danger: true, onclick: () => archiveDialog({ org, path }, b, render) }) : null];
  return stopRow({ lead: author ? authorFace(author, { size: 28 }) : null, glyph: "git-branch", tone, title: b.name, number: "#" + b.number, href: at.branchPage(b.name), meta: branchBrings(b), stops: branchStopStates(b.stops), words: statusWord(tone, glyph, word), says, waits: Boolean(need), "data-key": b.id,
    ends: [...(need ? actionsOf(waitingBranch(org, { repository: repo.slug, branch: b, need }), isFirst, render, fail, { size: "m" }) : []), moreButton("More about " + b.name, menu)] });
}

// noBranches is what stands in place of the list while main is alone, with the way to the archived branches, if there are any.
const noBranches = (archivedCount) => (archivedCount
  ? emptyCard("archive", "Every branch is archived", "Push one, and it shows here on its way to main. The archived ones keep all they had.", secondaryButton("See the archive", { size: "m", href: base + listPath({ state: "archived" }).slice(1), "data-nav": "" }))
  : emptyCard("git-branch", "Only main", "Push another branch, and it shows here on its way to main.", null, { tone: "success" }));

// rules says what a merge into main needs, what becomes of a branch after it, and which file on main says so.
function rules({ at }, requirements, policy) {
  const file = link(h("code", {}, "cobranch.yaml"), at.blob("main", "cobranch.yaml"), { inSentence: true, "data-nav": "" });
  return hint("shield-check", [mergeWords(requirements, policy), queueLimit(requirements), archiveWords(requirements, policy, file)].filter(Boolean).flatMap((words) => [words, " "]));
}
