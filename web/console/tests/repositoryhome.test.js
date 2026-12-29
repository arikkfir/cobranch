// Tests of a repository's home (pages/repo/index.js): main's README, or its files where it has none, the first push of a
// repository whose main has no commits (lib/clone.js), and what it follows; and of its branches at their own address
// (pages/repo/branches.js). Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";
import { ScrolledPage } from "./support/scrolledpage.js";

new ScrolledPage();
document.createTextNode = (text) => text;
globalThis.window = globalThis;
globalThis.location = { href: "https://console.test/acme/web", pathname: "/acme/web", origin: "https://console.test", search: "", hash: "" };
globalThis.history = { state: null, replaceState() {}, pushState() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.ResizeObserver = class { observe() {} };
globalThis.addEventListener = globalThis.removeEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
// lib/router.js reports page views every 30 seconds. This test shows no pages, and the timer would keep it running.
globalThis.setInterval = () => 0;

const path = "/orgs/acme/repos/web";
let answers = {}; // what the fake REST API answers, by its path: a body, or an error's status and code
globalThis.fetch = async (url) => {
  const answer = answers[new URL(url, "https://console.test").pathname.replace(/^\/v1/, "")] ?? { status: 404, code: "not_found" };
  const status = answer.status ?? 200;
  return { status, ok: status < 400, headers: { get: (name) => name === "ETag" ? '"t1"' : null }, json: async () => answer };
};
const { repositoryFiles } = await import("../public/assets/lib/code.js");
const { repoLinks } = await import("../public/assets/lib/repository.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const home = (await import("../public/assets/pages/repo/index.js")).default;
const branchesPage = (await import("../public/assets/pages/repo/branches.js")).default;

const org = { slug: "acme", name: "Acme" }, repo = { slug: "web", name: "Web" };
const main = { name: "main", head: "c0" }, feature = { name: "feature/x", head: "c9", status: "ready" };
const ada = { name: "Ada", at: "2026-12-20T09:00:00Z" };
const entries = [{ kind: "blob", name: "go.mod", path: "go.mod" }, { kind: "tree", name: "web", path: "web" }, { kind: "tree", name: "Api", path: "Api" }];
const lastChanges = { count: 2, latestSHA: "c1", entries: { "README.md": "c1", "go.mod": "c2" }, commits: [{ sha: "c1", message: "Say what it is", author: ada }, { sha: "c2", message: "Start\n\nBody", author: ada }] };
const gitServers = { gitURL: "https://git.test", gitSSHURL: "ssh://git@git.test" };
const urls = { https: "https://git.test/acme/web.git", ssh: "ssh://git@git.test/acme/web.git" };
let readCount = 0; // a read of the branches answers whoever asks within two seconds, so each home here has a path of its own

// homeOf is the home of the repository whose API answers what answered says, by the end of the path: its element, and
// what it follows, by path.
async function homeOf(answered, { permissions = ["repo.push"], draw = home, ...rest } = {}) {
  const ownPath = path + ++readCount, follows = {};
  answers = Object.fromEntries(Object.entries(answered).map(([end, answer]) => [ownPath + end, answer]));
  const follow = (followed, tag, same) => { follows[followed.slice(ownPath.length)] = { tag, same }; };
  const el = document.createElement("main");
  el.replaceChildren(...await draw({ org, repo, root: "/acme/web", rest: [], path: ownPath, at: repoLinks(org, repo), can: (p) => permissions.includes(p), follow, ...rest }));
  return { el, follows };
}
const hrefs = (el) => el.querySelectorAll("a").map((a) => a.getAttribute("href"));

test("a repository opens on main's README", async (t) => {
  const cases = [
    { name: "with who edited it last", readme: { html: "<h1>Web</h1>" }, facts: /^Ada edited it .+ ago$/ },
    { name: "cut at its first 1 MiB", readme: { html: "<h1>Web</h1>", truncated: true }, facts: /^Ada edited it .+ ago · Its first 1 MiB$/ },
    { name: "when who changed it can't be read", readme: { html: "<h1>Web</h1>" }, last: { status: 500 }, facts: /^$/ },
    { name: "as its text when it isn't Markdown", readme: { name: "README", path: "README", text: "Web" }, facts: /^$/, text: "Web" },
  ];
  for (const { name, readme, last = lastChanges, facts, text } of cases) {
    await t.test(name, async () => {
      const file = { name: "README.md", path: "README.md", truncated: false, ...readme };
      const { el } = await homeOf({ "/branches": { branches: [feature, main] }, "/tree": { commitSHA: "c0", entries, readme: file }, "/tree/commits": last });
      assert.equal(el.querySelector(".file-card-name").textContent, file.name);
      assert.match(el.querySelector(".file-card-facts").textContent, facts);
      assert.deepEqual(hrefs(el), ["/acme/web/blob/main/" + file.path, "/acme/web/blob/main/" + file.path]);
      assert.equal(el.querySelector(".file-card-text")?.textContent, text);
      assert.equal(Boolean(el.querySelector(".file-card-document-leading iframe")), text === undefined);
      assert.equal(el.querySelector(".tree"), null);
    });
  }
});

test("a repository without a README opens on main's files", async (t) => {
  const cases = [
    { name: "directories first, each beside its last commit", entries, rows: [["Api", ""], ["web", ""], ["go.mod", "Start"]] },
    { name: "or says that there are none, as after an empty first commit", entries: [], rows: [], note: "main holds no files yet." },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      const { el } = await homeOf({ "/branches": { branches: [main] }, "/tree": { commitSHA: "c0", entries: c.entries }, "/tree/commits": lastChanges });
      assert.equal(el.querySelector(".notice-title").textContent, "There is no README.md");
      assert.deepEqual(el.querySelectorAll(".tree-row").map((row) => [row.querySelector(".tree-row-name").textContent, row.querySelector(".tree-row-message").textContent]), c.rows);
      assert.equal(el.querySelector(".card-note")?.textContent, c.note);
    });
  }
});

