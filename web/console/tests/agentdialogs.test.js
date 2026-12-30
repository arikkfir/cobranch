// Tests of the dialogs about an organization's agents (lib/agentdialogs.js): Give an agent a task, and New agent with the
// first roles it is given. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, settled } from "./support/shell.js";

// A text area's value is its class's, through which lib/codemarks.js reads it.
Object.assign(globalThis, { requestAnimationFrame: () => 0, getComputedStyle: () => ({}), HTMLTextAreaElement: class { get value() { return this.text ?? this.defaultValue; } set value(v) { this.text = v; } } });

const { assignTask, newAgent } = await import("../public/assets/lib/agentdialogs.js");
const { setRoles } = await import("../public/assets/lib/state.js");

const org = { slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, prefix = "/orgs/acme";
const builder = { id: "a1", name: "Builder", cap: "8.00" }, links = { id: "a2", name: "Links", repositoryID: "r2" };

// sent are the bodies of what the dialogs sent, by path.
let sent = {};
const answer = globalThis.fetch;
globalThis.fetch = (url, options = {}) => {
  const path = new URL(url, location.href).pathname.replace(/^\/v1/, "");
  if (options.method === "POST") sent[path] = JSON.parse(options.body);
  return answer(url, options);
};
beforeEach(() => {
  sent = {};
  Object.assign(answers, { [prefix + "/repos"]: { repositories: [{ id: "r1", name: "Web", slug: "web" }, { id: "r2", name: "Docs", slug: "docs" }] }, [prefix + "/tasks"]: { tasks: [{}, {}] },
    [prefix + "/repos/docs/roles"]: { roles: [{ id: "o9", name: "Docs writer" }] }, [prefix + "/agents"]: { id: "a3" }, "/usernames/scout": { available: true } });
});

const wordsOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
// opened is the dialog that open opens, with its fields by their labels.
async function opened(open) {
  await open();
  await settled();
  const dialog = document.body.querySelectorAll("dialog").at(-1);
  return { dialog, field: (label) => dialog.querySelectorAll(".form-field").find((el) => wordsOf(el).startsWith(label))?.querySelector(":is(input, select, textarea)") };
}
const choices = (select) => select.querySelectorAll("option").map(wordsOf);
const choose = (select, value) => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); return settled(); };
const submit = (dialog) => { dialog.querySelector("form").dispatchEvent({ type: "submit" }); return settled(); };

test("a task starts with what it is given, says what waits before it, and is sent to its agent", async () => {
  let done = 0;
  const { dialog, field } = await opened(() => assignTask(org, [builder, links], builder, () => { done++; }, { title: "Fix the push", repositoryID: "r2" }));
  assert.equal(wordsOf(dialog.querySelector(".dialog-title")), "Give Builder a task");
  assert.deepEqual([field("Title").value, field("Repository").value], ["Fix the push", "r2"]);
  assert.equal(wordsOf(dialog.querySelector(".notice-ai")), "Two tasks wait before it. It may spend up to $8.00.");
  await submit(dialog);
  assert.deepEqual([sent[prefix + "/tasks"], done], [{ agentID: "a1", title: "Fix the push", instructions: "", repositoryID: "r2" }, 1]);
});

test("a repository's agent takes tasks in its own repository alone", async () => {
  const { dialog, field } = await opened(() => assignTask(org, [builder, links]));
  assert.deepEqual(choices(field("Repository")), ["None", "Web", "Docs"]);
  await choose(field("Agent"), "a2");
  assert.deepEqual([choices(field("Repository")), field("Repository").value], [["Docs"], "r2"]);
  assert.equal(wordsOf(dialog.querySelector(".notice-ai")), "Two tasks wait before it. Nothing limits what it spends.");
});

test("what waits before a task isn't said where it can't be read", async () => {
  delete answers[prefix + "/tasks"];
  const { dialog } = await opened(() => assignTask(org, [builder], builder));
  assert.equal(dialog.querySelector(".notice-ai").hidden, true);
});

test("a new agent starts with a name and a username that fits it, and takes the roles that are picked", async () => {
  setRoles([{ id: "o1", name: "Member", permissions: ["org.read"] }, { id: "o2", name: "Owner", permissions: ["org.read", "org.manage"] }]);
  const { dialog, field } = await opened(() => newAgent(org, () => false, { name: "Scout", description: "Looks things up", instructions: "Push nothing." }));
  assert.deepEqual(["Name", "Username", "Description", "Instructions"].map((label) => field(label).value), ["Scout", "scout", "Looks things up", "Push nothing."]);
  const press = (words) => dialog.querySelectorAll("button").find((button) => (button.getAttribute("aria-label") ?? wordsOf(button)) === words).click();
  const rows = () => dialog.querySelectorAll(".agent-row").map((row) => row.querySelectorAll("select"));
  assert.deepEqual(choices(rows()[0][0]), ["No role", "Member"]);
  await choose(rows()[0][0], "o1");
  press("Add another role");
  press("Add another role");
  assert.equal(rows().length, 3);
  press("Take this role away");
  assert.equal(rows().length, 2);
  await choose(rows()[1][1], "r2");
  assert.deepEqual(choices(rows()[1][0]), ["No role", "Docs writer"]);
  await choose(rows()[1][0], "o9");
  await submit(dialog);
  await settled();
  assert.deepEqual(sent[prefix + "/agents"], { name: "Scout", username: "scout", description: "Looks things up", instructions: "Push nothing.", grants: [{ roleID: "o1" }, { roleID: "o9", repositoryID: "r2" }] });
});
