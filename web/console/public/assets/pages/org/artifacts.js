import { artifactItem, artifactSubject, showArtifact } from "../../lib/artifact.js";
import { addArtifact } from "../../lib/artifactdialogs.js";
import { audienceOf, audienceWord, changedAt, filteredArtifacts, formatOf, taskOf, waysToArtifacts, writerOf } from "../../lib/artifactlist.js";
import { artifactHref, kinds, listedOnly, readArtifacts, titleOf, updatedLabel } from "../../lib/artifacts.js";
import { h } from "../../lib/dom.js";
import { ago } from "../../lib/format.js";
import { leadsTo } from "../../lib/island.js";
import { drawAgain, followLists, readTagged } from "../../lib/live.js";
import { organizationArtifacts } from "../../lib/sentences/artifacts.js";
import { base } from "../../lib/state.js";
import { primaryButton } from "../../lib/ui/actions.js";
import { coverCard, coverCards, hero } from "../../lib/ui/containers.js";
import { menuItem } from "../../lib/ui/overlay.js";
import { pill } from "../../lib/ui/status.js";

// nav is the island's Artifacts, whose menu holds the latest. A phone's bar has no room for it.
export const nav = { label: "Artifacts", order: 60, icon: "file", inMenu: "phone", items: readLatest, rows: artifactRows };
// allowed opens the list to members and an artifact's page to anyone: a visitor reads one its public repository
// shows, and the API answers no other.
export const allowed = (can, sub) => can("org.read") || !!sub;
export const crumbs = ({ root, sub }) => sub ? [{ label: "Artifacts", href: root + "/artifacts" }, { label: titleOf(sub) }] : [{ label: "Artifacts" }];
export const list = ({ sub }) => !!sub && "above";
// subject is, on an artifact's page, the viewer's conversation about its repository, where they ask an agent to revise it.
export const subject = ({ org, can, sub }) => (sub ? artifactSubject(org, can, sub) : null);
export const hint = ({ sub }) => (sub ? null : "Find an artifact, or have an agent write one");

// The organization's artifacts the viewer may list or read, or, under /artifacts/<id>, one of them.
export default ({ org, main, can, sub }) => (sub ? showArtifact(org, main, can, sub) : showArtifacts(org, main, can));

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

// showArtifacts draws the organization's artifacts (Figma "The artifacts"): those the viewer may list or read, a card
// each, the one that changed last first, under their filters, and follows them and the repositories they belong to while
// it shows. With none it says how to get one, to a viewer who may ask an agent.
async function showArtifacts(org, main, can) {
  const artifactsPath = "/orgs/" + org.slug + "/artifacts", reposPath = "/orgs/" + org.slug + "/repos";
  const [{ data: { artifacts }, tag }, { data: { repositories }, tag: reposTag }] = await Promise.all([readArtifacts(artifactsPath), readTagged(reposPath)]);
  const repositoriesByID = new Map(repositories.map((r) => [r.id, r]));
  const audience = (a) => audienceOf(a, repositoriesByID.get(a.repository?.id));
  const add = primaryButton("Add an artifact", { size: "m", glyph: "plus", onclick: () => addArtifact(org, repositories.filter((r) => r.viewerPermissions.includes("artifacts.create"))) });
  const opening = hero(...organizationArtifacts(artifacts), { end: add });
  main.replaceChildren(opening, ...(artifacts.length ? filteredArtifacts(artifacts, { audience, menus: menusOf(repositories), draw: (shown) => coverCards(shown.map((a) => artifactCard(org, a, audience(a)))) })
    : can("agents.assign") ? [waysToArtifacts()] : []));
  const still = () => opening.isConnected;
  followLists([[artifactsPath, tag], [reposPath, reposTag]], still, () => drawAgain(() => showArtifacts(org, main, can), still));
}

// menusOf are the menus that narrow the organization's artifacts: to one of its repositories, and to the viewer's own.
const menusOf = (repositories) => [{ name: "repository", label: "Repository", any: "Any repository", choices: repositories.map((r) => ({ value: r.id, words: r.slug, glyph: "folder-git-2" })) },
  { name: "mine", label: "Whose", any: "Anyone\u2019s", choices: [{ value: "1", words: "Mine" }] }];

// artifactCard is one of the organization's artifacts, which audience reads. One that the viewer may only list opens
// nothing, and says so.
function artifactCard(org, a, audience) {
  const isListed = audience === "listed", kind = kinds[a.kind], writer = writerOf(org, a, { size: 20 });
  return coverCard({ kind: isListed ? "listed" : a.kind, title: a.title, href: isListed ? null : artifactHref(org, a), text: isListed ? "You may see that it exists, not open it." : a.summary,
    marks: [pill(kind.word, { tone: kind.tone, title: formatOf(a) }), a.repository ? h("code", {}, h("a", { href: base + org.slug + "/" + a.repository.slug, "data-nav": "" }, a.repository.slug)) : null],
    end: audienceWord(a, audience), foot: [writer ? [writer.avatar, writer.name] : "Someone since gone", taskOf(org, a)], when: changedAt(a, (at) => "v" + a.head + " \u00b7 " + ago(at)) });
}
