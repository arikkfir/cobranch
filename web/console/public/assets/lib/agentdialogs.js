// The dialogs about the organization's agents: New agent, which makes one, and Give an agent a task.

import { api } from "./api.js";
import { markCode } from "./codemarks.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { go } from "./router.js";
import { beforeTask } from "./sentences/agents.js";
import { roles } from "./state.js";
import { ghostButton, iconButton } from "./ui/actions.js";
import { noticeWith } from "./ui/containers.js";
import { formField, select, selectBox, showChoices, textArea, textField } from "./ui/forms.js";
import { suggestedUsername } from "./usernamedata.js";
import { usernameField } from "./usernames.js";

// repositoryChoices are repos, by ID, for a select, after first, what it offers besides them.
const repositoryChoices = (repos, ...first) => [...first, ...repos.map((r) => [r.id, r.name])];
const readRepositories = (org) => api("GET", "/orgs/" + org.slug + "/repos").then((d) => d.repositories, () => []);

const titleLimit = 200; // the most characters of a task's title, as the API takes it
// assignTask asks for a task for one of list, the agents that may take one, picked when given, perhaps in a repository
// the viewer reads, in its own for a repository's agent, and on one of its branches, and assigns it; done follows, or
// else the agent's page opens. The task does no more than both the agent and the viewer may. The form starts with title in it,
// whose words are its instructions too where they are too long for one, and with the repository of repositoryID picked, where
// the agent works there.
export async function assignTask(org, list, picked, done, { title: words = "", repositoryID = "" } = {}) {
  const repos = await readRepositories(org);
  const agent = select(list.map((a) => [a.id, a.name]), { size: "l", required: true, value: picked?.id }), pickedAgent = () => list.find((a) => a.id === agent.value);
  const title = textField({ size: "l", required: true, maxlength: titleLimit, value: words.slice(0, titleLimit), placeholder: "Write the release notes for 1.4" });
  const instructions = textArea({ maxlength: 20000, rows: 5, value: words.length > titleLimit ? words : "", placeholder: "What to do, in Markdown." });
  const repo = select([], { size: "l" }), branch = textField({ size: "l", placeholder: "A new one of its own" });
  const outlook = h("span", {}), before = noticeWith({ tone: "ai", lead: icon("wallet"), text: outlook });
  // The repositories offered are those the agent picked works in: its own alone for a repository's agent.
  const follow = async () => {
    const a = pickedAgent(), own = a.repositoryID;
    showChoices(repo, repositoryChoices(own ? repos.filter((r) => r.id === own) : repos, own ? null : ["", "None"]), own || repo.value || repositoryID);
    before.hidden = true;
    const queued = await api("GET", "/orgs/" + org.slug + "/tasks?" + new URLSearchParams({ agent: a.id, state: "queued", limit: "100" })).catch(() => null);
    if (!queued || pickedAgent() !== a) return;
    outlook.textContent = beforeTask(queued.tasks.length, a.cap);
    before.hidden = false;
  };
  agent.addEventListener("change", follow);
  follow();
  openDialog({ title: picked ? "Give " + picked.name + " a task" : "Give an agent a task", action: "Give the task", ai: true,
    body: [picked ? null : formField("Agent", agent), formField("Title", title), formField("Instructions", markCode(instructions)),
      h("div", { class: "agent-pair" }, formField("Repository", repo), formField("Branch", branch)), before,
      h("div", { class: "caption" }, "The task does no more than both the agent and you may, as you are whenever it acts.")],
    submit: async () => {
      const body = { agentID: agent.value, title: title.value, instructions: instructions.value };
      if (repo.value) body.repositoryID = repo.value;
      if (repo.value && branch.value.trim()) body.branch = branch.value.trim();
      await api("POST", "/orgs/" + org.slug + "/tasks", body);
      return done ? done() : go("/" + org.slug + "/agents/" + agent.value);
    } });
}

// readProviderKey grants agent a Secret reader on the secret that holds provider's key, which its tasks need to run;
// one it already reads stays as it is.
export async function readProviderKey(org, a, provider) {
  const p = await api("GET", "/orgs/" + org.slug + "/model-providers/" + encodeURIComponent(provider));
  if (!p.secretID) return;
  await api("POST", "/orgs/" + org.slug + "/secrets/" + p.secretID + "/access", { principalID: a.id })
    .catch((err) => { if (err.code !== "grant.exists") throw new Error("The model is picked, but the agent may not read the provider's key: " + err.message); });
}

