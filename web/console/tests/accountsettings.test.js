// Tests of the viewer's own settings (pages/settings.js and pages/settings/): that each part has an address, and says why when
// it can't be read; what each change there sends; and that what is refused says so and leaves things as they were. What a row
// says is in accountsentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, sent, settled, statuses, problemCodes } from "./support/shell.js";

process.env.TZ = "UTC";
globalThis.location = new URL("https://cobranch.test/settings");
const { tabPages } = await import("../public/assets/lib/assets.js");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { h } = await import("../public/assets/lib/dom.js");
const state = await import("../public/assets/lib/state.js");
const { default: show, crumbs, view } = await import("../public/assets/pages/settings.js");
const { setTheme, theme } = await import("../public/assets/lib/theme.js");
const parts = ["index", "preferences", "ssh-keys", "tokens", "connected-apps", "artifacts", "sessions"];
tabPages.set("settings", new Map(await Promise.all(parts.map(async (part) => [part === "index" ? "" : part, await import(`../public/assets/pages/settings/${part}.js`)]))));

state.setConfig({ restURL: "" });
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-30T12:00:00Z") });
const acme = { id: "o1", slug: "acme", name: "Acme" }, createdAt = "2026-12-01T12:00:00Z";
const permissions = [["org.read", "Read the organization"], ["repo.read", "Read code"], ["repo.push", "Push and create branches"]].map(([id, label]) => ({ id, label, group: "Repositories" }));
const chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const session = (id, more) => ({ id, userAgent: chrome, ip: "203.0.113.7", createdAt, lastSeenAt: createdAt, expiresAt: "2027-01-11T12:00:00Z", current: false, ...more });
beforeEach(() => {
  sent.length = 0;
  document.querySelectorAll("dialog").forEach((dialog) => dialog.remove());
  for (const refusals of [statuses, problemCodes]) for (const path of Object.keys(refusals)) delete refusals[path];
  state.setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [{ email: "noa@acme.test" }], version: 4, preferences: { theme: "system" } });
  state.setOrgs([acme]);
  Object.assign(answers, {
    "/me/ssh-keys": { sshKeys: [{ id: "k1", name: "Laptop", publicKey: "ssh-ed25519 AAAA", fingerprint: "SHA256:9fQ2mV", createdAt }] },
    "/me/tokens": { tokens: [{ id: "t1", name: "sync", hint: "c41k", permissions: ["repo.read"], createdAt, expiresAt: "2027-03-28T12:00:00Z", version: 3 }], token: { name: "git", expiresAt: "2027-01-29T12:00:00Z" }, secret: "cbt_new" },
    "/me/connected-apps": { connectedApps: [{ id: "a1", app: { id: "https://claude.ai/app", name: "Claude" }, redirectURI: "https://claude.ai/cb", access: "write", createdAt }] },
    "/me/artifact-access": { grants: [{ principalID: "u2", kind: "user", displayName: "Dan Cohen", username: "dan", role: "viewer" }] },
    "/me/sessions": { sessions: [session("s2", { ip: "203.0.113.90" }), session("s1", { current: true })] },
    "/orgs/acme/members": { members: [{ userID: "u1", displayName: "Noa Levi" }, { userID: "u2", displayName: "Dan Cohen" }, { userID: "u3", displayName: "Avi Bar" }] },
    "/orgs/acme/agents": { agents: [{ id: "g1", name: "Pip", username: "pip" }, { id: "g2", name: "Old", username: "old", retiredAt: createdAt }] },
    "/permissions": { labels: permissions, permissions: permissions.map(({ id }) => id) }, "/me": {}, "/usernames/dan": { username: "dan", taken: true },
    "/me/tokens/t1": {}, "/me/ssh-keys/k1": {}, "/me/connected-apps/a1": {}, "/me/artifact-access/u2": {}, "/me/sessions/s2": {},
  });
});

