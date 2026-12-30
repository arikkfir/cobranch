import { h } from "../../lib/dom.js";
import { plural, since } from "../../lib/format.js";
import { icon } from "../../lib/icons.js";
import { leadsTo } from "../../lib/island.js";
import { pageHeading } from "../../lib/layout.js";
import { drawAgain, followLists, readTagged } from "../../lib/live.js";
import { visibilities, visibilityIcon, visibilityPill, visiting } from "../../lib/organization.js";
import { base, me } from "../../lib/state.js";
import { primaryButton, secondaryButton } from "../../lib/ui/actions.js";
import { emptyCard, notice } from "../../lib/ui/containers.js";
import { cell, cellLed, cellLines, codeCell, mutedCell, table, tableBody, tableHead, tableRow } from "../../lib/ui/data.js";
import { searchField } from "../../lib/ui/forms.js";
import { menuDivider, menuItem } from "../../lib/ui/overlay.js";
import { latestRepository } from "../../lib/ui/shell.js";
import { statusWord } from "../../lib/ui/status.js";

// mainStatuses are how a repository's main stands by the annotations on its head, as its Status and its row in the island's menu say it:
// the word, the icon and the tone.
export const mainStatuses = {
  failing: { word: "Failing", icon: "circle-x", tone: "danger" },
  running: { word: "Running", icon: "loader-circle", tone: "info" },
  passing: { word: "Passing", icon: "circle-check", tone: "success" },
  none: { word: "No pipelines", icon: "circle-dashed", tone: "neutral" },
};

// nav is the island's Repositories, whose menu holds those the viewer may read, all of them, by name, each with who may
// read it and how it stands, and New repository for a viewer holding repos.create. It follows them.
export const nav = { label: "Repositories", order: 20, icon: "folder-git-2", shownCount: Infinity,
  items: ({ org }) => readTagged(reposPath(org)).then(({ data: d, tag }) => ({ whole: true, follow: [reposPath(org), tag],
    items: [...d.repositories].sort((a, b) => a.slug.localeCompare(b.slug)).map((r) => repoItem(org, r)) })),
  rows: ({ org, can, href, read, latest }) => [
    menuItem("All repositories", { glyph: "layout-dashboard", tail: read?.items.length || null, ...leadsTo(href, { exact: true }) }), menuDivider(),
    latest((r) => latestRepository(r.key, { glyph: r.icon, visibility: r.visibility, tail: standsTail(r), ...leadsTo(r.href) }), { nothing: "No repository yet." }),
    can("repos.create") ? [menuDivider(), menuItem("New repository", { glyph: "plus", ...leadsTo(base + org.slug + "/new") })] : null] };

// repoItem is repository r as one of the section Repositories (lib/sections.js): its icon, the one its organization's
// default model picked from its README, or else a folder; who may read it, an icon and its word; what its summary says
// of how it stands (standsTail); and its ID and its name.
export const repoItem = (org, r) => ({ key: r.slug, id: r.id, name: r.name, href: base + org.slug + "/" + r.slug, icon: r.summary?.icon || "folder-git-2",
  visibility: [visibilityIcon(r.visibility), visibilities[r.visibility].name], mainStatus: r.summary?.mainStatus, working: !!r.summary?.working, lastPushAt: r.summary?.lastPushAt, createdAt: r.createdAt });

// quietMillis is how long after its last push, or after it was made while it has none, a repository with no status counts
// as quiet.
const quietMillis = 7 * 24 * 3600 * 1000;
// standsTail is how a repository stands at the end of its row, by what matters most of it: that its main fails, that a job
// or a delivery of any of its branches runs, that its main passes, or that nobody pushed to it lately.
export function standsTail({ mainStatus, working, lastPushAt, createdAt }) {
  const says = (status, words) => statusWord(mainStatuses[status].tone, mainStatuses[status].icon, words, { size: "s" });
  if (mainStatus === "failing") return says("failing", "main failing");
  if (working || mainStatus === "running") return says("running", "running");
  if (mainStatus === "passing") return says("passing", "main passing");
  return Date.now() - Date.parse(lastPushAt ?? createdAt) < quietMillis ? null : "quiet";
}

// reposPath is the API's path of the organization's repositories.
const reposPath = (org) => "/orgs/" + org.slug + "/repos";
export const view = "organization.repositories";
export const crumbs = [{ label: "Repositories" }];

// heading is the page's title, what it holds and New repository, for a viewer holding repos.create; for a visitor, whose
// home it is, the organization's name, as public, over what it shows them.
export const heading = ({ org, can }) => visiting(org) ? pageHeading({ title: org.name, mark: visibilityPill("public"),
  description: "The repositories " + org.name + " makes public. Anyone may read them; its members change them." }) : pageHeading({ title: "Repositories",
  description: "Every repository " + org.name + " hosts. Push to one and Cobranch runs its pipelines, reviews the push and keeps the branch status current.",
  actions: can("repos.create") ? [primaryButton("New repository", { size: "m", glyph: "plus", href: base + org.slug + "/new", "data-nav": "" })] : [] });

