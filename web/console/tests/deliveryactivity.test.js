// Tests of a delivery's activity (lib/deliveryactivity.js): where it reads and writes, what its filter offers, that it folds
// nothing, that its lines follow its page, and who may write there. What every activity does is in tests/issueactivity.test.js,
// and what the lines say in tests/deliveryevents.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { noa, omer, said, threadOf } from "./support/threads.js";

const { body } = document;
globalThis.location = new URL("http://console.test/acme/web/environments/e1/18");
globalThis.history = { state: null, replaceState(state, title, address) { location.href = new URL(address, location.href).href; } };
Object.assign(body.constructor.prototype, { setSelectionRange() {}, requestSubmit() { this.dispatchEvent({ type: "submit", preventDefault() {} }); } });

// entries are what the API holds of the activity, asked the queries of its reads, and sent the messages posted there.
const path = "/orgs/acme/repos/web", place = "/v1" + path + "/deliveries/18", builder = { id: "01a2c93a-9b33-7efd-b206-bffc289da36a", displayName: "Builder", username: "builder" };
let entries, asked, sent;
globalThis.fetch = async (url, { method = "GET", body: written } = {}) => {
  const { pathname, searchParams } = new URL(url, location.href);
  const answer = (json, status = 200) => ({ status, ok: status < 400, headers: { get: () => null }, json: async () => json });
  if (method === "POST") {
    sent.push([pathname, JSON.parse(written)]);
    return answer(threadOf([said("m9", noa, { body: JSON.parse(written).body })], { id: "t9" }), 201);
  }
  if (pathname === place + "/timeline/updates") return new Promise(() => {});
  if (pathname !== place + "/timeline") return answer({ agents: [builder], members: [] });
  asked.push(searchParams.toString());
  return answer({ entries, updatesCursor: "1", counts: { types: ["message", "action"].map((type) => ({ type, entryCount: entries.filter((e) => e.type === type).length })), authors: [], keptCount: entries.length } });
};
const { deliveryActivity, readBefore } = await import("../public/assets/lib/deliveryactivity.js");
const { setMe, unfollow } = await import("../public/assets/lib/state.js");

const settled = async () => { for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve)); };
const minute = (n) => new Date(Date.parse("2026-12-18T10:00:00Z") + n * 60000).toISOString();
const rootEnded = (id, n, name, state = "succeeded") => ({ id, type: "action", at: minute(n), actor: { id: "e1", displayName: "production" }, event: { kind: "delivery.root_ended", root: { name, state } } });
const member = ["repo.read", "messages.post", "agents.assign"];
const factsWith = (...roots) => ({ d: { number: 18, environmentID: "e1", kind: "deliver", trigger: "push", queuedAt: minute(0), startedAt: minute(1) }, environment: "Production", isLatest: true, mergedBranch: null, previousNumber: null, roots });

beforeEach(() => {
  unfollow();
  location.href = "http://console.test/acme/web/environments/e1/18";
  [entries, asked, sent] = [[], [], []];
  setMe(noa);
});

// pageOf is what the page of a delivery gives its activity, for a viewer who holds permissions.
const pageOf = ({ permissions = member, visibility = "private" } = {}) => {
  const can = (permission) => permissions.includes(permission);
  return { org: { id: "o1", slug: "acme", name: "Acme", viewerPermissions: permissions.length ? ["org.read"] : [] }, repo: { slug: "web", visibility }, path, at: {}, can, orgCan: can };
};
async function opened(of) {
  const page = pageOf(of), draw = (kept) => deliveryActivity(page, { number: 18 }, factsWith(), { kept, show() {}, onCount() {} }), activity = draw(null);
  body.replaceChildren(activity.el);
  await settled();
  return { activity, draw, el: activity.el };
}
const wordsOf = (el) => el?.textContent.replace(/\s+/g, " ").trim();
const linesOf = (el) => el.querySelectorAll(".activity-line-words").map(wordsOf);

test("each thing that happened shows, however many in a row, in the order that the API has them", async () => {
  entries = [rootEnded("6", 6, "f"), rootEnded("5", 5, "e"), rootEnded("4", 5, "d"), rootEnded("3", 5, "c"), rootEnded("2", 2, "b"), rootEnded("1", 1, "a")];
  const { el } = await opened();
  assert.deepEqual(linesOf(el), ["f", "e", "d", "c", "b", "a"].map((name) => name + " was delivered"));
});

test("a message goes to the delivery's conversation, and shows", async () => {
  entries = [rootEnded("1", 1, "app", "failed")];
  const { el } = await opened(), text = el.querySelector("textarea");
  text.value = "Which tier is it?";
  text.closest("form").requestSubmit();
  await settled();
  assert.deepEqual(sent, [[place + "/chat/threads", { body: "Which tier is it?" }]]);
  assert.equal(wordsOf(el.querySelector(".message-body")), "Which tier is it?");
});

