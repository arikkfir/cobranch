// Tests of a repository's home (pages/repo/index.js): main's README, or what Cobranch wrote in its place or main's files
// where it has none (lib/writtenoverview.js), how the repository stands and what it did beside it (lib/repositoryaside.js), the first push of a repository whose main has no commits
// (lib/clone.js), and what it follows; and of its branches at their own address (pages/repo/branches.js). Run with
// `node --test web/console/tests/`.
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
const { standingReader } = await import("../public/assets/lib/repositoryheading.js");
const { setConfig } = await import("../public/assets/lib/state.js");
const home = (await import("../public/assets/pages/repo/index.js")).default;
const branchesPage = (await import("../public/assets/pages/repo/branches.js")).default;

const org = { slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, repo = { slug: "web", name: "Web" };
const main = { name: "main", head: "c0" }, feature = { name: "feature/x", head: "c9", status: "ready" };
const ada = { name: "Ada", at: "2026-12-20T09:00:00Z" };
const entries = [{ kind: "blob", name: "go.mod", path: "go.mod" }, { kind: "tree", name: "web", path: "web" }, { kind: "tree", name: "Api", path: "Api" }];
const lastChanges = { count: 2, latestSHA: "c1", entries: { "README.md": "c1", "go.mod": "c2" }, commits: [{ sha: "c1", message: "Say what it is", author: ada }, { sha: "c2", message: "Start\n\nBody", author: ada }] };
const gitServers = { gitURL: "https://git.test", gitSSHURL: "ssh://git@git.test" };
const urls = { https: "https://git.test/acme/web.git", ssh: "ssh://git@git.test/acme/web.git" };
let homeCount = 0; // a repository's figures are kept for a minute, so each home here has a path of its own, unless a test names it

// production runs main's head, c0, and standingOf is how a repository stands whose main is there, but for what of it
// says otherwise.
const production = { id: "e1", target: { id: "t1", displayName: "production", username: "production" }, state: "live", commit: "c0", health: "healthy", paused: false };
const standingOf = (of = {}) => ({ main: { commit: "c0", state: "live", environments: [production] }, branches: { openCount: 0, movingCount: 0 }, runningRunCount: 0, ...of });
const unborn = { main: { state: "undelivered", environments: [] } };

// homeOf is the home of the repository whose API answers what answered says, by the end of the path: its element, and
// what it follows, by path.
async function homeOf(answered, { permissions = ["repo.push"], orgPermissions = [], draw = home, ownPath = path + ++homeCount, ...rest } = {}) {
  const follows = {};
  answers = Object.fromEntries(Object.entries({ "/standing": standingOf(), ...answered }).map(([end, answer]) => [ownPath + end, answer]));
  const follow = (followed, tag, same) => { follows[followed.slice(ownPath.length)] = { tag, same }; };
  const el = document.createElement("main");
  el.replaceChildren(...await draw({ org, repo, root: "/acme/web", rest: [], path: ownPath, at: repoLinks(org, repo), standing: standingReader(ownPath), can: (p) => permissions.includes(p), orgCan: (p) => orgPermissions.includes(p), follow, ...rest }));
  await new Promise((resolve) => setTimeout(resolve)); // the figures come once the home shows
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
      const { el } = await homeOf({ "/tree": { commitSHA: "c0", entries, readme: file }, "/tree/commits": last });
      assert.equal(el.querySelector(".file-card-name").textContent, file.name);
      assert.match(el.querySelector(".file-card-facts").textContent, facts);
      assert.deepEqual(hrefs(el.querySelector(".repository-home-main")), ["/acme/web/blob/main/" + file.path, "/acme/web/blob/main/" + file.path]);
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
      const { el } = await homeOf({ "/tree": { commitSHA: "c0", entries: c.entries }, "/tree/commits": lastChanges });
      assert.equal(el.querySelector(".notice-title").textContent, "There is no README.md");
      assert.deepEqual(el.querySelectorAll(".tree-row").map((row) => [row.querySelector(".tree-row-name").textContent, row.querySelector(".tree-row-message").textContent]), c.rows);
      assert.equal(el.querySelector(".card-note")?.textContent, c.note);
    });
  }
});

// withoutReadme is what the API answers of a repository without a README, and overviewOf what its home then opens on: the
// title of its notice, where its button leads, and how many documents and files it shows.
const withoutReadme = { "/tree": { commitSHA: "c0", entries }, "/tree/commits": lastChanges };
const overviewOf = (el) => {
  const part = el.querySelector(".repository-home-main"), notice = part.querySelector(".notice");
  return { ai: notice.classList.contains("notice-ai"), title: notice.querySelector(".notice-title").textContent, to: notice.querySelector("a")?.getAttribute("href"),
    documents: part.querySelectorAll(".file-card-document-leading iframe").length, files: part.querySelectorAll(".tree-row").length };
};
const written = { state: "written", text: "# Web", html: "<h1>Web</h1>", commit: "c0", writtenAt: new Date().toISOString() };

