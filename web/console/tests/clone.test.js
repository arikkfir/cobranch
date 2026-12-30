// Tests of what the Clone button of a repository opens (cloneWays, lib/clone.js): the command over HTTPS or over SSH, the
// password that Git asks for, and what a visitor and a viewer who may not push read. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, sent, settled, statuses } from "./support/shell.js";

const kept = new Map();
globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
const { cloneWays } = await import("../public/assets/lib/clone.js");
const { setConfig } = await import("../public/assets/lib/state.js");

const member = { slug: "acme", viewerPermissions: ["org.read"] }, visited = { slug: "acme", viewerPermissions: [] }, repo = { slug: "web" };
const restURL = "", gitURL = "https://git.test", gitSSHURL = "ssh://git@git.test";
const https = "git clone https://git.test/acme/web.git", ssh = "git clone ssh://git@git.test/acme/web.git";
const credentials = "/orgs/acme/repos/web/git-credentials", until = "2026-12-30T15:32:00Z";
const untilWords = new Date(until).toLocaleTimeString(undefined, { timeStyle: "short" });

beforeEach(() => {
  kept.clear();
  setConfig({ restURL, gitURL, gitSSHURL });
  answers["/me/ssh-keys"] = { sshKeys: [{ id: "k1" }] };
  answers[credentials] = { username: "ada", password: "made-up", expiresAt: until };
  delete statuses[credentials];
});

// waysOf is what Clone opens, once it has read what it says.
async function waysOf({ org = member, push = true } = {}) {
  const el = document.createElement("div");
  el.append(...[cloneWays(org, repo, push)].flat().filter(Boolean));
  document.body.replaceChildren(el);
  await settled();
  return el;
}
const commandOf = (el) => el.querySelector(".copy-field code")?.textContent;
const segments = (el) => el.querySelectorAll(".segment");
const buttonsOf = (el) => el.querySelectorAll(".clone-password-kinds button");

test("Clone shows the command its viewer can run", async (t) => {
  const passwordKinds = ["Make one that lasts an hour", "One that pushes too"];
  const cases = [
    { name: "over HTTPS first, with a password that may push", segmentCount: 2, command: https, kinds: passwordKinds },
    { name: "over SSH, for whoever picked it last", picked: "ssh", segmentCount: 2, command: ssh, kinds: [], says: /^HTTPSSSH.*Git signs in with the keys on your account\.$/ },
    { name: "over HTTPS alone, though SSH was picked elsewhere", picked: "ssh", config: { gitURL }, segmentCount: 0, command: https, kinds: passwordKinds },
    { name: "over SSH alone", config: { gitSSHURL }, segmentCount: 0, command: ssh, kinds: [] },
    { name: "with no password that pushes for who may not", push: false, segmentCount: 2, command: https, kinds: passwordKinds.slice(0, 1), says: /You may read this repository, but not push to it\.$/ },
    { name: "alone for a visitor", org: visited, push: false, segmentCount: 0, command: https, kinds: [], says: new RegExp("^" + https + "$") },
    { name: "nowhere without a Git server's address", config: {}, segmentCount: 0, kinds: [], says: /^This installation's Git server has no address yet/ },
  ];
  for (const { name, picked, config, segmentCount, command, kinds, says = /./, ...viewer } of cases) {
    await t.test(name, async () => {
      if (picked) kept.set("cobranch.clone", picked);
      if (config) setConfig({ restURL, ...config });
      const el = await waysOf(viewer);
      assert.equal(segments(el).length, segmentCount);
      assert.equal(commandOf(el), command);
      assert.deepEqual(buttonsOf(el).map((button) => button.textContent), kinds);
      assert.match(el.textContent, says);
    });
  }
});

test("Clone remembers the way its viewer picks", async () => {
  segments(await waysOf())[1].click();
  assert.equal(commandOf(document.body), ssh);
  assert.equal(commandOf(await waysOf()), ssh);
});

test("over SSH, whoever has no key is led to add one", async () => {
  kept.set("cobranch.clone", "ssh");
  answers["/me/ssh-keys"] = { sshKeys: [] };
  const el = await waysOf();
  assert.match(el.textContent, /your account has none yet\. Add a key\.$/);
  assert.equal(el.querySelector("a").getAttribute("href"), "/settings/ssh-keys");
});

test("Clone makes a password and shows it once", async (t) => {
  const cases = [
    { name: "that clones and pulls", button: 0, access: "read", says: "clones and pulls" },
    { name: "that pushes too", button: 1, access: "write", says: "clones, pulls and pushes" },
  ];
  for (const { name, button, access, says } of cases) {
    await t.test(name, async () => {
      const el = await waysOf();
      buttonsOf(el)[button].click();
      await settled();
      const made = el.querySelector(".clone-password");
      assert.deepEqual(sent.at(-1), ["POST", credentials, { access }]);
      assert.equal(made.querySelector("code").textContent, "made-up");
      assert.equal(made.querySelector(".caption").textContent, `Copy it now: nothing shows it again. It ${says} this repository alone, until ${untilWords}.`);
      assert.equal(document.activeElement, made.querySelector("button"), "the focus goes on to the button that copies it");
      assert.doesNotMatch((await waysOf()).textContent, /made-up/, "opened again, it offers another");
    });
  }
  await t.test("and says why it made none", async () => {
    statuses[credentials] = 429;
    const el = await waysOf();
    buttonsOf(el)[0].click();
    await settled();
    assert.match(el.querySelector(".notice").textContent, /Refused/);
    assert.equal(buttonsOf(el)[0].disabled, false, "it can be tried again");
  });
});
