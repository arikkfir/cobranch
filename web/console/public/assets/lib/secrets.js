// The Secrets of an organization's Settings and of a repository's (Figma "Settings", Secrets): each secret, with who reads it
// and when it last changed, and the dialogs that add, change and delete one. A value is never shown: the API keeps it sealed
// for those who read it.

import { api } from "./api.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { ago, whenExactly } from "./format.js";
import { readTagged } from "./live.js";
import { principalAvatar } from "./principal.js";
import { rowSearch } from "./rowsearch.js";
import { inOrder, readerHeading, readerWords } from "./sentences/secrets.js";
import { primaryButton, showBusy, showReady } from "./ui/actions.js";
import { listOf, listRow, rowAside, settingsCard, statusSentence } from "./ui/containers.js";
import { formField, groupField, pickField, searchField, showPicked, textArea, textField } from "./ui/forms.js";
import { dialogNote, menuGroup, menuItem, moreButton, showChecked } from "./ui/overlay.js";

// readAtOnce is how many rows are read at a glance: a longer list has a filter.
const readAtOnce = 9;

const pathOf = (org, secret) => "/orgs/" + org.slug + "/secrets/" + secret.id;
const ifMatch = (secret) => ({ "If-Match": '"' + secret.version + '"' });

// secretsCard is the Settings card of the secrets of place: an organization's own, or those of place.repository. path is
// where the API lists them, and about and foot are the card's. can asks what the viewer may do at the organization: whoever
// manages its grants picks who reads a secret. fail says why something failed, and refresh draws the page again. It answers
// the card and the list's tag, by which its page follows the list.
export async function secretsCard(place, { path, about, foot, can, fail, refresh }) {
  const { data: { secrets }, tag } = await readTagged(path);
  // edit opens the dialog that changes secret, or adds one, once it has read who may read it; button, which was pressed, is
  // busy meanwhile, and has the focus again before the dialog takes it, to have it back.
  const edit = async (button, secret) => {
    showBusy(button);
    const people = await peopleOf(place, can).catch(fail);
    showReady(button);
    button.focus({ preventScroll: true });
    if (people && button.isConnected) editSecret(place, { path, secret, people, picks: can("org.grants.manage"), refresh });
  };
  const rows = secrets.map((s) => {
    const more = moreButton("More for " + s.name, () => [menuItem("Change it", { glyph: "pencil", onclick: () => edit(more, s) }),
      menuItem("Delete it", { glyph: "trash-2", danger: true, onclick: () => remove(place, s, refresh) })]);
    return secretRow(place, s, more);
  });
  const listing = listOf(rows, { flush: true });
  const none = statusSentence("neutral", "search", "No secret matches.", "Look for another name, or for who reads it.");
  none.hidden = true;
  const add = primaryButton("New secret", { size: "l", glyph: "plus", onclick: () => edit(add) });
  const card = settingsCard({ title: "Secrets", about, foot: rows.length ? foot : null, actions: [rows.length > readAtOnce ? rowSearch("Filter secrets", rows, listing, none) : null, add] },
    ...(rows.length ? [listing, none] : [statusSentence("neutral", "lock", "No secrets yet.", "Add a token or a password that jobs and agents need, and say which of them read it.")]));
  return { card, tag };
}

// secretRow is a secret: who reads it, when it last changed, and more, the button of what can be done with it. One that nobody
// was let to read isn't unread: a role may read them all. A rest-server of the release before, which a rollout may still
// answer from, doesn't say who reads one.
function secretRow({ repository }, s, more) {
  const words = readerWords(s.access ?? [], repository?.slug);
  return listRow({ glyph: "lock", code: true, title: s.name, meta: words || (s.access ? "Only those whose role reads every secret here" : null), wrapped: true, "data-filter": (s.name + " " + words).toLowerCase() },
    rowAside(ago(s.updatedAt), { title: "Changed " + whenExactly(s.updatedAt) }), more);
}

// peopleOf reads who may be let to read a secret of place, or may have changed one, as the API says who reads a secret:
// agents, members, API keys where the viewer manages them, and, where they pick who reads a secret, the jobs of the
// repositories that it reaches.
async function peopleOf({ org, repository }, can) {
  const list = (path, field) => api("GET", "/orgs/" + org.slug + path).then((d) => d[field]);
  const jobsOf = async (repositories) => (await Promise.all(repositories.map((r) => list("/repos/" + r.slug + "/jobs", "jobs")))).flat();
  const [jobs, agents, members, keys] = await Promise.all([!can("org.grants.manage") ? [] : repository ? jobsOf([repository]) : list("/repos", "repositories").then(jobsOf),
    list("/agents", "agents"), list("/members", "members"), can("org.principals.manage") ? list("/api-keys", "apiKeys") : []]);
  return [...jobs, ...agents.filter((a) => !a.retiredAt).map((a) => ({ principalID: a.id, kind: "agent", displayName: a.name, repository: a.repositorySlug })),
    ...members.map((m) => ({ principalID: m.userID, kind: "user", displayName: m.displayName })), ...keys.map((k) => ({ principalID: k.id, kind: "api_key", displayName: k.name }))];
}

