// Tests of the Mirrors of a repository's Settings (pages/repo/settings/mirrors.js): what each viewer may do about a mirror
// and what it sends, the plan and the history it opens, and the dialog that adds one (lib/newmirror.js), through GitHub and
// back (pages/connect.js) or not. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, app, problemCodes, sent, settled, statuses } from "./support/shell.js";

const kept = new Map(), went = [];
globalThis.sessionStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) };
globalThis.location = Object.assign(new URL("https://cobranch.test/acme/web/settings/mirrors"), { assign: (url) => went.push(url) });
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/repo/settings/mirrors.js");
const { crumbs, default: showConnect } = await import("../public/assets/pages/connect.js");

setConfig({ restURL: "" });
setMe({ id: "olivia", username: "olivia", displayName: "Olivia Owner", emails: [] });
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T12:00:00Z") });
const acme = { id: "o1", slug: "acme", name: "Acme" }, web = { id: "r1", slug: "web" }, path = "/orgs/acme/repos/web", listPath = path + "/mirrors";
const mirror = (id, more) => ({ id, principalID: "p-" + id, version: 3, url: "https://git.example.com/acme/" + id + ".git", host: "git", username: "git", visibility: "private", onDrift: "repair", state: "active", sync: "in_sync", secretID: "s1", credentialGranted: true, publicationCleared: true, protection: "unverified", syncedAt: "2026-12-28T12:00:00Z", ...more });
const main = "refs/heads/main", sha = (short) => short.padEnd(40, "0");
beforeEach(() => {
  sent.length = went.length = 0;
  kept.clear();
  for (const known of [statuses, problemCodes, answers]) for (const at of Object.keys(known)) delete known[at];
  document.querySelector("dialog")?.close();
  const mirrors = [mirror("synced"), mirror("waiting", { state: "waiting", syncedAt: undefined }), mirror("checking", { visibility: "public", publicationCleared: false }), mirror("paused", { state: "paused" }),
    mirror("locked", { credentialGranted: false }), mirror("going", { host: "github", protection: "enforced", state: "deleting" }), mirror("quiet", { host: "github", actionsEnabled: false }), mirror("running", { host: "github", actionsEnabled: true })];
  Object.assign(answers, { [listPath]: { mirrors }, "/orgs/acme/secrets/s1": { id: "s1", name: "MIRROR_TOKEN" }, "/orgs/acme/secrets/s1/access": {}, [path + "/secrets"]: { secrets: [{ id: "s2", name: "OWN_TOKEN" }] }, "/orgs/acme/secrets": { secrets: [{ id: "s1", name: "MIRROR_TOKEN" }] },
    [listPath + "/waiting/plan"]: { id: "plan1", changes: [{ ref: main, action: "move", fromSHA: sha("9f27c1e"), toSHA: sha("04b5d4c") }] }, [listPath + "/synced/syncs"]: { syncs: [{ id: "y1", trigger: "push", result: "synced", createdCount: 0, movedCount: 2, deletedCount: 0, finishedAt: "2026-12-28T12:00:00Z", drift: [] }] } });
  for (const { id } of mirrors) answers[listPath + "/" + id] = answers[listPath + "/" + id + "/syncs"] ??= {};
  answers[path + "/mirror-connection"] = { host: "git" };
});

const passed = async () => { for (let i = 0; i < 8; i++) await settled(); };
const dialog = () => document.querySelector("dialog"), buttonOf = (el, words) => el.querySelectorAll("button, a").find((one) => one.textContent === words);
const items = () => document.body.querySelectorAll(".menu-item"), wordsOf = (item) => item.querySelector(".menu-item-words").textContent;
const pick = (words) => items().find((item) => wordsOf(item) === words).click();

