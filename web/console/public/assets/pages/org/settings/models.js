// Settings · Models of an organization (Figma "Settings", Models): the providers it connected, each on one of its secrets, and
// the models that the installation's catalog lists of those, with who thinks with each and what it costs. Whoever manages the
// organization connects a provider, puts it on another key or removes it, and makes a model the default of a new agent. A card
// under them says whether Cobranch writes an overview of each repository without a README, and where their code goes then.

import { api } from "../../../lib/api.js";
import { openDialog } from "../../../lib/dialog.js";
import { h } from "../../../lib/dom.js";
import { drawAgain, followLists, readTagged } from "../../../lib/live.js";
import { byProviderName, providerName, retires } from "../../../lib/modeldata.js";
import { principalParts } from "../../../lib/principal.js";
import { filteredList } from "../../../lib/rowsearch.js";
import { goneWords, kept, modelLine, overviewsWords, providerLine, stopWords } from "../../../lib/sentences/models.js";
import { saverOf } from "../../../lib/settingvalues.js";
import { base } from "../../../lib/state.js";
import { link, primaryButton } from "../../../lib/ui/actions.js";
import { failure, listRow, rowAside, settingsCard, statusSentence } from "../../../lib/ui/containers.js";
import { editableWord, formField, select, sentence, sentences } from "../../../lib/ui/forms.js";
import { menuItem, moreButton } from "../../../lib/ui/overlay.js";
import { statusWord } from "../../../lib/ui/status.js";

export const tab = { label: "Models", order: 70, glyph: "brain" };
export const allowed = (can) => can("org.manage");
export const view = "organization.settings";
export default ({ org, main, can }) => showModels(org, main, can);

// showModels draws the page from the providers and the models, which it follows while it shows, and again once they change, here
// or elsewhere.
async function showModels(org, main, can) {
  const path = "/orgs/" + org.slug, lists = [path + "/model-providers", path + "/models"];
  const error = failure(), refresh = () => showModels(org, main, can), still = () => error.el.isConnected;
  const [providerList, modelList, keys] = await Promise.all([...lists.map((list) => readTagged(list)), can("secrets.manage") ? api("GET", path + "/secrets").then((d) => d.secrets) : null]);
  const { modelProviders, availableProviders } = providerList.data, { models } = modelList.data;
  const providers = modelProviders.toSorted((a, b) => byProviderName(a.name, b.name));
  const unconnected = availableProviders.filter((name) => !providers.some((p) => p.name === name)).sort(byProviderName);
  const place = { org, path: lists[0], keys, models, refresh };
  // The default comes first: it is the one that every new agent starts on.
  const rows = [...providers.map((p) => providerRow(place, p)),
    ...models.toSorted((a, b) => b.default - a.default).map((m) => modelRow(org, m, providers.length > 1, () => makeDefault(lists[1], m).then(refresh).catch(error.fail)))];
  const { listing, search } = filteredList(rows, "Filter models", "No model matches.", "Look for another name, a provider or an agent.");
  const isAny = providers.length + unconnected.length > 0;
  main.replaceChildren(error.el, settingsCard({ title: "Models", about: "Which models the agents think with, and what a million tokens of each cost.",
    actions: [search, unconnected.length ? primaryButton("Add a provider", { size: "l", glyph: "plus", onclick: () => connect(place, unconnected) }) : null],
    foot: isAny ? "The installation’s catalog lists the models and their prices. What a task may cost is in its agent’s setup." : null },
  ...(rows.length ? listing : [isAny ? statusSentence("neutral", "brain", "No provider yet.", "Agents think with a provider’s models, on a key of yours. Add one to pick a model for each agent.")
    : statusSentence("neutral", "brain", "No provider to add.", "This installation knows none, so its agents can’t work. Whoever runs it adds them.")])),
  overviewsCard(org, models.find((m) => m.default), () => drawAgain(refresh, still)));
  followLists([[lists[0], providerList.tag], [lists[1], modelList.tag]], still, () => drawAgain(refresh, still));
}

// overviewsCard says whether Cobranch writes overviews of the organization's repositories, and to whom it sends their code: the
// provider of model, the default one, if there is one. Turning them off asks first, since it deletes what was written.
function overviewsCard(org, model, changed) {
  const { rest, sent: [before, between, after], foot } = overviewsWords(org.writesOverviews, org.name);
  const asks = (isOn, turn) => !isOn && openDialog({ title: "Stop writing overviews?", action: "Stop writing", danger: true, body: h("p", {}, stopWords(model)), submit: turn });
  const word = editableWord("Written overviews", org.writesOverviews ? "writes" : "doesn’t write", { choices: [[true, "writes"], [false, "doesn’t write"]], asks, save: saverOf(org, "/orgs/" + org.slug, { changed })("writesOverviews") });
  return settingsCard({ title: "Written overviews", about: "What stands on a repository’s home when it has no README: what it is, how it is built and where to start reading.", foot },
    sentences(sentence("Cobranch ", word, rest), model ? sentence(before, h("strong", {}, providerName(model.provider)), between, editableWord("Default model", model.name, { code: true }), after) : null),
    model || !org.writesOverviews ? null : statusSentence("neutral", "clock", "No default model yet.", "Nothing is written or sent until one of your models is the default."));
}

