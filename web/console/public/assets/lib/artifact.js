// An artifact's own page (Figma "Artifact"), at /<org>/artifacts/<id>: its title, kind, widest audience and where it
// came from; Share, Download and Edit as the viewer's permissions on it allow; the version shown, the newest unless
// the page's query names another, drawn so that it runs nothing in the Console's origin; and beside it what it is, who
// reaches it and its versions. One that everyone reads shows Public as its widest audience. A visitor reads a public
// one as Public, without who reaches it or the task it came from.

import { api } from "./api.js";
import { artifactHref, formats, isPublic, kinds, privateAudience, updatedLabel } from "./artifacts.js";
import { privateSubject } from "./chat.js";
import { copyBranchName } from "./code.js";
import { markCode } from "./codemarks.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { separated, when } from "./format.js";
import { recrumb } from "./layout.js";
import { readTagged } from "./live.js";
import { renderedFrame } from "./markdown.js";
import { principal, principalParts } from "./principal.js";
import { go } from "./router.js";
import { visibilityPill, visiting } from "./organization.js";
import { remember } from "./sections.js";
import { agents, base, config } from "./state.js";
import { ghostButton, iconButton, primaryButton, secondaryButton } from "./ui/actions.js";
import { card, cardNote, cardSection, emptyCard, fact, factsOf, failure, listOf, listRow, notice, pageHeader, rowAside } from "./ui/containers.js";
import { formField, select, textArea, textField } from "./ui/forms.js";
import { pill, statusDisc, statusWord } from "./ui/status.js";

// titles are the titles of the artifacts this browser read, by ID, which the breadcrumbs name before the page reads
// its artifact again: what a list of them (readArtifacts) or an artifact's own page (read) read last.
const titles = new Map();
export const titleOf = (id) => titles.get(id) || "Artifact";
const knowTitle = (a) => titles.set(a.id, a.title);

// readArtifacts reads the list of artifacts at path in the API: what it holds, and the ETag to follow it by ({ artifacts,
// tag }). Whoever shows a list of artifacts reads it here.
export async function readArtifacts(path) {
  const { data: { artifacts }, tag } = await readTagged(path);
  artifacts.forEach(knowTitle);
  return { artifacts, tag };
}

// artifactItem is artifact a as a sub item of the section Artifacts (lib/sections.js): it opens the artifact's page.
export const artifactItem = (org, a) => ({ key: a.id, label: a.title, href: artifactHref(org, a), code: true, icon: "file" });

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
  const r = api("GET", "/orgs/" + org.slug + "/artifacts/" + encodeURIComponent(id)).then((a) => (knowTitle(a), a));
  return { read: r, repo: r.then((a) => repoOf(org, a), () => null) };
}

// artifactSubject is the conversation the pane shows on an artifact's page: the viewer's own about its repository,
// where they ask an agent to revise it, or about its organization for one attached to none or to a repository the
// viewer doesn't read.
export function artifactSubject(org, can, id) {
  reading = { key: org.slug + "/" + id, ...read(org, id) };
  return reading.repo.then((repo) => (repo ? privateSubject("repo:" + org.slug + "/" + repo.slug, repo.slug, true,
    "/orgs/" + org.slug + "/repos/" + repo.slug + "/conversation", can) : null));
}

// reaches say how far an audience reaches an artifact: as its header's Status word, its Access card and Share say it.
const reaches = { view: "can view", edit: "can edit" };
const reachRoles = { view: "View", edit: "Edit" };
const reachWords = { none: "No access", view: "Can view", edit: "Can edit" };

// roles are the roles an artifact grants, as its Access card names them.
const roles = { owner: "Owner", editor: "Editor", viewer: "Viewer", lister: "Lister" };

// reachWord is an artifact's widest audience as a Status word: its organization's, its repository's, or nobody past
// those it is shared with.
function reachWord(a) {
  if (a.organizationAccess && a.organizationAccess !== "none") return statusWord("success", "building-2", "Organization " + reaches[a.organizationAccess]);
  if (a.repositoryAccess && a.repositoryAccess !== "none") return statusWord("info", "folder-git-2", "Repository " + reaches[a.repositoryAccess]);
  return statusWord(...privateAudience(a));
}

