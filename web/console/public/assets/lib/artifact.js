// An artifact's own page (Figma "Artifacts", An artifact), at /<org>/artifacts/<id>: its title over its kind, the version shown,
// who wrote it and its last change, with what the viewer's permissions on it allow, Edit, Share and the rest; its line of
// versions, where it has several; the version shown, the newest unless the page's query names another, drawn so that it runs
// nothing in the Console's origin; and beside it who sees it and what it belongs with. A visitor reads a public one, which
// everyone sees, without who else does or the task it came from.

import { taskPage } from "./agent.js";
import { api } from "./api.js";
import { artifactPage, artifactPath, deleteArtifact, editArtifact, holdersOf, isAgent, reachWords, roleWords, shareArtifact } from "./artifactdialogs.js";
import { artifactHref, isPublic, kinds, readArtifact, updatedLabel } from "./artifacts.js";
import { privateSubject } from "./chat.js";
import { copyBranchName } from "./code.js";
import { h } from "./dom.js";
import { when, whenExactly } from "./format.js";
import { issuePath } from "./issues.js";
import { recrumb } from "./layout.js";
import { renderedFrame } from "./markdown.js";
import { visiting } from "./organization.js";
import { principal, principalParts } from "./principal.js";
import { go, redirect, unlessLeft } from "./router.js";
import { remember } from "./sections.js";
import { olderVersion, readerCounts, versionName } from "./sentences/artifacts.js";
import { countOf } from "./sentences/words.js";
import { base, config } from "./state.js";
import { issueIcon } from "./statusicons.js";
import { subjectLine } from "./subjectline.js";
import { ghostButton, iconButton, link, primaryButton, secondaryButton, softButton } from "./ui/actions.js";
import { card, cardBody, emptyCard, factsHeader, failure, listOf, listRow, notice, rowAside, sideLine, sideLines, sideSection, well } from "./ui/containers.js";
import { lineOfStops } from "./ui/data.js";
import { menuButton, menuDivider, menuItem, moreButton } from "./ui/overlay.js";
import { pill, statusDisc } from "./ui/status.js";

// artifactItem is artifact a as one of the section Artifacts (lib/sections.js).
export const artifactItem = (org, a) => ({ key: a.id, title: a.title, href: artifactHref(org, a), updatedAt: a.updatedAt });

// reading is the read of the artifact the page shows, and whether the viewer reads its repository, which its subject
// starts and its body takes, so the two make one call each: { key, read, repo }.
let reading = null;

// repoOf is the repository of an artifact that the viewer reads, as they read it, or null: an artifact is shared with
// people who may not read its repository, who are led to its organization's conversation and page instead.
const repoOf = (org, a) => (a.repository ? api("GET", "/orgs/" + org.slug + "/repos/" + encodeURIComponent(a.repository.slug))
  .then((repository) => repository, () => null) : Promise.resolve(null));

// read reads one of the organization's artifacts and the repository of it that the viewer reads, or takes the reads the
// page's subject started.
function read(org, id) {
  const key = org.slug + "/" + id;
  const pendingRead = reading && reading.key === key ? reading : null;
  reading = null;
  if (pendingRead) return pendingRead;
  const r = readArtifact(org.slug, id);
  return { read: r, repo: r.then((a) => repoOf(org, a), () => null) };
}

// artifactSubject is the conversation of an artifact's page: the viewer's own about its repository, where they ask an
// agent to revise it, or about its organization for one attached to none or to a repository the viewer doesn't read.
export function artifactSubject(org, can, id) {
  reading = { key: org.slug + "/" + id, ...read(org, id) };
  return reading.repo.then((repo) => (repo ? privateSubject("repo:" + org.slug + "/" + repo.slug, repo.slug, true,
    "/orgs/" + org.slug + "/repos/" + repo.slug + "/conversation", can) : null));
}

// rawHref is the REST API's link to a version's body, which serves it sandboxed, as an attachment when download is set.
const rawHref = (org, a, n, download) => config.restURL + "/v1" + artifactPath(org, a) + "/versions/" + n + "/raw" + (download ? "?download=true" : "");

// hasNoPreview is whether a version is a file that the page can't show.
const hasNoPreview = (a, v) => a.kind === "file" && v.mediaType === "application/octet-stream";

// body is a version as the page shows it, none of it running in the Console's origin: Markdown as the API rendered and
// sanitized it, in a frame that runs nothing; an SVG as an image; an HTML page in a sandboxed frame, which the API also
// serves under a policy that runs nothing and calls nowhere. A file is an image, or text in such a frame, or nothing the
// page can show, which Download gets.
function body(org, a, v) {
  if (hasNoPreview(a, v)) return emptyCard("file", "No preview", "Cobranch shows images and text. Download the file to open it.");
  if (v.mediaType === "text/markdown") return card({ class: "artifact-document" }, renderedFrame(v.html || ""));
  if (v.mediaType.startsWith("image/")) return card({ class: "artifact-image" }, h("img", { src: rawHref(org, a, v.number), alt: a.title }));
  return card({}, h("iframe", { class: "artifact-frame", sandbox: "", src: rawHref(org, a, v.number), title: a.title }));
}

