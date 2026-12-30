// Tests of a repository's Jobs (pages/repo/runs.js): what the page opens with and shows, by the runs it has, those its
// filters leave, and whether main holds a cobranch.yaml. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/shell.js";
import { setConfig } from "../public/assets/lib/state.js";

const { default: page } = await import("../public/assets/pages/repo/runs.js");
setConfig({ restURL: "https://api.test" });

const at = { run: (number) => "/acme/web/runs/" + number, commit: (sha) => "/acme/web/commit/" + sha, branchPage: (name) => "/acme/web/branches/" + name, branchIcon: () => document.createElement("span") };
const noa = { id: "noa", kind: "user", username: "noa", displayName: "Noa Levi" };
const run = (number) => ({ number, job: { displayName: "test" }, definition: { kind: "pod" }, state: "succeeded", reason: "Succeeded", ref: "refs/heads/main", sha: "a".repeat(40), attempt: 1, trigger: { kind: "push" }, causedBy: noa,
  queuedAt: "2026-12-27T10:00:00Z", startedAt: "2026-12-27T10:00:05Z", endedAt: "2026-12-27T10:01:05Z" });
const counts = { waitingCount: 0, queuedCount: 0, runningCount: 0, succeededCount: 3, failedCount: 0, cancelledCount: 0 };
const nothing = { ...counts, succeededCount: 0 };
const tree = (...names) => ({ body: { entries: names.map((name) => ({ name, kind: "blob" })) } });

// asked are the addresses the page read, and answers what the fake API answers, by the end of a path.
let asked, answers;
beforeEach(() => {
  asked = [];
  history.replaceState = (state, title, address) => { location.href = new URL(address, location).href; };
  globalThis.fetch = async (url) => {
    const { pathname, search } = new URL(url), found = Object.keys(answers).find((path) => pathname.endsWith(path));
    asked.push(pathname.split("/").pop() + search);
    const { status = 200, body } = found ? answers[found] : { status: 404, body: { code: "not_found" } };
    return { status, ok: status < 400, headers: { get: () => null }, json: async () => (typeof body === "function" ? body(new URLSearchParams(search)) : body) };
  };
});

// jobsAt is the page at search, for a viewer who may ask agents unless mayAsk is false.
async function jobsAt(search, mayAsk = true) {
  location.href = "https://console.test/acme/web/runs" + search;
  const [el] = await page({ org: { slug: "acme" }, repo: { slug: "web" }, path: "/orgs/acme/repos/web", at, rest: [], orgCan: () => mayAsk, fail: assert.fail, follow() {} });
  document.body.replaceChildren(el);
  return el;
}
const shown = (el) => el && !el.hidden && !el.parentElement?.hidden;

test("a repository's Jobs say how its runs stand, and list those its filters leave", async (t) => {
  answers = { "/runs": { body: (query) => (query.get("job") === "lint" ? { runs: [], total: 0, counts } : query.get("job") ? { runs: [run(2)], total: 1, counts } : { runs: [run(3), run(2)], total: 3, counts }) } };
  const cases = [
    { name: "every run", search: "", rows: 2, count: "3 runs" },
    { name: "one job's", search: "?job=test", rows: 1, count: "1 of 3 runs" },
    { name: "none", search: "?job=lint", rows: 0, count: "0 of 3 runs", none: "No run of lint is here. Clear the filters to see every run." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const el = await jobsAt(c.search);
      assert.equal(el.querySelector(".lead-sentence").textContent, "Nothing is running. In the last day three ran, and all passed.");
      assert.equal(el.querySelectorAll(".list-row").length, c.rows);
      assert.equal(el.querySelector(".filters-count").textContent, c.count);
      assert.equal(el.querySelector(".empty-state-description")?.textContent, c.none);
      assert.ok(shown(el.querySelector(".filters")));
    });
  }
});

test("a repository that ran nothing shows a first cobranch.yaml while main holds none", async (t) => {
  const cases = [
    { name: "main holds none", tree: tree("README.md"), says: "No runs yet. web has no cobranch.yaml, so a push starts nothing.", first: true, agent: true },
    { name: "for a viewer who may ask no agent", tree: tree("README.md"), mayAsk: false, says: "No runs yet. web has no cobranch.yaml, so a push starts nothing.", first: true },
    { name: "main has no commit", tree: { status: 404, body: { code: "ref.not_found" } }, says: "No runs yet. web has no cobranch.yaml, so a push starts nothing.", first: true, agent: true },
    { name: "main holds one", tree: tree("README.md", "cobranch.yaml"), says: "No runs yet. A job runs once what it names under on happens, such as a push." },
    { name: "main can't be read", tree: { status: 503, body: { code: "git.unavailable" } }, says: "No runs yet. A job runs once what it names under on happens, such as a push." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answers = { "/runs": { body: { runs: [], total: 0, counts: nothing } }, "/tree": c.tree };
      const el = await jobsAt("", c.mayAsk);
      assert.equal(el.querySelector(".lead-sentence").textContent, c.says);
      assert.equal(!!el.querySelector(".well"), !!c.first);
      assert.equal(!!el.querySelector(".button-ai"), !!c.agent);
      assert.ok(!shown(el.querySelector(".filters")));
    });
  }
});

test("a link of an earlier release to the runs at a commit opens them by its short name", async () => {
  answers = { "/runs": { body: { runs: [run(3)], total: 1, counts } } };
  await jobsAt("?sha=" + "a".repeat(40));
  assert.equal(location.search, "?q=aaaaaaa");
  assert.ok(asked.includes("runs?q=aaaaaaa"), asked.join(", "));
});
