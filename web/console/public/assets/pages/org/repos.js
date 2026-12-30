import { compose } from "../../lib/conversationhost.js";
import { h } from "../../lib/dom.js";
import { leadsTo } from "../../lib/island.js";
import { replaceKeeping } from "../../lib/keepstate.js";
import { pageHeading } from "../../lib/layout.js";
import { drawAgain, followLists, readTagged } from "../../lib/live.js";
import { visibilities, visibilityIcon, visibilityPill, visiting } from "../../lib/organization.js";
import { organizationRow, stageNames } from "../../lib/repositoryrows.js";
import { noneMatches, noRepositories, repositoriesStanding, whatDotsAre } from "../../lib/sentences/repositories.js";
import { base, me } from "../../lib/state.js";
import { chooseSegment, primaryButton, secondaryButton, segmentedControl, settingButton, showSetting } from "../../lib/ui/actions.js";
import { emptyCard, emptyState, hero, notice, waysForward } from "../../lib/ui/containers.js";
import { railRows } from "../../lib/ui/data.js";
import { clearSearch, searchField } from "../../lib/ui/forms.js";
import { menuButton, menuDivider, menuItem } from "../../lib/ui/overlay.js";
import { latestRepository } from "../../lib/ui/shell.js";
import { statusWord } from "../../lib/ui/status.js";

// mainLooks are the icon and the tone of how a repository's main stands by the checks on its head, as its row in the island's
// menu says it.
const mainLooks = { failing: ["danger", "circle-x"], running: ["info", "loader-circle"], passing: ["success", "circle-check"] };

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
  const says = (status, words) => statusWord(...mainLooks[status], words, { size: "s" });
  if (mainStatus === "failing") return says("failing", "main failing");
  if (working || mainStatus === "running") return says("running", "running");
  if (mainStatus === "passing") return says("passing", "main passing");
  return Date.now() - Date.parse(lastPushAt ?? createdAt) < quietMillis ? null : "quiet";
}

// reposPath is the API's path of the organization's repositories, and standingsPath that of how each of them stands.
const reposPath = (org) => "/orgs/" + org.slug + "/repos";
const standingsPath = (org) => "/orgs/" + org.slug + "/standings";
export const view = "organization.repositories";
export const crumbs = [{ label: "Repositories" }];
export const hint = "Ask about your repositories, or start a new one";

// heading is the page's title for a visitor, whose home it is: the organization's name, as public, over what it shows them.
// A member's page opens with its own sentence.
export const heading = ({ org }) => (visiting(org) ? pageHeading({ title: org.name, mark: visibilityPill("public"),
  description: "The repositories " + org.name + " makes public. Anyone may read them; its members change them." }) : null);

// The organization's repositories that the viewer may read (Figma "The list"), a row each with its branches on their way to
// main, under what they come to and their filters. It follows them, and how they stand, while it shows. A visitor signed in
// as someone else is told whose organization they visit first.
export default async function show({ org, main, can }) {
  const [{ data: { repositories }, tag }, { data: standings, tag: standingsTag }] = await Promise.all([readTagged(reposPath(org)), readTagged(standingsPath(org))]);
  const standingOf = new Map(standings.repositories.map((r) => [r.repository, r.standing])), visitor = visiting(org);
  // One made between the two reads has no standing yet: it stands as an empty one does.
  const listed = repositories.map((r) => ({ organization: org, repository: r, summary: r.summary, pushedAt: r.summary?.lastPushAt, standing: standingOf.get(r.slug) ?? emptyStanding }));
  const drawn = h("div", { class: "repositories" }, visitor ? visitedNotice(org) : openingOf(org, listed, can), listed.length ? filteredRepositories(listed, visitor) : visitor ? nothingPublic(org) : waysToFirst(org, can));
  replaceKeeping(main, [drawn]);
  const still = () => drawn.isConnected;
  followLists([[reposPath(org), tag], [standingsPath(org), standingsTag]], still, () => drawAgain(() => show({ org, main, can }), still));
}

const emptyStanding = { main: { state: "undelivered", environments: [] }, branches: { openCount: 0, blockedCount: 0, movingCount: 0 }, moving: [], people: [], runningRunCount: 0 };

const visitedNotice = (org) => (me ? notice("info", "You are visiting " + org.name, "You read what " + org.name + " makes public, as anyone does. Its members are the ones who change it.") : null);

// shares are the parts of the list that a segment shows alone, each with whether a repository is of it.
const shares = {
  moving: { words: "Moving", holds: ({ standing }) => standing.branches.movingCount > 0 },
  needs: { words: "Need you", holds: ({ standing }) => standing.branches.needsViewerCount > 0 },
  quiet: { words: "Quiet", holds: ({ standing }) => !standing.branches.movingCount },
};
const countIn = (listed, share) => listed.filter(shares[share].holds).length;

