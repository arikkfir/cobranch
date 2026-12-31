// Tests of the Console's redirects (lib/router.js redirect): an address whose page is at another now leads there with its
// query and its fragment, so a link someone kept still opens the tab, the filters and the message it names, and it takes
// that address's place, so that Back passes it by, unless its reader has left it by then. Each test opens the address through
// the router, as a browser does.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { test } from "node:test";
import "./support/dom.js";

const app = document.createElement("div");
document.body.append(app);
document.getElementById = (id) => id === "app" ? app : null;
globalThis.window = globalThis;
globalThis.location = { href: "https://console.test/", origin: "https://console.test", pathname: "/", search: "", hash: "" };
globalThis.addEventListener = () => {};
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.getComputedStyle = () => ({ getPropertyValue: () => "", colorScheme: "light" });
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.MutationObserver = class { observe() {} disconnect() {} };
globalThis.requestAnimationFrame = () => 0;
globalThis.HTMLTextAreaElement = class { get value() { return this.text ?? ""; } set value(text) { this.text = text; } }; // as lib/codemarks.js reads it
// lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
globalThis.setInterval = () => 0;

const agentID = "0191d2a0-0000-7000-8000-00000000000a", otherAgentID = "0191d2a0-0000-7000-8000-00000000000b";
const member = { slug: "acme", name: "Acme", visibility: "public", viewerPermissions: ["org.read", "issues.read"] };
const repo = { id: "r1", slug: "web", name: "Web", description: "", visibility: "public", viewerPermissions: ["repo.read", "repo.manage"] };
const issue = { id: "i1", number: 2, identifier: "ACME-2", title: "Show pushes", isEpic: false, repository: null };
const visited = { ...member, viewerPermissions: [] };
let organization = member; // the organization as its viewer reads it

// answers are what the API answers, by path under /v1: a body, one worked out as it is read, or a refusal's status and
// code. A read of anything else waits for good.
const answers = {
  "/orgs/acme": () => organization, "/orgs/former": () => organization,
  "/orgs/acme/roles": { roles: [] }, "/orgs/acme/settings-summary": { status: 404 }, "/orgs/acme/agents": { agents: [{ id: agentID, name: "Scout" }] },
  "/orgs/acme/repos/web": repo, "/orgs/acme/repos/former": repo,
  "/orgs/acme/tasks/7": { number: 7, agent: { id: agentID } },
  "/orgs/acme/repos/web/branch-numbers/4": { name: "feature/x" },
  "/orgs/acme/repos/web/tree": { status: 400, code: "path.file" }, "/orgs/acme/repos/web/blob": { status: 400, code: "path.directory" },
  "/orgs/acme/repos/web/branches": { branches: [{ name: "main", isDefault: true }] }, "/orgs/acme/repos/web/tags": { tags: [] },
  "/orgs/acme/members": { members: [] }, "/orgs/acme/labels": { labels: [] }, "/orgs/acme/repos": { repositories: [] }, "/orgs/acme/issues": { issues: [] },
  "/orgs/acme/issues/2": issue, "/orgs/acme/issues/2/timeline": { entries: [], updatesCursor: "1", counts: { types: [], authors: [], keptCount: 0 } }, "/orgs/acme/issues/2/relations": { relations: [] },
  "/orgs/acme/issues/2/branches": { branches: [] }, "/orgs/acme/issues/2/artifacts": { artifacts: [] }, "/orgs/acme/issues/2/access": { grants: [] },
  "/orgs/acme/artifacts/a1": { id: "a1", title: "Plan", head: 2, permissions: [] }, "/orgs/acme/artifacts/a1/versions/9": { status: 404 },
  "/home": { status: 401 },
  "/principals/scout": { kind: "agent", id: agentID, organizations: [{ slug: "acme" }] },
};
let redirectedTo = null; // where the first redirect led; nothing is read after it, so the page there stays undrawn
let readCount = Infinity; // how many reads the API answers at once
let released = null; // what its answers to the others wait for
globalThis.fetch = async (url) => {
  const path = new URL(url, "https://console.test").pathname.replace(/^\/v1/, "");
  const answer = typeof answers[path] === "function" ? answers[path]() : answers[path];
  if (redirectedTo || !answer) return new Promise(() => {});
  if (readCount-- <= 0) await released;
  const status = answer.status || 200;
  return { status, ok: status < 400, headers: { get: () => null }, json: async () => answer };
};
const address = (to) => {
  const { pathname, search, hash } = new URL(to, "https://console.test");
  return { pathname, search, hash };
};
const move = (kind) => (state, title, to) => {
  redirectedTo ??= [kind, to];
  Object.assign(location, address(to));
};
globalThis.history = { state: null, replaceState: move("in place"), pushState: move("on top") };

