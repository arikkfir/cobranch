// Tests of a repository's Branches (pages/repo/branches.js): which branches the list shows and in what order, by who waits for
// what and by its filters, what it offers about each, what stands in its place, and its archived branches. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import "./support/shell.js";
import { setAgents, setConfig, setMe } from "../public/assets/lib/state.js";

const { default: page } = await import("../public/assets/pages/repo/branches.js");
setConfig({ restURL: "https://api.test" });
const olivia = { id: "olivia", username: "olivia", displayName: "Olivia Owner" }, noa = { id: "noa", username: "noa", displayName: "Noa Levi" }, builder = { id: "builder", username: "builder", displayName: "Builder" };
const acme = { slug: "acme", viewerPermissions: ["org.read"] };
setMe(olivia);

const at = { branchPage: (name) => "/acme/web/branches/" + name, archived: (id) => "/acme/web/archived/" + id, blob: (ref, path) => "/acme/web/blob/" + ref + "/" + path };
const ago = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
const names = ["push", "checks", "preview", "review", "queue", "live"];
const stopsAt = (at, state, pushedAt, more) => ({ ...Object.fromEntries(names.map((name) => [name, { state: name === at ? state : names.indexOf(name) < names.indexOf(at) ? "done" : "not_started", environments: [], failedNames: [] }])),
  at, push: { state: at === "push" ? state : "done", commitCount: 2, pushedAt }, ...more });
let branchCount = 0;
const branch = (name, writer, status, stop, state, days = 1, more = {}) => ({ id: name, name, number: ++branchCount, status, updatedAt: ago(days), checks: [], stops: stopsAt(stop, state, ago(days), more.stops), autoMerge: more.autoMerge,
  commit: { sha: "a".repeat(40), author: { name: writer.displayName, principal: writer }, reviews: [] } });
const main = { id: "main", name: "main", number: 0, commit: { sha: "a".repeat(40) }, requirements: { annotations: [], resolvedThreads: true, mergeQueue: { timeoutSeconds: 3600 } } };
const queued = (position) => ({ stops: { queue: { state: "running", position } }, autoMerge: { queue: { position } } });
const some = [branch("draft", noa, "blocked", "checks", "failed"), branch("quiet", noa, "blocked", "review", "waiting", 9), branch("mergeable", builder, "ready", "queue", "waiting", 20), branch("second", noa, "ready", "queue", "running", 1, queued(2)),
  branch("first", olivia, "ready", "queue", "running", 1, queued(1)), branch("reviewed", builder, "blocked", "review", "waiting", 2), branch("review-later", noa, "blocked", "review", "waiting", 3)];
const needs = [["mergeable", "merge"], ["reviewed", "review"], ["draft", "watch"]].map(([id, need]) => ({ repository: "web", branch: { id }, need }));
const archived = [{ id: "gone", name: "gone", number: 90, merged: true, merge: { by: noa }, archivedAt: ago(1) }];

// answers are what the fake API answers, by the end of a path, and asked the archived branches that the page asked for.
let answers, asked;
beforeEach(() => {
  asked = [];
  setAgents(acme, [builder], true);
  answers = { "/settings-summary": { archivePolicy: { mergedAfterSeconds: 0 } }, "/branches": { branches: [main, ...some] }, "/attention": { branches: needs }, "/archived-branches": { archivedCount: 1, branches: archived } };
  history.replaceState = (state, title, address) => { location.href = new URL(address, location).href; };
  globalThis.fetch = async (url) => {
    const { pathname, search } = new URL(url), found = Object.keys(answers).find((path) => pathname.endsWith(path));
    if (pathname.endsWith("/archived-branches")) asked.push(search);
    return { status: found ? 200 : 404, ok: !!found, headers: { get: () => null }, json: async () => (found ? answers[found] : { code: "not_found" }) };
  };
});

const standing = { path: "/orgs/acme/repos/web/standing", read: async () => ({ data: { main: { commit: "a".repeat(40), state: "undelivered", environments: [] }, branches: { openCount: 7 } }, tag: "t" }) };
// branchesAt is the page at search, for a viewer who may do all, or nothing with may false.
async function branchesAt(search, may = true, org = acme) {
  location.href = "https://console.test/acme/web/branches" + search;
  const [el] = await page({ org, repo: { slug: "web" }, path: "/orgs/acme/repos/web", root: "/acme/web", at, rest: [], can: () => may, orgCan: () => may, fail: assert.fail, again() {}, follow() {}, standing });
  document.body.replaceChildren(el);
  return el;
}
const namesIn = (el) => el.querySelectorAll(".stop-row-name").map((link) => link.textContent);
const buttonNamed = (el, name) => el.querySelectorAll("button").find((button) => button.textContent.startsWith(name));

test("the list has the nearest to main first, and what its filters keep", async (t) => {
  const cases = [
    { name: "all but the quiet", search: "", want: ["first", "second", "mergeable", "reviewed", "review-later", "draft"] },
    { name: "the quiet too, last", search: "?quiet=shown", want: ["first", "second", "mergeable", "reviewed", "review-later", "draft", "quiet"] },
    { name: "those that wait for the viewer", search: "?show=needs", want: ["mergeable", "reviewed"] },
    { name: "agents'", search: "?show=agents", want: ["mergeable", "reviewed"] },
    { name: "the viewer's", search: "?show=yours", want: ["first"] },
    { name: "a part of a name, the quiet included", search: "?q=QU", want: ["quiet"] },
    { name: "a status, the quiet included", search: "?status=blocked", want: ["reviewed", "review-later", "quiet", "draft"] },
    { name: "none", search: "?q=nothing", want: [], none: "No branch has \u201cnothing\u201d in its name." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const el = await branchesAt(c.search);
      assert.deepEqual(namesIn(el), c.want);
      assert.equal(el.querySelector(".empty-state-description")?.textContent, c.none);
    });
  }
});

