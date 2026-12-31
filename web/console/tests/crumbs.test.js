// Tests of the breadcrumbs and the browser's tab, which one function writes (lib/layout.js recrumb): what they say of a
// page, as the shell draws it and once the page has read what it shows, and that a page the viewer left meanwhile names
// nothing. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { answers, app, hold, settled } from "./support/shell.js";

const { repoPages } = await import("../public/assets/lib/assets.js");
const { frame, nameCrumb, recrumb, showPanel } = await import("../public/assets/lib/layout.js");
const { showAgent } = await import("../public/assets/lib/agentpage.js");
const { showArtifact } = await import("../public/assets/lib/artifact.js");
const { showRepository } = await import("../public/assets/lib/repository.js");
const { showTask } = await import("../public/assets/lib/task.js");
const issues = await import("../public/assets/pages/org/issues.js");
// Branches, the page an archived branch's is under.
repoPages.set("branches", await import("../public/assets/pages/repo/branches.js"));
repoPages.set("runs", await import("../public/assets/pages/repo/runs.js"));
for (const name of ["blob", "commit", "environments"]) repoPages.set(name, await import("../public/assets/pages/repo/" + name + ".js"));
repoPages.set("archived", await import("../public/assets/pages/repo/archived.js"));

const member = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, visitor = { ...member, viewerPermissions: [] };
const nobody = () => false;
// page is a page the shell drew: its main element, with crumbs after its organization's.
const page = (org, ...crumbs) => frame({ org: null, can: nobody, crumbs: [{ label: org.name, href: "/acme" }, ...crumbs] });
// trail is the breadcrumbs of the page drawn last, which stand beside those of the page before until it shows; a page outside
// the shell has none.
const trail = () => app.querySelectorAll(".crumbs").at(-1);
// crumbLinks are the breadcrumbs that lead to a page.
const crumbLinks = () => trail().querySelectorAll("a");
// said is what the breadcrumbs say, each with its address, and the browser's tab.
const said = () => ({ crumbs: (trail()?.querySelectorAll("li") ?? []).map((li) => li.textContent + (li.querySelector("a") ? " → " + li.querySelector("a").getAttribute("href") : "")), title: document.title });

test("recrumb names a page in the breadcrumbs and the browser's tab", async (t) => {
  const copyButton = document.createElement("button");
  const cases = [
    { name: "the last is the page shown, the others lead to theirs", crumbs: [{ label: "Acme", href: "/acme" }, { label: "Agents" }], title: "Agents · Cobranch",
      want: '<li><a class="crumbs-step" href="/acme" data-nav="">Acme</a></li><li aria-current="page"><span class="crumbs-step">Agents</span></li>' },
    { name: "one without an address leads nowhere", crumbs: [{ label: "Acme" }, { label: "Agents" }], title: "Agents · Cobranch",
      want: '<li><span class="crumbs-step">Acme</span></li><li aria-current="page"><span class="crumbs-step">Agents</span></li>' },
    { name: "a copy button follows the last", crumbs: [{ label: "main", code: true, copyButton }], title: "main · Cobranch", want: '<li aria-current="page"><span class="crumbs-step crumbs-code">main</span><span class="crumbs-copy"><button></button></span></li>' },
    { name: "a window's title of its own names the tab in the last's place", crumbs: [{ label: "#9", windowTitle: "#9 Fix the build" }], title: "#9 Fix the build · Cobranch",
      want: '<li aria-current="page"><span class="crumbs-step">#9</span></li>' },
    { name: "the last, which the page's own title names, names the tab alone", crumbs: [{ label: "Acme", href: "/acme" }, { label: "fix/login", isTitled: true }], title: "fix/login · Cobranch",
      want: '<li><a class="crumbs-step" href="/acme" data-nav="">Acme</a></li>' },
    { name: "none", crumbs: [], title: "Cobranch", want: "" },
  ];
  for (const { name, crumbs, title, want } of cases) {
    await t.test(name, () => {
      recrumb(page(member, { label: "Before" }), crumbs);
      assert.deepEqual({ crumbs: trail().querySelector("ol").innerHTML, title: document.title }, { crumbs: want, title });
    });
  }
});