const { consolePages, orgPages, repoPages, tabPages } = await import("../public/assets/lib/assets.js");
const pagesOf = async (into, directory, names) => {
  for (const name of names) into.set(name, await import(`../public/assets/pages/${directory}/${name || "index"}.js`));
};
await pagesOf(orgPages, "org", ["", "agents", "api-keys", "artifacts", "conversation", "issues", "members", "repos", "roles", "secrets", "settings", "tasks"]);
await pagesOf(repoPages, "repo", ["", "access", "blob", "branches", "changes", "conversation", "runs", "secrets", "settings", "tree"]);
consolePages.set("connect", await import("../public/assets/pages/connect.js"));
tabPages.set("org/agents", new Map([["", await import("../public/assets/pages/org/agents/index.js")]]));
tabPages.set("org/settings", new Map([["", await import("../public/assets/pages/org/settings/index.js")], ["agents", await import("../public/assets/pages/org/settings/agents.js")]]));
tabPages.set("repo/settings", new Map([["", await import("../public/assets/pages/repo/settings/index.js")], ["secrets", await import("../public/assets/pages/repo/settings/secrets.js")]]));
consolePages.set("settings", await import("../public/assets/pages/settings.js"));
tabPages.set("settings", new Map([["", await import("../public/assets/pages/settings/index.js")]]));
const { show } = await import("../public/assets/lib/router.js");
const { setMe } = await import("../public/assets/lib/state.js");

// ledTo is where the Console leads from the address at, and how: in place of it or on top of it in the browser's
// history; null when it stays.
async function ledTo(at) {
  redirectedTo = null;
  Object.assign(location, address(at));
  show("route");
  for (let i = 0; i < 50 && !redirectedTo; i++) await new Promise(setImmediate);
  return redirectedTo;
}