// by is a principal that a's page names, with its avatar unless faceless.
const by = (a, p, { faceless = false } = {}) => (faceless ? principalParts(p, { agent: isAgent(a, p) }).name : principal(p, { agent: isAgent(a, p) }));

// happened is a moment, as words says it, exactly under the pointer.
const happened = (at, words) => h("time", { datetime: at, title: whenExactly(at) }, words(at));

// lineLength is how many versions the line of them has room for.
const lineLength = 5;

// versionsOnLine are those of versions, newest first, that the line shows, oldest first: the newest, and n, the one shown, in
// the place of the last of them where it is older.
export function versionsOnLine(versions, n) {
  const newest = versions.slice(0, lineLength), shown = versions.find((v) => v.number === n);
  return (newest.includes(shown) ? newest : [...newest.slice(0, lineLength - 1), shown]).reverse();
}

// versionHref is the page of an artifact at one of its versions: its own address for the newest.
const versionHref = (org, a, number) => artifactHref(org, a, number === a.head ? 0 : number);

// versionLine is an artifact's line of versions, oldest first, each leading to it, the newest in green and the one shown, v,
// on a ground of its own. An older one says so under it, and leads to the newest. One version alone has no line, and a phone
// has the button that opens them all in its place.
function versionLine(org, a, versions, v) {
  if (versions.length < 2) return null;
  const stops = versionsOnLine(versions, v.number).map((x) => ({ number: x.number, state: x.number === a.head ? "live" : "done", says: "Version " + x.number + (x.number === a.head ? ", the newest" : ""),
    word: versionName(x), note: [x.author ? x.author.displayName + ", " : null, updatedLabel(x.createdAt)], selected: x.number === v.number, href: versionHref(org, a, x.number), "data-nav": "", title: versionName(x) + "\n" + whenExactly(x.createdAt) }));
  return card({ class: "artifact-versions" + (v.number === a.head ? "" : " artifact-versions-older") }, lineOfStops("Versions", stops, { size: "numbered" }),
    v.number === a.head ? null : notice("warning", null, olderVersion(v, a.head), secondaryButton("Show the newest", { href: artifactHref(org, a), "data-nav": "" })));
}

// versionButton says which version is shown, and opens them all, newest first, each with why it was written and when; words
// alone say it of the only one.
function versionButton(org, a, versions, v) {
  if (versions.length < 2) return "Version " + v.number;
  return menuButton(softButton("Version " + v.number + " of " + a.head, { size: "xs", menu: true }), () => versions.map((x) => menuItem(versionName(x), { lead: h("code", { class: "artifact-version-number" }, String(x.number)),
    tail: updatedLabel(x.createdAt), href: versionHref(org, a, x.number), "data-nav": "", "aria-current": x.number === v.number ? "page" : null })), { name: "Versions", class: "artifact-versions-menu" });
}

// readers are how far an artifact reaches past those it is shared with, a row for each audience that it has: everyone, saying
// when that counts while its repository (repo, as the viewer read it) isn't public, then the readers of its organization and
// of its repository. The wider of these two says how many people and agents read it.
function readers(org, a, access, repo) {
  const row = (reach, glyph, title, meta) => (reach && reach !== "none" ? listRow({ lead: statusDisc("neutral", glyph), title, meta }, rowAside(reachWords[reach])) : null);
  const slug = () => h("code", {}, a.repository.slug), counts = readerCounts(access.memberCount, access.agentCount);
  return [a.repository ? row(access.publicAccess, "globe", "Everyone, signed in or not", [isPublic(access, repo) ? "While " : "Once ", slug(), " is public"]) : null,
    row(access.organizationAccess, "building-2", "Everyone in " + org.name, counts),
    a.repository ? row(access.repositoryAccess, "folder-git-2", ["Readers of ", slug()], access.organizationAccess === "none" && counts ? counts + (access.memberCount + access.agentCount === 1 ? " reads it" : " read it") : null) : null].filter(Boolean);
}

// others are those who read an artifact by neither an audience nor a role on it, such as its organization's Owners, in a row;
// null for one that an audience reads, whose row counts them, or that nobody else does.
function others(a, access) {
  if ([access.organizationAccess, access.repositoryAccess].some((reach) => reach && reach !== "none")) return null;
  const holding = (kind) => access.grants.filter((g) => g.kind === kind).length;
  const personCount = Math.max(0, access.memberCount - holding("user")), agentCount = Math.max(0, access.agentCount - holding("agent"));
  return personCount + agentCount ? listRow({ lead: statusDisc("neutral", "users"), title: "Also " + readerCounts(personCount, agentCount), meta: "By another role, or an issue it is on" }) : null;
}