// drawn is the card for someone who holds every permission but those lacked, here and at the organization.
async function drawn(...lacked) {
  closeMenu();
  const can = (permission) => !lacked.includes(permission), failures = [];
  const [card] = await show({ org: acme, repo: web, path, root: "/acme/web", can, orgCan: can, fail: (err) => failures.push(err.message), follow() {} });
  document.body.replaceChildren(app, card);
  const rowOf = (id) => card.querySelectorAll(".list-row").find((el) => el.querySelector(".list-row-title").textContent.endsWith("/" + id + ".git"));
  // offers are what a mirror's row says and offers, then its menu, each with why it is locked.
  const offers = (id) => {
    rowOf(id).querySelector("[aria-haspopup]").click();
    const menu = items().map((item) => { const why = item.querySelector(".menu-item-why"); return wordsOf(item) + (why ? " (" + why.textContent + ")" : ""); });
    closeMenu();
    return [rowOf(id).querySelector(".list-row-ends").textContent, menu];
  };
  const press = async (id, words) => {
    if (buttonOf(rowOf(id), words)) buttonOf(rowOf(id), words).click();
    else { rowOf(id).querySelector("[aria-haspopup]").click(); pick(words); }
    await passed();
  };
  return { card, failures, rowOf, offers, press };
}

test("a row offers what its mirror waits for, and its menu the rest", async () => {
  const { offers } = await drawn(), rest = ["See its history", "Pause it", "Delete it"];
  assert.deepEqual(["synced", "waiting", "checking", "paused", "locked", "going"].map(offers), [
    ["In step", ["Sync now", ...rest]],
    ["Waits for youReview the sync", ["Sync now (It waits for you: review the sync first.)", ...rest]],
    ["Waits for a checkSee the check", ["Sync now (It waits for a clean check of the repository.)", ...rest]],
    ["PausedResume", ["Sync now (It is paused: resume it first.)", "See its history", "Delete it"]],
    ["FailedLet it read", ["Sync now", ...rest]],
    ["Going away", ["See its history"]],
  ]);
});

test("someone who doesn't manage mirrors reads how they stand, and their history", async () => {
  const { card, offers } = await drawn("repo.mirrors.manage", "repo.manage", "org.grants.manage");
  assert.deepEqual(["synced", "waiting", "checking", "paused", "locked", "going"].map((id) => offers(id)), ["In step", "Waits for a review", "Waits for a check", "Paused", "Failed", "Going away"].map((says) => [says, ["See its history"]]));
  assert.equal(buttonOf(card, "New mirror"), undefined);
});

test("what is done to a mirror goes by its version, and a secret is given to the mirror itself", async (t) => {
  for (const [id, words, want] of [["synced", "Sync now", ["POST", "/syncs", {}]], ["synced", "Pause it", ["PATCH", "", { state: "paused" }]], ["paused", "Resume", ["PATCH", "", { state: "active" }]]]) {
    await t.test(words, async () => {
      sent.length = 0;
      await (await drawn()).press(id, words);
      assert.deepEqual(sent, [[want[0], listPath + "/" + id + want[1], want[2]]]);
    });
  }
  await t.test("Let it read", async () => {
    sent.length = 0;
    const { rowOf, press } = await drawn();
    assert.equal(rowOf("locked").querySelector(".list-row-meta").textContent, "It may not read its secret: let the mirror read MIRROR_TOKEN");
    await press("locked", "Let it read");
    assert.deepEqual(sent, [["POST", "/orgs/acme/secrets/s1/access", { principalID: "p-locked" }]]);
  });
  await t.test("one refused says why", async () => {
    statuses[listPath + "/synced/syncs"] = 409;
    const { failures, press } = await drawn();
    await press("synced", "Sync now");
    assert.deepEqual(failures, ["Refused"]);
  });
});

test("a GitHub mirror's Actions are turned on once asked what that lets workflows do, and off at once", async () => {
  const { offers, press } = await drawn();
  assert.deepEqual(["quiet", "running"].map((id) => offers(id)[1][3]), ["Turn on GitHub Actions", "Turn off GitHub Actions"]);
  await press("quiet", "Turn on GitHub Actions");
  assert.match(dialog().textContent, /Turn on GitHub Actions for git\.example\.com\/acme\/quiet\.git\?.*Whoever may push a branch to this repository can change a workflow/);
  assert.deepEqual(sent, []);
  dialog().querySelector("form").dispatchEvent({ type: "submit", preventDefault() {} });
  await passed();
  await press("running", "Turn off GitHub Actions");
  assert.deepEqual(sent, [["PATCH", listPath + "/quiet", { actionsEnabled: true }], ["PATCH", listPath + "/running", { actionsEnabled: false }]]);
  assert.ok(!(await drawn("repo.mirrors.manage")).offers("quiet")[1].includes("Turn on GitHub Actions"));
});

