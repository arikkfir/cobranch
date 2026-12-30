// Tests of what Settings · Models says of a provider, of a model and of written overviews (lib/sentences/models.js). Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";
import { goneWords, kept, modelLine, overviewsWords, providerLine, stopWords } from "../public/assets/lib/sentences/models.js";

const agent = (name) => ({ id: name.toLowerCase(), displayName: name });
const model = (provider, name, agents, more) => ({ provider, name, agents: agents.map(agent), listed: true, inputPrice: "5.00", cacheReadPrice: "0.50", outputPrice: "25.00", ...more });
const models = [model("anthropic", "claude-opus", ["Builder", "Reviewer"]), model("anthropic", "claude-haiku", ["Builder", "Scribe"]), model("openai", "gpt-large", []), model("openai", "gpt-mini", []), model("xai", "grok", ["Scout"])];

test("a provider says the key it is on, its models, and what holds it here", async (t) => {
  const stays = " The key stays among the organization’s secrets.";
  const cases = [
    { name: "on a key the reader manages, with agents", provider: { name: "anthropic", secretName: "ANTHROPIC_KEY" }, line: "On the key ANTHROPIC_KEY · 2 models", why: "Three agents think with its models. Give them another first.", goes: "Its 2 models go with it, and no agent can pick them." + stays },
    { name: "on one they don't manage, without agents", provider: { name: "openai" }, line: "On a key you don’t manage · 2 models", why: null, goes: "Its 2 models go with it, and no agent can pick them." + stays },
    { name: "with one model and one agent, its key gone", provider: { name: "xai", broken: true }, line: "Its secret was deleted, so the tasks of 1 agent fail · 1 model", why: "One agent thinks with its models. Give it another first.", goes: "Its 1 model goes with it, and no agent can pick it." },
    { name: "with no models, its key gone", provider: { name: "google", broken: true }, line: "Its secret was deleted · 0 models", why: null, goes: "No agent thinks with its models." },
  ];
  for (const { name, provider, line, why, goes } of cases) await t.test(name, () => assert.deepEqual([providerLine(provider, models), kept(provider, models), goneWords(provider, models)], [line, why, goes]));
});

test("a model says who thinks with it and what it costs", async (t) => {
  const costs = " · $5.00 in, $0.50 cached, $25.00 out", many = ["A", "B", "C", "D", "E", "F"];
  const cases = [
    { name: "no agent", model: models[2], want: "No agent" + costs },
    { name: "two agents", model: models[0], want: "Builder and Reviewer" + costs },
    { name: "five agents, each named", model: model("openai", "m", many.slice(1)), want: "B, C, D, E and F" + costs },
    { name: "six agents, the last counted", model: model("openai", "m", many), want: "A, B, C, D and 2 more" + costs },
    { name: "one of several providers'", model: models[4], withProvider: true, want: "xAI · Scout" + costs },
    { name: "one that the catalog no longer lists", model: model("anthropic", "claude-instant", ["Scribe"], { listed: false }), want: "Scribe, and no other agent can pick it" + costs },
    { name: "one that it no longer lists, and no agent is on", model: model("anthropic", "claude-instant", [], { listed: false }), want: "No agent can pick it" + costs },
    { name: "a price of a fraction of a cent", model: { ...models[2], cacheReadPrice: "0.00015" }, want: "No agent · $5.00 in, $0.00015 cached, $25.00 out" },
  ];
  for (const { name, model: m, withProvider, want } of cases) await t.test(name, () => assert.equal(modelLine(m, { withProvider }).join(""), want));
  await t.test("with each agent as its page draws it", () => assert.deepEqual(modelLine(models[0], { nameOf: (a) => "[" + a.id + "]" }).slice(0, 3), ["[builder]", " and ", "[reviewer]"]));
});

test("written overviews say where the code goes, and what turning them off does", () => {
  const read = (isOn) => { const { rest, sent, foot } = overviewsWords(isOn, "Acme"); return [rest, sent.join("_"), foot]; };
  assert.deepEqual([read(true), read(false)], [
    [" an overview for each repository without a README.", "It sends parts of their code to _, whose _ is your default model.", "A file that seems to hold a secret is never sent. What the writing costs shows in the month in numbers, as Acme’s own."],
    [" overviews. A repository without a README opens on its files.", "Turned on, it sends parts of their code to _, whose _ is your default model.", "Nothing is sent while it is off."]]);
  assert.deepEqual([stopWords({ provider: "openai" }), stopWords(undefined)], ["Cobranch sends no more code to OpenAI, and deletes the overviews it wrote. Those repositories open on their files.",
    "Cobranch sends no more code, and deletes the overviews it wrote. Those repositories open on their files."]);
});
