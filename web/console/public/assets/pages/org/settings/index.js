// Settings · General of an organization (Figma "Settings", General): what it is called, who finds it, who gets in and
// how its members sign in, each a Sentence whose words change in place, and what deletes it. A viewer without
// org.manage reads the same sentences, with nothing to change.

import { api } from "../../../lib/api.js";
import { confirmByName } from "../../../lib/danger.js";
import { andList } from "../../../lib/format.js";
import { drawAgain } from "../../../lib/live.js";
import { readOrganizations } from "../../../lib/orgs.js";
import { arrival } from "../../../lib/place.js";
import { publicAccessAllowed } from "../../../lib/publication.js";
import { render } from "../../../lib/router.js";
import { saverOf } from "../../../lib/settingvalues.js";
import { base, config, roles } from "../../../lib/state.js";
import { destructiveButton, link } from "../../../lib/ui/actions.js";
import { settingsCard } from "../../../lib/ui/containers.js";
import { editableWord, formField, sentence, sentences, textField } from "../../../lib/ui/forms.js";
import { changeVisibility, copiedText, makePrivate, makePublic, pausedPill } from "../../../lib/visibility.js";

export const tab = { label: "General", order: 0, glyph: "settings" };
export const view = "organization.settings";
export default ({ org, main, can }) => showGeneral(org, main, can);

// installationProviders are the identity providers this installation signs people in with, as its Auth server lists
// them: none when sign-in isn't set up or the server doesn't answer.
const installationProviders = () => config.authURL
  ? fetch(config.authURL + "/providers", { headers: { Accept: "application/json" } }).then((r) => r.ok ? r.json() : { providers: [] }).then((d) => d.providers || [], () => [])
  : Promise.resolve([]);

// publicRepositoryCount answers how many of the organization's repositories are public, or null when their list
// can't be read: then the sentence and the dialog name its public repositories without counting them, never as none.
const publicRepositoryCount = (org) => api("GET", "/orgs/" + org.slug + "/repos").then((d) => d.repositories.filter((r) => r.visibility === "public").length, () => null);

// showGeneral draws org's General into main, the page its viewer came to by the arrival here (lib/place.js).
async function showGeneral(org, main, can, here = arrival) {
  const [providers, allowed, publicCount] = await Promise.all([installationProviders(), publicAccessAllowed(), org.visibility === "public" ? publicRepositoryCount(org) : 0]);
  const { name, slug } = org;
  // The island, the breadcrumbs and the heading say the organization's name, and the address its slug, so a change of
  // either draws the whole page; one of anything else draws the card, which leaves the page where it is.
  const isRenamed = () => org.name !== name || org.slug !== slug;
  // The page takes its new address by itself: the old one leads here too, but by a move, which puts the focus on the heading.
  // A viewer who moved on meanwhile stays where they went, whose page reads the new name itself.
  const drawRenamed = () => {
    if (arrival !== here) return null;
    const under = location.pathname.slice(base.length).replace(/^[^/]*/, "") + location.search + location.hash;
    history.replaceState(history.state, "", base + org.slug + under);
    return render();
  };
  const changed = () => drawAgain(() => isRenamed() ? readOrganizations().then(drawRenamed) : showGeneral(org, main, can, here), () => card.isConnected);
  const save = can("org.manage") ? saverOf(org, "/orgs/" + slug, { changed }) : null;
  const card = settingsCard({ title: "General", about: "What the organization is called, and who finds it.",
    ...(save ? { foot: "Deleting the organization removes its repositories, issues and artifacts for good. It asks for its name first.", footAction: destructiveButton("Delete organization", { onclick: () => askToDelete(org) }) } : {}) },
  sentences(...nameSentences(org, save), visibilitySentence(org, { allowed, publicCount, changes: !!save }), ...joiningSentences(org, save), signInSentence(org, providers, save)));
  main.replaceChildren(card);
}

// nameSentences say what the organization is called, where it is, and how its issues are numbered.
function nameSentences(org, save) {
  const root = location.host + base;
  const name = editableWord("Name", org.name, { save: save?.("name"),
    field: (value) => formField("Name", textField({ size: "l", value, required: true, maxlength: 100 }), "How the organization appears across Cobranch.") });
  const address = editableWord("Address", root + org.slug, { code: true, value: org.slug, wordsOf: (slug) => root + slug, save: save?.("slug"),
    field: (value) => formField("Address", textField({ size: "l", code: true, value, required: true, minlength: 2, maxlength: 39, pattern: "[a-z0-9]+(-[a-z0-9]+)*", title: "Lower case letters and digits, joined by single hyphens." }),
      "What follows " + root + ". The old address keeps leading here.") });
  const numbers = (key) => key + "-1, " + key + "-2";
  const issueKey = editableWord("Issue key", numbers(org.issueKey), { code: true, value: org.issueKey, wordsOf: numbers, save: save?.("issueKey"),
    field: (value) => formField("Issue key", textField({ size: "l", code: true, value, required: true, maxlength: 10, pattern: "[A-Z][A-Z0-9]*", title: "Capital letters and digits, starting with a letter.",
      oninput: (e) => { e.target.value = e.target.value.toUpperCase(); } }), "A change renames every issue. Links to the old identifiers still open them.") });
  return [sentence("It is called ", name, ", and its address is ", address, "."), sentence("Its issues are numbered ", issueKey, " and so on.")];
}

