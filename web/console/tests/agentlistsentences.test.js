// Tests of what a list of agents says of each (lib/sentences/agentlist.js): what it thinks with, what a task of it may cost,
// what it may touch, and what stops it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { agentLine, repositoryAgentLine, tasksWords, thinking } from "../public/assets/lib/sentences/agentlist.js";

const models = [{ provider: "anthropic", name: "opus" }, { provider: "openai", name: "gpt" }];
const providers = [{ name: "anthropic", broken: false }, { name: "openai", broken: true }];
const catalog = { models, providers };
const agent = (more) => ({ name: "Builder", provider: "anthropic", model: "opus", grants: [], secrets: {}, ...more });
const inOrg = (roleName) => ({ roleName }), inRepository = (roleName, repositorySlug) => ({ roleName, repositorySlug });

test("an agent says what it thinks with, and what stops it", async (t) => {
  const cases = [
    { name: "a model that works", agent: agent(), want: { words: "opus", stop: null } },
    { name: "no model", agent: agent({ provider: undefined, model: undefined }), want: { words: "no model, so it can’t take a task", stop: "No model yet" } },
    { name: "a model that the catalog lost", agent: agent({ model: "opus-3" }), want: { words: "opus-3 isn’t in the catalog any more, so its tasks fail", stop: "Its model is gone" } },
    { name: "a model whose provider lost its key", agent: agent({ provider: "openai", model: "gpt" }), want: { words: "gpt has lost the key it pays with, so its tasks fail", stop: "Its key is gone" } },
    { name: "a model while the catalog can't be read", agent: agent({ model: "opus-3" }), read: [null, null], want: { words: "opus-3", stop: null } },
  ];
  for (const c of cases) await t.test(c.name, () => assert.deepEqual(thinking(c.agent, ...(c.read ?? [models, providers])), c.want));
});

test("an agent's line says what a task may cost, what it may touch and what it receives", async (t) => {
  const cases = [
    { name: "a cap, a role in repositories and secrets", agent: agent({ cap: "2.50", grants: [inRepository("Developer", "web"), inRepository("Developer", "api")], secrets: { TOKEN: "s1", KEY: "s2" } }), want: "opus · $2.50 a task · Developer in web and api · 2 secrets" },
    { name: "no cap, and roles in both", agent: agent({ grants: [inRepository("Developer", "web"), inOrg("Guest"), inOrg("Developer")], secrets: { TOKEN: "s1" } }), want: "opus · no cap · Developer in the organization and web · Guest in the organization · 1 secret" },
    { name: "no role", agent: agent(), want: "opus · no cap · no role, so its tasks may touch nothing" },
    { name: "no model, so no cap to say", agent: agent({ model: undefined, grants: [inOrg("Guest")] }), want: "No model, so it can’t take a task · Guest in the organization" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(agentLine(c.agent, catalog), c.want));
});

test("a repository's agent says its repository and what its file lets it do there", async (t) => {
  const labels = [{ id: "repo.read", label: "Read code" }, { id: "chat.post", label: "Post in chats" }];
  const cases = [
    { name: "with an image", agent: agent({ repositorySlug: "web", image: "ci/agent", permissions: ["repo.read", "chat.post"] }), want: "web · opus · in the image ci/agent · may read code and post in chats" },
    { name: "with nothing", agent: agent({ repositorySlug: "web", model: undefined }), want: "web · no model, so it can’t take a task · may do nothing there" },
    { name: "with a permission newer than the labels", agent: agent({ repositorySlug: "web", permissions: ["repo.new"] }), want: "web · opus · may repo.new" },
  ];
  for (const c of cases) await t.test(c.name, () => assert.equal(repositoryAgentLine(c.agent, { ...catalog, labels }), c.want));
});

test("an agent's month is a count of tasks", () => assert.deepEqual([0, 1, 1200].map(tasksWords), ["No tasks this month", "1 task this month", "1,200 tasks this month"]));
