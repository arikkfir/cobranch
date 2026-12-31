import { startChat } from "../../lib/agentchat.js";
import { api } from "../../lib/api.js";
import { audienceOf, audienceWord, changedAt, filteredArtifacts, formatOf, taskOf, waysToArtifacts, writerOf } from "../../lib/artifactlist.js";
import { artifactHref, kinds, readArtifacts, updatedLabel } from "../../lib/artifacts.js";
import { h } from "../../lib/dom.js";
import { repositoryArtifacts } from "../../lib/sentences/artifacts.js";
import { artifactsCaption } from "../../lib/sentences/repository.js";
import { aiButton } from "../../lib/ui/actions.js";
import { leadSentence, listOf, listRow, rowAside } from "../../lib/ui/containers.js";
import { statusDisc } from "../../lib/ui/status.js";

// nav makes Artifacts one of a repository's tabs, the last; count counts those that the viewer may list, and told is what
// the tab says of so many.
export const nav = { label: "Artifacts", order: 70 };
export const count = ({ path }) => api("GET", path + "/artifacts").then((d) => d.artifacts.length);
export const told = (count) => ({ note: artifactsCaption(count) });
export const accepts = (rest) => !rest.length;
export const crumbs = ({ root }) => [{ label: "Artifacts", href: root + "/artifacts" }];

// accessMenu narrows the artifacts to those that one audience reads.
const accessMenu = { name: "access", label: "Access", any: "Any access", choices: [{ value: "public", words: "Public", glyph: "globe" }, { value: "organization", words: "Organization", glyph: "building-2" },
  { value: "repository", words: "Repository", glyph: "folder-git-2" }, { value: "private", words: "Only you, or shared with you", glyph: "users" }] };

// The artifacts attached to the repository (Figma "A repository's artifacts") that the viewer may list or read, a row
// each, the one that changed last first, under their filters; a viewer who may ask the organization's agents asks one for
// another, in a chat. A visitor reads those made public, with no Access filter, since all of them
// are. It follows them with follow(path, tag).
export default async ({ org, repo, path, orgCan, follow }) => {
  const listPath = path + "/artifacts";
  const { data: { artifacts }, tag } = await readArtifacts(listPath);
  follow(listPath, tag);
  const visitor = !orgCan("org.read"), asks = orgCan("agents.assign");
  const audience = (a) => audienceOf(a, repo);
  // ask words what it asks for by the kind that the page shows, if one is chosen.
  const ask = () => startChat("Write a " + (kinds[new URLSearchParams(location.search).get("kind")] || kinds.document).word.toLowerCase() + " for repository " + repo.slug + " about ");
  const shown = artifacts.length ? filteredArtifacts(artifacts, { audience, menus: visitor ? [] : [accessMenu], actions: asks ? aiButton("Ask an agent for one", { glyph: "sparkles", onclick: ask }) : null,
    draw: (left) => listOf(left.map((a) => artifactRow(org, a, audience(a), visitor)), { onPage: true }) }) : asks ? [waysToArtifacts(repo)] : [];
  return [h("section", { class: "artifact-list" }, leadSentence(...repositoryArtifacts(artifacts.length, { visitor }), { tag: "h2" }), shown)];
};

// artifactRow is one of the repository's artifacts, which audience reads. One that the viewer may only list opens nothing, and
// a visitor sees no task.
function artifactRow(org, a, audience, visitor) {
  const isListed = audience === "listed", kind = kinds[a.kind], writer = writerOf(org, a), task = taskOf(org, a, { visitor });
  return listRow({ lead: statusDisc(kind.tone, kind.icon), title: a.title, href: isListed ? null : artifactHref(org, a), words: isListed ? "You may see that it exists, not open it." : a.summary,
    meta: [h("span", { title: formatOf(a) }, kind.word), " by ", writer ? writer.name : "someone since gone", a.head ? " \u00b7 version " + a.head : null, task ? [" \u00b7 ", task] : null] },
  rowAside(audienceWord(a, audience), { width: "word" }), rowAside(changedAt(a, updatedLabel), { width: "time" }));
}