// whoSees is Who sees it: how far an artifact's readers reach it, then who holds a role on it, whom a viewer who manages it stops
// sharing it with there, or is told why not (fail), and how many others read it; Change opens Share. Everyone alone, to a
// visitor.
function whoSees(org, a, access, repo, manage, { share, refresh, fail }) {
  if (!access) return sideSection({ title: "Who sees it" }, listOf(listRow({ lead: statusDisc("neutral", "globe"), title: "Everyone, signed in or not" }, rowAside(reachWords.view)), { flush: true }));
  const audiences = readers(org, a, access, repo), holders = holdersOf(a, access), rest = others(a, access);
  const holder = ({ principal: p, role, agent, granted }) => {
    const { avatar, name } = principalParts(p, { agent: agent || isAgent(a, p), size: 32 });
    return listRow({ lead: avatar, title: name, meta: !audiences.length && holders.length === 1 && !rest ? "Nobody else sees it" : null }, rowAside(roleWords[role]),
      manage && granted ? iconButton("x", "Stop sharing with " + p.displayName, { title: "Stop sharing", onclick: () => api("DELETE", artifactPath(org, a) + "/access/" + p.id).then(refresh, fail) }) : null);
  };
  return sideSection({ title: "Who sees it", action: manage ? ghostButton("Change", { size: "xs", onclick: share }) : null }, listOf([...audiences, ...holders.map(holder), rest].filter(Boolean), { flush: true }));
}

// issueHref is the page of an issue that an artifact is on.
const issueHref = (org, i) => base + issuePath(org, i).slice(1);

// forIssues says which issue an artifact is for, the first it was added to, and how many others.
const forIssues = (org, [first, ...rest]) => ["for ", link(h("code", {}, first.identifier), issueHref(org, first), { "data-nav": "" }), rest.length ? " and " + countOf(rest.length, "other") : null];

// belongsWith is It belongs with: the issues an artifact is on that the viewer reads, the branch it came from and its
// repository, which lead there for a viewer who reads it (repo), and to anyone but a visitor the task it was written in. It is
// null for one that belongs with none.
function belongsWith(org, a, repo, visitor) {
  const slug = a.repository?.slug, branch = () => h("code", {}, a.branchNumber ? "#" + a.branchNumber + " " : null, a.branch), lines = [
    ...(a.issues || []).map((i) => sideLine(issueIcon(org.slug, i), h("a", { href: issueHref(org, i), "data-nav": "" }, h("code", {}, i.identifier), " ", subjectLine(i.title)))),
    a.branch ? sideLine("git-branch", repo && a.branchNumber ? h("a", { href: base + org.slug + "/" + slug + "/" + a.branchNumber, "data-nav": "" }, branch()) : branch(), { byAgent: !!a.agent, end: copyBranchName(a.branch) }) : null,
    slug ? sideLine("folder-git-2", repo ? h("a", { href: base + org.slug + "/" + slug, "data-nav": "" }, h("code", {}, slug)) : h("code", {}, slug)) : null,
    a.taskNumber && a.agent && !visitor ? sideLine("bot", [link("Task #" + a.taskNumber, taskPage(org, { agent: a.agent, number: a.taskNumber }), { "data-nav": "" }), " of " + a.agent.displayName], { byAgent: true }) : null].filter(Boolean);
  return lines.length ? sideSection({ title: "It belongs with" }, sideLines(lines)) : null;
}

// actionsOf are what the viewer can do with an artifact, at version v: Edit; Open alone, for what a browser shows by itself; Share,
// the one in blue; and in a menu what is asked for less, its source, for one in Markdown, Download and Delete. A menu of one
// thing is that thing instead, as Download is for a file without a preview and for a visitor.
function actionsOf(org, a, v, { visitor, manage, share, edit, remove, showSource }) {
  const isMarkdown = v.mediaType === "text/markdown";
  let isSource = false;
  const source = () => menuItem(isSource ? "See it as a document" : "See its source", { glyph: isSource ? "file" : "file-code", onclick: () => showSource(isSource = !isSource) });
  const download = { glyph: "external-link", href: rawHref(org, a, v.number, true), download: "" };
  const rest = [isMarkdown && !visitor ? source : null, hasNoPreview(a, v) ? null : () => menuItem("Download", download), manage ? () => menuItem("Delete", { glyph: "trash-2", danger: true, onclick: remove }) : null].filter(Boolean);
  const isAlone = rest.length === 1 && !manage;
  return [a.permissions.includes("artifacts.write") ? secondaryButton("Edit", { size: "m", glyph: "pencil", onclick: edit }) : null,
    isMarkdown || hasNoPreview(a, v) ? null : secondaryButton("Open alone", { size: "m", glyph: "external-link", href: rawHref(org, a, v.number), target: "_blank", rel: "noopener noreferrer" }),
    hasNoPreview(a, v) || isAlone ? secondaryButton("Download", { size: "m", ...download }) : null,
    manage ? primaryButton("Share", { size: "m", glyph: "users", onclick: share }) : null,
    rest.length && !isAlone ? moreButton("What else can be done", () => rest.flatMap((row, i) => (manage && i && i === rest.length - 1 ? [menuDivider(), row()] : [row()])), { type: "outlined", size: 36 }) : null];
}

