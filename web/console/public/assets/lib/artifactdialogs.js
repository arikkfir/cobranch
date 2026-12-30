// The dialogs of artifacts (Figma "Artifacts", Dialogs): Add, for one that a person writes, and those of an artifact's page:
// Share, Edit, which renames a file, and Delete.

import { api } from "./api.js";
import { formats, kinds } from "./artifacts.js";
import { markCode } from "./codemarks.js";
import { ask, openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { principalParts } from "./principal.js";
import { go } from "./router.js";
import { deletion } from "./sentences/artifacts.js";
import { agents } from "./state.js";
import { listOf, listRow, well } from "./ui/containers.js";
import { fieldRow, formField, select, textArea, textField } from "./ui/forms.js";
import { pill } from "./ui/status.js";

// reachWords say how far an audience reaches an artifact, and roleWords name the roles that it grants.
export const reachWords = { none: "Can\u2019t open it", view: "Can view", edit: "Can edit" };
export const roleWords = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

// artifactPath is an artifact's path in the API, and artifactPage its page's in the Console.
export const artifactPath = (org, a) => "/orgs/" + org.slug + "/artifacts/" + a.id;
export const artifactPage = (org, a) => "/" + org.slug + "/artifacts/" + a.id;

// isAgent is whether a principal that artifact a names is an agent: the one that wrote it, or one of the organization's.
export const isAgent = (a, p) => !!p && (a.agent?.id === p.id || agents.has(p.id));

// change sends a change of the artifact as its page shows it, whose version tag names. For one that changed since, it has the page
// drawn again (refresh) under the dialog, which then says what to do.
const change = (method, path, body, tag, headers, refresh, next) => api(method, path, body, { ...headers, "If-Match": tag }).catch((err) => {
  if (err.status !== 412) throw err;
  refresh();
  throw new Error("Someone changed it meanwhile. " + next);
});
const patch = { "Content-Type": "application/merge-patch+json" };
const tagOf = (a) => '"' + a.version + '"';

// kindFormats are the format that an artifact of each kind is written in most.
const kindFormats = { document: "text/markdown", diagram: "image/svg+xml", report: "text/markdown", page: "text/html" };

// addArtifact opens Add an artifact, for one of the organization's, in one of repositories, those the viewer may add one to, or in
// none, and then opens its page. Its owner alone sees it until they share it. The format follows its kind until one is picked.
export function addArtifact(org, repositories) {
  const title = textField({ name: "title", required: true, maxlength: 200 });
  const kind = select(Object.keys(kindFormats).map((k) => [k, kinds[k].word]), { name: "kind", onchange: () => { if (!isPicked) format.value = kindFormats[kind.value]; } });
  const repository = select([["", "None"], ...repositories.map((r) => [r.slug, r.slug])], { name: "repository" });
  let isPicked = false;
  const format = select(Object.entries(formats), { name: "mediaType", onchange: () => { isPicked = true; } });
  const body = textArea({ name: "body", required: true, rows: 10, code: true, spellcheck: false });
  // An Add retried after a failure makes the artifact once, by the ID that it picks.
  const id = crypto.randomUUID();
  openDialog({
    title: "Add an artifact",
    body: [formField("Title", title), fieldRow([formField("What it is", kind), formField("Repository", repository)]), formField("Written in", format), formField("Body", body), h("p", {}, "Only you see it until you share it.")],
    action: "Add",
    submit: async () => {
      const made = await api("POST", "/orgs/" + org.slug + (repository.value ? "/repos/" + repository.value : "") + "/artifacts", { id, title: title.value, kind: kind.value, mediaType: format.value, body: body.value });
      go(artifactPage(org, made));
    },
  });
}

// readPeople reads the organization's members and agents, which Share offers, by name.
const readPeople = (org) => Promise.all([api("GET", "/orgs/" + org.slug + "/members").then((d) => d.members, () => []),
  api("GET", "/orgs/" + org.slug + "/agents").then((d) => d.agents.filter((a) => !a.retiredAt), () => [])])
  .then(([members, organizationAgents]) => [...members.map((m) => ({ id: m.userID, name: m.displayName })), ...organizationAgents.map((g) => ({ id: g.id, name: g.name, agent: true }))]
    .sort((x, y) => x.name.localeCompare(y.name)));

// holdersOf are who holds a role on an artifact, its owner first, each { principal, role }, among access's grants.
export const holdersOf = (a, access) => [...(a.owner ? [{ principal: a.owner, role: "owner" }] : []),
  ...access.grants.filter((g) => g.principalID !== a.owner?.id).map((g) => ({ principal: { ...g, id: g.principalID }, role: g.role, agent: g.kind === "agent", granted: true }))];

// shareArtifact opens Share: how far the readers of the artifact's repository and of its organization reach it, whose Owners then
// manage one of no repository, and everyone, who may only view one attached to a repository; and a member or an agent to give a role
// on it, over those who hold one. Saving changes what changed, from the artifact as its page shows it.
export async function shareArtifact(org, a, access, refresh) {
  const people = await readPeople(org);
  const reach = (name, words = reachWords) => select(Object.entries(words), { name, value: access[name] });
  const repositoryAccess = a.repository ? reach("repositoryAccess") : null, organizationAccess = reach("organizationAccess");
  const publicAccess = a.repository && access.publicAccess ? reach("publicAccess", { none: reachWords.none, view: reachWords.view }) : null;
  const principal = select([["", "Nobody"], ...people.map((p) => [p.id, p.name + (p.agent ? " (agent)" : "")])], { name: "principalID" });
  const role = select(["viewer", "editor", "owner"].map((r) => [r, roleWords[r]]), { name: "role" });
  const holders = holdersOf(a, access).map(({ principal: p, role: held, agent }) => {
    const { avatar, name } = principalParts(p, { agent: agent || isAgent(a, p), size: 24 });
    return listRow({ lead: avatar, title: name }, pill(roleWords[held]));
  });
  // A Save retried after a failure keeps the audiences that the last one changed.
  let tag = tagOf(a), saved = access;
  openDialog({
    title: "Share " + a.title,
    body: [repositoryAccess ? formField("Readers of " + a.repository.slug, repositoryAccess, "Everyone who reads the repository.") : null,
      formField("Members of " + org.name, organizationAccess, "Everyone who reads the organization." + (a.repository ? "" : " Its Owners then manage it too.")),
      publicAccess ? formField("Everyone", publicAccess, "Anyone, signed in or not, while " + a.repository.slug + " is public.") : null,
      fieldRow([formField("Share with", principal), formField("As", role)]), holders.length ? well(listOf(holders, { flush: true })) : null],
    action: "Save",
    submit: async () => {
      const audiences = Object.fromEntries(Object.entries({ repositoryAccess, organizationAccess, publicAccess }).filter(([name, field]) => field && field.value !== saved[name]).map(([name, field]) => [name, field.value]));
      if (Object.keys(audiences).length) {
        tag = tagOf(await change("PATCH", artifactPath(org, a), audiences, tag, patch, refresh, "Close this and open Share again."));
        saved = { ...saved, ...audiences };
      }
      try {
        if (principal.value) await api("POST", artifactPath(org, a) + "/access", { principalID: principal.value, role: role.value });
      } finally {
        refresh();
      }
    },
  });
}

// editArtifact opens Edit: the artifact's title, and the body of the version shown, v, which saving writes as its next version, with
// why, from the artifact as its page shows it. A file has one version, so its title alone changes. done is what follows a save.
export function editArtifact(org, a, v, refresh, done) {
  const isFile = a.kind === "file", next = "Close this to see their change, then edit it again.";
  const title = textField({ name: "title", required: true, maxlength: 200, value: a.title });
  const text = textArea({ name: "body", value: v.body, required: true, rows: 18, spellcheck: false });
  const note = textField({ name: "note", maxlength: 500, placeholder: "What changed" });
  // A Save retried after a failure keeps what the last one did: the title it changed, and the version's ID, which the
  // API adds once however often it is sent.
  const id = crypto.randomUUID();
  let tag = tagOf(a), savedTitle = a.title;
  const writes = () => !isFile && (text.value !== v.body || v.number !== a.head);
  const action = () => "Save" + (writes() ? " version " + (a.head + 1) : "");
  const el = openDialog({
    title: (isFile ? "Rename " : "Edit ") + a.title,
    body: isFile ? [formField("Title", title, "A file keeps the one version it came with.")]
      : [formField("Title", title), formField(formats[v.mediaType] || "Body", v.mediaType === "text/markdown" ? markCode(text) : text, "Saving writes it as version " + (a.head + 1) + ". Earlier versions stay."), formField("Why", note)],
    action: action(),
    submit: async () => {
      if (title.value !== savedTitle) {
        const after = await change("PATCH", artifactPath(org, a), { title: title.value }, tag, patch, refresh, next);
        tag = tagOf(after);
        savedTitle = after.title;
      }
      if (writes()) await change("POST", artifactPath(org, a) + "/versions", { id, mediaType: v.mediaType, body: text.value, note: note.value }, tag, {}, refresh, next);
      done();
    },
  });
  text.addEventListener("input", () => el.querySelector('[type="submit"]').replaceChildren(action()));
}

// deleteArtifact asks before it deletes an artifact with its versions, and then calls done.
export const deleteArtifact = (org, a, refresh, done) => ask("Delete " + a.title + "?", deletion(a.head), "Delete", async () => {
  await change("DELETE", artifactPath(org, a), undefined, tagOf(a), {}, refresh, "Close this to see their change, then delete it again.");
  done();
});