test("a repository without a README opens on the overview that Cobranch wrote", async (t) => {
  const failure = { failedAt: new Date().toISOString(), reason: "key_refused", provider: "anthropic" }, models = "/acme/settings/models";
  const missing = { ai: false, title: "There is no README.md", documents: 0, files: 3 }, wrote = { ai: true, title: "Cobranch wrote this overview", documents: 1, files: 0 };
  const cases = [
    { name: "written", overview: written, want: { ...wrote, to: undefined } },
    { name: "with the way to the models once a newer one failed", overview: { ...written, state: "failed", failure }, want: { ...wrote, to: models } },
    { name: "or on the files while it is being written", overview: { state: "writing" }, want: { ai: true, title: "Cobranch is writing an overview", to: undefined, documents: 0, files: 3 } },
    { name: "or on the files with the way to choose a model", overview: { state: "no_model" }, want: { ...missing, to: models } },
    { name: "or on the files where it can't be read", overview: { status: 500, code: "internal" }, want: { ...missing, to: undefined } },
  ];
  for (const { name, overview, want } of cases) {
    await t.test(name, async () => {
      const { el } = await homeOf({ ...withoutReadme, "/written-overview": overview }, { orgPermissions: ["org.manage"] });
      assert.deepEqual(overviewOf(el), want);
    });
  }
  await t.test("and a visitor, who reads none, on the files", async () => {
    const { el, follows } = await homeOf({ ...withoutReadme, "/written-overview": written }, { org: { ...org, viewerPermissions: ["org.view"] } });
    assert.deepEqual(overviewOf(el), { ...missing, to: undefined });
    assert.equal(follows["/written-overview"].tag, null);
  });
});

test("the overview comes in place, and stays under a notice that changes", async () => {
  const { el, follows } = await homeOf({ ...withoutReadme, "/written-overview": { state: "writing" } });
  const { tag, same } = follows["/written-overview"], documentOf = () => el.querySelector(".file-card-document-leading");
  assert.equal(tag, '"t1"');
  assert.ok(same(written), "what the overview became doesn't draw the page again");
  assert.deepEqual(overviewOf(el), { ai: true, title: "Cobranch wrote this overview", to: undefined, documents: 1, files: 0 });
  const shown = documentOf();
  assert.ok(same({ ...written, commit: "c9" }));
  assert.match(el.querySelector(".notice").textContent, /From the code at c9/);
  assert.equal(documentOf(), shown, "the document that is the same stays");
  assert.ok(same({ state: "off" }));
  assert.deepEqual(overviewOf(el), { ai: false, title: "There is no README.md", to: undefined, documents: 0, files: 3 });
});

test("a home whose files can't be read says why", async (t) => {
  const cases = [
    { name: "without a Git server", tree: { status: 503, code: "git.unavailable" }, title: "No Git server" },
    { name: "on any other failure", tree: { status: 500, code: "internal" }, title: "Can’t read this directory" },
  ];
  for (const { name, tree, title } of cases) {
    await t.test(name, async () => {
      const { el } = await homeOf({ "/tree": tree, "/tree/commits": tree });
      assert.equal(el.querySelector(".empty-state-title").textContent, title);
    });
  }
});

// firstPushes are the pages that show the first push, each with what it follows: the home, and Files.
const firstPushes = [["home", home, "/standing"], ["Files", (ctx) => repositoryFiles({ ...ctx, rest: [] }, false), "/branches"]];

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
    for (const [page, draw, followed] of firstPushes) {
      await t.test(name + ", on " + page, async () => {
        setConfig({ restURL: "https://console.test", ...servers });
        const { el, follows } = await homeOf({ "/standing": standingOf(unborn), "/branches": { branches: [] }, "/tags": { tags: [] } }, { permissions, draw });
        assert.equal(el.querySelector(".status-sentence-standing").textContent, "main has no commits yet.");
        assert.deepEqual(el.querySelectorAll(".line-stop-word").map((word) => word.textContent), ["Push", "Checks", "Preview", "Review", "Queue", "main"]);
        assert.deepEqual(el.querySelectorAll(".well").map((well) => well.textContent), commands);
        assert.match(el.querySelector(".notice").textContent, note);
        assert.equal(follows[followed].tag, '"t1"');
        assert.ok(!follows[followed].same?.(standingOf()), "main's first push doesn't draw it again");
      });
    }
  }
});

