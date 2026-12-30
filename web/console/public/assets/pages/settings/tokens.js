// Your settings · Tokens (Figma "Settings", Tokens): the viewer's personal tokens, each of which acts as them with no more than
// it lists, wherever Git asks for a password or a script for a bearer token. They make one here, change what it may do and
// revoke it.

import { api } from "../../lib/api.js";
import { ask, giveSecret, openDialog } from "../../lib/dialog.js";
import { h } from "../../lib/dom.js";
import { expiryField } from "../../lib/expiry.js";
import { capitalized, onDay } from "../../lib/format.js";
import { permissionPicks } from "../../lib/permissionpicks.js";
import { filteredList } from "../../lib/rowsearch.js";
import { endTone, endWords, hasEnded, tokenRevoked, tokenWords } from "../../lib/sentences/account.js";
import { primaryButton } from "../../lib/ui/actions.js";
import { listRow, rowAside, settingsCard, statusSentence } from "../../lib/ui/containers.js";
import { fieldRow, formField, textField } from "../../lib/ui/forms.js";
import { menuItem, moreButton } from "../../lib/ui/overlay.js";
import { statusWord } from "../../lib/ui/status.js";

export const tab = { label: "Tokens", order: 30, glyph: "lock" };
export const view = "settings.tokens";

export default async ({ acting, refresh }) => {
  const [tokens, { labels }] = await Promise.all([acting.tokens, api("GET", "/permissions?scope=organization")]);
  const { listing, search } = filteredList(tokens.map((token) => tokenRow(token, labels, refresh)), "Filter tokens", "No token matches.", "Look for another name.");
  return settingsCard({ title: "Tokens", about: "For Git over HTTPS and for scripts: each acts as you, with only what you let it do.",
    actions: [search, primaryButton("New token", { size: "l", glyph: "plus", onclick: () => makeToken(labels, refresh) })], foot: "Every token ends within a year. Revoke one that you don’t know." },
  ...(tokens.length ? listing : [statusSentence("neutral", "lock", "No tokens yet.", "Git asks for one as your password over HTTPS, and a script sends it as a bearer token.")]));
};

// tokenRow is a token: what it does, the end of its secret, when it was last used, and when it ends.
function tokenRow(token, labels, refresh) {
  const tone = endTone(token), ends = capitalized(endWords(token));
  return listRow({ glyph: "lock", code: true, title: token.name, meta: capitalized(tokenWords(token, labels)), wrapped: true, "data-filter": token.name.toLowerCase() },
    tone ? statusWord(tone, hasEnded(token) ? "circle-x" : null, ends) : rowAside(ends), moreButton("More for " + token.name, () => [
      menuItem("Change what it may do", { glyph: "pencil", onclick: () => changePermissions(token, labels, refresh) }),
      menuItem("Revoke it", { glyph: "trash-2", danger: true, onclick: () => ask("Revoke " + token.name + "?", tokenRevoked(token), "Revoke", () => api("DELETE", "/me/tokens/" + token.id).then(refresh)) })]));
}

// pickedBy is what picks (lib/permissionpicks.js) hold, which a token has one of at least.
function pickedBy(picks) {
  const permissions = picks.picked();
  if (!permissions.length) throw new Error("Pick at least one permission for the token.");
  return permissions;
}

// changePermissions asks what a token may do from its next request on, starting from what it may now.
function changePermissions(token, labels, refresh) {
  const picks = permissionPicks(labels, token.permissions);
  openDialog({ title: "What " + token.name + " may do", action: "Save", wide: true,
    body: [h("p", {}, "Its next request follows the change. The token itself stays the same, and so does the day it ends."), picks.el],
    submit: async () => {
      await api("PATCH", "/me/tokens/" + token.id, { permissions: pickedBy(picks) }, { "Content-Type": "application/merge-patch+json", "If-Match": `"${token.version}"` });
      await refresh();
    } });
}

// makeToken asks for a token's name, when it ends and what it may do, which is what Git needs unless the viewer says otherwise,
// and shows the token made, once.
function makeToken(labels, refresh) {
  const name = textField({ name: "name", size: "l", code: true, required: true, maxlength: 100, placeholder: "laptop-git" });
  const expiry = expiryField("It ends", [30, 7, 90, 365, "date"], 30), picks = permissionPicks(labels, ["repo.read", "repo.push"]);
  giveSecret({ title: "New token", action: "Make the token", wide: true, refresh,
    body: [h("p", {}, "A token acts as you, with only what both it and your roles allow. Git needs to read code, and to push."),
      fieldRow([formField("Name", name), expiry.el], "What it is for, so you know which to revoke. It ends within a year, or on a day you pick."), picks.el],
    give: async () => {
      if (!name.value.trim()) throw new Error("Give the token a name.");
      return api("POST", "/me/tokens", { name: name.value.trim(), permissions: pickedBy(picks), ...expiry.value() });
    },
    shownOf: ({ token, secret }) => ({ title: token.name, value: secret, name: "Token",
      text: "Copy it now: it is not shown again. Give it to Git as your password, with any username, or send it as a bearer token. It ends " + onDay(token.expiresAt) + "." }) });
}
