// Tests of the breadcrumbs and the browser's tab, which one function writes (lib/layout.js recrumb): what they say of a
// page, as the shell draws it and once the page has read what it shows, and that a page the viewer left meanwhile names
// nothing. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import "./support/dom.js";

const app = document.createElement("div");
document.body.append(app);
Object.assign(document, { getElementById: (id) => (id === "app" ? app : null), querySelector: (selector) => document.body.querySelector(selector), querySelectorAll: (selector) => document.body.querySelectorAll(selector) });
Object.assign(globalThis, { window: globalThis, location: new URL("https://cobranch.test/acme"), history: { state: null, replaceState() {}, pushState() {} }, addEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, MutationObserver: class { observe() {} disconnect() {} },
  // lib/router.js reports page views every 30 seconds, and the timer would keep this test running.
  setInterval: () => 0 });

// answers are what the API answers at each path; a path it has none for is not found. heldPath is the one whose answer
// waits for release.
const answers = {};
let heldPath = null, release = () => {};
globalThis.fetch = async (url) => {
  const path = new URL(url, "https://cobranch.test").pathname.replace(/^\/v1/, "");
  if (path === heldPath) await new Promise((resolve) => { release = resolve; });
  const found = Object.hasOwn(answers, path);
  return { status: found ? 200 : 404, ok: found, statusText: "", headers: { get: () => null }, json: async () => (found ? answers[path] : { title: "Not found" }) };
};
const { frame, nameCrumb, recrumb } = await import("../public/assets/lib/layout.js");
const { showAgent } = await import("../public/assets/lib/agent.js");
const { showArtifact } = await import("../public/assets/lib/artifact.js");
const { repositoryRun } = await import("../public/assets/lib/run.js");
const { showTask } = await import("../public/assets/lib/task.js");
const issues = await import("../public/assets/pages/org/issues.js");
const archived = await import("../public/assets/pages/repo/archived.js");

const member = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, visitor = { ...member, viewerPermissions: [] };
const nobody = () => false;
// page is a page the shell drew: its main element, with crumbs after its organization's.
const page = (org, ...crumbs) => frame({ org: null, can: nobody, part: null, crumbs: [{ label: org.name, href: "/acme" }, ...crumbs], subject: null });
// said is what the breadcrumbs say, each with its address, and the browser's tab.
const said = () => ({ crumbs: app.querySelector(".app-crumbs").querySelectorAll("li").map((li) => li.textContent + (li.querySelector("a") ? " → " + li.querySelector("a").getAttribute("href") : "")), title: document.title });

test("recrumb names a page in the breadcrumbs and the browser's tab", async (t) => {
  const copyButton = document.createElement("button");
  const cases = [
    { name: "the last is the page shown, the others lead to theirs", crumbs: [{ label: "Acme", href: "/acme" }, { label: "Agents" }], title: "Agents · Cobranch",
      want: '<li><a href="/acme" data-nav="">Acme</a></li><li aria-current="page"><code>Agents</code></li>' },
    { name: "one without an address leads nowhere", crumbs: [{ label: "Acme" }, { label: "Agents" }], title: "Agents · Cobranch",
      want: '<li><span>Acme</span></li><li aria-current="page"><code>Agents</code></li>' },
    { name: "a copy button follows the last", crumbs: [{ label: "main", copyButton }], title: "main · Cobranch", want: '<li aria-current="page"><code>main</code><button></button></li>' },
    { name: "a window's title of its own names the tab in the last's place", crumbs: [{ label: "#9", windowTitle: "#9 Fix the build" }], title: "#9 Fix the build · Cobranch",
      want: '<li aria-current="page"><code>#9</code></li>' },
    { name: "none", crumbs: [], title: "Cobranch", want: "" },
  ];
  for (const { name, crumbs, title, want } of cases) {
    await t.test(name, () => {
      recrumb(page(member, { label: "Before" }), crumbs);
      assert.deepEqual({ crumbs: app.querySelector(".app-crumbs").querySelector("ol").innerHTML, title: document.title }, { crumbs: want, title });
    });
  }
});

test("nameCrumb names the page shown, and leaves the breadcrumbs before it", () => {
  nameCrumb(page(member, { label: "Agents", href: "/acme/agents" }, { label: "Agent" }), { label: "Builder" });
  assert.deepEqual(said(), { crumbs: ["Acme → /acme", "Agents → /acme/agents", "Builder"], title: "Builder · Cobranch" });
});

test("a crumb keeps the focus while the page names itself again", () => {
  const main = page(member, { label: "Agents", href: "/acme/agents" }, { label: "Agent" });
  app.querySelector(".app-crumbs").querySelectorAll("a")[1].focus();
  nameCrumb(main, { label: "Builder" });
  assert.equal(document.activeElement, app.querySelector(".app-crumbs").querySelectorAll("a")[1]);
});