test("the first filter counts each kind, and lists another in place", async () => {
  const el = await branchesAt("");
  assert.deepEqual(el.querySelectorAll(".segment").map((segment) => segment.textContent), ["All7", "Need you2", "By agents2", "Yours1", "1 archived"]);
  buttonNamed(el, "Yours").click();
  assert.deepEqual([namesIn(el), location.search], [["first"], "?show=yours"]);
});

test("a visitor, who reads no agents, no rules and nothing that waits for them, reads the rest", async () => {
  setAgents(acme, [], true);
  const visited = { slug: "acme", viewerPermissions: [] };
  assert.deepEqual((await branchesAt("", false, visited)).querySelectorAll(".segment").map((segment) => segment.textContent), ["All7", "Need you0", "Yours1", "1 archived"]);
  assert.match((await branchesAt("?state=archived", false, visited)).textContent, /archived when its repository\u2019s rules say so/);
});

test("the search lists what it finds once its typing pauses", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const el = await branchesAt(""), search = el.querySelector("input"), all = namesIn(el);
  Object.assign(search, { value: "review" }).dispatchEvent({ type: "input" });
  assert.deepEqual([namesIn(el), location.search], [all, ""]);
  t.mock.timers.tick(250);
  assert.deepEqual([namesIn(el), location.search], [["reviewed", "review-later"], "?q=review"]);
});

test("the page says when the repository archives a branch, by its rules", async () => {
  assert.match((await branchesAt("")).querySelector(".hint").textContent, /A branch that merged is archived at once/);
  assert.match((await branchesAt("?state=archived")).textContent, /A branch is archived as soon as it merges, or when someone archives it/);
});

test("the quiet branches open and close in place", async () => {
  const el = await branchesAt("");
  buttonNamed(el, "1 more branch").click();
  assert.equal(namesIn(el).at(-1), "quiet");
  buttonNamed(el, "Hide").click();
  assert.equal(namesIn(el).includes("quiet"), false);
});

test("a row offers what settles its branch, where it waits for the viewer", async () => {
  const el = await branchesAt("");
  assert.deepEqual(el.querySelectorAll(".stop-row").map((row) => [row.querySelector(".stop-row-name").textContent, row.classList.contains("stop-row-waits"), row.querySelector(".stop-row-ends").children.length]),
    [["first", false, 1], ["second", false, 1], ["mergeable", true, 2], ["reviewed", true, 2], ["review-later", false, 1], ["draft", false, 1]]);
});

test("the first branch to merge has the primary button, and one that the queue took out has none", async () => {
  const takenOut = branch("out", noa, "ready", "queue", "failed");
  answers["/branches"] = { branches: [main, takenOut, ...some] };
  answers["/attention"] = { branches: [{ repository: "web", branch: { id: "out" }, need: "merge" }, ...needs] };
  const el = await branchesAt(""), endsOf = (name) => el.querySelectorAll(".stop-row").find((row) => row.querySelector(".stop-row-name").textContent === name).querySelector(".stop-row-ends").children;
  assert.equal(endsOf("out")[0].textContent, "See why");
  assert.match(endsOf("mergeable")[0].className, /button-primary/);
});

test("what stands in place of the list", async (t) => {
  const cases = [
    { name: "main alone", branches: [main], archivedCount: 0, want: "Only main" },
    { name: "every branch archived", branches: [main], archivedCount: 3, want: "Every branch is archived" },
    { name: "nothing in the archive", branches: [main], archivedCount: 0, search: "?state=archived", want: "Nothing is archived" },
    { name: "nothing in the archive that matches", branches: [main], archivedCount: 3, search: "?state=archived&q=api", want: "No archived branch matches" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      answers = { "/branches": { branches: c.branches }, "/attention": { branches: [] }, "/archived-branches": { archivedCount: c.archivedCount, branches: [] } };
      const el = await branchesAt(c.search ?? "");
      assert.equal(el.querySelector(".empty-state-title").textContent, c.want);
      if (!c.search) buttonNamed(el, "Yours").click(); // lists nothing, and breaks nothing
    });
  }
});

test("the archive lists what its filters keep, for who may restore them", async (t) => {
  const cases = [
    { name: "all of it", search: "?state=archived", query: "?" },
    { name: "a name, merged ones, a person and an issue", search: "?state=archived&q=go&merged=true&person=noa&issue=ACME-42", query: "?name=go&merged=true&person=noa&issue=42" },
    { name: "for a viewer who can't push", search: "?state=archived", query: "?", may: false },
  ];
  for (const { name, search, query, may = true } of cases) {
    await t.test(name, async () => {
      const el = await branchesAt(search, may), row = el.querySelector(".list-row");
      assert.deepEqual(asked, [query === "?" ? "" : query]);
      assert.match(row.textContent, /gone.*#90.*Merged into main by Noa Levi/);
      assert.equal(!!buttonNamed(row, "Restore"), may);
      assert.deepEqual(el.querySelectorAll(".segment").filter((segment) => segment.getAttribute("aria-pressed") === "true").map((segment) => segment.textContent), [search.includes("merged") ? "Merged" : "All", "1 archived"].reverse());
    });
  }
});