test("nameCrumb names the page shown, and leaves the breadcrumbs before it", async (t) => {
  const agents = { label: "Agents", href: "/acme/agents" }, web = { label: "web", href: "/acme/web" };
  const cases = [
    { name: "as the shell drew them", rename: () => {}, want: ["Acme → /acme", "Agents → /acme/agents", "Builder"] },
    { name: "as the page drew them again since", rename: (main) => recrumb(main, [web, { label: "Agent" }]), want: ["web → /acme/web", "Builder"] },
  ];
  for (const { name, rename, want } of cases) {
    await t.test(name, () => {
      const main = page(member, agents, { label: "Agent" });
      rename(main);
      nameCrumb(main, { label: "Builder" });
      assert.deepEqual(said(), { crumbs: want, title: "Builder · Cobranch" });
    });
  }
});

test("a crumb that has the focus", async (t) => {
  const agents = { label: "Agents", href: "/acme/agents" };
  const cases = [
    { name: "keeps it while its page names itself again", redraw: (main) => nameCrumb(main, { label: "Builder" }), want: "Agents" },
    { name: "gives it to no crumb of the next page, though one is at its place", redraw: () => page(member, { label: "Issues", href: "/acme/issues" }, { label: "ACME-2" }) },
  ];
  for (const { name, redraw, want } of cases) {
    await t.test(name, () => {
      const main = page(member, agents, { label: "Agent" });
      crumbLinks()[1].focus();
      redraw(main);
      assert.equal(crumbLinks().find((a) => a === document.activeElement)?.textContent, want);
    });
  }
});

test("a page names itself once it has read what it shows, unless the viewer left it meanwhile", async (t) => {
  const repo = { id: "r1", slug: "web", name: "Website", visibility: "private", viewerPermissions: ["repo.read"] };
  Object.assign(answers, { "/orgs/acme/agents/a1": { id: "a1", name: "Builder", secrets: {}, permissions: [] }, "/orgs/acme/tasks": { tasks: [] }, "/orgs/acme/spend": { agents: [] },
    "/orgs/acme/tasks/9": { number: 9, title: "Fix the build", state: "succeeded", agent: { id: "a1", displayName: "Builder" } },
    "/orgs/acme/artifacts/f1": { id: "f1", title: "The plan", repository: { slug: "web" } }, "/orgs/acme/repos/web": repo,
    "/orgs/acme/repos/web/runs/24": { number: 24, job: { displayName: "Build" }, definition: { kind: "pod" }, state: "succeeded", sha: "", ref: "refs/tags/v1" },
    "/orgs/acme/repos/web/archived-branches/b1": { id: "b1", name: "fix/login" },
    "/orgs/acme/issues/2": { number: 2, identifier: "ACME-2", title: "Search", repository: { slug: "web" } }, "/orgs/acme/issues/2/timeline": { entries: [], updatesCursor: "1", counts: { types: [], authors: [], keptCount: 0 } }, "/orgs/acme/issues/2/relations": { relations: [] },
    "/orgs/acme/issues/2/branches": { branches: [] }, "/orgs/acme/issues/2/artifacts": { artifacts: [] }, "/orgs/acme/repos": { repositories: [repo] } });
  const agents = { label: "Agents", href: "/acme/agents" };
  const repositoryPage = (sub, of) => showRepository(member, nobody, { label: "Acme", href: "/acme" }, "web", sub, [of]);
  const cases = [
    { name: "an agent's page", path: "/orgs/acme/agents/a1", draw: () => showAgent(member, page(member, agents, { label: "Agent" }), nobody, "a1", ""),
      want: { crumbs: ["Acme → /acme", "Agents → /acme/agents", "Builder"], title: "Builder · Cobranch" } },
    { name: "a task's page", path: "/orgs/acme/tasks/9", draw: () => showTask(member, page(member, agents, { label: "Agent", href: "/acme/agents/a1" }, { label: "#9" }), nobody, "a1", "9"),
      want: { crumbs: ["Acme → /acme", "Agents → /acme/agents", "Builder → /acme/agents/a1", "Task #9"], title: "#9 Fix the build · Cobranch" } },
    { name: "an artifact's page", path: "/orgs/acme/artifacts/f1", draw: () => showArtifact(member, page(member, { label: "Artifacts", href: "/acme/artifacts" }, { label: "Artifact" }), nobody, "f1"),
      want: { crumbs: ["Acme → /acme", "web → /acme/web", "Artifacts → /acme/web/artifacts", "The plan"], title: "The plan · Cobranch" } },
    { name: "a run's page", path: "/orgs/acme/repos/web/runs/24", draw: () => repositoryPage("runs", "24"),
      want: { crumbs: ["Acme → /acme", "web → /acme/web", "Runs → /acme/web/runs", "Build #24"], title: "Build #24 · Cobranch" } },
    { name: "an archived branch's page", path: "/orgs/acme/repos/web/archived-branches/b1", draw: () => repositoryPage("archived", "b1"),
      want: { crumbs: ["Acme → /acme", "web → /acme/web", "Branches → /acme/web/branches?state=archived"], title: "fix/login · Cobranch" } },
    { name: "an issue's page as a visitor reads it", path: "/orgs/acme/issues/2", draw: () => issues.default({ org: visitor, main: page(visitor, { label: "ACME-2" }), can: nobody, sub: "ACME-2", rest: [] }),
      want: { crumbs: ["Acme → /acme", "web → /acme/web", "Issues → /acme/web/issues", "ACME-2"], title: "ACME-2 · Cobranch" } },
  ];
  const panel = () => showPanel({ title: "No such organization" });
  // leavings are how a viewer leaves a page while it reads what it shows: for another page, which it stays in sight for
  // until that one draws, or for a panel, which takes the shell's place.
  const leavings = [{ name: "for another page", leave: () => page(member, { label: "Activity" }) }, { name: "for a page outside the shell", leave: panel }];
  // drawn is what the names said after meanwhile, which happens while draw, a page's, waits for the answer at path. The
  // page opens from a panel, so that it shows at once. What it draws after its name is not this test's.
  const drawn = async (draw, path, meanwhile) => {
    panel();
    const release = hold(path), drawing = draw().catch(() => {});
    await settled();
    meanwhile();
    const left = said();
    release();
    await drawing;
    return left;
  };
  for (const { name, path, draw, want } of cases) {
    await t.test(name, async (t) => {
      await drawn(draw, path, () => assert.notDeepEqual(said(), want));
      assert.deepEqual(said(), want);
      for (const { name, leave } of leavings) {
        await t.test("left " + name, async () => assert.deepEqual(await drawn(draw, path, leave), said()));
      }
    });
  }
});