test("the home follows how the repository stands, and draws again once main moves", async (t) => {
  const { el, follows } = await homeOf({ "/tree": { commitSHA: "c0", entries }, "/tree/commits": lastChanges });
  const cases = [
    { name: "main moved", now: standingOf({ main: { commit: "c5", state: "delivering", environments: [] } }), same: false, branches: "Only main" },
    { name: "a branch was pushed", now: standingOf({ branches: { openCount: 1, movingCount: 1 } }), same: true, branches: "1 branch" },
  ];
  for (const { name, now, same, branches } of cases) {
    await t.test(name, () => {
      assert.equal(follows["/standing"].same(now), same);
      assert.equal(el.querySelectorAll(".standing-title")[1].textContent, branches);
    });
  }
});

test("a repository whose branches have no main yet opens on them", async (t) => {
  const { el, follows } = await homeOf({ "/standing": standingOf({ ...unborn, branches: { openCount: 1, movingCount: 1 } }) });
  assert.equal(el.querySelector(".empty-state-title").textContent, "main has no commits yet");
  assert.deepEqual(hrefs(el), ["/acme/web/branches"]);
  const cases = [
    { name: "until main's first commit", now: standingOf(), same: false },
    { name: "until the last of them is gone", now: standingOf(unborn), same: false },
    { name: "and no other change of theirs", now: standingOf({ ...unborn, branches: { openCount: 2, movingCount: 1 } }), same: true },
  ];
  for (const { name, now, same } of cases) await t.test(name, () => assert.equal(follows["/standing"].same(now), same));
});

// rowsOf are the rows of the home's Now: each its title, its note, and where it leads.
const rowsOf = (el) => el.querySelectorAll(".standing").map((row) => [row.querySelector(".standing-title").textContent, row.querySelector(".standing-note")?.textContent, row.getAttribute("href")]);

test("beside the README, Now says how main, the branches and the issues stand", async (t) => {
  const failed = { ...production, state: "failed", delivery: { number: 7, kind: "deliver", commit: "c0", state: "failed", endedAt: new Date().toISOString() } };
  const cases = [
    { name: "each leads to what it is about", standing: standingOf({ branches: { openCount: 3, movingCount: 1, needsViewerCount: 2 }, issues: { openCount: 6, blockedCount: 1 } }),
      rows: [["main is live", "c0 runs in production", "/acme/web/environments/e1"], ["3 branches", "2 need you", "/acme/web/branches"], ["6 issues open", "1 is blocked", "/acme/web/issues"]] },
    { name: "a failed delivery leads to itself", standing: standingOf({ main: { commit: "c0", state: "failed", environments: [failed] } }),
      rows: [["main is not live", "The delivery of c0 failed just now", "/acme/web/environments/e1/7"], ["Only main", "No branch is open", "/acme/web/branches"]] },
    { name: "a repository without environments, to a viewer who reads no issues", standing: standingOf({ main: { commit: "c0", state: "undelivered", environments: [] } }),
      rows: [["Nothing is delivered yet", "No environment follows main", "/acme/web/environments"], ["Only main", "No branch is open", "/acme/web/branches"]] },
  ];
  for (const { name, standing, rows } of cases) {
    await t.test(name, async () => {
      const { el } = await homeOf({ "/standing": standing, "/tree": { commitSHA: "c0", entries }, "/tree/commits": lastChanges });
      assert.deepEqual(rowsOf(el), rows);
    });
  }
});

