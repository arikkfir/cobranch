// Tests of the rows of a repository's Delivery (lib/environmentlist.js): what each environment runs, where it answers and
// what stands under that, and the times of its newest delivery. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;
const { environmentList } = await import("../public/assets/lib/environmentlist.js");
const { h } = await import("../public/assets/lib/dom.js");

const at = { environment: (id) => "/environments/" + id, delivery: (id, number) => "/environments/" + id + "/" + number, commit: (sha) => "/commit/" + sha,
  branchPage: (name, tab) => "/branches/" + name + "?tab=" + tab, history: (ref) => "/commits/" + ref, branchIcon: ({ name }) => h("i", { "data-branch": name }) };
const sha = "e41b6a2".padEnd(40, "0");
const ago = (seconds) => new Date(Date.now() - seconds * 1000).toISOString();
const delivered = { number: 8, kind: "deliver", trigger: "push", state: "succeeded", sha, subject: "fix: the cart", reason: "", queuedAt: ago(700), startedAt: ago(690), endedAt: ago(600) };
const environment = { id: "e1", target: { id: "t1", displayName: "preview" }, branch: "fix/x", branchNumber: 7, revision: sha, state: "sync", sync: "synced", health: "healthy", latestDelivery: delivered };
const rowOf = (e, links = at) => environmentList({ ...at, ...links }, [{ ...environment, ...e }]).children[0];
const linksIn = (el) => [...el.querySelectorAll("a")].map((a) => [a.textContent.trim(), a.getAttribute("href")]);

test("a row says what its environment runs, each part linking to its page", async (t) => {
  const commit = ["e41b6a2", "/commit/" + sha];
  const cases = [
    { name: "a branch's", e: {}, branch: "fix/x", links: [["fix/x", "/branches/fix/x?tab=environment"], commit], copies: "Copy branch name" },
    { name: "one of tags", e: { branch: undefined, tag: "v1.2.0" }, links: [["v1.2.0", "/commits/v1.2.0"], commit], copies: "Copy tag name" },
    { name: "one of tags before its first tag", e: { branch: undefined, revision: undefined, latestDelivery: undefined }, links: [] },
    { name: "a merge queue candidate's, of the branch that it tests", e: { branch: "cobranch/queue/17", candidate: { number: 17, branch: "fix/y" } }, branch: "fix/y", links: [["fix/y", "/branches/fix/y?tab=environment"], commit] },
    { name: "a branch's, to someone who can't read its code", e: {}, at: { commit: null }, branch: "fix/x", links: [["fix/x", "/branches/fix/x?tab=environment"]], says: "e41b6a2", copies: "Copy branch name" },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const meta = rowOf(c.e, c.at).querySelector(".list-row-meta");
      assert.deepEqual(meta ? linksIn(meta) : [], c.links);
      assert.equal(meta?.querySelector("i")?.getAttribute("data-branch") ?? undefined, c.branch);
      assert.equal([...(meta?.querySelectorAll("button") || [])].some((b) => (b.getAttribute("aria-label") || "").startsWith(c.copies)), Boolean(c.copies));
      if (c.says) assert.ok(meta.textContent.includes(c.says));
    });
  }
});

test("a row says where its environment answers, over what there is to add", async (t) => {
  const url = "https://pr-7.example.com/";
  const failed = { state: "error", failureReason: "no route to the cluster", latestDelivery: { ...delivered, state: "failed" } };
  const cases = [
    { name: "an address", e: { url }, address: url, words: ["pr-7.example.com"] },
    { name: "an address, and why its delivery failed", e: { url, ...failed }, address: url, words: ["pr-7.example.com", "No route to the cluster. Gave up retrying"], tone: "danger" },
    { name: "no address, and why its delivery failed", e: failed, words: ["No route to the cluster. Gave up retrying"], tone: "danger" },
    { name: "no address: what its delivery brought", e: {}, words: ["fix: the cart"] },
    { name: "being deleted: its address is about to go", e: { url, latestDelivery: { ...delivered, kind: "teardown", state: "deleting", endedAt: undefined } }, words: ["Deletes everything it holds"] },
    { name: "nothing yet", e: { revision: undefined, latestDelivery: undefined }, words: undefined },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const said = rowOf(c.e).querySelector(".list-row-words"), link = said?.querySelector("a");
      assert.deepEqual(said && (said.children.length > 1 || said.querySelector(".list-row-note") ? said.children : [said]).map((line) => line.textContent.trim()), c.words ?? null);
      assert.equal(link?.getAttribute("href"), c.address);
      if (link) assert.equal(link.getAttribute("rel"), "noopener");
      assert.equal(Boolean(said?.querySelector(".list-row-note-danger")), c.tone === "danger");
    });
  }
});

test("a row says how long its newest delivery ran, or waits, and links it", async (t) => {
  const estimate = { days: 7, successCount: 9, failureCount: 0, waitSeconds: 5, runSeconds: 120 };
  const cases = [
    { name: "delivered", d: {}, times: "1m 30s#8 · 10 min ago", title: /^Delivered .+, waited 10s$/ },
    { name: "a dry run", d: { dryRun: true }, times: "1m 30s#8 · 10 min ago", title: /^Dry run .+, waited 10s$/ },
    { name: "a resync", d: { kind: "resync" }, times: "1m 30s#8 · 10 min ago", title: /^Resynced .+, waited 10s$/ },
    { name: "failed", d: { state: "failed" }, times: "1m 30s#8 · 10 min ago", title: /^Started .+, waited 10s$/ },
    { name: "runs", d: { state: "applying", queuedAt: ago(35), startedAt: ago(30), endedAt: undefined, estimate }, times: /^30s · about .+ left#8$/, title: /^Started .+, waited 5s$/ },
    { name: "waits", d: { state: "queued", queuedAt: ago(35), startedAt: undefined, endedAt: undefined }, times: "waiting 35s#8", title: /^Queued (?!.*waited)/ },
    { name: "cancelled before it started", d: { state: "cancelled", startedAt: undefined }, times: "waited 1m 40s#8 · 10 min ago", title: /^Queued / },
  ];
  for (const c of cases) {
    await t.test(c.name, () => {
      const times = rowOf({ latestDelivery: { ...delivered, ...c.d } }).querySelector(".list-row-aside-times");
      if (typeof c.times === "string") assert.equal(times.textContent, c.times);
      else assert.match(times.textContent, c.times);
      assert.match(times.getAttribute("title") || times.title, c.title);
      assert.deepEqual(linksIn(times), [["#8", "/environments/e1/8"]]);
    });
  }
  await t.test("nothing delivered", () => assert.equal(rowOf({ latestDelivery: undefined }).querySelector(".list-row-aside-times"), null));
});