test("a home whose files can't be read says why", async (t) => {
  const cases = [
    { name: "without a Git server", tree: { status: 503, code: "git.unavailable" }, title: "No Git server" },
    { name: "on any other failure", tree: { status: 500, code: "internal" }, title: "Can't read this directory" },
  ];
  for (const { name, tree, title } of cases) {
    await t.test(name, async () => {
      const { el } = await homeOf({ "/branches": { branches: [main] }, "/tree": tree, "/tree/commits": tree });
      assert.equal(el.querySelector(".empty-state-title").textContent, title);
    });
  }
});

// firstPushes are the pages that show the first push: the home, and Files.
const firstPushes = [["home", home], ["Files", ({ path: at, can, follow, at: links }) => repositoryFiles(org, repo, at, links, false, [], can, follow, false)]];

test("before main has a commit, the home and Files say how to push it", async (t) => {
  const start = 'cd web && git commit --allow-empty -m "chore: start"\ngit push -u origin main';
  const commandsOf = (url) => ["git remote add origin " + url + "\ngit branch -M main\ngit push -u origin main", "git clone " + url + "\n" + start];
  const cases = [
    { name: "over HTTPS, or SSH", servers: gitServers, commands: commandsOf(urls.https), note: /password over HTTPS: a personal token\. Or add an SSH key/ },
    { name: "over HTTPS alone", servers: { gitURL: gitServers.gitURL }, commands: commandsOf(urls.https), note: /a personal token\.$/ },
    { name: "over SSH alone", servers: { gitSSHURL: gitServers.gitSSHURL }, commands: commandsOf(urls.ssh), note: /^Git signs in with the keys on your account\.$/ },
    { name: "with no commands where the Git server has no address", servers: {}, commands: [], note: /has no address yet/ },
    { name: "with no commands for who may not push", servers: gitServers, permissions: ["repo.read"], commands: [], note: /^You may read this repository, but not push to it\.$/ },
  ];
  for (const { name, servers, permissions, commands, note } of cases) {
    for (const [page, draw] of firstPushes) {
      await t.test(name + ", on " + page, async () => {
        setConfig({ restURL: "https://console.test", ...servers });
        const { el, follows } = await homeOf({ "/branches": { branches: [] }, "/tags": { tags: [] } }, { permissions, draw });
        assert.equal(el.querySelector(".status-sentence-standing").textContent, "main has no commits yet.");
        assert.deepEqual(el.querySelectorAll(".line-stop-word").map((word) => word.textContent), ["Push", "Checks", "Preview", "Review", "Queue", "main"]);
        assert.deepEqual(el.querySelectorAll(".well").map((well) => well.textContent), commands);
        assert.match(el.querySelector(".notice").textContent, note);
        assert.deepEqual([follows["/branches"].tag, follows["/branches"].same], ['"t1"', undefined]); // any push draws it again
      });
    }
  }
});

test("the home follows main, and no other branch's pushes", async (t) => {
  const { follows } = await homeOf({ "/branches": { branches: [main, feature] }, "/tree": { commitSHA: "c0", entries }, "/tree/commits": lastChanges });
  const cases = [
    { name: "main moved", branches: [{ ...main, head: "c5" }, feature], same: false },
    { name: "another branch moved", branches: [main, { ...feature, head: "c5" }], same: true },
  ];
  for (const { name, branches, same } of cases) await t.test(name, () => assert.equal(follows["/branches"].same({ branches }), same));
});

test("a repository whose branches have no main yet opens on them", async () => {
  const { el, follows } = await homeOf({ "/branches": { branches: [feature] } });
  assert.equal(el.querySelector(".empty-state-title").textContent, "main has no commits yet");
  assert.deepEqual(hrefs(el), ["/acme/web/branches"]);
  assert.equal(follows["/branches"].same, undefined); // main's first commit draws it again
});

test("the Branches page switches between the active branches and the archived ones", async (t) => {
  const branches = [{ ...feature, status: "empty", commit: { message: "Find it", author: ada } }];
  const answered = { "/branches": { branches }, "/archived-branches": { archivedCount: 3, branches: [] }, "/environments": { environments: [] } };
  const active = ["Active1", "/acme/web/branches"], archived = ["Archived3", "/acme/web/branches?state=archived"];
  const cases = [
    { name: "at its own address", search: "", shown: active, other: archived },
    { name: "at the archived ones'", search: "?state=archived", shown: archived, other: active },
  ];
  for (const { name, search, shown, other } of cases) {
    await t.test(name, async () => {
      location.search = search;
      const { el } = await homeOf(answered, { draw: branchesPage, fail: assert.fail });
      location.search = "";
      const segments = (pressed) => el.querySelectorAll(".segment").filter((segment) => segment.getAttribute("aria-pressed") === pressed).map((segment) => [segment.textContent, segment.getAttribute("value")]);
      assert.deepEqual([segments("true"), segments("false")], [[shown], [other]]);
    });
  }
});
