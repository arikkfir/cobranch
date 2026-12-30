// Tests of an organization's Settings · Connected apps (pages/org/settings/connected-apps.js): that the connections to an
// app are one row, told by the address of its own document; who its menu says let it act, and how; and the filter of a long
// list. What a row says an app does is in settingsentences.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { answers, change, sent, settled } from "./support/shell.js";

globalThis.location = new URL("https://cobranch.test/acme/settings/connected-apps");
const { h } = await import("../public/assets/lib/dom.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const { default: show } = await import("../public/assets/pages/org/settings/connected-apps.js");

setConfig({ restURL: "" });
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-29T12:00:00Z") });
const acme = { id: "o1", slug: "acme", name: "Acme" }, path = "/orgs/acme/connected-apps";
const assistant = { id: "https://assistant.example/client.json", name: "Assistant" }, copy = { id: "https://copy.example/client.json", name: "Assistant" };
const createdAt = "2026-11-19T12:00:00Z", local = "http://localhost:4141/callback", web = "https://copy.example/callback";
const noa = { id: "u1", displayName: "Noa Levi" }, dan = { id: "u2", displayName: "Dan Cohen" };
const connections = [
  { id: "c1", app: assistant, person: noa, access: "write", redirectURI: local, createdAt, lastUsedAt: "2026-12-29T10:00:00Z" },
  { id: "c2", app: copy, person: dan, access: "read", redirectURI: web, createdAt, organizationIDs: ["o1"] },
  { id: "c3", app: assistant, access: "read", redirectURI: web, createdAt, organizationIDs: ["o1", "o9"], lastUsedAt: "2026-12-29T11:00:00Z" },
];

// apps draws the page of these connections.
async function apps(connectedApps) {
  answers[path] = { connectedApps };
  const main = h("main", { class: "page" });
  document.body.replaceChildren(main);
  await show({ org: acme, main });
  return { main, rows: () => main.querySelectorAll(".list-row") };
}
const textOf = (row) => [".list-row-title", ".list-row-meta"].map((part) => row.querySelector(part).textContent);

test("an app is one row, however many let it act, and apps of one name are told by their address", async () => {
  const { rows } = await apps(connections);
  assert.deepEqual(rows().map((row) => [...textOf(row), row.querySelector(".list-row-ends").firstElementChild.textContent]), [
    ["Assistant", "assistant.example · reads and writes as one of them, reads as one · last acted 1 hour ago", "2 members"],
    ["Assistant", "copy.example · reads as Dan Cohen · never acted", "1 member"]]);
});

test("its menu says who let it act, what it may do and where", async () => {
  const { rows } = await apps(connections);
  rows()[0].querySelector("button").click();
  document.body.querySelector(".menu-item").click();
  const dialog = document.querySelector("dialog");
  assert.equal(dialog.querySelector(".dialog-title").textContent, "Assistant");
  assert.deepEqual(dialog.querySelectorAll(".list-row").map(textOf), [
    ["Noa Levi", "Read and write · All organizations · on their computer · since Nov 19, 2026 · last acted 2 hours ago"],
    ["Someone since gone", "Read only · 2 organizations · since Nov 19, 2026 · last acted 1 hour ago"]]);
  dialog.close();
  assert.deepEqual(sent, []);
});

test("a person who let an app act twice is one member, with a row for each time", async () => {
  const { rows } = await apps([connections[0], { ...connections[0], id: "c4", access: "read", redirectURI: web, createdAt: "2026-12-02T12:00:00Z", lastUsedAt: undefined }]);
  assert.deepEqual([textOf(rows()[0])[1], rows()[0].querySelector(".list-row-ends").firstElementChild.textContent],
    ["assistant.example · reads and writes as Noa Levi · last acted 2 hours ago", "1 member"]);
  rows()[0].querySelector("button").click();
  document.body.querySelector(".menu-item").click();
  const dialog = document.querySelector("dialog");
  assert.equal(dialog.querySelector(".dialog-body p").textContent, "From assistant.example. It acts as each of them, within what they allowed it. Whoever allowed it more than once has a row for each time.");
  assert.deepEqual(dialog.querySelectorAll(".list-row").map((row) => textOf(row)[1]), [
    "Read and write · All organizations · on their computer · since Nov 19, 2026 · last acted 2 hours ago", "Read only · All organizations · since Dec 2, 2026 · never acted"]);
  dialog.close();
});

test("without an app, the page says what shows there, and follows its apps", async () => {
  const { main } = await apps([]);
  assert.equal(main.querySelector(".status-sentence").textContent, "No app is connected. Those that members let act for them show here, with who let them and what they may do.");
  await settled();
  assert.equal(change(path), true);
});

test("a list too long to read at a glance has a filter, by app, address and person", async () => {
  const many = (count) => Array.from({ length: count }, (_, i) => ({ ...connections[0], id: "c" + i, app: { id: `https://host${i}.example/client.json`, name: "App " + i }, person: { id: "p" + i, displayName: "Person " + i } }));
  assert.equal((await apps(many(9))).main.querySelector("input[type=search]"), null);
  const { main, rows } = await apps(many(10));
  const search = main.querySelector("input[type=search]"), none = main.querySelector(".status-sentence");
  const find = (words) => { search.value = words; search.dispatchEvent({ type: "input" }); return rows().filter((row) => !row.hidden).map((row) => textOf(row)[0]); };
  assert.deepEqual([find("app 3"), find("host4"), find("PERSON 5"), none.hidden, find("other"), none.hidden], [["App 3"], ["App 4"], ["App 5"], true, [], false]);
});
