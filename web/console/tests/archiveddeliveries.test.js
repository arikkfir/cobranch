// Tests of what an archived branch's environments took (archivedDeliveries in lib/environment.js): what it lists, and that it
// follows its deliveries only while one more may come. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/shell.js";
import { setConfig } from "../public/assets/lib/state.js";

const { h } = await import("../public/assets/lib/dom.js");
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
  const older = (deliveries) => ({ deliveries: manyTornDown, older: deliveries });
  cases.push({ name: "an older page's teardown under way", ...older([delivery("preview-0", 1, "teardown", "applying")]), follows: true, followsOlder: true },
    { name: "an older page's teardowns, all done", ...older([delivery("preview-0", 1, "teardown", "succeeded")]), follows: false },
    { name: "an older page's deliveries, whose environments are all torn down", ...older([delivery("preview-1", 1, "deliver", "succeeded")]), follows: false });
  for (const c of cases) {
    await t.test(c.name, async () => {
      const followed = [], olderLink = '<https://api.test/v1/orgs/acme/repos/web/archived-branches/b1/deliveries?cursor=7&kind=deliver&kind=teardown>; rel="next"';
      globalThis.fetch = async (url) => {
        const isOlder = new URL(url).searchParams.get("cursor") === "7", sent = { etag: isOlder ? '"4"' : '"3"', link: c.older && !isOlder ? olderLink : null };
        return { status: 200, ok: true, headers: { get: (name) => sent[name.toLowerCase()] ?? null }, json: async () => ({ deliveries: isOlder ? c.older : c.deliveries }) };
      };
      const drawn = await archivedDeliveries({ path: "/orgs/acme/repos/web", at, fail: assert.fail, follow: (path, tag) => followed.push([path, tag]) }, { id: "b1", name: "feature/cart" });
      const path = "/orgs/acme/repos/web/archived-branches/b1/deliveries?kind=deliver&kind=teardown";
      assert.deepEqual(followed, [...c.follows ? [[path, '"3"']] : [], ...c.followsOlder ? [[path + "&cursor=7", '"4"']] : []]);
      assert.equal(h("div", {}, drawn).querySelectorAll(".list-row").length, c.deliveries.length);
    });
  }
});

test("an archived branch's teardown says that its branch was archived", async () => {
  globalThis.fetch = async () => ({ status: 200, ok: true, headers: { get: () => null }, json: async () => ({ deliveries: [delivery("preview", 2, "teardown", "succeeded")] }) });
  const drawn = await archivedDeliveries({ path: "/orgs/acme/repos/web", at, fail: assert.fail, follow: () => {} }, { id: "b1", name: "feature/cart" });
  assert.match(h("div", {}, drawn).querySelector(".list-row").textContent, /Teardown: its branch was archived/);
});
