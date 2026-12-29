// Tests of how the values of a thing that has settings are saved (lib/settingvalues.js): each at the version it was decided
// on, one after the other, and what happens when somebody else changed the thing meanwhile. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, location: new URL("https://console.test/acme/settings"), matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} },
  addEventListener() {}, setInterval: () => 0 });
const { saverOf } = await import("../public/assets/lib/settingvalues.js");

// The API holds one organization, as server; calls are what it was asked for, and before runs ahead of each answer, for a
// test to have somebody else change the organization meanwhile.
let server, calls, before;
beforeEach(() => {
  server = { name: "Acme", slug: "acme", signIn: [], version: 1 };
  calls = [];
  before = () => {};
});
globalThis.fetch = async (path, { method = "GET", headers, body } = {}) => {
  const ifMatch = new Headers(headers).get("If-Match");
  calls.push([method, ifMatch, body ? JSON.parse(body) : null]);
  await before();
  if (method === "GET") return Response.json(server);
  if (ifMatch !== `"${server.version}"`) return Response.json({ title: "Precondition Failed", detail: "It changed.", status: 412 }, { status: 412, headers: { "Content-Type": "application/problem+json" } });
  if (body && JSON.parse(body).name === "") return Response.json({ detail: "A name is needed.", status: 422 }, { status: 422, headers: { "Content-Type": "application/problem+json" } });
  server = { ...server, ...JSON.parse(body), version: server.version + 1 };
  return Response.json(server);
};
const theyChange = (fields) => { before = () => { before = () => {}; Object.assign(server, fields, { version: server.version + 1 }); }; };

test("a value is sent alone, at the version that was read, and the thing is what the API answers", async () => {
  const org = { ...server }, shown = [];
  await saverOf(org, "/orgs/acme", { changed: (now) => shown.push(now) })("name")("Orchard");
  assert.deepEqual([calls, org, shown], [[["PATCH", '"1"', { name: "Orchard" }]], { ...server, name: "Orchard", version: 2 }, [org]]);
});

test("changes go one after the other, each at the version that the one before it made", async () => {
  const save = saverOf({ ...server }, "/orgs/acme");
  await Promise.all([save("name")("Orchard"), save("slug")("orchard")]);
  assert.deepEqual(calls, [["PATCH", '"1"', { name: "Orchard" }], ["PATCH", '"2"', { slug: "orchard" }]]);
});

test("a change that is refused says why, shows nothing, and leaves the next alone", async () => {
  const org = { ...server }, shown = [];
  const save = saverOf(org, "/orgs/acme", { changed: () => shown.push(org.version) });
  const refused = save("name")("");
  const kept = save("slug")("orchard");
  await assert.rejects(refused, { message: "A name is needed." });
  await kept;
  assert.deepEqual([org.name, org.slug, shown], ["Acme", "orchard", [2]]);
});

test("a change of what nobody else changed meanwhile is sent once more, at the version since", async () => {
  const org = { ...server };
  theyChange({ slug: "orchard", signIn: ["google"] });
  await saverOf(org, "/orgs/acme")("name")("Orchard");
  assert.deepEqual([calls.map(([method, ifMatch]) => [method, ifMatch]), org], [[["PATCH", '"1"'], ["GET", null], ["PATCH", '"2"']], { name: "Orchard", slug: "orchard", signIn: ["google"], version: 3 }]);
});

test("a change of what somebody else changed meanwhile is refused, with what they made it, and the next one goes", async () => {
  const org = { ...server, signIn: [] };
  const save = saverOf(org, "/orgs/acme");
  theyChange({ signIn: ["google"] });
  await assert.rejects(save("signIn")(["github"]), (err) => err.value[0] === "google" && /Somebody else changed this/.test(err.message));
  assert.deepEqual([org.signIn, org.version, calls.length], [["google"], 2, 2]);
  await save("signIn")(["github"]);
  assert.deepEqual([server.signIn, calls.at(-1)[1]], [["github"], '"2"']);
});

test("a field that the API leaves out since holds nothing", async () => {
  const org = { ...server, providers: ["google"] };
  await saverOf(org, "/orgs/acme")("name")("Orchard");
  assert.deepEqual(org, server);
});

test("a value that isn't its field as it is, is told from what somebody else made it as the word has it", async () => {
  const org = { ...server, signIn: ["google"] };
  const count = (one) => one.signIn.length;
  server.signIn = ["google"];
  theyChange({ signIn: ["okta"] });
  const save = saverOf(org, "/orgs/acme");
  await save("signIn", undefined, count)(["github"]);
  assert.deepEqual(server.signIn, ["github"], "there is one, as before");
  theyChange({ signIn: ["okta", "google"] });
  await assert.rejects(save("signIn", undefined, count)(["github"]), { value: 2 });
});

test("a value with an endpoint of its own is sent there", async () => {
  const org = { ...server }, sent = [];
  await saverOf(org, "/orgs/acme")("name", async (value, headers) => { sent.push([value, headers]); return { ...org, name: value, version: 5 }; })("Orchard");
  assert.deepEqual([sent, calls, org.name, org.version], [[["Orchard", { "If-Match": '"1"' }]], [], "Orchard", 5]);
});
