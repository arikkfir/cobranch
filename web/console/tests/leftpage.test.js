// Tests of a page that its reader leaves before it drew (lib/router.js unlessLeft): however late what it reads answers,
// the page on screen is the one that they opened after it, which goes on following what it shows. Where such a page would
// have led them is in redirects.test.js.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answers, app, asked, hold, statuses } from "./support/shell.js";

globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };

const { consolePages, orgPages, repoPages } = await import("../public/assets/lib/assets.js");
const { h } = await import("../public/assets/lib/dom.js");
const { go } = await import("../public/assets/lib/router.js");
const state = await import("../public/assets/lib/state.js");

const drawsTitle = (title) => ({ crumbs: [{ label: title }], default: ({ main }) => main.replaceChildren(h("h1", {}, title)) });
orgPages.set("", drawsTitle("Overview")).set("repos", drawsTitle("Repositories"));
consolePages.set("help", drawsTitle("Help"));
repoPages.set("", { nav: { label: "Overview", order: 0 }, heading: false, default: () => [h("h1", {}, "A repository")] });
state.setConfig({ restURL: "", authURL: "/auth", gitURL: "", gitSSHURL: "" });
state.setOrgs([{ slug: "acme", name: "Acme" }]);
Object.assign(answers, {
  "/me": { username: "noa" }, "/orgs/acme": { slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, "/orgs/acme/roles": { roles: [] }, "/orgs/acme/agents": { agents: [] },
  "/orgs/acme/repos/web": { id: "r1", slug: "web", name: "Web", description: "", viewerPermissions: ["repo.read"] },
  "/home": { yours: { repositories: [] }, public: { repositories: [] } }, "/principals/dana": { kind: "user", username: "dana", displayName: "Dana", organizations: [] },
  "/me/invitations": { invitations: [] }, "/me/join-requests": { joinRequests: [] }, "/auth/providers": { providers: [], seeded: [] }, "/auth/authorizations/t1": { client: { id: "https://app.test/client", name: "App" }, redirectURI: "https://app.test/back" },
});

// moveTo moves to path, and answers once all that does without waiting for a timer is done, as turns does.
const turns = async () => { for (let turn = 0; turn < 30; turn++) await new Promise((resolve) => setImmediate(resolve)); };
async function moveTo(path) {
  location.href = "https://cobranch.test" + path;
  go(path);
  await turns();
}
const shown = () => [app.querySelectorAll("h1").filter((el) => !el.closest(".app-pending")).map((el) => el.textContent), document.title];

test("a page that its reader left before it drew never shows over the one they opened after it", async (t) => {
  const noa = { id: "u1", username: "noa", displayName: "Noa Levi", emails: [], permissions: [] };
  const cases = [
    { name: "an organization", at: "/acme", late: "/orgs/acme" },
    { name: "an organization whose roles are late", at: "/acme", late: "/orgs/acme/roles" },
    { name: "an organization that doesn't answer", at: "/acme", late: "/orgs/acme", status: 503 },
    { name: "an organization that isn't there", at: "/nowhere", late: "/orgs/nowhere" },
    { name: "one that isn't there, whose reader's session is read late", at: "/nowhere", late: "/me" },
    { name: "one that isn't there, under the organization shown last", at: "/nowhere", late: "/orgs/acme" },
    { name: "one that asks who is signed out to sign in", at: "/nowhere", late: "/orgs/nowhere", me: null },
    { name: "a repository", at: "/acme/web", late: "/orgs/acme/repos/web" },
    { name: "a repository that isn't there", at: "/acme/gone", late: "/orgs/acme/repos/gone" },
    { name: "Home", at: "/", late: "/home" },
    { name: "Home, under the organization shown last", at: "/", late: "/orgs/acme" },
    { name: "a page of the Console's own", at: "/help", late: "/orgs/acme" },
    { name: "a person", at: "/@dana", late: "/orgs/acme" },
    { name: "the way to an organization", at: "/new", late: "/me/invitations" },
    { name: "the sign-in page", at: "/sign-in", late: "/auth/providers", me: null },
    { name: "an app that asks to act for the reader", at: "/authorize/t1", late: "/auth/authorizations/t1" },
  ];
  for (const { name, at, late, status, me = noa } of cases) {
    await t.test(name, async () => {
      state.setMe(me);
      const release = hold(late, 1);
      await moveTo(at);
      await moveTo("/acme/repos");
      const opened = [["Repositories"], "Repositories · Cobranch"];
      assert.deepEqual(shown(), opened);
      if (status) statuses[late] = status;
      release();
      await turns();
      delete statuses[late];
      assert.deepEqual(shown(), opened);
    });
  }
});

test("a page that its reader left before it drew stops nothing that the next page follows", async (t) => {
  const agentID = "0191d2a0-0000-7000-8000-00000000000a", web = "/orgs/acme/repos/web", sha = "e41b6a2".padEnd(40, "0"), createdAt = new Date().toISOString();
  const run = { number: 7, ref: "refs/heads/main", sha, state: "running", reason: "", trigger: { kind: "push" }, attempt: 1, job: { displayName: "ci/test" }, queuedAt: createdAt, startedAt: createdAt,
    definition: { name: "ci/test", kind: "pod", on: { push: {} }, permissions: [], pod: { containers: [{ name: "test", image: "golang:1.27" }] } } };
  Object.assign(answers, {
    "/orgs/acme": { slug: "acme", name: "Acme", viewerPermissions: ["org.read", "issues.read"], viewerIssuePermissions: ["issues.read"] },
    ["/orgs/acme/agents/" + agentID]: { id: agentID, name: "Scout", displayName: "Scout", roles: [], permissions: [], secrets: [] }, "/orgs/acme/tasks": { tasks: [] }, ["/orgs/acme/agents/" + agentID + "/conversation"]: { threads: [], updatesCursor: "c1" }, "/orgs/acme/agents": { agents: [{ id: agentID, name: "Scout" }] },
    "/orgs/acme/artifacts": { artifacts: [] }, "/orgs/acme/repos": { repositories: [] }, "/orgs/acme/members": { members: [] }, "/orgs/acme/labels": { labels: [] },
    "/orgs/acme/issue-views": { views: [] }, "/orgs/acme/issue-views/all": { id: "all", name: "All issues", builtIn: true, definition: { filter: { conditions: [] }, sort: "", groupBy: [], layout: "table", properties: [] } },
    "/orgs/acme/issues/groups": { groups: [], count: 0 }, "/orgs/acme/issues": { issues: [] },
    [web]: { ...answers[web], visibility: "private" }, [web + "/runs"]: { runs: [run], total: 1, counts: { waitingCount: 0, queuedCount: 0, runningCount: 1, succeededCount: 0, failedCount: 0, cancelledCount: 0 } }, [web + "/runs/7"]: run, [web + "/runs/7/steps"]: { steps: [] }, [web + "/runs/7/logs"]: { logs: [] }, [web + "/runs/7/artifacts"]: { artifacts: [] },
    [web + "/environments/e1"]: { id: "e1", target: { displayName: "production" }, branch: "main", state: "synced" }, [web + "/deliveries/3"]: { number: 3, environmentID: "e1", state: "applying", kind: "deliver", target: "production", branch: "main", subject: "Rotate the keys", trigger: "push", performance: [], reason: "", sha, queuedAt: createdAt, startedAt: createdAt, roots: [] },
  });
  for (const page of ["agents", "artifacts", "issues"]) orgPages.set(page, await import("../public/assets/pages/org/" + page + ".js"));
  for (const page of ["runs", "environments"]) repoPages.set(page, await import("../public/assets/pages/repo/" + page + ".js"));
  // The page opened next follows a thing of each kind (lib/state.js follows) but the words it says again as time passes, which
  // those of a page that was left join rather than stop.
  let stops;
  orgPages.set("follows", { crumbs: [{ label: "Follows" }], default: ({ main }) => {
    stops = new Map(["lists", "own", "issues", "standing", "panel", "epic"].map((kind) => [kind, new AbortController()]));
    stops.forEach((stop, kind) => state.follows(stop, kind));
    main.replaceChildren(h("h1", {}, "Follows"));
  } });
  state.setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [], permissions: [] });
  for (const { name, at } of [
    { name: "an agent", at: "/acme/agents/" + agentID },
    { name: "the chats with an agent", at: "/acme/agents/" + agentID + "/conversation" },
    { name: "the artifacts", at: "/acme/artifacts" },
    { name: "a view of the issues", at: "/acme/issues" },
    { name: "a repository's jobs", at: "/acme/web/runs" },
    { name: "a run that goes on", at: "/acme/web/runs/7" },
    { name: "a delivery that goes on", at: "/acme/web/environments/e1/3" },
  ]) {
    await t.test(name, async () => {
      asked.length = 0;
      await moveTo(at);
      const stopped = [];
      for (const [late, reads] of Map.groupBy(asked, (path) => path)) {
        const release = hold(late, reads.length);
        await moveTo(at);
        await moveTo("/acme/follows");
        assert.deepEqual(shown()[0], ["Follows"]);
        release();
        await turns();
        await new Promise((resolve) => setTimeout(resolve, 5));
        stops.forEach((stop, kind) => { if (stop.signal.aborted) stopped.push(kind + ", once " + late + " answered"); });
      }
      assert.deepEqual(stopped, []);
    });
  }
});