// origin is the line under an artifact's title: who wrote it and from where (to a visitor, its branch alone), the
// version shown and its last change.
function origin(a, n, visitor) {
  const writer = a.agent ? ["Generated by ", by(a, a.agent)] : a.createdBy ? ["Written by ", by(a, a.createdBy)] : null;
  const where = [a.taskNumber && !visitor ? "from task #" + a.taskNumber : "", a.branch ? "on " + a.branch : ""].filter(Boolean).join(" ");
  const version = n && n !== a.head ? "version " + n + " of " + a.head : "version " + a.head;
  const change = a.updatedAt ? ["updated " + updatedLabel(a.updatedAt), a.updatedBy ? [" by ", by(a, a.updatedBy)] : null] : null;
  return separated([writer || where ? [writer, writer && where ? " " : null, where || null] : null, version, change]);
}

// pathOf is the Console's path of an artifact's page, which go takes.
const pathOf = (org, a) => "/" + org.slug + "/artifacts/" + a.id;

// rawHref is the REST API's link to a version's body, which serves it sandboxed, as an attachment when download is set.
const rawHref = (org, a, n, download) => config.restURL + "/v1/orgs/" + org.slug + "/artifacts/" + a.id + "/versions/" + n + "/raw" + (download ? "?download=true" : "");

// body is a version as the page shows it, none of it running in the Console's origin: Markdown as the API rendered and
// sanitized it, in a frame that runs nothing; an SVG as an image; an HTML page in a sandboxed frame, which the API also
// serves under a policy that runs nothing and calls nowhere. A file is an image, or text in such a frame, or nothing the
// page can show, which Download gets.
function body(org, a, v) {
  if (a.kind === "file" && v.mediaType === "application/octet-stream") return emptyCard("file", "No preview", "Cobranch shows images and text. Download the file to open it.");
  if (v.mediaType === "text/markdown") return card({}, h("div", { class: "artifact-document" }, renderedFrame(v.html || "")));
  if (v.mediaType.startsWith("image/")) return card({}, h("div", { class: "artifact-image" }, h("img", { src: rawHref(org, a, v.number), alt: a.title })));
  return card({}, h("iframe", { class: "artifact-frame", sandbox: "", src: rawHref(org, a, v.number), title: a.title }));
}

// agentOf is whether a principal an artifact names is an agent: the one that wrote it, or one of the organization's.
const agentOf = (a, p) => !!p && ((a.agent && a.agent.id === p.id) || agents.has(p.id));

// by is a principal a's page names (Principal), nested in a link when nested.
const by = (a, p, nested = false) => principal(p, { agent: agentOf(a, p), nested });

// about is the About card: the artifact's repository, kind, who wrote it, from which task and branch (to a visitor,
// whom the origin line tells its branch, a task's not at all), and when. A Branch fact has Copy branch name.
function about(a, visitor) {
  const from = a.taskNumber ? (visitor ? null : fact("From task", ["#" + a.taskNumber, a.branch].filter(Boolean).join(" · "), { code: true })) : a.branch ? fact("Branch", [a.branch, copyBranchName(a.branch)], { code: true }) : null;
  return card({ title: "About" }, factsOf(a.repository ? fact("Repository", a.repository.slug, { code: true }) : fact("Repository", "None"), fact("Kind", kinds[a.kind].word),
    a.agent || a.createdBy ? fact(a.agent ? "Generated by" : "Written by", by(a, a.agent || a.createdBy)) : null, from, a.createdAt ? fact("Created", when(a.createdAt)) : null));
}

// access is the Access card: the artifact's owner and those it is shared with, each with their role, which a viewer who
// manages it takes back, or is told why not (fail); then how far its repository's and its organization's readers reach
// it, and everyone, saying when that counts while its repository (repo, as the viewer read it) isn't public; Manage
// opens Share.
function access(org, a, who, repo, manage, share, refresh, fail) {
  const person = (p, agent, role, unshare) => {
    const named = principalParts(p, { agent, size: 24 });
    return listRow({ lead: named.avatar, title: named.name }, rowAside(role),
      unshare ? iconButton("x", "Stop sharing with " + p.displayName, { title: "Stop sharing", onclick: unshare }) : null);
  };
  const unshare = (g) => () => api("DELETE", "/orgs/" + org.slug + "/artifacts/" + a.id + "/access/" + g.principalID).then(refresh, fail);
  const grants = who.grants.filter((g) => !a.owner || g.principalID !== a.owner.id)
    .map((g) => person(g, g.kind === "agent", roles[g.role], manage ? unshare(g) : null));
  const audience = (label, reach, glyph, meta) => reach && reach !== "none"
    ? listRow({ lead: statusDisc("neutral", glyph, { size: 24 }), title: label, meta }, rowAside(reachRoles[reach])) : null;
  const audiences = [a.repository ? audience(a.repository.slug + " · repository", who.repositoryAccess, "folder-git-2") : null,
    audience(org.name + " · organization", who.organizationAccess, "users"),
    a.repository ? audience("Everyone · public", who.publicAccess, "globe", isPublic(who, repo) ? null : "Counts while " + a.repository.slug + " is public") : null]
    .filter(Boolean);
  return card({ title: "Access", actions: manage ? ghostButton("Manage", { size: "xs", onclick: share }) : null },
    a.owner || grants.length ? listOf([a.owner ? person(a.owner, agentOf(a, a.owner), "Owner") : null, ...grants]) : null,
    cardSection("Audiences"), audiences.length ? listOf(audiences) : cardNote("Nobody else reaches it"));
}

