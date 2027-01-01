// An issue in full, as its page (lib/issuepage.js) and the side panel beside a view of issues (lib/issuepanel.js) show it:
// what they read of it, what each of its parts is built from, and its description. The parts have a module each, and save each
// change at once, from the version read.

import { api } from "./api.js";
import { readArtifacts } from "./artifacts.js";
import { h } from "./dom.js";
import { readPages, readTagged } from "./live.js";
import { renderedFrame, writtenFrame } from "./markdown.js";
import { renderDescription, sentence } from "./mdx.js";
import { designStyle } from "./mdxpage.js";
import { notice } from "./ui/containers.js";

// readIssue reads an issue of org in full, by its number: the issue, its changes (events), its relations, its branches
// and its files, for withGrants whom it is shared with (grants), and its agent's work on it (drive), null when no agent
// works on it, with its path in the API and the lists to follow it by, each a path and the ETag of what was read. The
// issue changes with its agent's work, so its list follows both, and an epic, which no branch fixes, follows no branches.
// Its changes aren't followed: they say when its status changed, which changes the issue too.
export async function readIssue(org, number, withGrants = false) {
  const path = "/orgs/" + org.slug + "/issues/" + number;
  const paths = ["", "/relations", "/branches", "/artifacts", ...(withGrants ? ["/access"] : [])].map((part) => path + part);
  const [events, ...answers] = await Promise.all([readChanges(path), ...paths.map((p) => (p === path + "/artifacts" ? readArtifacts(p) : readTagged(p)))]);
  const [issue, { relations }, { branches }, { artifacts: files }, { grants } = { grants: [] }] = answers.map((a) => a.data);
  const drive = issue.drive ? await liveDrive(path) : null;
  const unfollowedPaths = issue.kind === "epic" ? [path + "/branches"] : [];
  return { issue, events, relations, branches, files, grants, drive, path, lists: paths.map((p, n) => [p, answers[n].tag]).filter(([p]) => !unfollowedPaths.includes(p)) };
}

// readChanges reads what changed on the issue at path in the API, oldest first: the changes of its activity, each with who
// made it and when.
async function readChanges(path) {
  const { pages } = await readPages(path + "/timeline?types=change&limit=100", Infinity);
  return pages.flatMap((page) => page.entries).map(({ event, actor, app, at }) => ({ ...event, actor, app, at })).reverse();
}

// liveDrive is the work of the agent on the issue at path in the API; null once it ended, as it may have since the issue
// was read.
const liveDrive = (path) => api("GET", path + "/drive").then((d) => (d.state === "ended" ? null : d), (err) => (err.status === 404 ? null : Promise.reject(err)));

// issueContext is what the parts of an issue read in full (readIssue) are built from: the issue, org, what the viewer
// may do with it (can, as issueCan answers it), choices as issueChoices answers them, and save(patch), which changes the fields patch names from the
// version read, and shows the issue as it then is, through refresh(message): when someone changed it meanwhile, as they
// left it, message saying so. fail shows any other refusal, and onDelete runs once the viewer deleted it.
export function issueContext({ issue, path }, { org, can, choices, refresh, fail, onDelete }) {
  const tag = '"' + issue.version + '"';
  const save = (patch) => api("PATCH", path, patch, { "Content-Type": "application/merge-patch+json", "If-Match": tag })
    .then(() => refresh()).catch((err) => (err.status === 412 ? refresh("Someone changed it meanwhile: here it is as they left it. Make your change again.") : fail(err)));
  return { org, issue, can: (p, other = issue) => can(p, other), choices, save, fail, path, tag, refresh, onDelete };
}

// descriptionView is an issue's description as its page shows it: MDX rendered in the browser, Markdown as the API
// rendered it, or what nothing says when it has none. ground says what it stands on, as documentFrame takes it
// (lib/ui/document.js).
export const descriptionView = (org, issue, nothing, ground = {}) => issue.descriptionFormat === "mdx" ? mdxDescription(org, issue, ground)
  : issue.descriptionHTML ? writtenFrame(issue.descriptionHTML, ground) : h("p", { class: "muted-paragraph" }, nothing);

// noDescription is what an issue without a description says in its place, to a viewer who may do what can answers.
export const noDescription = (can) => (can("issues.write") ? "No description yet. Edit adds one." : "No description.");

// keptDescription is issue's description (descriptionView) for what shows the issue again at each change of it: the one
// shown, which it answered for the draw before, null on the first, while it would be drawn from the same (source), since
// a frame that is made anew or moved loads again. Another is answered once it is rendered, so that the one shown stays
// until then, and its frame starts as tall, so that the page keeps its reader's place (lib/markdown.js renderedFrame).
export async function keptDescription(shown, org, issue, nothing, ground = {}) {
  const source = JSON.stringify([issue.descriptionFormat, issue.description, issue.descriptionHTML, nothing]);
  if (shown?.source === source) return shown;
  if (!shown) return { source, el: descriptionView(org, issue, nothing, ground) };
  const el = issue.descriptionFormat === "mdx" ? h("div", { class: "issue-description" }, await mdxParts(org, issue, ground)) : descriptionView(org, issue, nothing, ground);
  const [before, now] = [shown.el, el].map((description) => (description.nodeName === "IFRAME" ? description : description.querySelector("iframe")));
  if (before && now) now.style.height = before.style.height;
  return { source, el };
}

// mdxDescription is an issue's MDX description, which the browser renders (mdxParts): Rendering…, and busy, until it
// shows.
function mdxDescription(org, issue, ground) {
  const el = h("div", { class: "issue-description", "aria-busy": "true" }, h("p", { class: "caption" }, "Rendering…"));
  mdxParts(org, issue, ground).then((parts) => el.replaceChildren(...parts)).finally(() => el.removeAttribute("aria-busy"));
  return el;
}

// mdxParts are what shows an issue's MDX description once the browser rendered it (lib/mdx.js renderDescription), with
// the design pages' stylesheet when it draws a diagram. When it can't be shown, they say why, over its source, which
// shows as a document's code block does.
async function mdxParts(org, issue, ground) {
  const page = await renderDescription(issue.description, org.slug, issue.identifier)
    .then(async (page) => (page.error === undefined && page.html.includes("dg-fig") ? { ...page, style: page.style + await designStyle() } : page))
    .catch((err) => ({ error: String((err && err.message) || err) }));
  return page.error === undefined ? [writtenFrame(page.html, { ...ground, style: page.style })]
    : [notice("danger", "This description can’t be shown", sentence(page.error) + " Its source is below."), renderedFrame(h("pre", {}, h("code", {}, issue.description)).outerHTML, ground)];
}
