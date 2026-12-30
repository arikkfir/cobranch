// Tests of the Console's home (pages/home.js): what it says to each viewer, which groups and cards it shows them, and that a
// group shows more. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, settled, statuses } from "./support/shell.js";

const state = await import("../public/assets/lib/state.js");
const { showHome } = await import("../public/assets/pages/home.js");
const { orgPages } = await import("../public/assets/lib/assets.js");
for (const page of ["", "repos"]) orgPages.set(page, await import("../public/assets/pages/org/" + (page || "index") + ".js"));

state.setConfig({ restURL: "" });
const noa = { id: "u1", username: "noa", displayName: "Noa Levi", emails: [], permissions: [] };
const acme = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read", "repos.create"], viewerIssuePermissions: [] };
// listed is repository slug as GET /home lists it: its standing, with what branches adds, and moving, its branches on their way.
const listed = (slug, { branches = {}, moving = [], ...more } = {}) => ({ organization: { slug: "acme", name: "Acme" }, repository: { slug, name: slug, description: "What " + slug + " is", visibility: "public" }, pushedAt: new Date().toISOString(),
  standing: { main: { state: "live", commit: "e41b6a2", environments: [{ id: "production" }] }, branches: { openCount: 3, movingCount: 2, blockedCount: 0, ...branches }, moving, people: [], runningRunCount: 0 }, ...more });

const main = () => app.querySelectorAll("main").find((el) => !el.closest(".app-pending"));
const textOf = (selector) => main().querySelector(selector)?.textContent;
const groups = () => main().querySelectorAll(".home-group").map((group) => [group.querySelector(".section-header").textContent, group.querySelectorAll(".rail-row-title").map((a) => a.getAttribute("href")), group.querySelector(".empty-state-title")?.textContent]);

const cursorPages = {};
const fetchPath = globalThis.fetch;
globalThis.fetch = (url, options) => {
  const { searchParams } = new URL(url, location.href), page = cursorPages[[...searchParams].join()];
  return page ? Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, json: async () => page }) : fetchPath(url, options);
};

beforeEach(() => {
  location.href = "https://cobranch.test/";
  for (const kept of [answers, statuses, cursorPages]) for (const path of Object.keys(kept)) delete kept[path];
  Object.assign(answers, { "/installation": { publicAccess: "allowed" }, "/orgs/acme": acme, "/orgs/acme/roles": { roles: [] }, "/orgs/acme/agents": { agents: [] }, "/home": { yours: { repositories: [] }, public: { repositories: [] } } });
  state.setMe(noa);
  state.setOrgs([acme]);
});

test("a member's home says what waits for them, and shows theirs before what is public", async () => {
  answers["/home"] = { yours: { repositories: [listed("web", { branches: { needsViewerCount: 2 } }), listed("api", { branches: { needsViewerCount: 1 } })] }, public: { repositories: [listed("docs")] } };
  await showHome();
  assert.equal(textOf(".hero"), "Welcome back, Noa. Three branches wait for you.");
  assert.deepEqual(groups(), [["Yours", ["/acme/web", "/acme/api"], undefined], ["Built in the open", ["/acme/docs"], undefined]]);
  assert.deepEqual([main().querySelector(".link-cards"), main().querySelector(".hint")], [null, null]);
});

test("a member who reads no repository yet makes the first one, where their role lets them", async () => {
  await showHome();
  assert.deepEqual(groups(), [["Yours", [], "No repository yet"], ["Built in the open", [], "Nothing public yet"]]);
  assert.equal(main().querySelector(".home-group a").getAttribute("href"), "/acme/new");
  answers["/orgs/acme"] = { ...acme, viewerPermissions: ["org.read"] };
  state.setOrgs([answers["/orgs/acme"], { slug: "orchard", name: "Orchard", viewerPermissions: ["org.read", "repos.create"] }]);
  await showHome();
  assert.equal(main().querySelector(".home-group a").getAttribute("href"), "/orchard/new", "it is another's, where the one opened last doesn't let them");
  state.setOrgs([answers["/orgs/acme"]]);
  await showHome();
  assert.equal(main().querySelector(".home-group a"), null);
});

test("somebody in no organization has the ways into one first, and what is public", async () => {
  state.setOrgs([]);
  answers["/home"] = { yours: { repositories: [] }, public: { repositories: [listed("docs")] } };
  await showHome();
  assert.equal(textOf(".hero"), "Welcome, Noa. You are in no organization yet. Start one or ask to join one. Until then you read what is public, like anyone.");
  assert.deepEqual(main().querySelectorAll(".link-card-title").map((el) => el.textContent), ["Start an organization", "Ask to join one"]);
  assert.deepEqual([groups(), !!main().querySelector(".hint")], [[["Built in the open", ["/acme/docs"], undefined]], true]);
});

test("where the installation shows nothing to anyone, no group is built in the open", async () => {
  answers["/installation"] = { publicAccess: "forbidden" };
  answers["/home"].yours.repositories = [listed("web")];
  await showHome();
  assert.deepEqual(groups().map(([title]) => title), ["Yours"]);
  state.setOrgs([]);
  answers["/home"].yours.repositories = [];
  await showHome();
  assert.deepEqual([groups(), main().querySelectorAll(".link-card").length], [[], 2]);
});

test("whoever is signed out reads what Cobranch is, over what is public or that nothing is", async () => {
  state.setMe(null);
  state.setOrgs([]);
  answers["/home"].public.repositories = [listed("docs")];
  await showHome();
  assert.deepEqual([textOf(".hero-title"), groups(), !!main().querySelector(".hint")], ["Cobranch hosts code, runs its jobs and delivers what merges. People and agents work on the same branches. This is what they build in the open.", [["Built in the open", ["/acme/docs"], undefined]], true]);
  answers["/home"].public.repositories = [];
  await showHome();
  assert.deepEqual([groups(), main().querySelector(".home-group a").getAttribute("href")], [[["Built in the open", [], "Nothing public yet"]], "/sign-in?return=%2F"]);
});

test("Show more adds the next page's rows, and goes with the last one", async () => {
  answers["/home"].yours = { repositories: [listed("web")], next: "two" };
  cursorPages["yoursAfter,two"] = { yours: { repositories: [listed("api")] }, public: { repositories: [] } };
  await showHome();
  const more = main().querySelector(".home-more button");
  assert.equal(more.hidden, false);
  more.click();
  await settled();
  await settled();
  assert.deepEqual([groups()[0][1], more.hidden], [["/acme/web", "/acme/api"], true]);
});