test("deleting a mirror says what becomes of its remote, and asks", async () => {
  const { press } = await drawn();
  await press("synced", "Delete it");
  assert.match(dialog().textContent, /Delete the mirror of git\.example\.com\/acme\/synced\.git\?.*Cobranch stops syncing it\. It keeps what it holds\./);
  assert.deepEqual(sent, []);
  dialog().querySelector("form").dispatchEvent({ type: "submit", preventDefault() {} });
  await passed();
  assert.deepEqual(sent, [["DELETE", listPath + "/synced", undefined]]);
});

test("the first sync shows what it overwrites, and syncs by that plan", async () => {
  await (await drawn()).press("waiting", "Review the sync");
  assert.match(dialog().textContent, /waiting\.git holds what this repository doesn’t.*refs\/heads\/main.*9f27c1e becomes 04b5d4c.*Overwritten/);
  dialog().querySelector("form").dispatchEvent({ type: "submit", preventDefault() {} });
  await passed();
  assert.deepEqual(sent, [["POST", listPath + "/waiting/syncs", { planID: "plan1" }]]);
});

test("the history is of the syncs that did something, or says that none did", async () => {
  const { press } = await drawn();
  await press("synced", "See its history");
  assert.match(dialog().textContent, /History of git\.example\.com\/acme\/synced\.git.*A push, yesterday.*Moved 2 refs\..*Synced/);
  dialog().close();
  answers[listPath + "/paused/syncs"] = { syncs: [] };
  await press("paused", "See its history");
  assert.match(dialog().textContent, /Nothing yet\. No sync of it did or found anything\./);
});

// adding opens the dialog that adds a mirror, and answers its parts: shows, the names of the fields it shows, action, its button's
// words, and fill, which fills its fields by their names, as a person would.
async function adding(...lacked) {
  const { card, failures } = await drawn(...lacked);
  buttonOf(card, "New mirror").click();
  await passed();
  assert.deepEqual(failures, []);
  const fields = () => dialog().querySelectorAll("input, select, textarea");
  const fill = (values) => fields().filter((el) => el.getAttribute("name") in values).forEach((el) => {
    const value = values[el.getAttribute("name")];
    if (el.getAttribute("type") === "radio") {
      el.checked = el.getAttribute("value") === value;
      return el.checked && el.dispatchEvent({ type: "change" });
    }
    Object.assign(el, { value, validity: { valid: true } });
    el.dispatchEvent({ type: "input" });
  });
  return { fill, shows: () => [...new Set(fields().filter((el) => !el.closest("[hidden]")).map((el) => el.getAttribute("name")))], action: () => dialog().querySelector("[type=submit]").textContent,
    submit: async () => { dialog().querySelector("form").dispatchEvent({ type: "submit", preventDefault() {} }); await passed(); } };
}

test("a mirror on any host signs in with a secret, and over SSH takes the host's key", async () => {
  const { fill, shows, action, submit } = await adding();
  assert.deepEqual([shows(), action()], [["url", "username", "secretID", "onDrift", "visibility"], "Add mirror"]);
  fill({ url: "ssh://git@codeberg.org/acme/web.git" });
  assert.deepEqual(shows(), ["url", "username", "secretID", "sshHostKey", "onDrift", "visibility"]);
  assert.match(dialog().textContent, /Private key/);
  fill({ secretID: "s2", sshHostKey: " ssh-ed25519 AAAA\n", onDrift: "pause", visibility: "public" });
  await submit();
  assert.deepEqual(sent, [["POST", listPath, { url: "ssh://git@codeberg.org/acme/web.git", visibility: "public", onDrift: "pause", secretID: "s2", sshHostKey: "ssh-ed25519 AAAA" }]]);
});

test("someone who may not publish the repository isn't asked who reads the remote, which is private", async () => {
  const { fill, shows, submit } = await adding("repo.manage");
  assert.deepEqual(shows(), ["url", "username", "secretID", "onDrift"]);
  fill({ url: "https://git.example.com/acme/new.git", username: "noa", secretID: "s1" });
  await submit();
  assert.deepEqual(sent, [["POST", listPath, { url: "https://git.example.com/acme/new.git", visibility: "private", onDrift: "repair", username: "noa", secretID: "s1" }]]);
});

