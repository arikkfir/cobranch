// The Webhooks card of an organization's settings and of a repository's (Figma "Settings", Webhooks): each address that
// Cobranch calls, with what it hears and how its last call went. Whoever manages webhooks adds, changes and deletes one,
// makes it a new signing secret and sees what it was sent.

import { api } from "./api.js";
import { giveSecret, openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { readTagged } from "./live.js";
import { filteredList } from "./rowsearch.js";
import { callStanding, deliveryLine, deliveryStanding, deliveryTitle, kinds, webhookLine } from "./sentences/webhooks.js";
import { ghostButton, iconButton, primaryButton } from "./ui/actions.js";
import { listOf, listRow, rowAside, settingsCard, statusSentence } from "./ui/containers.js";
import { checkbox, fieldRow, formField, groupField, option, optionsField, radio, select, selectBox, textField } from "./ui/forms.js";
import { dialogNote, menuItem, moreButton } from "./ui/overlay.js";
import { statusWord } from "./ui/status.js";
import { branchField, copyLabel, copySources, wantedEvents, webhookBody } from "./webhookdata.js";

// maxHeaders is the most headers that a webhook's calls carry, as the API holds them, and shownCount how many of its newest
// deliveries are shown of what it was sent.
const maxHeaders = 4, shownCount = 25;

// hostOf is the host that a webhook's address names, by which what is about it calls it.
const hostOf = ({ url }) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

// webhooksCard is the card of the webhooks at path, org's or, inRepository, one of its repositories', under about and over
// foot. can says what the viewer may do where they belong, refresh draws the page again once they changed, fail shows why
// something wasn't read, and follow hears the path and the ETag of the list, which changes with each call.
export async function webhooksCard(org, path, { inRepository = false, about, foot, can, refresh, fail, follow }) {
  const { data: { webhooks }, tag } = await readTagged(path);
  follow(path, tag);
  const place = { org, path, webhooks, inRepository, can, refresh, fail };
  const { listing, search } = filteredList(webhooks.map((w) => webhookRow(place, w)), "Filter webhooks", "No webhook matches.", "Look for another address, or for what it hears.");
  return settingsCard({ title: "Webhooks", about, foot, actions: [search, primaryButton("New webhook", { size: "l", glyph: "plus", onclick: () => addWebhook(place) })] },
    ...(webhooks.length ? listing : [statusSentence("neutral", "webhook", "No webhooks yet.", "Add an address, and Cobranch posts it what happens" + (inRepository ? " here" : "") + ", such as a merge or a review.")]));
}

// webhookRow is a webhook: its address, whose https:// goes without saying on a phone, over what it hears and how its last
// call went.
function webhookRow(place, w) {
  const { org, refresh, fail } = place, webhookPath = "/orgs/" + org.slug + "/webhooks/" + w.id, line = webhookLine(w, org.issueKey), standing = callStanding(w);
  const address = w.url.startsWith("https://") ? [h("span", { class: "webhook-scheme" }, "https://"), w.url.slice("https://".length)] : w.url;
  return listRow({ glyph: "webhook", code: true, title: address, meta: line, wrapped: true, "data-filter": (w.url + " " + line).toLowerCase() },
    standing ? statusWord(...standing) : rowAside("Nothing sent yet"),
    moreButton("More for " + w.url, () => [
      menuItem("See what it was sent", { glyph: "send", why: unseen(place, w), onclick: () => showSent(webhookPath, w).catch(fail) }),
      menuItem("Change it", { glyph: "pencil", onclick: () => changeWebhook(place, webhookPath, w) }),
      menuItem("Make a new signing secret", { glyph: "key-round", onclick: () => replaceSecret(webhookPath, w, refresh) }),
      menuItem("Delete it", { glyph: "trash-2", danger: true, onclick: () => remove(webhookPath, w, refresh) })]));
}

// unseen is why the viewer may not see what webhook w was sent, or null when they may: they read what its events are about.
function unseen({ inRepository, can }, { events }) {
  if (!can("repo.read")) return "You can’t read " + (inRepository ? "this repository." : "every repository, and it hears them all.");
  return can("issues.read") || !events.some((kind) => ["issue.changed", "message.posted"].includes(kind)) ? null : "You can’t read the issues that it hears about.";
}

// ifShown has a change made only to webhook w as the page shows it.
const ifShown = (w) => ({ "If-Match": '"' + w.version + '"' });

// remove asks before it deletes webhook w.
const remove = (webhookPath, w, refresh) => openDialog({ title: "Delete this webhook?", action: "Delete", danger: true,
  body: h("p", {}, "Cobranch stops calling " + hostOf(w) + ", and what it was sent is deleted with it."), submit: () => api("DELETE", webhookPath, undefined, ifShown(w)).then(refresh) });

// secretShown is how showOnce draws the signing secret of a webhook that the API just answered.
const secretShown = ({ signingSecret }) => ({ title: "Its signing secret", value: signingSecret, name: "Signing secret",
  text: ["Copy it now: it is not shown again. Every call carries ", h("code", {}, "X-Cobranch-Signature"), ", the HMAC-SHA256 of its body with this secret."] });

// replaceSecret asks before it gives webhook w a new signing secret.
const replaceSecret = (webhookPath, w, refresh) => giveSecret({ title: "Make a new signing secret?", action: "Make a new one", danger: true, refresh, shownOf: secretShown,
  body: h("p", {}, "The one it has stops signing at once. " + hostOf(w) + " must take the new one before it can check the next call."), give: () => api("POST", webhookPath + "/signing-secret") });

// addWebhook asks for a webhook and adds it, and changeWebhook changes w from the version that the page shows.
function addWebhook(place) {
  const { body, value } = webhookFields(place, null);
  giveSecret({ title: "New webhook", action: "Add webhook", body, refresh: place.refresh, shownOf: secretShown, give: () => api("POST", place.path, value()) });
}
function changeWebhook(place, webhookPath, w) {
  const { body, value } = webhookFields(place, w);
  openDialog({ title: "Change this webhook", action: "Save", body, submit: () => api("PUT", webhookPath, value(), ifShown(w)).then(place.refresh) });
}

// webhookFields are the fields of a webhook, as w holds them when it is changed, and value, the request's body they make.
function webhookFields({ webhooks, inRepository }, w) {
  const address = textField({ name: "url", type: "url", size: "l", code: true, required: true, maxlength: 2048, placeholder: "https://", value: w?.url });
  const boxes = kinds.map(({ kind }) => checkbox({ value: kind, checked: !!w?.events.includes(kind) }));
  const branches = textField({ name: "branches", size: "l", code: true, maxlength: 4096, placeholder: "live-3, release/2.4", value: w ? branchField(w.branches) : null });
  const issues = textField({ name: "issues", size: "l", code: true, maxlength: 1024, placeholder: "12, 31", value: w?.issues.join(", ") });
  const [event, text] = ["event", "text"].map((format) => radio({ name: "bodyFormat", value: format, checked: (w?.bodyFormat ?? "event") === format }));
  const headers = headerFields(copySources(webhooks, w?.id), w);
  const body = [
    formField("Address", address, "HTTPS only, and never an address inside the cluster that Cobranch runs in."),
    optionsField("What it hears", h("div", { class: "webhook-kinds" }, boxes.map((box, i) => option(box, kinds[i].option))),
      "It is told what happened, who did it and to what, by ID and name, and reads the rest through the API."),
    fieldRow([formField("Only about branches", branches), formField("Only about issues", issues)],
      "With commas between them." + (inRepository ? "" : " A name is matched in every repository.") + " With either, it hears only what is about them, and what main does with their merge."),
    optionsField("How it is told", [option(event, "The event as it is, in JSON"), option(text, "As text", "{\"text\": \"…\"} with the event inside, as a Claude routine takes it.")], null, { role: "radiogroup" }),
    headers.el,
  ];
  return { body, value: () => webhookBody(address.value, wantedEvents(boxes.filter((box) => box.checked).map((box) => box.value), w?.events), text.checked ? "text" : "event", headers.value(), branches.value, issues.value) };
}

// headerFields are the headers that a webhook's calls carry, each a name and a value: el, their field, and value, their
// [name, value, fromWebhookID] rows. The values that w has are sealed, so each of its headers starts as a name with an empty
// value, which keeps the one it has. A header may also take the value of the same header of one of sources.
function headerFields(sources, w) {
  const rows = h("div", { class: "webhook-headers" });
  const add = ghostButton("Add a header", { glyph: "plus", onclick: () => addRow(nameField(), valueField({ required: true, placeholder: "Bearer …" })) });
  const copy = sources.length ? ghostButton("Copy one from another webhook", { glyph: "copy", onclick: () => addCopied() }) : null;
  const showRoom = () => [add, copy].forEach((button) => { if (button) button.disabled = rows.children.length >= maxHeaders; });
  const nameField = (value) => textField({ "aria-label": "Header name", size: "l", code: true, required: true, maxlength: 100, value, placeholder: "Authorization" });
  const valueField = (attrs) => textField({ "aria-label": "Header value", size: "l", type: "password", autocomplete: "off", ...attrs });
  // The field hears of a header that goes as of any other change, since what is wrong with it may be about that one.
  const removeRow = ({ currentTarget }) => {
    currentTarget.closest(".webhook-header").remove();
    showRoom();
    rows.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const drawRow = (...fields) => rows.append(h("div", { class: "webhook-header" }, fields, iconButton("x", "Remove this header", { onclick: removeRow })));
  const addRow = (name, value) => {
    drawRow(name, value);
    showRoom();
    name.focus();
  };
  // The name of a copied header starts as the first that its webhook has, and follows the webhook picked unless that has it.
  const addCopied = () => {
    const name = nameField(sources[0].headerNames[0]), from = select(sources.map((s) => [s.id, copyLabel(s.url)]), { "aria-label": "The webhook to copy its value from", size: "l" });
    from.addEventListener("change", () => {
      const { headerNames } = sources.find((s) => s.id === from.value);
      if (!headerNames.includes(name.value.trim())) name.value = headerNames[0];
    });
    addRow(name, selectBox(from));
  };
  for (const name of w?.headerNames ?? []) drawRow(nameField(name), valueField({ placeholder: "Sealed. Type to replace it" }));
  showRoom();
  const el = groupField("Headers it is sent with", [rows, h("div", { class: "webhook-header-buttons" }, add, copy)], (w ? "Up to four. A sealed value stays unless you type another." : "Up to four, such as its own token. A value is sealed, and never shown again.") +
    (copy ? " One that is copied takes the value of the same header there." : ""));
  return { el, value: () => [...rows.children].map((row) => {
    const [name, value] = row.querySelectorAll("input"), from = row.querySelector("select");
    return from ? [name.value, "", from.value] : [name.value, value.value];
  }) };
}

// showSent shows what webhook w was sent lately: what happened, what answered, and how each stands.
async function showSent(webhookPath, w) {
  const { deliveries } = await api("GET", webhookPath + "/deliveries?limit=" + shownCount);
  openDialog({ title: "What " + hostOf(w) + " was sent", body: deliveries.length
    ? [listOf(deliveries.map((d) => listRow({ title: deliveryTitle(d), meta: deliveryLine(d), wrapped: true }, statusWord(...deliveryStanding(d)))), { flush: true }),
      dialogNote((deliveries.length === shownCount ? "The newest " + shownCount + ". " : "") + "Each is kept for 30 days.")]
    : statusSentence("neutral", "send", "Nothing yet.", "It is called once something it hears happens.") });
}
