// Settings · API keys of an organization (Figma "Settings", API keys): each key, with how its secrets stand and the roles it
// holds. Whoever manages keys makes one, rotates it, revokes its secrets and deletes it once none works, and changes its
// roles from its row if they manage roles too.

import { api } from "../../../lib/api.js";
import { openDialog, showOnce } from "../../../lib/dialog.js";
import { h } from "../../../lib/dom.js";
import { expiryField } from "../../../lib/expiry.js";
import { andList, when } from "../../../lib/format.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { changeRoles, rolesMenu } from "../../../lib/organization.js";
import { rowSearch } from "../../../lib/rowsearch.js";
import { hinted, keyStanding, keyWords, works } from "../../../lib/sentences/keys.js";
import { roles } from "../../../lib/state.js";
import { ghostButton, primaryButton } from "../../../lib/ui/actions.js";
import { failure, listOf, listRow, rowAside, settingsCard, statusSentence } from "../../../lib/ui/containers.js";
import { checkbox, formField, option, optionsField, textField } from "../../../lib/ui/forms.js";
import { menuItem, moreButton } from "../../../lib/ui/overlay.js";
import { statusWord } from "../../../lib/ui/status.js";

export const tab = { label: "API keys", order: 30, glyph: "key-round" };
export const allowed = (can) => can("org.principals.manage");
export const view = "organization.api-keys";
export default ({ org, main, can }) => showAPIKeys(org, main, can);

// readAtOnce is how many rows are read at a glance: a longer list has a filter.
const readAtOnce = 9;

// expiryChoices are when a key's secret may end: the API gives it a year when nothing is said.
const expiryChoices = [30, 90, 365, "never", "date"];

// showAPIKeys draws the page from the keys, which it follows while it shows, and again once they change, here or elsewhere;
// failed is why the change of roles that drew it was refused.
async function showAPIKeys(org, main, can, failed = null) {
  const path = "/orgs/" + org.slug + "/api-keys";
  const error = failure();
  if (failed) error.fail(failed);
  const refresh = () => showAPIKeys(org, main, can);
  // saveRoles changes a key's roles, then draws the page again with what was saved and what failed, if anything, and answers
  // once it has; the page doesn't follow its keys meanwhile, as a draw then would replace the notice the failure shows on.
  let isSaving = false;
  const still = () => error.el.isConnected && !isSaving;
  const saveRoles = (call) => {
    isSaving = true;
    return call.then(() => null, (err) => err).then((err) => showAPIKeys(org, main, can, err)).catch(error.fail);
  };
  const list = await readTagged(path), { apiKeys } = list.data;
  // The keys that work come first: the rest wait to be deleted.
  const [working, gone] = [true, false].map((isWorking) => apiKeys.filter((k) => k.secrets.some(works) === isWorking));
  const rows = [...working, ...gone].map((k) => keyRow(k, { path, grants: can("org.grants.manage"), saveRoles, refresh }));
  const listing = listOf(rows, { flush: true });
  const none = statusSentence("neutral", "search", "No key matches.", "Look for another name.");
  none.hidden = true;
  main.replaceChildren(error.el, settingsCard({ title: "API keys", about: "For programs that reach Cobranch without a person. A key shows its secret once.",
    actions: [rows.length > readAtOnce ? rowSearch("Filter keys", rows, listing, none) : null, primaryButton("New key", { size: "l", glyph: "plus", onclick: () => makeKey(path, refresh) })],
    foot: working.length ? "Rotating a key gives it a second secret, and both work until you revoke the old one, so nothing signs out." : null },
  ...(rows.length ? [listing, none] : [statusSentence("neutral", "key-round", "No API keys yet.", "Make one for a script that calls " + org.name + "’s API as itself.")])));
  followLists([[path, list.tag]], still, () => drawAgain(refresh, still));
}