test("beside the README, the last 30 days say what they came to", async (t) => {
  const none = { mergedBranchCount: 0, runs: { successCount: 0, failureCount: 0 }, deliveries: { successCount: 0, failureCount: 0 }, days: [], people: { count: 0, latest: [] }, agents: { count: 0, latest: [] }, gitDataBytes: 0 };
  const somebody = (n) => ({ id: "p" + n, username: "p" + n, displayName: "P" + n }), many = (count) => ({ count, latest: Array.from({ length: Math.min(count, 10) }, (_, i) => somebody(i)) });
  const cases = [
    { name: "with their figures, who worked, and the Git data", figures: { ...none, mergedBranchCount: 31, gitDataBytes: 84 << 20, people: many(4), agents: many(3) },
      titles: ["Now", "The last 30 days", "Who works on it", "About"], values: ["31"], people: 4, agents: 3, captions: ["4 people and 3 agents"] },
    { name: "with nine faces at most, four of them agents' where many people work too", figures: { ...none, mergedBranchCount: 31, people: many(12), agents: many(6) },
      titles: ["Now", "The last 30 days", "Who works on it"], values: ["31"], people: 5, agents: 4, captions: ["12 people and 6 agents"] },
    { name: "with somebody whom no account holds among the people", figures: { ...none, mergedBranchCount: 31, people: { count: 2, latest: [somebody(1), { id: "p2", displayName: "Ada" }] } },
      titles: ["Now", "The last 30 days", "Who works on it"], values: ["31"], people: 1, unclaimed: 1, agents: 0, captions: ["2 people"] },
    { name: "quiet ones, which say so", figures: none, titles: ["Now", "The last 30 days"], values: [], people: 0, agents: 0, captions: ["Nothing was pushed, merged or delivered."] },
    { name: "unread ones, with a way to read them again", figures: { status: 500, code: "internal" }, titles: ["Now", "The last 30 days"], values: [], people: 0, agents: 0,
      captions: ["These figures couldn’t be read just now."], button: "Try again" },
  ];
  for (const { name, figures, titles, values, people, unclaimed = 0, agents, captions, button } of cases) {
    await t.test(name, async () => {
      const { el } = await homeOf({ "/tree": { commitSHA: "c0", entries }, "/tree/commits": lastChanges, "/statistics": figures });
      const column = el.querySelector(".repository-aside"), textsOf = (selector) => column.querySelectorAll(selector).map((one) => one.textContent);
      assert.deepEqual(textsOf(".side-section-title"), titles);
      assert.deepEqual(textsOf(".statistic-value"), values);
      assert.deepEqual([".avatar-person", ".avatar-unclaimed", ".avatar-agent", ".avatar-machine"].map((face) => textsOf(face).length), [people, unclaimed, agents, 0]);
      assert.deepEqual(textsOf(".caption"), captions);
      assert.equal(column.querySelector("button")?.textContent, button);
    });
  }
});

test("beside the README, what the code says of itself leads to where it says so", async () => {
  const none = { successCount: 0, failureCount: 0 }, nobody = { count: 0, latest: [] };
  const facts = { commit: "c0", languages: [{ name: "Go", bytes: 3 }, { name: "SQL", bytes: 1 }], licenses: [{ path: "docs/LICENSE", spdxID: "MIT" }], commitCount: 12, firstCommitAt: "2019-03-03T12:00:00Z",
    latestTag: { name: "v0.0.2", createdAt: new Date().toISOString() } };
  const { el, follows } = await homeOf({ "/tree": { commitSHA: "c0", entries }, "/tree/commits": lastChanges,
    "/statistics": { mergedBranchCount: 0, runs: none, deliveries: none, days: [], people: nobody, agents: nobody, gitDataBytes: 2048, facts } });
  const column = el.querySelector(".repository-aside"), tagRow = ["v0.0.2", "The latest tag, just now", "/acme/web/tree/v0.0.2"];
  assert.deepEqual(column.querySelectorAll(".side-section-title").map((title) => title.textContent), ["Now", "The last 30 days", "Written in", "About"]);
  assert.deepEqual(column.querySelectorAll(".meter-low").map((meter) => meter.querySelector(".meter-head").textContent), ["Go 75%", "SQL 25%"]);
  assert.deepEqual(column.querySelectorAll(".side-line-words").map((line) => line.textContent), ["12 commits since " + new Date(2019, 2).toLocaleDateString(undefined, { month: "long", year: "numeric" }), "2.0 KiB of Git data", "MIT License"]);
  assert.deepEqual(hrefs(column).slice(-2), ["/acme/web/commits/main", "/acme/web/blob/main/docs/LICENSE"]);
  assert.deepEqual(rowsOf(el).at(-1), tagRow);
  follows["/standing"].same(standingOf({ branches: { openCount: 5, movingCount: 5 } }));
  assert.deepEqual(rowsOf(el).slice(-2), [["5 branches", "Pushed to in the last week", "/acme/web/branches"], tagRow]);
});

test("beside the README, a tag leaves with the figures that no longer have it", async () => {
  const none = { successCount: 0, failureCount: 0 }, nobody = { count: 0, latest: [] }, ownPath = path + "-tagged";
  const homeWith = (tag, again) => homeOf({ "/tree": { commitSHA: "c0", entries }, "/tree/commits": lastChanges,
    "/statistics": { mergedBranchCount: 0, runs: none, deliveries: none, days: [], people: nobody, agents: nobody, gitDataBytes: 0,
      facts: { commit: "c0", languages: [], licenses: [], commitCount: 0, ...tag } } }, { ownPath, again });
  const tags = ({ el }) => rowsOf(el).map(([title]) => title).filter((title) => title === "v0.0.2");
  assert.deepEqual(tags(await homeWith({ latestTag: { name: "v0.0.2", createdAt: new Date().toISOString() } })), ["v0.0.2"]);
  assert.deepEqual(tags(await homeWith({}, true)), []);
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
