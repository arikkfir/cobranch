// Tests of what asks first, in a dialog, before it goes (lib/branchchecks.js, lib/runs.js): an annotation that is deleted
// and a run that is cancelled. What a dialog does as its action runs is in dialog.test.js. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/dom.js";

const asked = []; // what the REST API was asked to do: each a method, a path and an If-Match, if it has one
globalThis.window = globalThis;
globalThis.location = { href: "http://console.test/acme/web", pathname: "/acme/web", search: "", hash: "" };
globalThis.history = { state: null, replaceState() {}, pushState() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
globalThis.fetch = (url, { method = "GET", headers = {} } = {}) => {
  // What the page then reads never arrives.
  if (method === "GET") return new Promise(() => {});
  asked.push([method, new URL(url, "http://console.test").pathname, headers["If-Match"]].filter(Boolean));
  return Promise.resolve({ status: 204, ok: true, headers: { get: () => null }, json: async () => null });
};
const { checkLine } = await import("../public/assets/lib/branchchecks.js");
const { runActions } = await import("../public/assets/lib/runs.js");
const { setMe } = await import("../public/assets/lib/state.js");

const { body } = document;
beforeEach(() => { body.replaceChildren(); asked.length = 0; });
const settled = () => new Promise(setImmediate);
const buttonIn = (el, words) => el.querySelectorAll("button").find((button) => (button.getAttribute("aria-label") || button.textContent) === words);

const path = "/orgs/acme/repos/web", sha = "4be19c07aa";
const annotation = { name: "ci/test", status: "failed", summary: "", version: 3, startedAt: "2026-12-01T10:00:00Z", completedAt: "2026-12-01T10:01:12Z", principal: { id: "p1", kind: "user", displayName: "Noa Levi", username: "noa" } };
const run = { number: 7, state: "running", job: { displayName: "Test" } };
const annotationsFor = (...permissions) => checkLine({ path, can: (p) => permissions.includes(p) }, { name: annotation.name, annotation }, { pageOf: () => null, commit: { sha } });

test("what can't be undone asks first, and is done once its button is pressed", async (t) => {
  const cases = [
    { name: "an annotation, at the version shown", from: () => buttonIn(annotationsFor("annotations.delete_any"), "Delete ci/test"), title: "Delete ci/test of 4be19c0?",
      want: ["DELETE", "/v1" + path + "/commits/" + sha + "/annotations/ci%2Ftest", '"3"'] },
    { name: "a run", from: () => runActions(path, {}, run, () => true, assert.fail).find((button) => button?.textContent === "Cancel"), title: "Cancel Test #7?", want: ["POST", "/v1" + path + "/runs/7/cancel"] },
  ];
  for (const { name, from, title, want } of cases) {
    await t.test(name, async () => {
      from().click();
      assert.equal(body.querySelector("h2").textContent, title);
      buttonIn(body, "Cancel").click();
      await settled();
      assert.deepEqual([asked, body.querySelector("dialog")], [[], null], "Cancel does nothing");
      from().click();
      body.querySelector("form").dispatchEvent({ type: "submit" });
      await settled();
      assert.deepEqual(asked, [want]);
    });
  }
});

test("an annotation's deletion is offered to whoever set it, or may delete any", async (t) => {
  const cases = [
    { name: "who set it", id: "p1", permissions: ["annotations.write"], want: true },
    { name: "who set it, and may set none now", id: "p1", permissions: [], want: false },
    { name: "who may set others", id: "p2", permissions: ["annotations.write"], want: false },
    { name: "who may delete any", id: "p2", permissions: ["annotations.delete_any"], want: true },
  ];
  for (const { name, id, permissions, want } of cases) {
    await t.test(name, () => {
      setMe({ id });
      assert.equal(!!buttonIn(annotationsFor(...permissions), "Delete ci/test"), want);
    });
  }
});