// openingOf says how many repositories there are, how many move and how many wait for the viewer, or what one is while there
// is none, with New repository beside it for a viewer who may make one.
function openingOf(org, listed, can) {
  if (!listed.length) return hero(...noRepositories);
  const { now, rest, waits } = repositoriesStanding(listed.length, countIn(listed, "moving"), countIn(listed, "needs"));
  return hero(now, rest, { waits, end: can("repos.create") ? newRepository(org) : null });
}
const newRepository = (org) => primaryButton("New repository", { size: "l", glyph: "plus", href: base + org.slug + "/new", "data-nav": "" });

// waysToFirst are the ways to an organization's first repository, for a viewer who may make one: by hand, or by an agent,
// for whom the ask starts in the composer. Anyone else reads why they see none.
function waysToFirst(org, can) {
  if (!can("repos.create")) return emptyState("folder-git-2", "None is shared with you", "None of " + org.name + "\u2019s repositories is open to you yet. Ask one of its owners for a role on one.", null, { large: true });
  return waysForward(emptyState("folder-git-2", "Start empty", "You get a repository with nothing in it, and the commands that push to it.", newRepository(org), { tone: "info" }),
    ...(can("agents.assign") ? [emptyState("bot", "Let an agent start it", "Say what it should be. An agent whose role may make one pushes the first branch, and it waits for your review like any other.",
      secondaryButton("Describe it", { size: "l", onclick: () => compose("Make a repository for ", true) }), { tone: "ai" })] : []));
}

// nothingPublic is the card a visitor sees of an organization that makes no repository public yet.
const nothingPublic = (org) => emptyCard("globe", "Nothing public yet", org.name + " hasn't made a repository public. Its members see the rest once they sign in.");

// orders are the orders of the list, by what the page's address calls each: its name, and how it compares two repositories. One
// never pushed to is last by its push.
const byName = (a, b) => a.repository.slug.localeCompare(b.repository.slug), pushTime = ({ pushedAt }) => (pushedAt ? Date.parse(pushedAt) : 0);
const orders = { "": { words: "Last push", compare: (a, b) => pushTime(b) - pushTime(a) || byName(a, b) }, name: { words: "Name", compare: byName } };

// holdsWords is whether a repository's slug, name or description holds words.
const holdsWords = ({ repository: { slug, name, description } }, words) => [slug, name, description].some((text) => text.toLowerCase().includes(words.toLowerCase()));

// filteredRepositories are the repositories listed under their filters: a segment for each share that holds some, their order
// and a search; then the rows of those left under the names of their stops, over what a dot is, or that none is left. The page's
// address keeps the filters: the words searched once their typing pauses, since a browser limits how often it may change. A
// visitor's are all public, which no row says.
function filteredRepositories(listed, visitor) {
  const query = new URLSearchParams(location.search), left = h("div");
  if (!Object.hasOwn(shares, query.get("show"))) query.delete("show");
  if (!Object.hasOwn(orders, query.get("sort"))) query.delete("sort");
  const chosen = (name) => query.get(name) || "";
  const draw = () => {
    const share = chosen("show"), words = chosen("q");
    const shown = listed.filter((r) => (!share || shares[share].holds(r)) && holdsWords(r, words)).sort(orders[chosen("sort")].compare);
    left.replaceChildren(...(shown.length ? [railRows("Repositories", stageNames(), shown.map((r) => organizationRow(r, { withVisibility: !visitor })), { note: [whatDotsAre[0], h("code", {}, "main"), whatDotsAre[1]] })]
      : [emptyCard("search", "No repository matches", noneMatches(share, words), secondaryButton("Show all", { onclick: clear }))]));
  };
  // choose sets the filter name to value, or to none, and keepQuery has the page's address say the filters, while it shows.
  const choose = (name, value) => {
    if (value) query.set(name, value);
    else query.delete(name);
    draw();
  };
  let typing = 0;
  const keepQuery = () => {
    clearTimeout(typing);
    if (left.isConnected) history.replaceState(history.state, "", location.pathname + (query.size ? "?" + query : "") + location.hash);
  };
  const press = (name, value) => { choose(name, value); keepQuery(); };

  const segments = segmentedControl("Which repositories", [{ value: "", words: "All", count: listed.length }, ...Object.entries(shares).map(([value, { words }]) => ({ value, words, count: countIn(listed, value) }))
    .filter(({ value, count }) => count || value === chosen("show"))], chosen("show"), (value) => press("show", value));
  const sort = settingButton("Sort", orders[chosen("sort")].words, { glyph: "arrow-up-down" });
  menuButton(sort, () => Object.entries(orders).map(([value, { words }]) => menuItem(words, { checked: value === chosen("sort"), onclick: () => { press("sort", value); showSetting(sort, "Sort", words); } })), { name: "Sort", align: "end" });
  const search = searchField("Find a repository", (words) => {
    choose("q", words);
    clearTimeout(typing);
    typing = setTimeout(keepQuery, 250);
  }, { value: chosen("q"), size: "m", class: "repositories-search" });
  const clear = () => {
    press("show", "");
    chooseSegment(segments, "");
    clearSearch(search);
    search.querySelector("input").focus();
  };
  draw();
  return [h("div", { class: "filters" }, h("div", { class: "repositories-shares" }, segments), sort, search), left];
}
