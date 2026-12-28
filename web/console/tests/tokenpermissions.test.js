// Tests of changing what a personal token may do from Account (pages/settings.js): what its dialog ticks, and what it
// asks the REST API for. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

let changes = []; // the changes the REST API was asked for: their paths, If-Match, type and bodies
let answer = null; // what it answers them
globalThis.window = globalThis;
globalThis.location = { href: "http://console.test/settings", pathname: "/settings", search: "", hash: "" };
globalThis.history = { state: null, replaceState() {}, pushState() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;
globalThis.fetch = async (url, { method, headers, body }) => {
  changes.push([method, new URL(url, "http://console.test").pathname, headers["If-Match"], headers["Content-Type"], JSON.parse(body)]);
  const [status, problem] = answer;
  return { status, ok: status < 300, headers: { get: () => null }, json: async () => problem || {} };
};
const { setPermissions } = await import("../public/assets/lib/state.js");
const { editToken } = await import("../public/assets/pages/settings.js");

test("the dialog changes a token's permissions, from the version it read, or says why not", async (t) => {
  const cases = [
    { name: "one more", held: ["repo.read"], toggle: ["repo.push"], answer: [200], want: ["repo.push", "repo.read"] },
    { name: "one fewer", held: ["repo.push", "repo.read"], toggle: ["repo.push"], answer: [200], want: ["repo.read"] },
    { name: "one held that the list lacks is kept", held: ["orgs.create", "repo.read"], toggle: ["org.read"], answer: [200], want: ["org.read", "repo.read", "orgs.create"] },
    { name: "none left", held: ["repo.read"], toggle: ["repo.read"], wantError: "Pick at least one permission for the token." },
    { name: "changed meanwhile", held: ["repo.read"], toggle: ["repo.push"], answer: [412, { code: "precondition.failed", detail: "It changed since you read it: read it again." }],
      want: ["repo.push", "repo.read"], wantError: "It changed since you read it: read it again." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      [changes, answer] = [[], c.answer];
      let refreshCount = 0;
      document.body.replaceChildren();
      setPermissions(["org.read", "repo.push", "repo.read"]);
      editToken({ id: "t1", name: "Laptop", permissions: c.held, version: 3 }, () => { refreshCount++; });
      const dialog = document.body.querySelector(".dialog");
      const boxes = dialog.querySelectorAll("input");
      assert.match(dialog.textContent, /Edit permissions.*What Laptop may do/);
      assert.deepEqual(boxes.filter((b) => b.checked).map((b) => b.value).sort(), c.held, "it starts from what the token holds");
      for (const p of c.toggle) { const box = boxes.find((b) => b.value === p); box.checked = !box.checked; }

      dialog.querySelector("form").dispatchEvent({ type: "submit", preventDefault() {} });
      await new Promise(setImmediate); // the change is asked for and answered
      assert.deepEqual(changes, c.want ? [["PATCH", "/v1/me/tokens/t1", '"3"', "application/merge-patch+json", { permissions: c.want }]] : []);
      assert.equal(dialog.open, !!c.wantError);
      assert.equal(refreshCount, c.wantError ? 0 : 1);
      if (c.wantError) assert.equal(dialog.querySelector(".banner").textContent, c.wantError);
    });
  }
});