// firstRoles are the fields of an agent's first roles, el, a row for each: a role, and where it holds, the organization or
// one of repos, whose own roles it is then one of. grants answers those picked, as the API takes them.
function firstRoles(org, repos) {
  const none = ["", "No role"], rows = h("div", { class: "agent-roles" }), picks = new Set();
  const offered = (list) => [none, ...list.map((r) => [r.id, r.name])];
  const addRole = () => {
    const role = select(offered(roles), { size: "l", "aria-label": "Role" }), place = select(repositoryChoices(repos, ["", "The organization"]), { size: "l", "aria-label": "In" });
    place.addEventListener("change", async () => {
      const at = place.value, repo = repos.find((r) => r.id === at);
      showChoices(role, offered(repo ? [] : roles));
      const own = repo ? await api("GET", "/orgs/" + org.slug + "/repos/" + repo.slug + "/roles").then((d) => d.roles, () => []) : null;
      if (own && place.value === at) showChoices(role, offered(own));
    });
    const pick = { role, place }, first = !picks.size;
    picks.add(pick);
    const row = h("div", { class: "agent-role" }, first ? formField("Role", role) : selectBox(role), first ? formField("In", place) : selectBox(place),
      first ? null : iconButton("x", "Take this role away", { size: 40, onclick: () => { picks.delete(pick); row.remove(); add.focus(); } }));
    rows.append(row);
    return role;
  };
  const add = ghostButton("Add another role", { glyph: "plus", onclick: () => addRole().focus() });
  addRole();
  return { el: h("div", { class: "agent-roles" }, rows, add), grants: () => [...picks].filter(({ role }) => role.value).map(({ role, place }) => ({ roleID: role.value, ...(place.value ? { repositoryID: place.value } : {}) })) };
}

// newAgent asks for an agent's name and username, what it is for, its standing instructions and its first roles (each one
// whose every permission the viewer holds where it holds), makes it on the organization's default model, lets it read that
// model's provider key when can says the viewer manages the organization's grants and reads its secrets, so its tasks run,
// and opens its page. start is what the form starts with: a name, a description and instructions.
export async function newAgent(org, can = () => false, start = {}) {
  const repos = await readRepositories(org);
  const name = textField({ size: "l", required: true, maxlength: 100, value: start.name, placeholder: "Release notes writer" });
  // The username is the name shaped to fit, until the viewer types one of their own.
  const username = usernameField({ value: start.name && suggestedUsername(start.name), size: "l" });
  let typedUsername = false;
  username.input.addEventListener("input", () => { typedUsername = true; });
  name.addEventListener("input", () => { if (!typedUsername) username.set(suggestedUsername(name.value)); });
  const description = textField({ size: "l", maxlength: 1000, value: start.description, placeholder: "Writes the release notes of every version" });
  const instructions = textArea({ maxlength: 20000, rows: 4, value: start.instructions, placeholder: "What every task of it starts from, in Markdown." });
  const firsts = firstRoles(org, repos);
  openDialog({ title: "New agent", action: "Make the agent", ai: true,
    body: [h("div", { class: "agent-pair" }, formField("Name", name), username.el), formField("Description", description),
      formField("Instructions", markCode(instructions), "Every task of it starts from these."), firsts.el,
      h("div", { class: "caption" }, "Only roles whose every permission you hold there. With none that sees the organization, it gets Guest. It starts on the organization\u2019s default model.")],
    submit: async () => {
      if (!(await username.check())) throw Object.assign(new Error("Pick a username that is free."), { shown: true });
      const createdAgent = await api("POST", "/orgs/" + org.slug + "/agents", { name: name.value, username: username.input.value.trim(), description: description.value,
        instructions: instructions.value, grants: firsts.grants() });
      // Best effort: the agent is made either way, and a task that can't read the key says so in its chat.
      if (createdAgent.provider && can("org.grants.manage") && can("secrets.read")) await readProviderKey(org, createdAgent, createdAgent.provider).catch(() => {});
      go("/" + org.slug + "/agents/" + createdAgent.id);
    } });
}
