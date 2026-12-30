// Tests of an organization's Settings · API keys (pages/org/settings/api-keys.js): what each key's row offers next, to
// whoever manages roles too and to whoever doesn't; what making, rotating, revoking and deleting a key send, and that a new
// secret is shown until its reader says they copied it; and the filter of a long list. What a row says of its key is in
// settingsentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { answers, change, sent, settled } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/api-keys");
const { closeMenu } = await import("../public/assets/lib/menu.js");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig, setRoles } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/org/settings/api-keys.js");

setConfig({ restURL: "" });
const acme = { id: "o1", slug: "acme", name: "Acme" }, path = "/orgs/acme/api-keys";
const member = { id: "r2", name: "Member", description: "Sees the organization." }, merger = { id: "r3", name: "Release manager", description: "Merges and delivers" };
setRoles([member, merger]);
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T12:00:00Z") });
const createdAt = "2026-08-31T12:00:00Z", lastUsedAt = "2026-12-29T10:00:00Z", past = "2026-12-14T12:00:00Z";
const secret = (hint, more) => ({ id: "s-" + hint, hint, createdAt, lastUsedAt, ...more });
const key = (name, roles, ...secrets) => ({ id: name, name, createdAt, roles, secrets });
const exporter = key("export", [member], secret("4f2c")), rotated = key("sync", [member, merger], secret("81d0"), secret("c7e5"));
const ended = key("sale", [member], secret("22c8", { expiresAt: past })), revoked = key("till", [member], secret("9d34", { revokedAt: past }));
// givenUntil is the secret of a key just made or rotated, which ends at expiresAt, as the API answers it that once.
const givenUntil = (expiresAt) => ({ apiKey: key("export", [member, merger], secret("4f2c"), secret("77aa", { expiresAt })), secret: "cbk_new" });
beforeEach(() => {
  sent.length = 0;
  answers[path] = { apiKeys: [ended, exporter, revoked, rotated], ...givenUntil("2027-12-29T12:00:00Z") };
});

// keys draws the page for a viewer who manages keys and, unless grants is false, roles too.
async function keys({ grants = true } = {}) {
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await show({ org: acme, main, can: (permission) => permission !== "org.grants.manage" || grants });
  const button = (name) => main.querySelectorAll("button").find((el) => (el.getAttribute("aria-label") ?? el.textContent).startsWith(name));
  return { main, rows: () => main.querySelectorAll(".list-row"), button };
}
const says = (row) => [row.querySelector(".list-row-title").textContent, ...row.querySelector(".list-row-ends").children.slice(0, -1).map((el) => el.textContent)];
const items = () => document.body.querySelectorAll(".menu-item");
function menuOf(button) {
  closeMenu();
  button.click();
  return items().map((item) => [item.querySelector(".menu-item-words").textContent, item.querySelector(".menu-item-why")?.textContent ?? null]);
}
const pick = (words) => items().find((item) => item.querySelector(".menu-item-words").textContent === words).click();
const changes = () => sent.map(([method, sentPath, body]) => [method, sentPath.replace(path, ""), body]);
const opened = () => document.querySelector("dialog");
const wordsOf = (dialog) => [dialog.querySelector(".dialog-title").textContent, ...dialog.querySelectorAll(".dialog-body p").map((el) => el.textContent)];
const drawnAgain = async () => { for (let i = 0; i < 6; i++) await settled(); };
const confirm = () => { opened().querySelector("form").dispatchEvent({ type: "submit" }); return drawnAgain(); };