test("a mirror on GitHub goes through GitHub's App, unless a token is picked", async () => {
  const connection = { host: "github", repository: "acme/copy", installed: false, connectURL: "https://github.com/apps/cobranch/installations/new?state=x" };
  answers[path + "/mirror-connection"] = connection;
  const { fill, shows, action, submit } = await adding(), url = "https://github.com/acme/copy.git";
  fill({ url });
  await new Promise((resolve) => setTimeout(resolve, 350));
  assert.deepEqual([shows(), action()], [["url", "means", "onDrift", "actionsEnabled", "visibility"], "Continue on GitHub"]);
  assert.match(dialog().textContent, /GitHub asks first.*Install Cobranch’s App on acme\/copy there\./);
  fill({ means: "token" });
  assert.deepEqual([shows(), action()], [["url", "means", "username", "secretID", "onDrift", "visibility"], "Add mirror"]);
  fill({ means: "app", actionsEnabled: "true" });
  await submit();
  const [[key, pending]] = [...kept];
  assert.match(key, /^cobranch\.mirror\./);
  assert.deepEqual(JSON.parse(pending), { repository: { org: { slug: "acme", name: "Acme" }, slug: "web" }, github: "acme/copy", mirror: { url, visibility: "private", onDrift: "repair", actionsEnabled: true } });
  assert.deepEqual([went, sent], [[connection.connectURL], []]);
});

test("a mirror on GitHub that is added before the dialog knows it goes through GitHub too", async () => {
  answers[path + "/mirror-connection"] = { host: "github", repository: "acme/copy", installed: true, connectURL: "https://github.com/login/oauth/authorize?state=x" };
  const { fill, submit } = await adding();
  fill({ url: "https://github.com/acme/copy.git" });
  await submit();
  assert.deepEqual([went, sent], [["https://github.com/login/oauth/authorize?state=x"], []]);
});

test("the page that GitHub sends back to adds the mirror it kept, or says why not", async (t) => {
  const pending = { repository: { org: { slug: "acme", name: "Acme" }, slug: "web" }, github: "acme/copy", mirror: { url: "https://github.com/acme/copy.git", visibility: "private", onDrift: "repair" } };
  const page = document.createElement("main");
  const back = async (query) => {
    kept.set("cobranch.mirror.S", JSON.stringify(pending));
    globalThis.location = Object.assign(new URL("https://cobranch.test/connect/github?" + query), { assign: (url) => went.push(url) });
    const trail = crumbs({ rest: ["github"] }).map((crumb) => crumb.label);
    await showConnect({ main: page, rest: ["github"] });
    return [trail, page.querySelector("h1").textContent, page.querySelectorAll("button").map((el) => el.textContent)];
  };
  const trail = ["Acme", "web", "Settings", "New mirror"], both = ["Try again on GitHub", "Back to Mirrors"], title = "github.com/acme/copy isn’t a mirror yet. ";
  await t.test("with a code", async () => {
    await back("state=S&code=C");
    assert.deepEqual([sent, kept.size], [[["POST", listPath, { ...pending.mirror, host: "github", githubCode: "C" }]], 0]);
  });
  await t.test("without the person's consent", async () => assert.deepEqual(await back("state=S&error=access_denied"), [trail, title + "You didn’t authorize Cobranch’s App, so GitHub didn’t say whether you administer acme/copy.", both]));
  await t.test("once its owners were asked", async () => assert.deepEqual(await back("state=S&setup_action=request"), [trail, title + "GitHub asked the owners of acme to install Cobranch’s App, which you may not install there. Once one of them does, try again.", both]));
  await t.test("refused, with another try only where one may help", async () => {
    statuses[listPath] = 409;
    problemCodes[listPath] = "mirror.github_not_admin";
    assert.deepEqual(await back("state=S&code=C"), [trail, title + "Refused", both]);
    problemCodes[listPath] = "mirror.exists";
    assert.deepEqual(await back("state=S&code=C"), [trail, title + "Refused", ["Back to Mirrors"]]);
  });
  await t.test("with a state that this tab didn't hand out", async () => assert.deepEqual(await back("state=X&code=C"), [["GitHub"], "Cobranch’s GitHub App is installed. Nothing here waited for it. A mirror starts from a repository’s settings, under Mirrors.", []]));
});