test("a page of one thing in a repository stands under the list of its kind", async (t) => {
  const at = { environment: (id) => "/acme/web/environments/" + id };
  const cases = [
    { name: "the runs", of: "runs", rest: [], want: ["Runs"] },
    { name: "a run", of: "runs", rest: ["24"], want: ["Runs → /acme/web/runs", "#24"] },
    { name: "the deliveries", of: "environments", rest: [], want: ["Deliveries"] },
    { name: "an environment", of: "environments", rest: ["e1"], want: ["Deliveries → /acme/web/environments", "Environment"] },
    { name: "a delivery", of: "environments", rest: ["e1", "18"], want: ["Deliveries → /acme/web/environments", "Environment → /acme/web/environments/e1", "18"] },
    { name: "a commit", of: "commit", rest: ["a7c41d0".padEnd(40, "0")], want: ["Commits → /acme/web/commits", "a7c41d0"] },
    { name: "a file", of: "blob", rest: ["main", "a.go"], want: ["Files → /acme/web/tree", "a.go"] },
  ];
  for (const { name, of, rest, want } of cases) {
    await t.test(name, () => {
      page(member, ...repoPages.get(of).crumbs({ root: "/acme/web", at, rest }));
      assert.deepEqual(said().crumbs, ["Acme → /acme", ...want]);
    });
  }
});

test("a branch's page leads back to the list of branches", async (t) => {
  const { crumbs } = repoPages.get("branches"), at = { branchPage: (name) => "/acme/web/branches/" + name };
  const cases = [
    { name: "the list itself", rest: [], want: ["Branches"] },
    { name: "a branch", rest: ["fix", "login"], want: ["Branches → /acme/web/branches"] },
    { name: "the review of its change", rest: ["fix", "login"], search: "?tab=changes", want: ["Branches → /acme/web/branches", "fix/login → /acme/web/branches/fix/login", "Review"] },
  ];
  for (const { name, rest, search = "", want } of cases) {
    await t.test(name, () => {
      location.search = search;
      page(member, ...crumbs({ root: "/acme/web", at, rest }));
      assert.deepEqual(said().crumbs, ["Acme → /acme", ...want]);
    });
  }
  location.search = "";
});

test("no other module of the shell's pages writes the breadcrumbs or the browser's tab", () => {
  const assets = new URL("../public/assets/", import.meta.url);
  const writers = readdirSync(assets, { recursive: true }).filter((path) => path.endsWith(".js") && !path.startsWith("vendor/"))
    .filter((path) => /document\.title\s*=|(?<!function )crumbTrail\(/.test(readFileSync(new URL(path, assets), "utf8")));
  assert.deepEqual(writers, ["lib/arrival.js", "lib/code.js", "lib/layout.js", "lib/shellspecimens.js"], "but for the pages before the shell, a directory's path, on its page, and the catalogue's specimens");
});