const cases = [
  { name: "an organization's former slug", at: "/former/web/branches/feature/x?tab=changes#message-m1", want: "/acme/web/branches/feature/x?tab=changes#message-m1" },
  { name: "an organization's former slug, over a name with a slash, a space and a percent sign", at: "/former/web/blob/v1%2F2/a%20b%25.md#L3", want: "/acme/web/blob/v1%2F2/a%20b%25.md#L3" },
  { name: "a repository's former slug", at: "/acme/former/branches/feature/x?tab=changes#message-m1", want: "/acme/web/branches/feature/x?tab=changes#message-m1" },
  { name: "a branch's number", at: "/acme/web/4?tab=changes#message-m1", want: "/acme/web/branches/feature/x?tab=changes#message-m1" },
  { name: "a part no repository has", at: "/acme/web/nothing?x=1#y", want: "/acme/web?x=1#y" },
  { name: "the archived branches, at the repository's own address before the branches had a page", at: "/acme/web?state=archived&q=login&merged=true#y", want: "/acme/web/branches?state=archived&q=login&merged=true#y" },
  { name: "a branch's changes, whose tab wins over the address's", at: "/acme/web/changes/feature/x?tab=jobs&w=1#file-2", want: "/acme/web/branches/feature/x?tab=changes&w=1#file-2" },
  { name: "a message of the viewer's conversation about an organization", at: "/acme?x=1#message-m1", want: "/acme/conversation?x=1#message-m1" },
  { name: "a thread of it", at: "/acme#thread-t1", want: "/acme/conversation#thread-t1" },
  { name: "more than an organization's conversation has", at: "/acme/conversation/nothing?x=1#y", want: "/acme/conversation?x=1#y" },
  { name: "an organization's conversation, for a visitor, who has none", organization: visited, at: "/acme/conversation?x=1#message-m1", want: "/acme?x=1#message-m1" },
  { name: "a message of the viewer's conversation about a repository", at: "/acme/web?x=1#message-m1", want: "/acme/web/conversation?x=1#message-m1" },
  { name: "a thread of it", at: "/acme/web#thread-t1", want: "/acme/web/conversation#thread-t1" },
  { name: "more than a repository's conversation has", at: "/acme/web/conversation/nothing?x=1#y", want: "/acme/web?x=1#y" },
  { name: "a repository's conversation, for a visitor, who has none", organization: visited, at: "/acme/web/conversation?x=1#message-m1", want: "/acme/web?x=1#message-m1" },
  { name: "an agent's editor in Settings, which its own Setup is now", organization: { ...member, viewerPermissions: ["org.read", "agents.create"] }, at: "/acme/settings/agents?agent=" + agentID + "&x=1#y", want: "/acme/agents/" + agentID + "/setup?x=1#y" },
  { name: "a repository's access", at: "/acme/web/access?q=ada#y", want: "/acme/web/settings/access?q=ada#y" },
  { name: "a repository's secrets", at: "/acme/web/secrets?q=key#y", want: "/acme/web/settings/secrets?q=key#y" },
  { name: "a tab of a repository's Settings the viewer may not open", at: "/acme/web/settings/secrets?q=key#y", want: "/acme/web/settings?q=key#y" },
  { name: "the runs at a commit, as an earlier release linked to them", at: "/acme/web/runs?sha=0123456789abcdef&job=links#message-m1", want: "/acme/web/runs?job=links&q=0123456#message-m1" },
  { name: "a file at a directory's address", at: "/acme/web/tree/main/a.go?blame#L3", want: "/acme/web/blob/main/a.go?blame#L3" },
  { name: "a directory at a file's address", at: "/acme/web/blob/main/docs?x=1#user-content-usage", want: "/acme/web/tree/main/docs?x=1#user-content-usage" },
  { name: "an organization's members", at: "/acme/members?q=ada#y", want: "/acme/settings/members?q=ada#y" },
  { name: "an organization's roles", at: "/acme/roles?q=ada#y", want: "/acme/settings/roles?q=ada#y" },
  { name: "an organization's API keys", at: "/acme/api-keys?q=ada#y", want: "/acme/settings/api-keys?q=ada#y" },
  { name: "an organization's secrets", at: "/acme/secrets?q=ada#y", want: "/acme/settings/secrets?q=ada#y" },
  { name: "a tab Settings doesn't have", at: "/acme/settings/nothing?x=1#y", want: "/acme/settings?x=1#y" },
  { name: "a tab Agents doesn't have", at: "/acme/agents/nothing?x=1#y", want: "/acme/agents?x=1#y" },
  { name: "a part no agent has", at: `/acme/agents/${agentID}/nothing?x=1#message-m1`, want: `/acme/agents/${agentID}?x=1#message-m1` },
  { name: "a message of the viewer's conversation with an agent", at: `/acme/agents/${agentID}?x=1#message-m1`, want: `/acme/agents/${agentID}/conversation?x=1#message-m1` },
  { name: "a thread of it", at: `/acme/agents/${agentID}#thread-t1`, want: `/acme/agents/${agentID}/conversation#thread-t1` },
  { name: "more than an agent's conversation has", at: `/acme/agents/${agentID}/conversation/nothing?x=1#y`, want: `/acme/agents/${agentID}?x=1#y` },
  { name: "a task", at: "/acme/tasks/7?x=1#step-3", want: `/acme/agents/${agentID}/tasks/7?x=1#step-3` },
  { name: "a task under another agent", at: `/acme/agents/${otherAgentID}/tasks/7?x=1#step-3`, want: `/acme/agents/${agentID}/tasks/7?x=1#step-3` },
  { name: "the tasks", at: "/acme/tasks?x=1#y", want: "/acme/agents?x=1#y" },
  { name: "an agent's tasks, whose query's agent goes into the path", at: `/acme/tasks?agent=${agentID}&x=1#message-m1`, want: `/acme/agents/${agentID}?x=1#message-m1` },
  { name: "what is no issue's name", at: "/acme/issues/nothing?status=todo#y", want: "/acme/issues?status=todo#y" },
  { name: "an issue's number", at: "/acme/issues/2?view=1#message-m1", want: "/acme/issues/ACME-2?view=1#message-m1" },
  { name: "an issue's former key", at: "/acme/issues/OLD-2/views/mine?view=1#message-m1", want: "/acme/issues/ACME-2/views/mine?view=1#message-m1" },
  { name: "an artifact's version that isn't there", at: "/acme/artifacts/a1?version=9&x=1#user-content-usage", want: "/acme/artifacts/a1?x=1#user-content-usage" },
  { name: "an agent's username", at: "/@scout?x=1#message-m1", want: `/acme/agents/${agentID}?x=1#message-m1` },
  { name: "a page only members open, for a visitor", organization: visited, at: "/acme/settings/members?q=ada#y", want: "/acme?q=ada#y" },
  { name: "the home of an installation without public access, signed out", me: null, at: "/?x=1#y", want: "/sign-in?return=%2F%3Fx%3D1%23y" },
  { name: "a part the viewer's settings don't have", at: "/settings/nothing?x=1#y", want: "/settings?x=1#y" },
  { name: "the viewer's SSH keys, where the page of all their settings had them", at: "/settings#ssh-keys", want: "/settings/ssh-keys" },
  { name: "their connected apps, there too", at: "/settings#connected-apps", want: "/settings/connected-apps" },
  { name: "a service the Console doesn't connect to", at: "/connect/other?x=1#y", want: "/?x=1#y" },
];

// opened has the viewer and the organization of case c as it says.
function opened(c) {
  organization = c.organization || member;
  setMe(c.me === undefined ? { id: "p1", displayName: "Ada", emails: [] } : c.me);
}

test("a redirect keeps the query and the fragment of the address it was given", async (t) => {
  for (const c of cases) {
    await t.test(c.name, async () => {
      opened(c);
      assert.deepEqual(await ledTo(c.at), ["in place", c.want]);
    });
  }
});

test("a page that its reader left leads them nowhere, whichever of its answers come late", async (t) => {
  for (const c of cases) {
    await t.test(c.name, async () => {
      opened(c);
      for (let answered = 0; ; answered++) {
        const { promise, resolve } = Promise.withResolvers();
        released = promise;
        readCount = answered;
        const isLed = !!await ledTo(c.at);
        if (!isLed) await ledTo("/elsewhere");
        readCount = Infinity;
        resolve();
        if (isLed) return;
        for (let i = 0; i < 50; i++) await new Promise(setImmediate);
        assert.deepEqual([location.pathname, redirectedTo], ["/elsewhere", null], answered + " answers came before its reader left");
      }
    });
  }
});