// unchanged is what the field of a secret's value says while leaving it empty keeps the value that the secret has.
const unchanged = "Leave it empty to keep the value it has";

// editSecret opens the dialog that adds a secret at path, or changes secret: its name, its value and, where the viewer picks
// them, which of people read it. Whatever is refused, the dialog says why, and its next try goes on from what is kept.
function editSecret(place, { path, secret, people, picks, refresh }) {
  const name = textField({ name: "name", size: "l", code: true, required: true, maxlength: 100, value: secret?.name, placeholder: "NPM_TOKEN" });
  const value = textArea({ name: "value", size: "l", code: true, required: secret ? null : true, placeholder: secret ? unchanged : null });
  const readers = picks ? readersField(place, people, secret?.access ?? []) : null, editor = people.find((p) => p.principalID === secret?.updatedBy);
  let kept = secret;
  // keep sends what is typed, by request, and leaves the value's field empty and optional: the secret has that value now.
  const keep = async (...request) => {
    kept = await api(...request);
    Object.assign(value, { value: "", required: false, placeholder: unchanged });
  };
  const save = async () => {
    if (!kept) await keep("POST", path, { name: name.value, value: value.value });
    else if (name.value !== kept.name || value.value) await keep("PUT", pathOf(place.org, kept), { name: name.value, value: value.value || undefined }, ifMatch(kept));
    await readers?.save(pathOf(place.org, kept) + "/access");
    await refresh();
  };
  openDialog({ title: secret ? "Change " + secret.name : "New secret", action: secret ? "Save" : "Add secret", submit: save,
    body: [formField("Name", name, "Jobs name the secret by its ID, so renaming it breaks nothing."), formField(secret ? "New value" : "Value", value, "At most 64 KiB. Never shown again."), readers?.el,
      secret ? dialogNote("Last changed " + whenExactly(secret.updatedAt) + (editor ? " by " + editor.displayName : "") + ".") : null] });
}

// readersField is the Form field that picks who reads a secret of place, of people and of access, those who read it now. It
// answers its element, and save, which lets those picked read the secret, and no longer those who aren't, at path.
function readersField({ repository }, people, access) {
  const known = new Set(people.map((p) => p.principalID)), all = inOrder([...access.filter((a) => !known.has(a.principalID)), ...people]);
  const reading = new Set(access.map((a) => a.principalID)), picked = new Set(reading);
  const words = () => readerWords(all.filter((p) => picked.has(p.principalID)), repository?.slug);
  const field = pickField(() => readersPanel(all, picked, () => showPicked(field, words(), "Nobody yet")), { name: "Who reads it", size: "l" });
  showPicked(field, words(), "Nobody yet");
  const save = async (path) => {
    for (const id of [...picked].filter((one) => !reading.has(one))) {
      await api("POST", path, { principalID: id }).catch((err) => { if (err.code !== "grant.exists") throw err; });
      reading.add(id);
    }
    for (const id of [...reading].filter((one) => !picked.has(one))) {
      await api("DELETE", path + "/" + id).catch((err) => { if (err.code !== "grant.not_found") throw err; });
      reading.delete(id);
    }
  };
  return { el: groupField("Who reads it", field, "Those whose role reads every secret here read it too."), save };
}

// readersPanel is what the field of a secret's readers opens: all who may read it, each checked where picked, a set of their
// IDs, holds it, under what they are, and a filter once they are many. changed hears each change of picked.
function readersPanel(all, picked, changed) {
  const rowOf = (p) => {
    const row = menuItem(p.displayName, { lead: principalAvatar(p), role: "checkbox", checked: picked.has(p.principalID), "data-filter": (readerHeading(p) + " " + p.displayName).toLowerCase(), onclick: () => {
      if (!picked.delete(p.principalID)) picked.add(p.principalID);
      showChecked(row, picked.has(p.principalID));
      changed();
    } });
    return row;
  };
  const groups = [...Map.groupBy(all, readerHeading)].map(([heading, under]) => { const rows = under.map(rowOf); return { el: menuGroup(heading, rows), rows }; });
  const none = h("p", { class: "muted-paragraph", hidden: true }, "Nobody matches. A job is listed once it has run.");
  const find = (words) => {
    for (const { el, rows } of groups) {
      for (const row of rows) row.hidden = !row.dataset.filter.includes(words.toLowerCase());
      el.hidden = rows.every((row) => row.hidden);
    }
    none.hidden = groups.some(({ el }) => !el.hidden);
  };
  return [all.length > readAtOnce ? searchField("Find a job, an agent or a person", find) : null, ...groups.map(({ el }) => el), none];
}

// remove asks before it deletes a secret, and says who reads it.
function remove({ org, repository }, s, refresh) {
  const words = readerWords(s.access ?? [], repository?.slug);
  openDialog({ title: "Delete " + s.name + "?", action: "Delete", danger: true, submit: () => api("DELETE", pathOf(org, s), undefined, ifMatch(s)).then(refresh),
    body: [h("p", {}, "Its value is gone for good. Whatever still uses it stops working until it is given another: a job, a mirror or a model provider."), words ? h("p", {}, "Who reads it now: " + words + ".") : null] });
}