// The organization's repositories that the viewer may read, as a table under its filters, followed while it shows. A
// visitor signed in as someone else is told whose organization they visit first.
export default async function show({ org, main, can }) {
  const { data, tag } = await readTagged(reposPath(org));
  const list = data.repositories;
  const visitor = visiting(org);
  const visited = visitor && me ? notice("info", "You are visiting " + org.name, "You read what " + org.name + " makes public, as anyone does. Its members are the ones who change it.") : null;
  main.replaceChildren(...[visited, ...(list.length ? repositoriesTable(org, list, !visitor) : [visitor ? nothingPublic(org) : noRepositories(org, can)])].filter(Boolean));
  const drawn = main.firstElementChild;
  const still = () => drawn.isConnected;
  followLists([[reposPath(org), tag]], still, () => drawAgain(() => show({ org, main, can }), still));
}

// noRepositories is the card a viewer who reads no repository sees, with New repository for one who may make one.
const noRepositories = (org, can) => emptyCard("folder-git-2", "No repositories yet",
  can("repos.create") ? "Make " + org.name + "'s first repository and push to it." : "None of " + org.name + "'s repositories is shared with you yet.",
  can("repos.create") ? primaryButton("New repository", { size: "m", glyph: "plus", href: base + org.slug + "/new", "data-nav": "" }) : null);

// nothingPublic is the card a visitor sees of an organization that makes no repository public yet.
const nothingPublic = (org) => emptyCard("globe", "Nothing public yet", org.name + " hasn't made a repository public. Its members see the rest once they sign in.");

// lastPush is when a repository's last push was recorded, as the table sorts it: never pushed last.
const lastPush = (r) => (r.summary?.lastPushAt ? Date.parse(r.summary.lastPushAt) : 0);

// The orders the sort button steps through, each with its label, the column it sorts by, which way, and how it compares
// two repositories.
const orders = [
  { label: "Last push", column: "Last push", sorted: "descending", compare: (a, b) => lastPush(b) - lastPush(a) || a.slug.localeCompare(b.slug) },
  { label: "Name", column: "Repository", sorted: "ascending", compare: (a, b) => a.slug.localeCompare(b.slug) },
];

// repositoriesTable is the repositories in list as Filters over a Table: by its last push first, or by name, filtered
// by slug, name and description; with their visibility unless withVisibility is false, as a visitor's, whose every
// repository is public.
export function repositoriesTable(org, list, withVisibility = true) {
  const rows = new Map(list.map((r) => [r, repositoryRow(org, r, withVisibility)]));
  const body = tableBody();
  const none = h("p", { class: "muted-paragraph", hidden: true }, "No repository matches.");
  let order = 0;
  let words = "";
  const columns = () => ["Repository", withVisibility ? "Visibility" : null, "Default branch", "Open branches", "Status", "Last push"]
    .map((name) => (name === orders[order].column ? { name, sorted: orders[order].sorted } : name));
  const listing = table("Repositories", columns(), body, { class: "repositories-table" });
  const sort = secondaryButton([], { size: "xs", title: "Change the order", onclick: () => {
    order = (order + 1) % orders.length;
    listing.querySelector("thead").replaceWith(tableHead(columns()));
    draw();
  } });
  const filter = searchField("Filter repositories", (typed) => { words = typed.toLowerCase(); draw(); }, { class: "filters-search" });
  const draw = () => {
    const shownRepos = [...rows.keys()].filter((r) => [r.slug, r.name, r.description].some((t) => t.toLowerCase().includes(words))).sort(orders[order].compare);
    body.replaceChildren(...shownRepos.map((r) => rows.get(r)));
    sort.replaceChildren(icon("arrow-up-down"), orders[order].label);
    listing.hidden = !shownRepos.length;
    none.hidden = !!shownRepos.length;
  };
  draw();
  return [h("div", { class: "filters" }, filter, sort, h("span", { class: "filters-count" }, plural(list.length, "repository").replace(/ys$/, "ies"))),
    listing, none];
}

// repositoryRow is one repository's row: its slug over its description, its visibility (with withVisibility), its
// default branch, its open branches and how many are ready, main's status and when its last push was recorded.
function repositoryRow(org, r, withVisibility) {
  const s = r.summary || { openBranches: 0, readyBranches: 0, mainStatus: "none" };
  const main = mainStatuses[s.mainStatus] || mainStatuses.none;
  return tableRow([
    cell(cellLed(icon("folder-git-2"), cellLines(h("code", {}, h("a", { href: base + org.slug + "/" + r.slug, "data-nav": "" }, r.slug)), r.description)), { wide: true }),
    withVisibility ? cell(visibilityPill(r.visibility)) : null,
    codeCell("main"),
    cell(s.openBranches + (s.readyBranches ? " · " + s.readyBranches + " ready" : "")),
    cell(statusWord(main.tone, main.icon, main.word)),
    mutedCell(s.lastPushAt ? since(s.lastPushAt) : "never")]);
}