test("the filter offers what a delivery has, and its address is that of every activity", async () => {
  location.search = "?root=app&types=message";
  const { el } = await opened();
  assert.deepEqual(asked, ["types=message&counts=true"]);
  el.querySelector(".activity-heading > button").click();
  const rows = body.querySelectorAll(".filter-row");
  assert.deepEqual(rows.slice(0, 2).map((row) => [row.getAttribute("aria-label"), row.getAttribute("aria-checked")]), [["Messages", "true"], ["Actions", "false"]]);
  assert.ok(!rows.some((row) => row.getAttribute("aria-label") === "Changes"));
  rows[1].click();
  await settled();
  assert.deepEqual([location.search, asked.at(-1)], ["?root=app", "counts=true"], "both types are no filter");
});

test("a filter of a type that no delivery has is none", async () => {
  location.search = "?types=change";
  await opened();
  assert.deepEqual(asked, ["counts=true"]);
});

test("its lines say what its page learns, and it stays while its viewer may do the same", async () => {
  entries = [rootEnded("1", 1, "app", "failed")];
  const { activity, draw, el } = await opened();
  assert.deepEqual(linesOf(el), ["app failed"]);
  activity.tell(factsWith({ name: "smoke", state: "skipped", dependsOn: ["app"] }));
  assert.deepEqual(linesOf(el), ["app failed, so smoke didn\u2019t run"]);
  assert.equal(draw(activity), activity);
  assert.notEqual(deliveryActivity(pageOf({ permissions: ["repo.read"] }), { number: 18 }, factsWith(), { kept: activity, show() {}, onCount() {} }), activity);
});

test("who may not write is told why", async (t) => {
  for (const [name, permissions, want] of [["a reader", ["repo.read"], "You read this. Writing here takes the permission to post messages in web."], ["a visitor", [], "Members of Acme write here."]]) {
    await t.test(name, async () => {
      entries = [{ id: "1", type: "message", at: minute(1), thread: threadOf([said("m1", omer)], { id: "t1" }) }];
      const { el } = await opened({ permissions, visibility: "public" });
      assert.equal(wordsOf(el.querySelector(".composer-card-note p")), want);
      assert.equal(el.querySelector("textarea"), null);
    });
  }
});

test("what came before a delivery is the merge that brought its commit, and the delivery that ended while it waited", async (t) => {
  const landing = { commitSHA: "abc", branch: { id: "b1", number: 41, name: "keys" } }, d = { number: 18, environmentID: "e1", trigger: "push", sha: "abc", queuedAt: minute(10), startedAt: minute(12) };
  const { fetch } = globalThis;
  t.after(() => { globalThis.fetch = fetch; });
  const later = Array.from({ length: 40 }, (_, i) => ({ number: 58 - i }));
  const environment = [...later, { number: 18 }, { number: 17, endedAt: minute(11) }, { number: 16, endedAt: minute(9) }];
  // The API's page: the environment's newest 30, or those before the cursor.
  const pageAt = (url) => { const cursor = new URL(url, location.href).searchParams.get("cursor"); return environment.filter((o) => !cursor || o.number < Number(cursor)).slice(0, 30); };
  const cases = [
    { name: "both, with a page of deliveries since", d, want: { mergedBranch: landing.branch, previousNumber: 17 } },
    { name: "a commit within the push", d: { ...d, sha: "def" }, want: { mergedBranch: null, previousNumber: 17 } },
    { name: "asked for by hand, and it didn't wait", d: { ...d, trigger: "redeliver", queuedAt: minute(12) }, want: { mergedBranch: null, previousNumber: null } },
    { name: "a later one was cancelled before an earlier one ended", d, deliveries: [{ number: 17, endedAt: minute(10.5) }, { number: 16, endedAt: minute(12) }], want: { mergedBranch: landing.branch, previousNumber: 16 } },
    { name: "neither can be read", d, status: 500, want: { mergedBranch: null, previousNumber: null } },
    { name: "it hasn't started", d: { ...d, startedAt: undefined }, want: { mergedBranch: landing.branch, previousNumber: null } },
  ];
  for (const { name, d: asking, status = 200, deliveries, want } of cases) {
    await t.test(name, async () => {
      globalThis.fetch = async (url) => ({ status, ok: status < 400, headers: { get: () => null }, json: async () => (url.includes("/commits/") ? { landing } : { deliveries: deliveries ?? pageAt(url) }) });
      assert.deepEqual(await readBefore(path, asking), want);
    });
  }
});