// versions is the Versions card: the artifact's versions, newest first, each with why it was written, by whom and when,
// opening it; the one shown is current.
function versions(org, a, list, n) {
  return card({ title: "Versions", meta: String(list.length) },
    listOf(list.map((v) => listRow({ title: v.note || "Version " + v.number, href: artifactHref(org, a, v.number === a.head ? 0 : v.number), whole: true, selected: v.number === n,
      meta: [v.author ? [by(a, v.author, true), " · "] : null, updatedLabel(v.createdAt)] }, rowAside("v" + v.number, { code: true })))));
}

// shareDialog is Share: how far the artifact's repository's and organization's readers reach it, whose Owners then manage
// one of no repository, and everyone, who may only view one attached to a repository; and a member, an API key or an
// agent to give a role on it; saving changes what changed, from the version shown.
function shareDialog(org, a, who, people, refresh) {
  const reach = (name, value, words = reachWords) => select(Object.entries(words), { name, value });
  const repo = a.repository ? reach("repositoryAccess", who.repositoryAccess) : null;
  const orgReach = reach("organizationAccess", who.organizationAccess);
  const everyone = a.repository && who.publicAccess ? reach("publicAccess", who.publicAccess, { none: reachWords.none, view: reachWords.view }) : null;
  const principal = select([["", "Nobody"], ...people.map((p) => [p.id, p.name + (p.agent ? " (agent)" : "")])], { name: "principalID" });
  const role = select(["viewer", "editor", "owner"].map((r) => [r, roles[r]]), { name: "role" });
  openDialog({
    title: "Share " + a.title,
    body: [repo ? formField("Readers of " + a.repository.slug, repo, "Everyone who reads the repository.") : null,
      formField("Members of " + org.name, orgReach, "Everyone who reads the organization." + (a.repository ? "" : " Its Owners then manage it too.")),
      everyone ? formField("Everyone", everyone, "Anyone, signed in or not, while " + a.repository.slug + " is public.") : null,
      formField("Share with", principal, "A member or an agent, in place of any role they hold on it."), formField("As", role)],
    action: "Save",
    submit: async () => {
      const patch = {};
      if (repo && repo.value !== who.repositoryAccess) patch.repositoryAccess = repo.value;
      if (orgReach.value !== who.organizationAccess) patch.organizationAccess = orgReach.value;
      if (everyone && everyone.value !== who.publicAccess) patch.publicAccess = everyone.value;
      if (Object.keys(patch).length) {
        await api("PATCH", "/orgs/" + org.slug + "/artifacts/" + a.id, patch, { "Content-Type": "application/merge-patch+json", "If-Match": '"' + a.version + '"' })
          .catch((err) => Promise.reject(err.status === 412 ? new Error("Someone changed it meanwhile. Close this and open Share again.") : err));
      }
      if (principal.value) await api("POST", "/orgs/" + org.slug + "/artifacts/" + a.id + "/access", { principalID: principal.value, role: role.value });
      refresh();
    },
  });
}

