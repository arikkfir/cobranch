// Your settings · SSH keys (Figma "Settings", SSH keys): what Git signs in with over SSH as the viewer, who adds one and
// deletes one here.

import { api } from "../../lib/api.js";
import { ask, openDialog } from "../../lib/dialog.js";
import { filteredList } from "../../lib/rowsearch.js";
import { keyUsed, keyWords } from "../../lib/sentences/account.js";
import { primaryButton } from "../../lib/ui/actions.js";
import { listRow, rowAside, settingsCard, statusSentence } from "../../lib/ui/containers.js";
import { formField, textArea, textField } from "../../lib/ui/forms.js";
import { menuItem, moreButton } from "../../lib/ui/overlay.js";

export const tab = { label: "SSH keys", order: 20, glyph: "key-round" };
export const view = "settings.ssh-keys";

export default async ({ acting, refresh, fail }) => {
  const keys = await acting.sshKeys;
  const { listing, search } = filteredList(keys.map((key) => keyRow(key, refresh, fail)), "Filter keys", "No key matches.", "Look for another name.");
  return settingsCard({ title: "SSH keys", about: "What Git signs in with over SSH, as you, with everything your roles give.",
    actions: [search, primaryButton("Add a key", { size: "l", glyph: "plus", onclick: () => addKey(refresh) })] },
  ...(keys.length ? listing : [statusSentence("neutral", "key-round", "No SSH keys yet.", "Git can also sign in over HTTPS, with a token as your password.")]));
};

// keyRow is an SSH key: what kind it is, by which fingerprint it is known, and when it last signed in.
const keyRow = (key, refresh, fail) => listRow({ glyph: "key-round", title: key.name, meta: keyWords(key), wrapped: true, "data-filter": key.name.toLowerCase() },
  rowAside(keyUsed(key)), moreButton("More for " + key.name, () => [
    menuItem("Copy its fingerprint", { glyph: "copy", onclick: () => navigator.clipboard.writeText(key.fingerprint).catch(() => fail(new Error("This browser wouldn’t copy it. The fingerprint is " + key.fingerprint + "."))) }),
    menuItem("Delete it", { glyph: "trash-2", danger: true, onclick: () => ask("Delete " + key.name + "?", "Git over SSH no longer signs in with it. This can’t be undone: to use it again, add it again.", "Delete",
      () => api("DELETE", "/me/ssh-keys/" + key.id).then(refresh)) })]));

// addKey asks for a public key and what it is for, and adds it.
function addKey(refresh) {
  const publicKey = textArea({ name: "publicKey", size: "l", code: true, rows: 3, required: true, placeholder: "ssh-ed25519 AAAA… you@laptop" });
  const name = textField({ name: "name", size: "l", maxlength: 100, placeholder: "MacBook Pro" });
  openDialog({ title: "Add an SSH key", action: "Add the key",
    body: [formField("Public key", publicKey, "The line of your .pub file: Ed25519, ECDSA, or RSA of 2048 bits or more."),
      formField("Name", name, "What it is for. Left empty, it is the key’s own comment.")],
    submit: async () => {
      if (!publicKey.value.trim()) throw new Error("Paste a public key.");
      await api("POST", "/me/ssh-keys", { name: name.value.trim(), publicKey: publicKey.value.trim() });
      await refresh();
    } });
}