// publicRepositories names the organization's public repositories, publicCount of them, or null when nobody knows how many;
// empty when it has none.
const publicRepositories = (publicCount) => publicCount === null ? "its public repositories" : publicCount === 1 ? "its public repository" : publicCount ? "its " + publicCount + " public repositories" : "";

// visibilitySentence says who finds the organization: its members, or everyone, or nobody else for now, while the
// installation doesn't allow public access. Its word opens the dialog that turns it the other way, for a viewer who changes
// it: to public only where the installation allows it. The dialog names the version that the organization is at once it is
// confirmed, as another word may have been saved since the page drew.
function visibilitySentence(org, { allowed, publicCount, changes }) {
  const change = (visibility) => changeVisibility("/orgs/" + org.slug, visibility, `"${org.version}"`).then(render), theirs = publicRepositories(publicCount);
  const toPrivate = () => makePrivate({ title: "Make " + org.name + " private?", unpublish: () => change("private"),
    texts: [(theirs ? org.name + " and " + theirs + " go private at once" : org.name + " goes private at once") + ": from the next request, visitors find nothing.", copiedText] });
  const toPublic = () => makePublic({ title: "Make " + org.name + " public?", scope: { org }, slug: org.slug, publish: () => change("public"),
    texts: ["Anyone, signed in or not, will read " + org.name + "’s name and slug, and the repositories you make public, each on its own, in its Settings. None is public until then.",
      "Its members, roles, agents and their tasks, secrets, spend, usage, activity and Settings stay private, and only members change anything."] });
  const word = (words, opens) => editableWord("Visibility", words, { opens: changes ? opens : null });
  if (org.visibility !== "public") {
    return sentence("It is ", word("private", allowed ? toPublic : null), ": only its members see that it exists.", allowed ? null : " This installation doesn’t allow public organizations; its administrator decides.");
  }
  if (!allowed) {
    return sentence("It is ", word("public", toPrivate), " ", pausedPill(), ": this installation doesn’t allow public organizations now, so visitors find nothing; its administrator decides. It" +
      (theirs ? " and " + theirs + " open" : " opens") + " again once it does.");
  }
  return sentence("It is ", word("public", toPrivate), ": anyone, signed in or not, reads its name" + (theirs ? " and " + theirs : "; none of its repositories is public yet") + ". Members, agents, spend and Settings stay private.");
}

// joiningSentences say who may join, and what they may do once they do.
function joiningSentences(org, save) {
  const whoAsks = [[true, "anyone signed in"], [false, "nobody"]], roleNames = roles.map((role) => [role.id, role.name]);
  const wordFor = (choices, value) => choices.find((choice) => choice[0] === value)?.[1];
  return [sentence("New members are invited, and ", editableWord("Who may ask to join", wordFor(whoAsks, org.acceptsJoinRequests), { choices: whoAsks, save: save?.("acceptsJoinRequests") }), " may ask to join.",
    org.acceptsJoinRequests ? [" Whoever manages members answers, under ", link("Members", base + org.slug + "/settings/members", { inSentence: true, "data-nav": "" }), "."] : null),
  sentence("Whoever joins starts with the role ", editableWord("Default role", wordFor(roleNames, org.membershipRoleID), { choices: roleNames, save: save?.("membershipRoleID") }), ".")];
}

// signInSentence says which of the installation's identity providers members sign in with, and which are off; nothing
// where it has none. The organization keeps those it allows, and none for all of them. Of one alone there is nothing to
// pick.
function signInSentence(org, providers, save) {
  if (!providers.length) return null;
  const all = providers.map((provider) => provider.id), nameOf = (id) => providers.find((provider) => provider.id === id).name || id;
  const allowedIDs = (one) => one.providers?.length ? all.filter((id) => one.providers.includes(id)) : all;
  const anyOf = (ids) => ids.length ? new Intl.ListFormat("en-GB", { type: "disjunction" }).format(ids.map(nameOf)) : "none of this installation’s providers";
  const on = allowedIDs(org), off = all.filter((id) => !on.includes(id)).map(nameOf);
  const keep = save?.("providers", (ids, ifMatch) => api("PATCH", "/orgs/" + org.slug, { providers: ids.length === all.length ? [] : ids }, ifMatch), allowedIDs);
  return sentence("Members sign in with ", editableWord("How members sign in", anyOf(on), { picks: providers.map((provider) => ({ id: provider.id, name: nameOf(provider.id), checked: on.includes(provider.id) })),
    keepOne: true, why: "At least one provider stays on.", wordsOf: anyOf, save: all.length > 1 ? keep : null }), ".", off.length ? " " + andList(off) + (off.length === 1 ? " is off." : " are off.") : null);
}

// askToDelete deletes the organization, once the viewer typed its name, at the version they read, and then opens the
// Console's home.
const askToDelete = (org) => confirmByName({ title: "Delete " + org.name + "?", action: "Delete organization", name: org.name, placeholder: org.name,
  text: org.name + " goes for every member at once, with its repositories and their code, its issues, agents and their tasks, " +
    "artifacts, secrets and API keys. Its environments are torn down, and its repositories’ mirrors on GitHub archived there; other mirrors keep what they hold. " +
    "Members keep their accounts and their other organizations. This can’t be undone.",
  submit: async () => {
    await api("DELETE", "/orgs/" + org.slug, undefined, { "If-Match": `"${org.version}"` });
    await readOrganizations();
    location.replace(base);
  } });
