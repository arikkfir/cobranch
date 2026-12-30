// How an agent is set up (Figma "Agents", How an agent is set up), at /<organization>/agents/<agent ID>/setup: what it is
// called and for, what it thinks with, works in, may spend, may do and receives, each a Sentence whose words change in
// place, then its instructions. Its creator changes its words, whoever manages the organization's principals the rest, and
// whoever manages its grants its roles. Anybody else, and everybody for a repository's agent, which its main's
// /cobranch.yaml alone changes, reads the same sentences.

import { declaredIn, dollars, mayEdit, providerName } from "./agent.js";
import { changeRoles, changeSecrets, deleteAgent, pickModel, writeInstructions } from "./agentchanges.js";
import { api } from "./api.js";
import { h } from "./dom.js";
import { ago, when } from "./format.js";
import { drawAgain } from "./live.js";
import { inCatalog } from "./modeldata.js";
import { principal } from "./principal.js";
import { go } from "./router.js";
import { permissionsSaid, rolesSaid, secretsSaid } from "./sentences/agentsetup.js";
import { saverOf } from "./settingvalues.js";
import { base } from "./state.js";
import { destructiveButton, link, secondaryButton } from "./ui/actions.js";
import { notice, settingsCard } from "./ui/containers.js";
import { editableWord, formField, sentence, sentences, textField } from "./ui/forms.js";
import { usernameField } from "./usernames.js";

// setupPart draws the part of page, which lib/agentpage.js read, with the providers and the models of the organization.
export async function setupPart({ org, can, agent, refresh }) {
  const inOrg = "/orgs/" + org.slug, path = inOrg + "/agents/" + agent.id, read = (list, field, none) => api("GET", list).then((d) => d[field], () => none);
  const [providers, models, labels] = await Promise.all([read(inOrg + "/model-providers", "modelProviders", []), read(inOrg + "/models", "models", null), agent.repositoryID ? read("/permissions?scope=organization", "labels", []) : []]);
  const own = !agent.repositoryID, manages = own && can("org.principals.manage"), writes = mayEdit(agent, can), grants = own && can("org.grants.manage");
  const changed = () => drawAgain(refresh, () => column.isConnected), save = saverOf(agent, path, { changed });
  // write is the save of what the agent's creator changes too, and set that of what only whoever manages it does. fieldOf
  // patches a field whose value isn't as its word has it.
  const fieldOf = (field, valueOf) => (value, ifMatch) => api("PATCH", path, { [field]: valueOf(value) }, ifMatch);
  const part = { org, can, agent, providers, labels, grants, changed, save, manages, fieldOf, write: writes ? save : null, set: manages ? save : null };
  // Whoever lets the agent read a secret gives it a role on that secret, which takes reading it too.
  const picksReaders = grants && can("secrets.read"), pick = manages ? () => pickModel({ org, agent, models, providers, picksReaders, save }) : null;
  const gone = agent.retiredAt || inCatalog(models, agent) ? null
    : notice("warning", "Its model is gone", "The installation\u2019s catalog no longer has " + agent.model + ", so its tasks fail until it has another.", pick ? secondaryButton("Pick another", { size: "m", onclick: pick }) : null);
  const column = h("div", { class: "agent-column" }, gone, settingsCard({ title: "How " + agent.name + " is set up", ...aboutIt(part) },
    sentences(nameSentence(part), purposeSentence(part), modelSentence(part, pick), imageSentence(part), capSentence(part), rolesSentence(part), secretsSentence(part, picksReaders),
      own ? sentence(h("span", { class: "agent-setup-rule" }, "Assigned an issue, it writes a plan first and waits for a person\u2019s yes.")) : null)), instructionsCard(part));
  return column;
}

// aboutIt is what the card says beside the sentences: who changes them, who made the agent, and, for whoever may, its end.
function aboutIt({ org, agent, manages, grants, write }) {
  if (agent.repositoryID) {
    const file = "/cobranch.yaml on main of " + agent.repositorySlug;
    return { about: agent.retiredAt ? [file + " no longer declares it, since ", ago(agent.retiredAt), ", so it takes no task."] : file + " declares it, and alone changes it.",
      actions: secondaryButton("Open /cobranch.yaml", { size: "m", href: declaredIn(org, agent), "data-nav": "" }) };
  }
  const made = agent.builtIn ? "Cobranch made it for the organization, so nobody deletes it." : [agent.createdBy ? principal(agent.createdBy) : "Somebody who has left", " made it on " + when(agent.createdAt) + "."];
  const deletes = manages && !agent.builtIn;
  return { about: write || grants ? "A dashed word changes on a click." : "Whoever manages the organization\u2019s agents changes this.", foot: [made, deletes ? " Deleting it takes its tasks and their transcripts with it." : null],
    footAction: deletes ? destructiveButton("Delete agent", { onclick: () => deleteAgent(org, agent, () => go("/" + org.slug + "/agents", true)) }) : null };
}

// nameSentence says what the agent is called, and the username that brings it into a conversation. A repository's agent whose
// name somebody held first has none.
function nameSentence({ agent, write, fieldOf }) {
  const name = editableWord("Name", agent.name, { save: write?.("name"), field: (value) => formField("Name", textField({ size: "l", value, required: true, maxlength: 100 })) });
  if (agent.retiredAt) return sentence("It was called ", name, ".");
  if (!agent.username) return sentence("It is called ", name, ". Somebody else has that username, so it answers to none until its file calls it something else.");
  const username = editableWord("Username", "@" + agent.username, { code: true, value: agent.username, wordsOf: (value) => "@" + value, save: write?.("username", fieldOf("username", (value) => value.toLowerCase())),
    field: (value) => usernameField({ value, own: agent.username, ownHelp: "Unique among people and agents.", size: "l", code: true }).el });
  return sentence("It is called ", name, ", and answers to ", username, ".");
}

