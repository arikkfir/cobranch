// Tests of how a repository's pages show what changes elsewhere: the shell (lib/repository.js) follows what a page
// read, and draws again once it changes, together with the mirrors its heading counts, whose count alone changes, and how
// the repository stands, which changes the heading in place; and of how a number alone opens the page of the branch that
// has it. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const app = document.createElement("div");
document.getElementById = (id) => id === "app" ? app : null;
document.body.append(app);
globalThis.window = globalThis;
globalThis.location = { href: "http://console.test/", pathname: "/", search: "", hash: "" };
globalThis.history = { state: null, replaceState() {}, pushState() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.addEventListener = () => {};
globalThis.requestAnimationFrame = () => 0;
globalThis.IntersectionObserver = globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.HTMLTextAreaElement = class { get value() { return this.text ?? ""; } set value(text) { this.text = text; } }; // as lib/codemarks.js reads it
globalThis.MutationObserver = class { observe() {} disconnect() {} };
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;

const org = { id: "o1", slug: "acme", name: "Acme", visibility: "private", viewerPermissions: ["org.read"] };
const repo = { id: "r1", slug: "web", name: "Website", description: "", visibility: "private", viewerPermissions: ["repo.read", "repo.manage", "issues.read"] };
const standing = { main: { state: "undelivered", environments: [] }, branches: { openCount: 3, movingCount: 2 }, runningRunCount: 1, issues: { openCount: 4 } };
const answers = { "/orgs/acme/repos/web": repo, "/orgs/acme/repos/web/standing": standing, "/orgs/acme/repos/web/mirrors": { mirrors: [] }, "/orgs/acme/agents": { agents: [] },
  "/orgs/acme/tasks": { tasks: [] }, "/orgs/acme/spend": { agents: [] }, "/installation": { publicAccess: "allowed" },
  "/orgs/acme/repos/web/settings-summary": { access: { memberCount: 1, agentCount: 0, apiKeyCount: 0 }, mirrors: { mirrorCount: 0, failingMirrorCount: 0, waitingMirrorCount: 0 }, reviewers: { reviewerCount: 0, requiredReviewerCount: 0 } },
  "/orgs/acme/repos/web/branches/main": { name: "main", requirements: { annotations: [], linkedIssue: false, resolvedThreads: true } } };
let reads = []; // the API paths read outright, in order
let waits = []; // the reads that wait for a change, each { path, change } until the page abandons it
globalThis.fetch = (url, { headers = {}, signal } = {}) => {
  const path = new URL(url, "http://console.test").pathname.replace(/^\/v1/, "");
  const answer = { status: 200, ok: true, headers: { get: (k) => k === "ETag" ? '"e1"' : null }, json: async () => answers[path] };
  if (!headers["If-None-Match"]) {
    reads.push(path);
    return answers[path] ? Promise.resolve(answer) : new Promise(() => {});
  }
  return new Promise((resolve, reject) => {
    const wait = { path, query: new URL(url, "http://console.test").search, change: () => resolve(answer) };
    waits.push(wait);
    signal.addEventListener("abort", () => { waits = waits.filter((w) => w !== wait); reject(signal.reason); });
  });
};
const { repoPages, tabPages } = await import("../public/assets/lib/assets.js");
const { unfollow } = await import("../public/assets/lib/state.js");
repoPages.set("agents", await import("../public/assets/pages/repo/agents.js"));
repoPages.set("settings", await import("../public/assets/pages/repo/settings.js"));
tabPages.set("repo/settings", new Map([["", await import("../public/assets/pages/repo/settings/index.js")]]));
const { showRepository } = await import("../public/assets/lib/repository.js");

// within waits for holds to answer true, a second at most, which is longer than a page waits out a burst of changes.
const within = async (holds) => {
  for (let i = 0; i < 100 && !holds(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  return holds();
};

// headingShown is the heading of the page shown last: the pages before it are still there, since nothing here observes a
// page drawing.
const headingShown = () => app.querySelector(".app-content").children.findLast((el) => el.classList.contains("app-page-heading"));
// saidByTiles is what each of its Tiles says, by the Tile's words.
const saidByTiles = () => Object.fromEntries(headingShown().querySelector(".tiles").children.map((tile) => [tile.firstChild.textContent, tile.querySelector(".tile-note").textContent]));

test("a repository's page draws again once what it shows changes elsewhere", async (t) => {
  const root = "/orgs/acme/repos/web";
  const cases = [
    { name: "General, the repository: the whole route, its heading with it", page: "settings", changed: root, want: "/orgs/acme" },
    { name: "Agents, the organization's agents", page: "agents", changed: "/orgs/acme/agents", want: "/orgs/acme/agents" },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      location.pathname = "/acme/web/" + c.page;
      await showRepository(org, (p) => org.viewerPermissions.includes(p), { label: "Acme" }, {}, "web", c.page, []);
      // What the page follows settles once the shell follows its lists, a task after it drew.
      await new Promise((resolve) => setTimeout(resolve, 50));
      reads = [];
      const wait = waits.find((w) => w.path === c.changed);
      assert.ok(wait, "the page doesn't follow " + c.changed);
      wait.change();
      assert.ok(await within(() => reads.includes(c.want)), "the page didn't read " + c.want + " again");
      unfollow();
    });
  }
});

// The list of mirrors changes at each check of one, every few minutes: a page drawn again each time would interrupt
// whoever reads it.
test("the mirrors a repository's heading counts change the count, and draw nothing again", async () => {
  const list = "/orgs/acme/repos/web/mirrors";
  let draws = 0;
  repoPages.set("read", { under: "agents", default: async () => { draws++; return [document.createElement("p")]; } });
  location.pathname = "/acme/web/read";
  await showRepository(org, (p) => org.viewerPermissions.includes(p), { label: "Acme" }, {}, "web", "read", []);
  const follower = () => waits.find((w) => w.path === list);
  const count = headingShown().querySelector(".page-header-line").children.find((el) => el.getAttribute("href")?.endsWith("/settings/mirrors"));
  assert.ok(await within(follower), "the page doesn't follow the mirrors");
  assert.equal(count.hidden, true);
  answers[list] = { mirrors: [{ id: "m1" }] };
  const wait = follower();
  waits = waits.filter((w) => w !== wait);
  reads = [];
  wait.change();
  assert.ok(await within(() => !count.hidden), "the heading still counts no mirror");
  assert.equal(count.textContent, "1 mirror");
  assert.ok(await within(follower), "the page stopped following the mirrors");
  await new Promise((resolve) => setTimeout(resolve, 400)); // longer than a page waits before it draws again
  assert.equal(draws, 1);
  assert.deepEqual(reads, [], "a check of a mirror read what the heading says again");
  answers[list] = { mirrors: [] };
  unfollow();
});

// A page that shows how its repository stands changes what it shows in place, and the shell tells the heading the same.
test("how a repository stands changes its heading in place, and draws nothing again", async () => {
  const path = "/orgs/acme/repos/web/standing";
  let draws = 0;
  repoPages.set("issues", await import("../public/assets/pages/repo/issues.js"));
  repoPages.set("read", { under: "issues", default: async ({ follow, standing: { path, read } }) => {
    draws++;
    follow(path, (await read()).tag, () => true);
    return [document.createElement("p")];
  } });
  location.pathname = "/acme/web/read";
  await showRepository(org, (p) => ["org.read", "issues.read"].includes(p), { label: "Acme" }, {}, "web", "read", []);
  const heading = headingShown(), follower = () => waits.find((w) => w.path === path);
  assert.ok(await within(follower), "the page doesn't follow how the repository stands");
  assert.equal(heading.hasAttribute("aria-busy"), false, "the heading is still hidden");
  assert.equal(saidByTiles().Issues, "4 open");
  answers[path] = { ...standing, issues: { openCount: 5 } };
  reads = [];
  follower().change();
  assert.ok(await within(() => saidByTiles().Issues === "5 open"), "the heading still says " + saidByTiles().Issues);
  assert.equal(headingShown(), heading);
  assert.equal(draws, 1);
  assert.ok(!reads.includes(path), "the heading read again what the page had just learnt");
  answers[path] = standing;
  unfollow();
});

test("a repository's Issues follow how many issues each group holds, beside the mirrors the heading counts", async () => {
  const views = "/orgs/acme/issue-views", groups = "/orgs/acme/issues/groups";
  const view = { id: "all", name: "All issues", builtIn: true, definition: { layout: "table", filter: { match: "all", conditions: [] }, groupBy: ["status"], sort: [], properties: [] } };
  Object.assign(answers, { [views]: { views: [view] }, [views + "/all"]: view, [groups]: { count: 0, groups: [] }, "/orgs/acme/members": { members: [] },
    "/orgs/acme/labels": { labels: [] }, "/orgs/acme/repos": { repositories: [repo] }, "/orgs/acme/issues": { issues: [] }, "/orgs/acme/home": {} });
  repoPages.set("issues", await import("../public/assets/pages/repo/issues.js"));
  location.pathname = "/acme/web/issues";
  await showRepository(org, (p) => ["org.read", "issues.read"].includes(p), { label: "Acme" }, {}, "web", "issues", []);
  const followed = () => new Set(waits.map((w) => w.path));
  assert.ok(await within(() => followed().has("/orgs/acme/repos/web/mirrors")), "the page doesn't follow the mirrors");
  await new Promise((resolve) => setTimeout(resolve, 50)); // the page has drawn, and follows all it follows
  assert.ok(followed().has(groups), "the page doesn't follow its groups, only " + [...followed()]);
  unfollow();
});

// A branch's page follows two queries of the runs while the merge queue tests it: its Jobs tab's runs of the branch,
// and its merge card's runs of the candidate. One with a key of its own takes no other's place.
test("a page follows two queries of one list when one names a key", async (t) => {
  const runs = "/orgs/acme/repos/web/runs";
  const cases = [
    { name: "without a key, the later query takes the earlier's place", key: undefined, want: ["?branch=b&waitSeconds=15"] },
    { name: "with a key, both are followed", key: runs + "?sha=c", want: ["?branch=b&waitSeconds=15", "?sha=c&waitSeconds=15"] },
  ];
  for (const c of cases) {
    await t.test(c.name, async () => {
      repoPages.set("twice", { under: "agents", heading: false, default: async ({ follow }) => {
        follow(runs + "?sha=c", '"t1"', null, c.key);
        follow(runs + "?branch=b", '"t2"');
        return [document.createElement("p")];
      } });
      location.pathname = "/acme/web/twice";
      await showRepository(org, (p) => org.viewerPermissions.includes(p), { label: "Acme" }, {}, "web", "twice", []);
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.deepEqual(waits.filter((w) => w.path === runs).map((w) => w.query).sort(), c.want);
      unfollow();
    });
  }
});

test("a number alone opens the page of the branch that has it", async (t) => {
  const numbers = "/orgs/acme/repos/web/branch-numbers/";
  answers[numbers + "412"] = { number: 412, id: "b412", name: "feature/push worker", archived: false };
  answers[numbers + "7"] = { number: 7, id: "b7", name: "fix/one", archived: true };
  const cases = [
    { name: "a live branch's, by its name", number: "412", want: "/acme/web/branches/feature/push%20worker" },
    { name: "a live branch's, at the tab and message the address names", number: "412", search: "?tab=changes", hash: "#m1",
      want: "/acme/web/branches/feature/push%20worker?tab=changes#m1" },
    { name: "an archived branch's, by its ID", number: "7", want: "/acme/web/archived/b7" },
    { name: "the repository's home, for a number no branch has", number: "99", status: 404, want: "/acme/web" },
  ];
  const { fetch } = globalThis;
  for (const c of cases) {
    await t.test(c.name, async () => {
      Object.assign(location, { pathname: "/acme/web/" + c.number, search: c.search || "", hash: c.hash || "" });
      if (c.status) {
        globalThis.fetch = (url, init) => url.endsWith(numbers + c.number)
          ? Promise.resolve({ status: c.status, ok: false, headers: { get: () => null }, json: async () => ({ code: "branch.not_found" }) }) : fetch(url, init);
      }
      let opened = null;
      history.replaceState = (_, __, url) => { opened ??= url; };
      await showRepository(org, (p) => org.viewerPermissions.includes(p), { label: "Acme" }, {}, "web", c.number, []);
      Object.assign(globalThis, { fetch });
      assert.equal(opened, c.want);
      unfollow();
    });
  }
});

test("a repository's page drawn again keeps its reader's place in it, and the parts that it draws as they were", async (t) => {
  t.after(() => repoPages.delete("runs"));
  const list = "/orgs/acme/agents", draws = [];
  repoPages.set("runs", { nav: { label: "Jobs", order: 1 }, heading: false, default: async ({ kept, follow }) => {
    kept.activity ??= document.createElement("aside");
    const rows = document.createElement("ul"), more = document.createElement("button");
    rows.id = "rows";
    more.id = "more";
    follow(list, '"e1"');
    draws.push({ rows, more, activity: kept.activity });
    return [rows, more, kept.activity];
  } });
  location.pathname = "/acme/web/runs";
  await showRepository(org, (p) => org.viewerPermissions.includes(p), { label: "Acme" }, {}, "web", "runs", []);
  await new Promise((resolve) => setTimeout(resolve, 50));
  const [first] = draws, { remove } = first.activity;
  first.activity.remove = () => assert.fail("the activity was taken out of the page");
  first.rows.scrollTop = 120;
  first.more.focus();
  waits.find((w) => w.path === list).change();
  assert.ok(await within(() => draws[1]?.rows.isConnected), "the page wasn't drawn again");
  const [, { rows, more, activity }] = draws;
  assert.deepEqual([rows.scrollTop, document.activeElement === more, activity === first.activity, activity.isConnected, first.rows.isConnected], [120, true, true, true, false]);
  first.activity.remove = remove;
  unfollow();
});
