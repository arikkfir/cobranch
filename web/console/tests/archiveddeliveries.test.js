// Tests of an archived branch's Environment tab (archivedDeliveries in lib/environment.js): what it lists, and that it
// follows its deliveries only while one more may come. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";
import { setConfig } from "../public/assets/lib/state.js";

const { archivedDeliveries } = await import("../public/assets/lib/environment.js");
setConfig({ restURL: "https://api.test" });

const at = { delivery: (id, number) => "/acme/web/environments/" + id + "/" + number, commit: (sha) => "/acme/web/commit/" + sha };
const delivery = (environmentID, number, kind, state) => ({ environmentID, number, kind, state, sha: "a".repeat(40), attempt: 1, reason: "", dryRun: false,
  queuedAt: "2026-12-27T10:00:00Z", startedAt: "2026-12-27T10:00:05Z", ...state === "succeeded" || state === "failed" ? { endedAt: "2026-12-27T10:01:05Z" } : {} });

test("an archived branch's deliveries are followed until each of its environments is torn down", async (t) => {
  const cases = [
    { name: "no environment", deliveries: [], follows: false },
    { name: "torn down", deliveries: [delivery("preview", 2, "teardown", "succeeded"), delivery("preview", 1, "deliver", "succeeded")], follows: false },
    { name: "being torn down", deliveries: [delivery("preview", 2, "teardown", "applying"), delivery("preview", 1, "deliver", "succeeded")], follows: true },
    { name: "a teardown that failed", deliveries: [delivery("preview", 2, "teardown", "failed"), delivery("preview", 1, "deliver", "succeeded")], follows: true },
    { name: "one of two torn down", deliveries: [delivery("preview", 2, "teardown", "succeeded"), delivery("staging", 1, "deliver", "succeeded"), delivery("preview", 1, "deliver", "succeeded")], follows: true },
  ];
  const manyTornDown = [3, 2, 1].map((number) => delivery("preview-" + number, 1, "teardown", "succeeded"));
  cases.push({ name: "older teardowns that the page leaves out", deliveries: manyTornDown, next: true, follows: true },
    { name: "older deliveries that the page leaves out", deliveries: [...manyTornDown, delivery("preview-1", 1, "deliver", "succeeded")], next: true, follows: false });
  for (const c of cases) {
    await t.test(c.name, async () => {
      const followed = [], sent = { etag: '"3"', link: c.next ? '<https://api.test/v1/older>; rel="next"' : null };
      globalThis.fetch = async () => ({ status: 200, ok: true, headers: { get: (name) => sent[name.toLowerCase()] ?? null }, json: async () => ({ deliveries: c.deliveries }) });
      const [el] = await archivedDeliveries({ path: "/orgs/acme/repos/web", at, fail: assert.fail, follow: (path, tag) => followed.push([path, tag]) }, { id: "b1", name: "feature/cart" });
      assert.deepEqual(followed, c.follows ? [["/orgs/acme/repos/web/archived-branches/b1/deliveries?kind=deliver&kind=teardown", '"3"']] : []);
      assert.equal(el.querySelectorAll(".list-row").length, c.deliveries.length);
    });
  }
});
