// Tests of when a mention counts as opened (lib/openedmentions.js): which messages it tells the API of, and when. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";

Object.assign(globalThis, { window: globalThis, location: { href: "https://console.test/", pathname: "/", origin: "https://console.test", search: "", hash: "" }, addEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, setInterval: () => 0 });

// watched are the elements watched, each with what tells that it shows, sent the calls to the API, and status its answer.
let watched, sent, status;
globalThis.IntersectionObserver = class {
  constructor(tell) { this.tell = tell; }
  observe(el) { watched.push({ el, shows: (isIntersecting) => this.tell([{ isIntersecting }]) }); }
  disconnect() {}
};
globalThis.fetch = async (url, { method }) => {
  sent.push(method + " " + new URL(url, location.href).pathname.replace(/^\/v1/, ""));
  return { status, ok: status < 400, headers: { get: () => null }, json: async () => ({ detail: "No." }) };
};

const { h } = await import("../public/assets/lib/dom.js");
const { openMention } = await import("../public/assets/lib/openedmentions.js");
const { setConfig, setMe } = await import("../public/assets/lib/state.js");

setConfig({ restURL: "" });
beforeEach(() => {
  [watched, sent, status] = [[], [], 204];
  setMe({ id: "noa" });
});
// saying is a drawn message that mentions the principal of id, and settled waits for the API's answers.
const saying = (id) => h("div", { class: "message" }, h("a", { class: "mention", "data-id": id }, "@" + id), " look");
const settled = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test("a mention is opened once the viewer's name shows, and once only", () => {
  const el = saying("noa");
  openMention("acme", { id: "m1", version: 1 }, el, false);
  assert.equal(watched[0].el, el.children[0]);
  watched[0].shows(false);
  assert.deepEqual(sent, [], "while it is out of view");
  watched[0].shows(true);
  openMention("acme", { id: "m1", version: 1 }, saying("noa"), false);
  assert.equal(watched.length, 1, "drawn again");
  openMention("acme", { id: "m1", version: 2 }, saying("noa"), false);
  watched[1].shows(true);
  assert.deepEqual(sent, Array(2).fill("PUT /orgs/acme/mentions/m1/opened"), "an edit may mention them anew");
});

test("a message that the address names is opened as it shows, whatever its words mention now", () => {
  const el = h("div", {}, "Look");
  openMention("acme", { id: "m2", version: 1 }, el, true);
  assert.equal(watched[0].el, el);
  watched[0].shows(true);
  assert.deepEqual(sent, ["PUT /orgs/acme/mentions/m2/opened"]);
});

test("other messages are nobody's to open", () => {
  openMention("acme", { id: "m3", version: 1 }, saying("dana"), false);
  setMe(null);
  openMention("acme", { id: "m3", version: 1 }, saying("noa"), true);
  assert.deepEqual(watched, []);
});

test("one that couldn't be opened is tried again when the message draws again", async () => {
  status = 503;
  openMention("acme", { id: "m4", version: 1 }, saying("noa"), false);
  watched[0].shows(true);
  await settled();
  openMention("acme", { id: "m4", version: 1 }, saying("noa"), false);
  assert.equal(watched.length, 2);
});
