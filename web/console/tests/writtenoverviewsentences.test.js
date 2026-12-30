// Tests of what a repository without a README.md says in its place (lib/sentences/writtenoverview.js). Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { overviewNotice } from "../public/assets/lib/sentences/writtenoverview.js";

const minute = 60 * 1000, hour = 60 * minute, day = 24 * hour;
const ago = (millis) => new Date(Date.now() - millis).toISOString();
const written = { state: "written", text: "# Web", commit: "8d10c4e19b52", writtenAt: ago(40 * minute) };
const failure = { failedAt: ago(2 * hour), reason: "key_refused", provider: "anthropic" };
const nothing = { title: "There is no README.md", text: "Once main has one, the repository opens on it.", toModels: null };
const said = (text, toModels) => ({ title: "There is no README.md", text, toModels });

test("overviewNotice", async (t) => {
  const byCobranch = (text, toModels = null) => ({ title: "Cobranch wrote this overview", text, byCobranch: true, toModels });
  const cases = [
    { name: "written", overview: written, want: byCobranch("By a model, from the code at 8d10c4e, 40 minutes ago. It follows the code, until a README.md takes its place.") },
    { name: "a newer one failed, to who manages the models", overview: { ...written, state: "failed", writtenAt: ago(3 * day), failure }, manages: true,
      want: byCobranch("By a model, from the code at 8d10c4e, 3 days ago. A newer one failed 2 hours ago: Anthropic refused the key.", "Open Models") },
    { name: "a newer one failed, to anyone else", overview: { ...written, state: "failed" }, want: byCobranch("By a model, from the code at 8d10c4e, 40 minutes ago. A newer one failed, and Cobranch tries again by itself.") },
    { name: "being written", overview: { state: "writing" },
      want: { title: "Cobranch is writing an overview", text: "From the code at 3c91f0e, because there is no README.md. It takes a minute or two, and appears here by itself.", byCobranch: true } },
    { name: "the first one failed, to who manages the models", overview: { state: "failed", failure }, manages: true,
      want: said("Cobranch couldn’t write an overview 2 hours ago: Anthropic refused the key. It tries again by itself.", "Open Models") },
    { name: "the first one failed, to anyone else", overview: { state: "failed" }, want: nothing },
    { name: "turned off, to who may turn it on", overview: { state: "off" }, manages: true, want: said("Cobranch can write an overview from the code. Acme turned that off.", "Open Models") },
    { name: "turned off, to anyone else", overview: { state: "off" }, want: nothing },
    { name: "without a model, to who may choose one", overview: { state: "no_model" }, manages: true, want: said("Cobranch can write an overview from the code, once Acme has a model for it.", "Choose a model") },
    { name: "without a model, to anyone else", overview: { state: "no_model" }, want: nothing },
    { name: "without a Git server", overview: { state: "unavailable" }, manages: true, want: nothing },
    { name: "not looked at since the README left", overview: { state: "not_needed" }, manages: true, want: nothing },
  ];
  for (const { name, overview, manages = false, want } of cases) {
    await t.test(name, () => assert.deepEqual(overviewNotice(overview, { orgName: "Acme", main: "3c91f0e7a2d4", manages }), want));
  }
});

test("overviewNotice says why the model wrote nothing", async (t) => {
  const cases = [
    { reason: "key_missing", provider: "openai", want: "OpenAI’s key is gone." },
    { reason: "key_refused", provider: "deepseek", want: "DeepSeek refused the key." },
    { reason: "provider_failed", provider: "anthropic", want: "Anthropic gave no answer." },
    { reason: "answer_unusable", provider: "google", want: "Google’s answer can’t be shown." },
  ];
  for (const { reason, provider, want } of cases) {
    await t.test(reason, () => {
      const { text } = overviewNotice({ state: "failed", failure: { ...failure, reason, provider } }, { orgName: "Acme", main: "3c91f0e7a2d4", manages: true });
      assert.equal(text, "Cobranch couldn’t write an overview 2 hours ago: " + want + " It tries again by itself.");
    });
  }
});