// keyRow is a key: how each of its secrets stands, its roles, which whoever manages roles changes there, and what is next
// for it. A key that works is rotated, one that was rotated has its old secret revoked, and one whose secrets all stopped
// working is deleted.
function keyRow(k, { path, grants, saveRoles, refresh }) {
  const keyPath = path + "/" + k.id, working = k.secrets.filter(works), standing = keyStanding(k);
  const revokeItem = (s) => menuItem("Revoke " + hinted(s), { glyph: "ban", danger: true, onclick: () => revoke(keyPath, k, s, working, refresh) });
  const held = !working.length ? null : grants ? rolesMenu(k.roles, "The roles " + k.name + " holds", (grantedRoles, revokedRoles) =>
    saveRoles(changeRoles(grantedRoles, revokedRoles, (r) => api("POST", keyPath + "/roles", { roleID: r.id }), (r) => api("DELETE", keyPath + "/roles/" + r.id))), { keepOne: true })
    : rowAside(k.roles.map((r) => r.name).join(", ") || "No role");
  const next = working.length > 1 ? ghostButton("Revoke " + hinted(working[0]), { onclick: () => revoke(keyPath, k, working[0], working, refresh) })
    : working.length ? ghostButton("Rotate", { onclick: () => rotate(keyPath, k, refresh) }) : null;
  const items = () => working.length > 1 ? [menuItem("Rotate", { glyph: "refresh-cw", why: "Two secrets already work: revoke " + hinted(working[0]) + " first." }), revokeItem(working[1])]
    : working.length ? [revokeItem(working[0])] : [menuItem("Delete the key", { glyph: "trash-2", danger: true, onclick: () => remove(keyPath, k, refresh) })];
  return listRow({ glyph: "key-round", code: true, title: k.name, meta: keyWords(k), wrapped: true, "data-filter": k.name.toLowerCase() },
    standing ? statusWord(...standing) : null, held, next, moreButton("More for " + k.name, items));
}

// showSecret shows the secret of a key just made or rotated, with what the key may do and when the secret ends.
function showSecret({ apiKey, secret }, title) {
  const names = apiKey.roles.map((r) => r.name), endsAt = apiKey.secrets.at(-1)?.expiresAt;
  showOnce({ title, text: "Copy its secret now. Cobranch keeps only a hash of it, so nobody sees it again.", value: secret, name: "Secret",
    note: (names.length ? (names.length > 1 ? "Roles: " : "Role: ") + andList(names) + ". " : "") + (endsAt ? "Ends " + when(endsAt) + ". " : "It never ends. ") + "Scripts send it as a Bearer token." });
}

// giveSecret opens a dialog, drawn as openDialog takes it, whose action has give ask the API for a key with a new secret.
// Then it shows that secret, over the page drawn again, under what titleOf makes of the key: also when the dialog was closed
// before the API answered, since nobody else ever sees it.
function giveSecret(drawn, give, titleOf, refresh) {
  const asking = openDialog({ ...drawn, submit: async () => {
    const given = await give();
    asking.close();
    showSecret(given, titleOf(given.apiKey));
    refresh().catch(() => {}); // the page follows its keys, so a draw that fails here comes once the secret is copied
  } });
}

// makeKey asks for a key's name, its roles and when its first secret ends, and makes it.
function makeKey(path, refresh) {
  const name = textField({ name: "name", size: "l", code: true, required: true, maxlength: 100, placeholder: "deploy-bot" });
  const boxes = roles.map((r) => checkbox({ value: r.id })), expiry = expiryField("Its secret ends", expiryChoices, 365);
  giveSecret({ title: "New API key", action: "Make the key",
    body: [formField("Name", name), optionsField("Roles", boxes.map((box, i) => option(box, roles[i].name, roles[i].description)), "Only roles whose every permission you hold here yourself."), expiry.el] },
  () => api("POST", path, { name: name.value, roleIDs: boxes.filter((box) => box.checked).map((box) => box.value), ...expiry.value() }), (key) => key.name + " is ready", refresh);
}

// rotate asks when a key's new secret ends, and adds it beside the one that works.
function rotate(keyPath, k, refresh) {
  const expiry = expiryField("The new secret ends", expiryChoices, 365);
  giveSecret({ title: "Rotate " + k.name, action: "Rotate", body: [h("p", {}, "A second secret works beside the first until you revoke the old one, so nothing signs out."), expiry.el] },
    () => api("POST", keyPath + "/secrets", expiry.value()), (key) => key.name + " has a new secret", refresh);
}

// revoke asks before it revokes one of a key's secrets that work.
function revoke(keyPath, k, secret, working, refresh) {
  const other = working.find((s) => s.id !== secret.id);
  openDialog({ title: "Revoke " + hinted(secret) + "?", action: "Revoke", danger: true,
    body: h("p", {}, other ? "Scripts that still use " + hinted(secret) + " of " + k.name + " stop working at once. Those on " + hinted(other) + " carry on."
      : "It is the only secret of " + k.name + " that works: every script that signs in with the key stops working at once."),
    submit: () => api("DELETE", keyPath + "/secrets/" + secret.id).then(refresh) });
}

// remove asks before it deletes a key that no longer works.
const remove = (keyPath, k, refresh) => openDialog({ title: "Delete " + k.name + "?", action: "Delete", danger: true,
  body: h("p", {}, "No secret of it works any more. Deleting it takes it off this list for good."), submit: () => api("DELETE", keyPath).then(refresh) });