// open draws the viewer's settings at part.
async function open(part) {
  const main = h("main", { class: "page" }), rest = part ? [part] : [];
  document.body.replaceChildren(main);
  await show({ main, rest, org: acme });
  await settled();
  const button = (name) => main.querySelectorAll("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent).startsWith(name));
  return { main, button, rows: () => main.querySelectorAll(".settings-card .list-row"), card: () => main.querySelector(".settings-card") };
}
const drawnAgain = async () => { for (let i = 0; i < 8; i++) await settled(); };
const dialog = () => document.querySelector("dialog");
const confirm = () => { dialog().querySelector("form").dispatchEvent({ type: "submit" }); return drawnAgain(); };
const pick = (words) => document.body.querySelectorAll(".menu-item").find((item) => item.textContent.includes(words)).click();
function pickOf(button, words) {
  closeMenu();
  button.click();
  pick(words);
}

test("a list that can't be read leaves the other parts as they are", async () => {
  statuses["/me/connected-apps"] = 500;
  const { main, rows } = await open("tokens");
  assert.deepEqual([main.querySelector("h1").textContent, rows().length], ["Your settings. How they stand couldn’t be read.", 1]);
  await assert.rejects(open("connected-apps"));
});

test("each part shows at an address of its own, its tile chosen, and counts its views by its name", async (t) => {
  const cases = [["profile", "Profile", "Profile"], ["preferences", "Preferences", "Preferences"], ["ssh-keys", "SSH keys", "SSH keys"], ["tokens", "Tokens", "Tokens"], ["connected-apps", "Connected apps", "Connected apps"], ["artifacts", "Your artifacts", "Your artifacts"], ["sessions", "Sessions", "Where you are signed in"]];
  for (const [part, words, title] of cases) {
    await t.test(part, async () => {
      const { main, card } = await open(part), chosen = main.querySelectorAll(".settings-tile").filter((tile) => tile.getAttribute("aria-current") === "page");
      assert.deepEqual([chosen.map((tile) => tile.getAttribute("href")), card().querySelector("h2").textContent], [["/settings/" + part], title]);
      assert.deepEqual(crumbs({ rest: [part] }).map(({ label }) => label), ["Your settings", words]);
      assert.equal(view([part]), ["profile", "preferences"].includes(part) ? "settings" : "settings." + part);
    });
  }
  const { main } = await open();
  assert.deepEqual([main.querySelector("h1").textContent, main.querySelector(".settings-card h2").textContent, crumbs({ rest: [] }).length, view([])], ["You are signed in on 2 devices. Nothing here needs you.", "Profile", 1, "settings"]);
});

test("the username changes from the version read, and says why it can't", async (t) => {
  const cases = [
    { name: "one that is free", typed: "noa-l", want: [["PATCH", "/me", { username: "noa-l" }]], username: "noa-l" },
    { name: "one typed in capitals", typed: "Noa-L", want: [["PATCH", "/me", { username: "noa-l" }]], username: "noa-l" },
    { name: "their own in capitals, which changes nothing", typed: "NOA", want: [], username: "noa" },
    { name: "one of the wrong shape, which nobody is asked for", typed: "noa l", want: [], error: "Lower case letters and digits, joined by single hyphens, 39 at most." },
    { name: "one that somebody took meanwhile", typed: "dan", refusal: [409, "username.taken"], want: [["PATCH", "/me", { username: "dan" }]], error: "Someone has it." },
  ];
  for (const { name, typed, refusal, want, username, error } of cases) {
    await t.test(name, async () => {
      sent.length = 0;
      state.setMe({ ...state.me, username: "noa" });
      answers["/me"] = { ...state.me, username: typed.toLowerCase() };
      if (refusal) [statuses["/me"], problemCodes["/me"]] = refusal;
      const { main, button } = await open("profile");
      button("Username").click();
      const panel = document.querySelector(".popover");
      panel.querySelector("input").value = typed;
      panel.querySelector("form").dispatchEvent({ type: "submit" });
      await drawnAgain();
      assert.deepEqual([sent, state.me.username], [want, username ?? "noa"]);
      if (error) assert.ok(panel.textContent.includes(error), panel.textContent);
      else assert.deepEqual([button("Username").textContent, main.querySelector(".settings-tile-note").textContent], [username + ".", "Known as " + username]);
      closeMenu();
    });
  }
});

test("who is in no organization is told how to be in one", async () => {
  state.setOrgs([]);
  const { card } = await open("profile");
  assert.match(card().textContent, /You are in no organization yet\. An invitation shows on Today, or you can create one\./);
});

test("the theme is kept with the viewer, and one that couldn't be is said and tried again", async () => {
  statuses["/me/preferences"] = 503;
  const { main, button, card } = await open("preferences");
  pickOf(button("Theme"), "Dark");
  await drawnAgain();
  assert.match(card().textContent, /Your theme isn’t kept with you.*It stays dark in this browser: choose it again to try once more\./);
  assert.match(card().textContent, /Cobranch is dark, whatever your device is\./);
  assert.deepEqual([theme(), main.querySelectorAll(".settings-tile-note")[1].textContent, sent.length], ["dark", "Dark", 1]);
  delete statuses["/me/preferences"];
  answers["/me/preferences"] = { theme: "dark" };
  pickOf(button("Theme"), "Dark");
  await drawnAgain();
  assert.deepEqual([sent.length, card().querySelectorAll(".notice").filter((notice) => !notice.closest("[hidden]")).length], [2, 0]);
});

test("a theme chosen under the viewer's picture shows in its tile, whichever part is open", async () => {
  answers["/me/preferences"] = { theme: "light" };
  const { main } = await open("tokens");
  await setTheme("light");
  assert.equal(main.querySelectorAll(".settings-tile-note")[1].textContent, "Light");
});

test("a key, a token, an app and a grant go only once their question is answered", async (t) => {
  const cases = [
    { part: "ssh-keys", more: "More for Laptop", item: "Delete it", title: "Delete Laptop?", want: ["DELETE", "/me/ssh-keys/k1"], list: "sshKeys" },
    { part: "tokens", more: "More for sync", item: "Revoke it", title: "Revoke sync?", want: ["DELETE", "/me/tokens/t1"], list: "tokens" },
    { part: "connected-apps", more: "End Claude", title: "End Claude’s access?", want: ["DELETE", "/me/connected-apps/a1"], list: "connectedApps" },
    { part: "artifacts", more: "More for Dan Cohen", item: "Stop sharing", title: "Stop sharing with Dan Cohen?", want: ["DELETE", "/me/artifact-access/u2"], list: "grants" },
  ];
  for (const { part, more, item, title, want, list } of cases) {
    await t.test(part, async () => {
      sent.length = 0;
      const { button, rows, card } = await open(part);
      if (item) pickOf(button(more), item);
      else button(more).click();
      assert.deepEqual([dialog().querySelector(".dialog-title").textContent, sent], [title, []]);
      answers["/me/" + (part === "artifacts" ? "artifact-access" : part)] = { [list]: [] };
      await confirm();
      assert.deepEqual([sent.map(([method, path]) => [method, path]), rows().length, !!card().querySelector(".status-sentence")], [[want], 0, true]);
    });
  }
});

test("an SSH key is added by its line, and named by its own comment unless the viewer names it", async () => {
  const { button } = await open("ssh-keys");
  button("Add a key").click();
  dialog().querySelector("textarea").value = " ssh-ed25519 AAAA noa@laptop\n";
  await confirm();
  assert.deepEqual([sent, dialog()], [[["POST", "/me/ssh-keys", { name: "", publicKey: "ssh-ed25519 AAAA noa@laptop" }]], null]);
  sent.length = 0;
  button("Add a key").click();
  dialog().querySelector("textarea").value = " \n";
  await confirm();
  assert.deepEqual([sent, dialog().querySelector(".notice").textContent], [[], "Paste a public key."]);
});

// tick has the box of each permission of toggled in the dialog say the other of the two.
const tick = (toggled) => dialog().querySelectorAll("input[type=checkbox]").filter((box) => toggled.includes(box.value)).forEach((box) => { box.checked = !box.checked; });

test("a new token starts with what Git needs, ends when its maker says, and is shown once", async (t) => {
  const cases = [
    { name: "as it opens", want: { name: "git", permissions: ["repo.read", "repo.push"] } },
    { name: "reading alone, for a week", toggled: ["repo.push"], ends: "7", want: { name: "git", permissions: ["repo.read"], expiresAt: "2027-01-06T12:00:00.000Z" } },
    { name: "with a blank name", named: "  ", error: "Give the token a name." },
    { name: "with nothing picked", toggled: ["repo.push", "repo.read"], error: "Pick at least one permission for the token." },
  ];
  for (const { name, named = "git", toggled = [], ends, want, error } of cases) {
    await t.test(name, async () => {
      sent.length = 0;
      const { button } = await open("tokens");
      button("New token").click();
      dialog().querySelector("input[name=name]").value = named;
      if (ends) dialog().querySelector("select").value = ends;
      tick(toggled);
      await confirm();
      assert.deepEqual(sent, want ? [["POST", "/me/tokens", want]] : []);
      if (error) assert.equal(dialog().querySelector(".notice").textContent, error);
      else assert.deepEqual([dialog().querySelector(".dialog-title").textContent, dialog().textContent.includes("cbt_new"), dialog().textContent.includes("It ends on Jan 29, 2027.")], ["git", true, true]);
      dialog().close();
    });
  }
});

test("what a token may do changes from the version read, or its dialog says why not", async (t) => {
  const asksHeaders = globalThis.fetch;
  let version = null;
  globalThis.fetch = (url, options = {}) => { if (options.method === "PATCH") version = options.headers["If-Match"]; return asksHeaders(url, options); };
  t.after(() => { globalThis.fetch = asksHeaders; });
  const cases = [
    { name: "one more", held: ["repo.read"], toggled: ["repo.push"], want: ["repo.read", "repo.push"] },
    { name: "one fewer", held: ["repo.push", "repo.read"], toggled: ["repo.push"], want: ["repo.read"] },
    { name: "one held that the list lacks is kept", held: ["orgs.create", "repo.read"], toggled: ["org.read"], want: ["org.read", "repo.read", "orgs.create"] },
    { name: "none left", held: ["repo.read"], toggled: ["repo.read"], error: "Pick at least one permission for the token." },
    { name: "changed meanwhile", held: ["repo.read"], toggled: ["repo.push"], status: 412, want: ["repo.read", "repo.push"], error: "Refused" },
  ];
  for (const { name, held, toggled, status, want, error } of cases) {
    await t.test(name, async () => {
      sent.length = 0;
      version = null;
      answers["/me/tokens"].tokens[0].permissions = held;
      if (status) statuses["/me/tokens/t1"] = status;
      const { button } = await open("tokens");
      pickOf(button("More for sync"), "Change what");
      assert.deepEqual(dialog().querySelectorAll("input[type=checkbox]").filter((box) => box.checked).map((box) => box.value).sort(), held.toSorted(), "it starts from what the token does");
      tick(toggled);
      await confirm();
      assert.deepEqual([sent, version], want ? [[["PATCH", "/me/tokens/t1", { permissions: want }]], '"3"'] : [[], null]);
      if (error) assert.equal(dialog().querySelector(".notice").textContent, error);
      else assert.equal(dialog(), null);
      dialog()?.close();
    });
  }
});

test("all the viewer's artifacts are shared with whoever isn't there yet, and what somebody sees changes in their row", async () => {
  const { button, main } = await open("artifacts");
  pickOf(button("Reads them"), "Lists them");
  await drawnAgain();
  main.querySelectorAll("button").find((el) => el.textContent === "Share them all").click();
  await drawnAgain();
  const [who, role] = dialog().querySelectorAll("select");
  assert.deepEqual(who.querySelectorAll("option").map((option) => option.textContent), ["Pick someone", "Avi Bar", "Pip, of Acme"]);
  who.value = "g1";
  role.value = "lister";
  await confirm();
  assert.deepEqual(sent, [["POST", "/me/artifact-access", { principalID: "u2", role: "lister" }], ["POST", "/me/artifact-access", { principalID: "g1", role: "lister" }]]);
});

test("sharing them all says so where nobody is left to share with, or nobody known", async (t) => {
  const cases = [
    { name: "nobody is left", want: "Nobody in your organizations is left to share them with." },
    { name: "a list couldn't be read", refused: "/orgs/acme/agents", want: "Who is in your organizations couldn’t all be read, and nobody else is left to share them with." },
  ];
  for (const { name, refused, want } of cases) {
    await t.test(name, async () => {
      Object.assign(answers, { "/orgs/acme/members": { members: [{ userID: "u2", displayName: "Dan Cohen" }] }, "/orgs/acme/agents": { agents: [] } });
      if (refused) statuses[refused] = 403;
      const { button, main } = await open("artifacts");
      button("Share them all").click();
      await drawnAgain();
      if (refused) delete statuses[refused];
      assert.equal(dialog(), null);
      assert.ok(main.textContent.includes(want), main.textContent);
    });
  }
});

test("whoever sees the viewer's artifacts is said to have left only where every organization's lists say so", async (t) => {
  const cases = [
    { name: "in an organization of the viewer's", want: "In Acme" },
    { name: "in none any more", members: [], want: "In no organization of yours any more" },
    { name: "in none that could be read, as its members couldn't be", members: [], refused: "/orgs/acme/members", want: undefined },
    { name: "in none of those read, as the agents couldn't be", members: [], refused: "/orgs/acme/agents", want: undefined },
  ];
  for (const { name, members, refused, want } of cases) {
    await t.test(name, async () => {
      if (members) answers["/orgs/acme/members"] = { members };
      if (refused) statuses[refused] = 403;
      const { rows } = await open("artifacts");
      if (refused) delete statuses[refused];
      assert.equal(rows()[0].querySelector(".list-row-meta")?.textContent, want);
    });
  }
});

test("the browser in use shows first and stays; another is signed out at once, or says why it isn't", async () => {
  statuses["/me/sessions/s2"] = 500;
  const { main, button, rows } = await open("sessions");
  assert.deepEqual(rows().map((row) => row.querySelector(".list-row-ends").children.length), [1, 2]);
  assert.ok(rows()[0].textContent.includes("This one"));
  button("End the session").click();
  await drawnAgain();
  assert.deepEqual([rows().length, main.querySelector(".notice").textContent.includes("Refused")], [2, true]);
  delete statuses["/me/sessions/s2"];
  answers["/me/sessions"].sessions.shift();
  button("End the session").click();
  await drawnAgain();
  assert.deepEqual([sent.map(([method, path]) => method + " " + path), rows().length], [["DELETE /me/sessions/s2", "DELETE /me/sessions/s2"], 1]);
});