test("a key's row offers what is next for it, the keys that work first", async (t) => {
  const menus = [["export", [["Revoke …4f2c", null]]], ["sync", [["Rotate", "Two secrets already work: revoke …81d0 first."], ["Revoke …c7e5", null]]], ["sale", [["Delete the key", null]]], ["till", [["Delete the key", null]]]];
  for (const [name, grants, valueCount] of [["to whoever manages roles too", true, 2], ["to whoever doesn't", false, 0]]) {
    await t.test(name, async () => {
      const { main, rows, button } = await keys({ grants });
      assert.deepEqual(rows().map(says), [["export", "Member", "Rotate"], ["sync", "Member, Release manager", "Revoke …81d0"], ["sale", "Expired"], ["till", "Revoked"]]);
      assert.equal(main.querySelectorAll(".list-row-ends > .button-value").length, valueCount, "the roles that a menu changes");
      for (const [key, want] of menus) assert.deepEqual(menuOf(button("More for " + key)), want);
    });
  }
});

test("without a key, the page says what one is for", async () => {
  answers[path] = { apiKeys: [] };
  const { main } = await keys();
  assert.equal(main.querySelector(".status-sentence").textContent, "No API keys yet. Make one for a script that calls Acme’s API as itself.");
});

test("a new secret is shown until its reader says they copied it, over the page drawn again", async (t) => {
  const cases = [
    { name: "a new key's", open: ({ button }) => button("New key").click(), title: "New API key", want: ["POST", "", { name: "export", roleIDs: ["r3"] }], shown: "export is ready", ends: "Ends Dec 29, 2027.",
      fill(dialog) { dialog.querySelector("input[name=name]").value = "export"; dialog.querySelectorAll("input[type=checkbox]").at(-1).checked = true; } },
    { name: "a rotated key's, which never ends", open: ({ button }) => button("Rotate").click(), title: "Rotate export", want: ["POST", "/export/secrets", { neverExpires: true }], shown: "export has a new secret", ends: "It never ends.",
      fill(dialog) { dialog.querySelector("select").value = "never"; } },
  ];
  answers[path + "/export/secrets"] = givenUntil(undefined);
  for (const { name, open, title, fill, want, shown, ends } of cases) {
    await t.test(name, async () => {
      sent.length = 0;
      const drawn = await keys(), card = drawn.main.querySelector(".card");
      open(drawn);
      assert.equal(wordsOf(opened())[0], title);
      fill(opened());
      await confirm();
      assert.deepEqual(changes(), [want]);
      assert.deepEqual(wordsOf(opened()), [shown, "Copy its secret now. Cobranch keeps only a hash of it, so nobody sees it again.", "Roles: Member and Release manager. " + ends + " Scripts send it as a Bearer token."]);
      assert.ok(opened().textContent.includes("cbk_new"));
      assert.notEqual(drawn.main.querySelector(".card"), card);
      opened().querySelectorAll("button").at(-1).click();
      assert.equal(opened(), null);
    });
  }
});

test("a new secret is shown also when the dialog that asked for it was closed first", async () => {
  const { button } = await keys();
  button("New key").click();
  opened().querySelector("input[name=name]").value = "export";
  opened().querySelector("form").dispatchEvent({ type: "submit" });
  opened().close();
  assert.equal(opened(), null, "the API didn't answer yet");
  await drawnAgain();
  assert.equal(wordsOf(opened())[0], "export is ready");
  assert.ok(opened().textContent.includes("cbk_new"));
  opened().close();
});

test("a key's secret ends when its maker says", async (t) => {
  const cases = [
    { name: "as the API has it when nothing is said", choice: "365", ends: {} },
    { name: "in 30 days", choice: "30", ends: { expiresAt: "2027-01-28T12:00:00.000Z" } },
    { name: "in 90 days", choice: "90", ends: { expiresAt: "2027-03-29T12:00:00.000Z" } },
    { name: "never", choice: "never", ends: { neverExpires: true } },
    { name: "as a day begins where they are", choice: "date", day: "2027-02-01", ends: { expiresAt: new Date(2027, 1, 1).toISOString() } },
  ];
  for (const { name, choice, day, ends } of cases) {
    await t.test(name, async () => {
      sent.length = 0;
      const { button } = await keys();
      button("New key").click();
      const pickEnd = opened().querySelector("select"), date = opened().querySelector("input[type=date]");
      assert.deepEqual([pickEnd.value, date.hidden, date.getAttribute("min")], ["365", true, "2026-12-30"]);
      pickEnd.value = choice;
      pickEnd.dispatchEvent({ type: "change" });
      assert.deepEqual([date.hidden, date.required], [!day, !!day]);
      if (day) date.value = day;
      await confirm();
      assert.deepEqual(changes(), [["POST", "", { name: "", roleIDs: [], ...ends }]]);
      opened().close();
    });
  }
});

