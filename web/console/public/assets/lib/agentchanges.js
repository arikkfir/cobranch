// The dialogs that change how an agent is set up (lib/agentsetup.js), for what a word can't hold: its model, its roles, its
// secrets and its instructions, and the one that deletes it. Each sends what changed alone, and stays open, saying why,
// where the API refuses.

import { readProviderKey, readRepositories } from "./agentdialogs.js";
import { grantPath, revokePath } from "./agentgrants.js";
import { grantKey, pairRows, roleRows } from "./agentrows.js";
import { api } from "./api.js";
import { markCode } from "./codemarks.js";
import { ask, openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { modelGroups, modelKey, providerName } from "./modeldata.js";
import { link } from "./ui/actions.js";
import { checkbox, formField, option, optionsField, select, showError, showHelp, textArea, textField } from "./ui/forms.js";
import { dialogNote } from "./ui/overlay.js";
import { base, roles } from "./state.js";

const agentPath = (org, agent) => "/orgs/" + org.slug + "/agents/" + agent.id;

// modelOf is the model that agent a runs on, as a picker names it: none for one without.
const modelOf = (a) => (a.model ? modelKey(a.provider, a.model) : "");

// pickModel asks which of models, the organization's, agent runs on, with what a million tokens cost, and lets it read the
// key of the model's provider, one of providers, for a viewer who may let it, as picksReaders says. A model that the catalog
// lacks stays picked, in error, until another is. save is the page's save of the agent's values (lib/settingvalues.js).
export function pickModel({ org, agent, models, providers, picksReaders, save }) {
  const current = modelOf(agent), groups = modelGroups(models ?? [], current), isOffered = !current || groups.some((group) => group.choices.some(({ value }) => value === current));
  const model = select([["", "No model"], ...groups.map(({ label, choices }) => ({ label, choices: choices.map(({ value, text }) => [value, text]) })), isOffered ? null : [current, agent.model]], { size: "l", value: current });
  const field = formField("Model", model, ["What a million tokens cost, in and out. The organization\u2019s models are in Settings, under ", link("Models", base + org.slug + "/settings/models", { "data-nav": "", inSentence: true }), "."]);
  const readsKey = checkbox({ checked: true }), keyWords = h("span", {}), key = optionsField("Its provider\u2019s key", [option(readsKey, keyWords, "Its tasks can\u2019t think without it.")]);
  const providerOf = () => providers.find((p) => p.name === model.value.split("\n")[0]);
  const follow = () => {
    const provider = providerOf();
    key.hidden = !(picksReaders && provider?.secretID);
    if (provider) keyWords.replaceChildren("Let it read " + providerName(provider.name) + "\u2019s key");
    if (models && !isOffered && model.value === current) showError(field, "The catalog no longer has it. Pick another.");
    else showHelp(field);
  };
  model.addEventListener("change", follow);
  follow();
  const keep = save("model", (value, ifMatch) => {
    const [provider, name] = value.split("\n");
    return api("PUT", agentPath(org, agent) + "/model", value ? { provider, model: name } : {}, ifMatch);
  }, modelOf);
  return openDialog({ title: "What " + agent.name + " thinks with", body: [field, key], action: "Save", submit: async () => {
    const provider = key.hidden || !readsKey.checked ? null : providerOf();
    if (model.value !== modelOf(agent)) await keep(model.value);
    if (provider) await readProviderKey(org, agent, provider.name);
  } });
}

// changeRoles asks which roles agent holds, and where, then gives it those it lacks, and takes away those that are gone
// since: in that order, since an agent keeps a role that sees the organization. A refusal in between leaves the rest to do,
// which the next Save goes on with. changed has the page show what it holds now.
export async function changeRoles({ org, agent, changed }) {
  const repos = await readRepositories(org), held = new Map(agent.grants.map((grant) => [grantKey(grant), grant])), picked = roleRows(org, repos, agent.grants);
  const slugOf = ({ repositoryID }) => repos.find((r) => r.id === repositoryID)?.slug;
  const save = async () => {
    const now = new Map(picked.grants().map((grant) => [grantKey(grant), grant]));
    try {
      for (const [key, grant] of now) {
        if (held.has(key)) continue;
        await api("POST", grantPath(org.slug, agent.id, slugOf(grant)), { roleID: grant.roleID }).catch((err) => { if (err.code !== "grant.exists") throw err; });
        held.set(key, { ...grant, repositorySlug: slugOf(grant) });
      }
      for (const [key, grant] of [...held]) {
        if (now.has(key)) continue;
        await api("DELETE", revokePath(org.slug, agent.id, grant)).catch((err) => { if (err.code !== "grant.not_found") throw err; });
        held.delete(key);
      }
    } finally {
      changed();
    }
  };
  return openDialog({ title: "What " + agent.name + " may do", action: "Save", submit: save,
    body: [picked.el, dialogNote("Only roles whose every permission you hold there. One of them has to see the organization.")] });
}

// ownSecrets are the secrets that the viewer manages, the organization's and its repositories', each with who reads it and
// what a list calls it.
async function ownSecrets(org) {
  const of = (path, said) => api("GET", path + "/secrets").then((d) => d.secrets.map((s) => ({ ...s, said: said + s.name })), () => []);
  return (await Promise.all([of("/orgs/" + org.slug, ""), ...(await readRepositories(org)).map((r) => of("/orgs/" + org.slug + "/repos/" + r.slug, r.slug + " / "))])).flat();
}

// readsEvery is whether one of agent's roles in the whole organization reads every secret of it.
const readsEvery = (agent) => agent.grants.some((g) => !g.repositorySlug && roles.find((r) => r.id === g.roleID)?.permissions?.includes("secrets.read"));

// changeSecrets asks which secrets agent's tasks receive, each by the variable it goes in, of those that the viewer manages
// beside those it has already, and lets the agent read those it can't read yet. picksReaders and save are as pickModel's.
export async function changeSecrets({ org, agent, picksReaders, save }) {
  const own = await ownSecrets(org);
  const make = (line) => {
    const [variable, id] = line ?? ["", ""];
    const name = textField({ size: "l", code: true, required: true, maxlength: 100, pattern: "[A-Za-z_][A-Za-z0-9_]*", title: "Letters, digits and underscores, starting with no digit.", value: variable, placeholder: "NPM_TOKEN" });
    const secret = select([line ? null : ["", "Pick one"], ...own.map((s) => [s.id, s.said]), id && !own.some((s) => s.id === id) ? [id, "A secret you don\u2019t manage"] : null], { size: "l", required: true, value: id });
    return { controls: [name, secret], value: () => [name.value.trim(), secret.value] };
  };
  const rows = pairRows(["Variable", "Secret"], { held: Object.entries(agent.secrets).sort(([a], [b]) => a.localeCompare(b)), make, noun: "secret" });
  const letsRead = checkbox({ checked: true });
  const keep = save("secrets", (secrets, ifMatch) => api("PUT", agentPath(org, agent) + "/secrets", { secrets }, ifMatch), (a) => inOrder(a.secrets));
  return openDialog({ title: "What " + agent.name + " receives", action: "Save",
    body: [rows.el, picksReaders ? optionsField("Reading them", [option(letsRead, "Let it read those it can\u2019t read yet", "A task gets only the secrets that its agent may read.")]) : dialogNote("A task gets only the secrets that its agent may read.")],
    submit: async () => {
      const lines = rows.values(), twice = lines.find(([variable], i) => lines.findIndex((line) => line[0] === variable) !== i);
      if (twice) throw new Error("Two secrets can\u2019t go in " + twice[0] + ". Name another variable for one of them.");
      const secrets = inOrder(Object.fromEntries(lines));
      if (JSON.stringify(secrets) !== JSON.stringify(inOrder(agent.secrets))) await keep(secrets);
      if (!picksReaders || !letsRead.checked || readsEvery(agent)) return;
      for (const secret of own.filter((s) => Object.values(secrets).includes(s.id) && !s.access?.some((one) => one.principalID === agent.id))) {
        await api("POST", "/orgs/" + org.slug + "/secrets/" + secret.id + "/access", { principalID: agent.id })
          .catch((err) => { if (err.code !== "grant.exists") throw new Error("Its tasks receive them, but " + agent.name + " may not read " + secret.name + ": " + err.message); });
      }
    } });
}

// inOrder is secrets, by their variables, in the variables' order, so that two that hold the same read the same.
const inOrder = (secrets) => Object.fromEntries(Object.entries(secrets).sort(([a], [b]) => a.localeCompare(b)));

// writeInstructions asks for what agent is told before every task. save is as pickModel's.
export function writeInstructions({ agent, save }) {
  const instructions = textArea({ size: "l", maxlength: 20000, rows: 14, value: agent.instructions });
  return openDialog({ title: agent.name + "\u2019s instructions", action: "Save", wide: true, submit: () => save("instructions")(instructions.value),
    body: formField("Instructions", markCode(instructions), "In Markdown. Every task of it starts from these.") });
}

// deleteAgent asks before it deletes agent, with its roles, its tasks and their transcripts, and then does what done does.
export const deleteAgent = (org, agent, done) => ask("Delete " + agent.name + "?", agent.name + " goes with its roles, its tasks and their transcripts. This can\u2019t be undone.", "Delete agent",
  () => api("DELETE", agentPath(org, agent), undefined, { "If-Match": `"${agent.version}"` }).then(done));