test("a page names itself once it has read what it shows, unless the viewer left it meanwhile", async (t) => {
  const agent = { id: "a1", name: "Builder", secrets: {}, permissions: [] };
  const repo = { id: "r1", slug: "web", name: "Website", viewerPermissions: ["repo.read"] };
  Object.assign(answers, { "/orgs/acme/agents/a1": agent, "/orgs/acme/tasks": { tasks: [] }, "/orgs/acme/spend": { agents: [] }, "/orgs/acme/model-providers": { modelProviders: [] },
    "/orgs/acme/tasks/9": { number: 9, title: "Fix the build", state: "succeeded", agent: { id: "a1", displayName: "Builder" } },
    "/orgs/acme/artifacts/f1": { id: "f1", title: "The plan", repository: { slug: "web" } }, "/orgs/acme/repos/web": repo,
    "/orgs/acme/repos/web/runs/24": { number: 24, job: { displayName: "Build" }, definition: { kind: "pod" }, state: "succeeded", sha: "" },
    "/orgs/acme/repos/web/archived-branches/b1": { id: "b1", name: "fix/login" },
    "/orgs/acme/issues/2": { number: 2, identifier: "ACME-2", title: "Search", repository: { slug: "web" } }, "/orgs/acme/issues/2/activity": { events: [] }, "/orgs/acme/issues/2/relations": { relations: [] },
    "/orgs/acme/issues/2/branches": { branches: [] }, "/orgs/acme/issues/2/artifacts": { artifacts: [] }, "/orgs/acme/repos": { repositories: [repo] } });
  // repoPage is what lib/repository.js gives a repository's page.
  const repoPage = (main, rest) => ({ org: member, repo, path: "/orgs/acme/repos/web", root: "/acme/web", rest, can: nobody, orgCan: nobody, follow() {}, nameCrumb: (crumb) => nameCrumb(main, crumb) });
  const cases = [
    { name: "an agent's page", path: "/orgs/acme/agents/a1", crumbs: [{ label: "Agents", href: "/acme/agents" }, { label: "Agent" }], draw: (main) => showAgent(member, main, nobody, "a1"),
      want: { crumbs: ["Acme → /acme", "Agents → /acme/agents", "Builder"], title: "Builder · Cobranch" } },
    { name: "a task's page", path: "/orgs/acme/tasks/9", crumbs: [{ label: "Agents", href: "/acme/agents" }, { label: "Agent", href: "/acme/agents/a1" }, { label: "#9" }],
      draw: (main) => showTask(member, main, nobody, "a1", "9"),
      want: { crumbs: ["Acme → /acme", "Agents → /acme/agents", "Builder → /acme/agents/a1", "#9"], title: "#9 Fix the build · Cobranch" } },
    { name: "an artifact's page", path: "/orgs/acme/artifacts/f1", crumbs: [{ label: "Artifacts", href: "/acme/artifacts" }, { label: "Artifact" }], draw: (main) => showArtifact(member, main, nobody, "f1"),
      want: { crumbs: ["Acme → /acme", "web → /acme/web", "Artifacts → /acme/web/artifacts", "The plan"], title: "The plan · Cobranch" } },
    { name: "a run's page", path: "/orgs/acme/repos/web/runs/24", crumbs: [{ label: "web", href: "/acme/web" }, { label: "#24" }], draw: (main) => repositoryRun(repoPage(main, ["24"])),
      want: { crumbs: ["Acme → /acme", "web → /acme/web", "Build #24"], title: "Build #24 · Cobranch" } },
    { name: "an archived branch's page", path: "/orgs/acme/repos/web/archived-branches/b1", crumbs: [{ label: "web", href: "/acme/web" }, { label: "Archived branch" }],
      draw: (main) => archived.default(repoPage(main, ["b1"])), want: { crumbs: ["Acme → /acme", "web → /acme/web", "fix/login"], title: "fix/login · Cobranch" } },
    { name: "an issue's page as a visitor reads it", path: "/orgs/acme/issues/2", org: visitor, crumbs: [{ label: "ACME-2" }],
      draw: (main) => issues.default({ org: visitor, main, can: nobody, sub: "ACME-2", rest: [] }),
      want: { crumbs: ["Acme → /acme", "web → /acme/web", "Issues → /acme/web/issues", "ACME-2"], title: "ACME-2 · Cobranch" } },
  ];
  // drawn is what draw, a page's, comes to once its read answers; what it draws after its name is not this test's.
  const drawn = async (draw, main, meanwhile) => {
    const drawing = draw(main).catch(() => {});
    await new Promise((resolve) => setTimeout(resolve));
    meanwhile();
    release();
    await drawing;
  };
  for (const { name, path, org = member, crumbs, draw, want } of cases) {
    await t.test(name, async () => {
      heldPath = path;
      await drawn(draw, page(org, ...crumbs), () => {});
      assert.deepEqual(said(), want);
      await drawn(draw, page(org, ...crumbs), () => page(member, { label: "Activity" }));
      assert.deepEqual(said(), { crumbs: ["Acme → /acme", "Activity"], title: "Activity · Cobranch" });
    });
  }
});

test("no other module writes the breadcrumbs or the browser's tab", () => {
  const assets = new URL("../public/assets/", import.meta.url);
  const writers = readdirSync(assets, { recursive: true }).filter((path) => path.endsWith(".js") && !path.startsWith("vendor/"))
    .filter((path) => /document\.title\s*=|app-crumbs/.test(readFileSync(new URL(path, assets), "utf8")));
  assert.deepEqual(writers, ["lib/layout.js"]);
});