// purposeSentence says what the agent is for, which may end as a sentence does already.
function purposeSentence({ agent, write }) {
  const said = (value) => value || "nobody has said yet";
  return sentence(agent.retiredAt ? "What it was for: " : "What it is for: ", editableWord("What it is for", said(agent.description), { value: agent.description, wordsOf: said, save: write?.("description"),
    field: (value) => formField("What it is for", textField({ size: "l", value, maxlength: 1000 }), "One line, shown on the Agents page and in menus.") }), /[.!?\u2026]$/.test(agent.description) ? null : ".");
}

// modelSentence says what the agent thinks with, and which secret holds the key it pays with, to a viewer who may know its
// name. pick opens the dialog that picks another, for one who may. A retired agent keeps no model.
function modelSentence({ org, can, agent, providers }, pick) {
  if (agent.retiredAt) return null;
  const provider = providers.find((p) => p.name === agent.provider), word = (words, code) => editableWord("Model", words, { code, opens: pick });
  const toModels = (words) => (can("org.manage") ? link(words, base + org.slug + "/settings/models", { "data-nav": "", inSentence: true }) : words);
  if (!agent.model) return sentence("It thinks with ", word("no model yet"), ", so it takes no task.");
  return sentence("It thinks with ", word(agent.model, true), " from " + providerName(agent.provider), provider?.broken ? [". The provider\u2019s ", h("strong", { class: "agent-setup-broken" }, "key is gone"), ", so its tasks fail until ", toModels("Models"), " has another."]
    : provider?.secretName ? [", and pays with the key ", toModels(h("code", {}, provider.secretName)), "."] : ".");
}

// imageSentence says which container image the agent's tasks run in.
function imageSentence({ org, agent, set }) {
  const said = (value) => value || "the installation\u2019s image";
  return sentence(agent.retiredAt ? "It worked in " : "It works in ", agent.image ? "the image " : null, editableWord("Image", said(agent.image), { code: !!agent.image, value: agent.image ?? "", wordsOf: said,
    save: set?.("image", (image, ifMatch) => api("PUT", "/orgs/" + org.slug + "/agents/" + agent.id + "/image", { image }, ifMatch), (a) => a.image ?? ""),
    field: (value) => formField("Image", textField({ size: "l", code: true, value, maxlength: 512, placeholder: "ghcr.io/acme/tools:1.4" }), "With sh, git and the tools it needs. Empty for the installation\u2019s.") }), ".");
}

// capSentence says what one task of the agent may spend.
function capSentence({ agent, set, fieldOf }) {
  const said = (value) => (value ? dollars(value) : agent.retiredAt ? "as much as it took" : "as much as it takes");
  return sentence(agent.retiredAt ? "One task could spend " : "One task may spend ", editableWord("Spend cap", said(agent.cap), { value: agent.cap ?? "", wordsOf: said, save: set?.("cap", fieldOf("cap", (value) => value || null), (a) => a.cap ?? ""),
    field: (value) => formField("Spend cap", textField({ size: "l", value, inputmode: "decimal", pattern: "\\d{1,7}(\\.\\d{1,6})?", title: "An amount in dollars, such as 2.50." }), "In US dollars. Empty for no cap.") }), agent.cap ? (agent.retiredAt ? ", and failed once it had." : ", and fails once it has.") : ".");
}

// rolesSentence says what the agent may do: what its roles let it, each a word that opens them all, or, for a repository's
// agent, the permissions that its file gives it there.
function rolesSentence({ org, agent, labels, grants, changed }) {
  const limit = " In a task it does no more than whoever gave it the task.";
  if (agent.repositoryID) {
    const place = h("code", {}, agent.repositorySlug), may = agent.retiredAt ? "It could " : "It may ";
    if (!agent.permissions?.length) return sentence(may + "do nothing in ", place, ": its file gives it no permission there.");
    return sentence(may, editableWord("Permissions", permissionsSaid(agent.permissions, labels)), " in ", place, agent.retiredAt ? "." : [", where it works.", limit]);
  }
  const role = (name) => editableWord("Roles", name, { opens: grants ? () => changeRoles({ org, agent, changed }) : null });
  if (!agent.grants.length) return sentence("It may do ", role("nothing"), ": it holds no role.");
  return sentence("It may do what ", rolesSaid(agent.grants, { role, place: (slug) => h("code", {}, slug) }), ".", limit);
}

// secretsSentence says which secrets the agent's tasks receive, each a word that opens them all.
function secretsSentence({ org, agent, manages, save }, picksReaders) {
  const names = Object.keys(agent.secrets).sort((a, b) => a.localeCompare(b));
  return sentence(agent.retiredAt ? "It received " : "It receives ", secretsSaid(names, (words) => editableWord("Secrets", words, { code: names.length > 0, opens: manages ? () => changeSecrets({ org, agent, picksReaders, save }) : null })), ".");
}

// instructionsCard is what the agent is told before every task, with the way to change it, for whoever may. A retired agent
// takes none.
function instructionsCard({ agent, write }) {
  if (agent.retiredAt) return null;
  return settingsCard({ title: "Its instructions", about: "What it is told before every task.",
    actions: write ? secondaryButton(agent.instructions ? "Change" : "Write them", { size: "m", glyph: "pencil", onclick: () => writeInstructions({ agent, save: write }) }) : null },
  h("div", { class: "agent-instructions" }, agent.instructions || h("span", { class: "agent-setup-rule" }, "None yet: it starts from the task alone.")));
}
