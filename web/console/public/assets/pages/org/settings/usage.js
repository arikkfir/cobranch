// Settings · Usage of an organization (Figma "Settings", Usage): what it takes of each limit that the installation sets, and
// the Git data of each repository that the reader may read, largest first, with its share of the whole.

import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { filteredList } from "../../../lib/rowsearch.js";
import { bytes, limitShare, noneWords, repositoriesLine, storedLine, unreadLine, wholeShare } from "../../../lib/sentences/usage.js";
import { base } from "../../../lib/state.js";
import { listOf, listRow, rowAside, settingsCard, statusSentence } from "../../../lib/ui/containers.js";
import { limitTone, shareMeter } from "../../../lib/ui/data.js";

export const tab = { label: "Usage", order: 50, glyph: "gauge" };
export const view = "organization.usage";
export default ({ org, main }) => showUsage(org, main);

// showUsage draws the page from the organization's usage, which it follows while it shows, and again once that changes.
async function showUsage(org, main) {
  const path = "/orgs/" + org.slug + "/usage";
  const { data: usage, tag } = await readTagged(path), { repositories, gitData, runArtifacts, artifacts, byRepository } = usage;
  const limits = settingsCard({ title: "Usage", about: "What the organization holds, against what this installation lets it." }, listOf([
    limitRow("folder-git-2", "Repositories", repositories, repositoriesLine(repositories)), limitRow("git-branch", "Git data", gitData, storedLine(gitData, "the code and its history")),
    limitRow("archive", "Run artifacts", runArtifacts, storedLine(runArtifacts, "what jobs keep")), limitRow("box", "Artifacts", artifacts, storedLine(artifacts, "pages and files"))], { flush: true }));
  const rows = byRepository.toSorted((a, b) => b.gitDataBytes - a.gitDataBytes || a.slug.localeCompare(b.slug)).map((r) => repositoryRow(org, r, gitData.amount));
  const { listing, search } = filteredList(rows, "Filter repositories", "No repository matches.", "Look for another name.");
  main.replaceChildren(limits, settingsCard({ title: "Git data by repository", about: "Each repository’s code and history, and its share of the whole.", actions: [search],
    foot: rows.length ? unreadLine(repositories.amount - rows.length) : null }, ...(rows.length ? listing : [statusSentence("neutral", "folder-git-2", ...noneWords(usage))])));
  const still = () => limits.isConnected;
  followLists([[path, tag]], still, () => drawAgain(() => showUsage(org, main), still));
}

// limitRow is how much of one limit the organization takes, which line says; a limit of 0 caps nothing.
function limitRow(glyph, title, { amount, limit }, line) {
  const share = amount / limit;
  return listRow({ glyph, title, meta: line, wrapped: true }, limit ? shareMeter(title, share, limitShare({ amount, limit }), { tone: limitTone(share), row: true }) : rowAside("No limit"));
}

// repositoryRow is the Git data of a repository, and its share of whole, the organization's.
const repositoryRow = (org, { slug, gitDataBytes }, whole) => listRow({ glyph: "folder-git-2", title: slug, href: base + org.slug + "/" + slug, meta: bytes(gitDataBytes), wrapped: true, "data-filter": slug.toLowerCase() },
  shareMeter("Share of " + slug, whole ? gitDataBytes / whole : 0, wholeShare(gitDataBytes, whole), { row: true }));