test("a key that is not made shows no secret", async () => {
  const { button } = await keys();
  button("New key").click();
  opened().close();
  await drawnAgain();
  assert.deepEqual([opened(), changes()], [null, []]);
});

test("revoking and deleting say what stops, then send it", async (t) => {
  const cases = [
    { name: "the old secret of two", open: ({ button }) => button("Revoke …81d0").click(), said: ["Revoke …81d0?", "Scripts that still use …81d0 of sync stop working at once. Those on …c7e5 carry on."], want: ["DELETE", "/sync/secrets/s-81d0", undefined] },
    { name: "the new one", menu: "More for sync", item: "Revoke …c7e5", said: ["Revoke …c7e5?", "Scripts that still use …c7e5 of sync stop working at once. Those on …81d0 carry on."], want: ["DELETE", "/sync/secrets/s-c7e5", undefined] },
    { name: "the only one", menu: "More for export", item: "Revoke …4f2c", said: ["Revoke …4f2c?", "It is the only secret of export that works: every script that signs in with the key stops working at once."], want: ["DELETE", "/export/secrets/s-4f2c", undefined] },
    { name: "a key that ended", menu: "More for sale", item: "Delete the key", said: ["Delete sale?", "No secret of it works any more. Deleting it takes it off this list for good."], want: ["DELETE", "/sale", undefined] },
  ];
  for (const { name, open, menu, item, said, want } of cases) {
    await t.test(name, async () => {
      sent.length = 0;
      answers[path + want[1]] = {};
      const drawn = await keys(), card = drawn.main.querySelector(".card");
      if (open) open(drawn);
      else { menuOf(drawn.button(menu)); pick(item); }
      assert.deepEqual(wordsOf(opened()), said);
      await confirm();
      assert.deepEqual([changes(), opened()], [[want], null]);
      assert.notEqual(drawn.main.querySelector(".card"), card);
    });
  }
});

test("a key's roles are changed from its row, and it keeps one", async () => {
  Object.assign(answers, { [path + "/export/roles"]: {}, [path + "/export/roles/r2"]: {} });
  const { button } = await keys();
  assert.deepEqual(menuOf(button("Member")).map(([, why]) => !!why), [true, false]);
  pick("Release manager");
  pick("Member");
  document.body.dispatchEvent({ type: "pointerdown" });
  await drawnAgain();
  assert.deepEqual(changes(), [["POST", "/export/roles", { roleID: "r3" }], ["DELETE", "/export/roles/r2", undefined]]);
});

test("the page follows its keys", async () => {
  await keys();
  await settled();
  assert.equal(change(path), true);
});

test("a list too long to read at a glance has a filter, by name", async () => {
  const list = (count) => ({ apiKeys: Array.from({ length: count }, (_, i) => ({ ...exporter, id: "k" + i, name: "Key-" + i })) });
  answers[path] = list(9);
  assert.equal((await keys()).main.querySelector("input[type=search]"), null);
  answers[path] = list(10);
  const { main, rows } = await keys();
  const search = main.querySelector("input[type=search]"), none = main.querySelector(".status-sentence");
  const find = (words) => { search.value = words; search.dispatchEvent({ type: "input" }); return [rows().filter((row) => !row.hidden).length, none.hidden]; };
  assert.deepEqual([find("key-3"), find("other")], [[1, true], [0, false]]);
});
