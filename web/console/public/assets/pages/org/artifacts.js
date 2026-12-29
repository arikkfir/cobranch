import { artifactItem, artifactSubject, showArtifact } from "../../lib/artifact.js";
import { accessCell, filterMenu, formats, holdsWords, kindOptions, kinds, listedOnly, nameCell, producer, readArtifacts, titleOf, updatedLabel } from "../../lib/artifacts.js";
import { h } from "../../lib/dom.js";
import { icon } from "../../lib/icons.js";
import { leadsTo } from "../../lib/island.js";
import { drawAgain, followLists, readTagged } from "../../lib/live.js";
import { go } from "../../lib/router.js";
import { base } from "../../lib/state.js";
import { segmentedControl } from "../../lib/ui/actions.js";
import { emptyCard, pageHeader } from "../../lib/ui/containers.js";
import { cell, cellNothing, codeCell, mutedCell, table, tableBody, tableRow } from "../../lib/ui/data.js";
import { searchField } from "../../lib/ui/forms.js";
import { menuItem } from "../../lib/ui/overlay.js";

// nav is the island's Artifacts, whose menu holds the latest. A phone's bar has no room for it.
export const nav = { label: "Artifacts", order: 60, icon: "file", inMenu: "phone", items: readLatest, rows: artifactRows };
// allowed opens the list to members and an artifact's page to anyone: a visitor reads one its public repository
// shows, and the API answers no other.
export const allowed = (can, sub) => can("org.read") || !!sub;
export const crumbs = ({ root, sub }) => sub ? [{ label: "Artifacts", href: root + "/artifacts" }, { label: titleOf(sub) }] : [{ label: "Artifacts" }];
// subject is, on an artifact's page, the viewer's conversation about its repository, where they ask an agent to revise it.
export const subject = ({ org, can, sub }) => (sub ? artifactSubject(org, can, sub) : null);

// The organization's artifacts the viewer may list or read, or, under /artifacts/<id>, one of them.
export default ({ org, main, can, sub }) => (sub ? showArtifact(org, main, can, sub) : showArtifacts(org, main));

// readLatest reads the organization's artifacts that the viewer may open, the one that changed last first, and follows them.
async function readLatest({ org }) {
  const path = "/orgs/" + org.slug + "/artifacts";
  const { data: { artifacts }, tag } = await readArtifacts(path);
  return { whole: true, items: artifacts.filter((a) => !listedOnly(a)).map((a) => artifactItem(org, a)), follow: [path, tag] };
}
// artifactRows are the rows of the island's Artifacts: every artifact's page, then the latest.
function artifactRows({ href, read, latest }) {
  return [
    menuItem("All artifacts", { glyph: "file", tail: read?.items.length || null, ...leadsTo(href, { exact: true }) }),
    latest((a) => menuItem(a.title, { glyph: "file", tail: updatedLabel(a.updatedAt), ...leadsTo(a.href) }), { heading: "Lately", nothing: "No artifact yet. Agents make them as they work." })];
}

// listPath is the page's path with the filters query names.
const listPath = (org, query) => "/" + org.slug + "/artifacts" + (query.size ? "?" + query : "");

// showArtifacts draws the organization's artifacts (Figma "Artifacts"): those the viewer may list or read, newest
// change first, filtered by the page's query (repository, kind, mine) through the API and by title as typed, and
// follows them and the repositories it filters by while it shows.
async function showArtifacts(org, main) {
  const query = new URLSearchParams(location.search);
  const params = new URLSearchParams();
  if (query.get("repository")) params.set("repositoryID", query.get("repository"));
  if (query.get("kind")) params.set("kind", query.get("kind"));
  if (query.get("mine")) params.set("mine", "true");
  const artifactsPath = "/orgs/" + org.slug + "/artifacts" + (params.size ? "?" + params : ""), reposPath = "/orgs/" + org.slug + "/repos";
  const [{ data: { artifacts: list }, tag }, { data: { repositories: repos }, tag: reposTag }] = await Promise.all([readArtifacts(artifactsPath), readTagged(reposPath)]);
  const reposByID = new Map(repos.map((r) => [r.id, r]));
  const repoCount = new Set(list.filter((a) => a.repository).map((a) => a.repository.id)).size;
  const description = list.length + (list.length === 1 ? " artifact" : " artifacts") + " across " + repoCount + (repoCount === 1 ? " repository" : " repositories") + " · what agents produced for you and your organization";
  const header = pageHeader({ title: "Artifacts", description });
  const follow = () => {
    const drawn = main.firstElementChild;
    const still = () => drawn.isConnected;
    followLists([[artifactsPath, tag], [reposPath, reposTag]], still, () => drawAgain(() => showArtifacts(org, main), still));
  };
  if (!list.length && !query.size) {
    main.replaceChildren(header, emptyCard("file", "No artifacts yet", "Ask an agent in a conversation for a document, a diagram, a report or a page, and it shows here."));
    return follow();
  }
  const refilter = (q) => go(listPath(org, q), true);
  const body = tableBody();
  const none = h("p", { class: "muted-paragraph", hidden: true }, "No artifact matches.");
  const listing = table("Artifacts", ["Name", "Repository", "Produced by", "Access", "Updated"], body);
  const row = (a) => tableRow([nameCell(org, a, "file", [formats[a.mediaType], kinds[a.kind].word].filter(Boolean).join(" · ")),
    a.repository ? codeCell(h("a", { href: base + org.slug + "/" + a.repository.slug, "data-nav": "" }, a.repository.slug)) : cell(cellNothing(listedOnly(a) ? undefined : "None")),
    cell(producer(org, a)), accessCell(a, a.repository && reposByID.get(a.repository.id), false), mutedCell(a.updatedAt ? updatedLabel(a.updatedAt) : cellNothing())]);
  const rows = new Map(list.map((a) => [a, row(a)]));
  const count = h("span", { class: "filters-count" });
  const draw = (words = "") => {
    const shownArtifacts = list.filter((a) => holdsWords(a, words));
    body.replaceChildren(...shownArtifacts.map((a) => rows.get(a)));
    listing.hidden = !shownArtifacts.length;
    none.hidden = !!shownArtifacts.length;
    count.textContent = shownArtifacts.length === 1 ? "1 artifact" : shownArtifacts.length + " artifacts";
  };
  const scope = segmentedControl("Whose", [{ value: "all", words: "All" }, { value: "mine", words: "Mine" }], query.get("mine") ? "mine" : "all", (whose) => {
    const q = new URLSearchParams(location.search);
    if (whose === "mine") q.set("mine", "1");
    else q.delete("mine");
    refilter(q);
  });
  const repoOptions = [{ value: "", word: "Any repository" }, ...repos.map((r) => ({ value: r.id, word: r.slug, lead: icon("folder-git-2") }))];
  draw();
  main.replaceChildren(header, h("div", { class: "filters" }, searchField("Filter artifacts", draw, { class: "filters-search" }), h("span", { class: "artifact-spacer" }),
    filterMenu("repository", "folder-git-2", "Any repository", repoOptions, refilter), scope,
    filterMenu("kind", "file", "Any kind", kindOptions("Any kind"), refilter), count), listing, none);
  follow();
}