// providerRow is a provider that the organization connected: the key it is on, how many models it brings, and whether its key
// is still there.
function providerRow(place, p) {
  const line = providerLine(p, place.models), name = providerName(p.name);
  return listRow({ glyph: "brain", title: name, meta: line, wrapped: true, "data-filter": (name + " " + line).toLowerCase() },
    p.broken ? statusWord("danger", "circle-x", "Its key is gone") : statusWord("success", "circle-check", "Connected"),
    moreButton("More for " + name, () => [menuItem("Use another key", { glyph: "key-round", onclick: () => changeKey(place, p) }),
      menuItem("Remove it", { glyph: "trash-2", danger: true, why: kept(p, place.models), onclick: () => remove(place, p) })]));
}

// modelRow is a model: who thinks with it and what it costs, with its provider where the organization has several, whether it
// is the default, and when its provider retires it, or that the catalog no longer lists it.
function modelRow(org, m, withProvider, makeItDefault) {
  const why = m.default ? "Every new agent starts on it already." : m.listed ? null : "No other agent can pick it, so none can start on it.";
  return listRow({ glyph: "cpu", code: true, title: m.name, meta: modelLine(m, { withProvider, nameOf: (a) => principalParts(a, { agent: true, org }).name }), wrapped: true,
    "data-filter": [m.name, providerName(m.provider), ...m.agents.flatMap((a) => [a.displayName, a.username])].filter(Boolean).join(" ").toLowerCase() },
  !m.listed ? statusWord("warning", "triangle-alert", "Not listed any more") : m.deprecationDate ? statusWord("warning", "clock", retires(m.deprecationDate)) : null,
  m.default ? rowAside("Default") : null, moreButton("More for " + m.name, () => [menuItem("Make it the default", { glyph: "check", why, onclick: makeItDefault })]));
}

// ifShown has a change made only to what the page shows, a provider or a model.
const ifShown = ({ version }) => ({ "If-Match": '"' + version + '"' });
const makeDefault = (path, m) => api("PUT", path + "/" + encodeURIComponent(m.provider) + "/" + encodeURIComponent(m.name), { default: true }, ifShown(m));

// keyField is the field of the secret that a provider's key is in, on secretID to start with, with the picker of its value; or
// null when the reader has none to pick.
function keyField(keys, secretID) {
  if (!keys?.length) return null;
  const key = select(keys.map((s) => [s.id, s.name]), { name: "secret", size: "l", required: true, value: secretID });
  return { key, el: formField("Secret", key, "One of the organization’s secrets, which holds the provider’s API key. An agent’s tasks run only while the agent may read it.") };
}

// explainKeys opens a dialog named title that says where a provider's key comes from, to a reader who has none to pick.
const explainKeys = (org, keys, title) => openDialog({ title, body: h("p", {}, ...(keys
  ? ["Its key goes in one of the organization’s secrets first. ", link("Add a secret", base + org.slug + "/settings/secrets", { inSentence: true, "data-nav": "" })]
  : ["Its key is one of the organization’s secrets, and you don’t manage those. Somebody who does can pick it."])) });

// connect asks for one of the providers that aren't connected yet, of these names, and the key it is on.
function connect({ org, path, keys, refresh }, names) {
  const title = "Connect a provider", field = keyField(keys);
  if (!field) return explainKeys(org, keys, title);
  const provider = select(names.map((name) => [name, providerName(name)]), { name: "provider", size: "l", required: true });
  return openDialog({ title, action: "Connect", body: [formField("Provider", provider), field.el],
    submit: () => api("PUT", path + "/" + encodeURIComponent(provider.value), { secretID: field.key.value }, { "If-None-Match": "*" }).then(refresh) });
}

// changeKey asks for another key for provider p.
function changeKey({ org, path, keys, refresh }, p) {
  const title = "Use another key for " + providerName(p.name), field = keyField(keys, p.secretID);
  if (!field) return explainKeys(org, keys, title);
  return openDialog({ title, action: "Save", body: field.el, submit: () => api("PUT", path + "/" + encodeURIComponent(p.name), { secretID: field.key.value }, ifShown(p)).then(refresh) });
}

// remove asks before it removes provider p, which no agent thinks with.
const remove = ({ path, models, refresh }, p) => openDialog({ title: "Remove " + providerName(p.name) + "?", action: "Remove", danger: true, body: h("p", {}, goneWords(p, models)),
  submit: () => api("DELETE", path + "/" + encodeURIComponent(p.name), undefined, ifShown(p)).then(refresh) });
