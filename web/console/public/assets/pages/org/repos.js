import { h } from "../../lib/dom.js";
import { plural, since } from "../../lib/format.js";
import { icon } from "../../lib/icons.js";
import { pageHeading } from "../../lib/layout.js";
import { drawAgain, followLists, readTagged } from "../../lib/live.js";
import { visibilities, visibilityIcon, visibilityPill, visiting } from "../../lib/organization.js";
import { base, me } from "../../lib/state.js";
import { primaryButton, secondaryButton } from "../../lib/ui/actions.js";
import { emptyState, notice } from "../../lib/ui/containers.js";
import { cell, cellLed, cellLines, codeCell, mutedCell, table, tableBody, tableHead, tableRow } from "../../lib/ui/data.js";
import { searchField } from "../../lib/ui/forms.js";
import { statusWord } from "../../lib/ui/status.js";

// mainStatuses are how a repository's main stands by the annotations on its head, as its Status and its sidebar dot say it:
// the word, the icon and the tone; one without pipelines has no dot.
export const mainStatuses = {
  failing: { word: "Failing", icon: "circle-x", tone: "danger" },
  running: { word: "Running", icon: "loader-circle", tone: "info" },
  passing: { word: "Passing", icon: "circle-check", tone: "success" },
  none: { word: "No pipelines", icon: "circle-dashed", tone: "neutral" },
};

// nav puts Repositories in the sidebar, with the repositories the viewer may read under it in alphabetical order, ten of
// them around the one the page shows, each with main's status as its dot, and follows them.
export const nav = { label: "Repositories", order: 20, icon: "folder-git-2", windowItemCount: 10,
  items: ({ org }) => readTagged(reposPath(org)).then(({ data: d, tag }) => ({ whole: true, count: d.repositories.length,
    items: [...d.repositories].sort((a, b) => a.slug.localeCompare(b.slug)).map((r) => repoItem(org, r)), follow: [[reposPath(org), tag]] })) };

// repoItem is repository r as a sub item of the sidebar's Repositories: its icon, the one its organization's default
// model picked from its README, or else a folder; main's status as its dot, which pulses while the repository is working; and its visibility as a small icon
// after the dot, which its title says in words. A working repository whose main has no status shows the dot of a run.
export function repoItem(org, r) {
  const main = mainStatuses[r.summary?.mainStatus] || mainStatuses.none;
  const working = !!r.summary?.working;
  const dot = main !== mainStatuses.none ? main.tone : working ? mainStatuses.running.tone : null;
  const labels = [main !== mainStatuses.none ? "main " + main.word.toLowerCase() : "", working ? "a job or delivery running" : ""].filter(Boolean);
  const visibility = visibilities[r.visibility];
  return { key: r.slug, label: r.slug, href: base + org.slug + "/" + r.slug, code: true, icon: r.summary?.icon || "folder-git-2",
    badge: visibilityIcon(r.visibility), badgeLabel: visibility ? visibility.name : null, title: visibility ? r.slug + " · " + visibility.name : r.slug,
    dot, dotLabel: labels.join(", ") || null, pulsing: working };
}

// reposPath is the API's path of the organization's repositories.
const reposPath = (org) => "/orgs/" + org.slug + "/repos";
export const view = "organization";
export const crumbs = [{ label: "Repositories" }];

// heading is the page's title, what it holds and New repository, for a viewer holding repos.create; for a visitor, whose
// home it is, the organization's name, as public, over what it shows them.
export const heading = ({ org, can }) => visiting(org) ? pageHeading({ title: org.name, mark: visibilityPill("public"),
  description: "The repositories " + org.name + " makes public. Anyone may read them; its members change them." }) : pageHeading({ title: "Repositories",
  description: "Every repository " + org.name + " hosts. Push to one and Cobranch runs its pipelines, reviews the push and keeps the branch status current.",
  actions: can("repos.create") ? [primaryButton("New repository", { glyph: "plus", href: base + org.slug + "/new", "data-nav": "" })] : [] });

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
const noRepositories = (org, can) => h("div", { class: "card" }, emptyState("folder-git-2", "No repositories yet",
  can("repos.create") ? "Make " + org.name + "'s first repository and push to it." : "None of " + org.name + "'s repositories is shared with you yet.",
  can("repos.create") ? primaryButton("New repository", { glyph: "plus", href: base + org.slug + "/new", "data-nav": "" }) : null));

// nothingPublic is the card a visitor sees of an organization that makes no repository public yet.
const nothingPublic = (org) => emptyState("globe", "Nothing public yet", org.name + " hasn't made a repository public. Its members see the rest once they sign in.");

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