// gone is the page of an artifact that isn't there, or that the viewer may not read; a visitor goes back to the
// organization's repositories, since they have no list of its artifacts.
const gone = (org, main) => main.replaceChildren(visiting(org) ? emptyCard("file", "No such artifact", "It was deleted, or it isn't public.",
  secondaryButton("Back to its repositories", { size: "m", href: base + org.slug, "data-nav": "" })) : emptyCard("file", "No such artifact", "It was deleted, or it isn't shared with you.",
  secondaryButton("Back to the artifacts", { size: "m", href: base + org.slug + "/artifacts", "data-nav": "" })));

// showArtifact draws an artifact's page into main, with the version the page's query names, or its newest.
export async function showArtifact(org, main, can, id) {
  const reads = read(org, id);
  let a;
  try {
    a = await unlessLeft(reads.read);
  } catch (err) {
    if (err.status === 404 || err.status === 400) return gone(org, main);
    throw err;
  }
  const repo = await unlessLeft(reads.repo);
  const orgCrumb = { label: org.name, href: base + org.slug };
  recrumb(main, repo ? [orgCrumb, { label: repo.slug, href: base + org.slug + "/" + repo.slug, code: true },
    { label: "Artifacts", href: base + org.slug + "/" + repo.slug + "/artifacts" }, { label: a.title }]
    : [orgCrumb, { label: "Artifacts", href: base + org.slug + "/artifacts" }, { label: a.title }]);
  const visitor = visiting(org);
  if (!visitor) remember(org, "artifacts", artifactItem(org, a));
  const askedVersion = Number(new URLSearchParams(location.search).get("version")) || 0, path = artifactPath(org, a);
  let v;
  try {
    v = await unlessLeft(api("GET", path + "/versions/" + askedVersion));
  } catch (err) {
    if (err.status === 404 && askedVersion) return redirect(artifactPage(org, a), "version");
    throw err;
  }
  const [versions, access] = await Promise.all([api("GET", path + "/versions").then((d) => d.versions), visitor ? null : api("GET", path + "/access")]);
  const refresh = () => showArtifact(org, main, can, a.id), failureNotice = failure();
  const manage = a.permissions.includes("artifacts.manage"), share = () => shareArtifact(org, a, access, refresh);
  const writer = a.agent || a.createdBy, isChanged = a.updatedAt && a.updatedAt !== a.createdAt;
  let shown = body(org, a, v);
  const header = factsHeader({ title: a.title, marks: [pill(kinds[a.kind].word, { tone: kinds[a.kind].tone }), versionButton(org, a, versions, v)],
    facts: [a.createdAt ? [writer ? by(a, writer) : "Someone since gone", " wrote it ", h("span", {}, "on ", happened(a.createdAt, when))] : null,
      a.issues?.length ? forIssues(org, a.issues) : null,
      isChanged ? [a.updatedBy ? by(a, a.updatedBy, { faceless: true }) : "Someone since gone", " changed it ", happened(a.updatedAt, updatedLabel)] : null],
    actions: actionsOf(org, a, v, { visitor, manage, share, edit: () => editArtifact(org, a, v, refresh, () => (askedVersion ? go(artifactPage(org, a)) : refresh())),
      remove: () => deleteArtifact(org, a, refresh, () => go("/" + org.slug + (repo ? "/" + repo.slug : "") + "/artifacts", true)), showSource }) });
  // showSource shows the version's Markdown as it is written, or the document it makes again.
  function showSource(isSource) {
    const next = isSource ? card({}, cardBody(well(v.body, { code: true }))) : body(org, a, v);
    shown.replaceWith(next);
    shown = next;
  }
  main.replaceChildren(...[header, failureNotice.el, versionLine(org, a, versions, v), h("div", { class: "artifact-columns" }, h("div", { class: "artifact-main" }, shown),
    h("aside", { class: "artifact-side" }, whoSees(org, a, access, repo, manage, { share, refresh, fail: failureNotice.fail }), belongsWith(org, a, repo, visitor)))].filter(Boolean));
}
