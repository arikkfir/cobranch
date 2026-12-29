// The dialogs about the organization's agents: New agent, which makes one, and Assign a task, which gives one work.

import { api } from "./api.js";
import { markCode } from "./codemarks.js";
import { openDialog } from "./dialog.js";
import { h } from "./dom.js";
import { go } from "./router.js";
import { roles } from "./state.js";
import { checkbox, formField, groupField, option, optionsField, select, selectBox, showChoices, textArea, textField } from "./ui/forms.js";
import { suggestedUsername } from "./usernamedata.js";
import { usernameField } from "./usernames.js";

// repositoryChoices are the organization's repositories, by ID, or none, for a select.
const repositoryChoices = (repos) => [["", "No repository"], ...repos.map((r) => [r.id, r.name])];

const titleLimit = 200; // the most characters of a task's title, as the API takes it
// assignTask asks for a task for one of list, the agents that may take one, picked when given, perhaps in a repository
// the viewer reads, in its own for a repository's agent, and on one of its branches, and assigns it; done follows, or
// else the agent's page opens. The task does no more than both the agent and the viewer may. The dialog starts
// with title in it, whose words are its instructions too where they are too long for one, and with the repository of
// repositoryID picked, where the agent works there.
export async function assignTask(org, list, picked, done, { title: words = "", repositoryID } = {}) {
  const repos = await api("GET", "/orgs/" + org.slug + "/repos").then((d) => d.repositories, () => []);
  const agent = select(list.map((a) => [a.id, a.name]), { required: true, value: picked && picked.id });
  const title = textField({ required: true, maxlength: titleLimit, value: words.slice(0, titleLimit), placeholder: "Write the release notes for 1.4" });
  const instructions = textArea({ maxlength: 20000, rows: 5, value: words.length > titleLimit ? words : "", placeholder: "What to do, in Markdown." });
  const repo = select([]);
  // The repositories offered are those the agent picked works in: its own alone for a repository's agent.
  const where = () => {
    const a = list.find((x) => x.id === agent.value);
    showChoices(repo, a && a.repositoryID ? repos.filter((r) => r.id === a.repositoryID).map((r) => [r.id, r.name]) : repositoryChoices(repos), repositoryID);
  };
  agent.addEventListener("change", where);
  where();
  const branch = textField({ placeholder: "main" });
  openDialog({ title: picked ? "Give " + picked.name + " a task" : "Assign a task", action: "Assign",
    body: [picked ? "" : formField("Agent", agent), formField("Title", title), formField("Instructions", markCode(instructions)),
      formField("Repository", repo, "Where it works, if anywhere."), formField("Branch", branch, "A branch of that repository; a new one of its own when left empty."),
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

// newAgent asks for an agent's name and username, what it is for, its standing instructions and its first roles (at the
// organization, and perhaps one on a repository, each one whose every permission the viewer holds there), makes it on
// the organization's default model, lets it read that model's provider key when can says the viewer manages the
// organization's grants and reads its secrets, so its tasks run, and opens its page.
export async function newAgent(org, can = () => false) {
  const repos = await api("GET", "/orgs/" + org.slug + "/repos").then((d) => d.repositories, () => []);
  const name = textField({ required: true, maxlength: 100, placeholder: "Release notes writer" });
  // The username is the name shaped to fit, until the viewer types one of their own.
  const username = usernameField({});
  let typedUsername = false;
  username.input.addEventListener("input", () => { typedUsername = true; });
  name.addEventListener("input", () => { if (!typedUsername) username.set(suggestedUsername(name.value)); });
  const description = textField({ maxlength: 1000, placeholder: "Writes the release notes of every version" });
  const instructions = textArea({ maxlength: 20000, rows: 4, placeholder: "What every task of it starts from, in Markdown." });
  const picks = roles.map((r) => checkbox({ value: r.id }));
  const repo = select(repositoryChoices(repos), { "aria-label": "Repository" });
  const repoRole = select([["", "No role"]], { "aria-label": "Role" });
  // The roles a repository grants are those of the one picked.
  repo.addEventListener("change", () => {
    showChoices(repoRole, [["", "No role"]]);
    const chosen = repos.find((r) => r.id === repo.value);
    if (chosen) api("GET", "/orgs/" + org.slug + "/repos/" + chosen.slug + "/roles").then((d) => showChoices(repoRole, [["", "No role"], ...d.roles.map((r) => [r.id, r.name])]), () => {});
  });
  openDialog({ title: "New agent", action: "Make the agent",
    body: [formField("Name", name), username.el, formField("Description", description), formField("Instructions", markCode(instructions), "It starts on the organization's default model, which Settings · Agents changes."),
      optionsField("Roles", h("div", { class: "agent-picks" }, picks.map((box, i) => option(box, roles[i].name))),
        "Only roles whose every permission you hold. With none that sees the organization, it gets Guest, so it can talk in conversations."),
      groupField("A role on a repository", h("div", { class: "agent-pair" }, selectBox(repo), selectBox(repoRole)))],
    submit: async () => {
      if (!(await username.check())) throw Object.assign(new Error("Pick a username that is free."), { shown: true });
      const grants = picks.filter((c) => c.checked).map((c) => ({ roleID: c.value }));
      if (repo.value && repoRole.value) grants.push({ roleID: repoRole.value, repositoryID: repo.value });
      const createdAgent = await api("POST", "/orgs/" + org.slug + "/agents", { name: name.value, username: username.input.value.trim(), description: description.value,
        instructions: instructions.value, grants });
      // Best effort: the agent is made either way, and a task that can't read the key says so in its chat.
      if (createdAgent.provider && can("org.grants.manage") && can("secrets.read")) await readProviderKey(org, createdAgent, createdAgent.provider).catch(() => {});
      go("/" + org.slug + "/agents/" + createdAgent.id);
    } });
}