// editDialog is Edit: the artifact's title and the version shown's body, which saving writes as its next version, with
// why, from the artifact as the page shows it; a file's title alone, since it has one version.
function editDialog(org, a, v, refresh) {
  const title = textField({ name: "title", required: true, maxlength: 200, value: a.title });
  const isFile = a.kind === "file";
  const text = textArea({ name: "body", value: v.body, required: true, rows: 18, spellcheck: false });
  const note = textField({ name: "note", maxlength: 500, placeholder: "What changed" });
  const path = "/orgs/" + org.slug + "/artifacts/" + a.id;
  const rejectChanged = (err) => Promise.reject(err.status === 412 ? new Error("Someone changed it meanwhile. Close this to see their change, then edit it again.") : err);
  // A Save retried after a failure keeps what the last one did: the title it changed, and the version's ID, which the
  // API adds once however often it is sent.
  const id = crypto.randomUUID();
  let tag = '"' + a.version + '"';
  let titled = a.title;
  openDialog({
    title: "Edit " + a.title,
    body: isFile ? [formField("Title", title)] : [formField("Title", title), formField(formats[v.mediaType] || "Body", v.mediaType === "text/markdown" ? markCode(text) : text, "Saving writes it as version " + (a.head + 1) + "."), formField("Why", note)],
    action: "Save",
    submit: async () => {
      if (title.value !== titled) {
        const after = await api("PATCH", path, { title: title.value }, { "Content-Type": "application/merge-patch+json", "If-Match": tag }).catch(rejectChanged);
        tag = '"' + after.version + '"';
        titled = after.title;
      }
      if (!isFile && (text.value !== v.body || v.number !== a.head)) {
        await api("POST", path + "/versions", { id, mediaType: v.mediaType, body: text.value, note: note.value }, { "If-Match": tag }).catch(rejectChanged);
      }
      refresh(true);
    },
  });
}

// people are the organization's members and agents, which Share offers, by name.
const people = (org) => Promise.all([api("GET", "/orgs/" + org.slug + "/members").then((d) => d.members, () => []),
  api("GET", "/orgs/" + org.slug + "/agents").then((d) => d.agents.filter((a) => !a.retiredAt), () => [])])
  .then(([members, agents]) => [...members.map((m) => ({ id: m.userID, name: m.displayName })), ...agents.map((g) => ({ id: g.id, name: g.name, agent: true }))]
    .sort((x, y) => x.name.localeCompare(y.name)));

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
    a = await reads.read;
  } catch (err) {
    if (err.status === 404 || err.status === 400) return gone(org, main);
    throw err;
  }
  const repo = await reads.repo;
  const orgCrumb = { label: org.name, href: base + org.slug };
  recrumb(main, repo ? [orgCrumb, { label: repo.slug, href: base + org.slug + "/" + repo.slug },
    { label: "Artifacts", href: base + org.slug + "/" + repo.slug + "/artifacts" }, { label: a.title }]
    : [orgCrumb, { label: "Artifacts", href: base + org.slug + "/artifacts" }, { label: a.title }]);
  const visitor = visiting(org);
  if (!visitor) remember(org, "artifacts", artifactItem(org, a));
  const askedVersion = Number(new URLSearchParams(location.search).get("version")) || 0;
  const path = "/orgs/" + org.slug + "/artifacts/" + a.id;
  let v;
  try {
    v = await api("GET", path + "/versions/" + askedVersion);
  } catch (err) {
    if (err.status === 404 && askedVersion) return go(pathOf(org, a), true);
    throw err;
  }
  const [list, who] = await Promise.all([api("GET", path + "/versions").then((d) => d.versions), visitor ? null : api("GET", path + "/access")]);
  const refresh = (newest) => (newest && askedVersion ? go(pathOf(org, a)) : showArtifact(org, main, can, a.id));
  const manage = a.permissions.includes("artifacts.manage");
  const share = () => people(org).then((p) => shareDialog(org, a, who, p, refresh));
  const actions = [manage ? secondaryButton("Share", { size: "m", glyph: "users", onclick: share }) : null,
    secondaryButton("Download", { size: "m", glyph: "external-link", href: rawHref(org, a, v.number, true), download: "" }),
    a.permissions.includes("artifacts.write") ? primaryButton("Edit", { size: "m", glyph: "pencil", onclick: () => editDialog(org, a, v, refresh) }) : null];
  const header = pageHeader({ glyph: kinds[a.kind].icon, title: a.title, mark: [pill(kinds[a.kind].word), visitor || isPublic(a, repo) ? visibilityPill("public") : reachWord(a)],
    description: origin(a, v.number, visitor), cut: true, actions });
  const older = v.number !== a.head ? notice("info", null, "This is version " + v.number + ". The artifact shows version " + a.head + ".",
    secondaryButton("Show the newest", { href: artifactHref(org, a), "data-nav": "" })) : null;
  const failureNotice = failure();
  main.replaceChildren(...[header, failureNotice.el, older, h("div", { class: "artifact-columns" }, h("div", { class: "artifact-main" }, body(org, a, v)),
    h("div", { class: "artifact-side" }, about(a, visitor), visitor ? null : access(org, a, who, repo, manage, share, () => refresh(), failureNotice.fail), versions(org, a, list, v.number)))].filter(Boolean));
}
