// Tests of the list of an organization's repositories (pages/org/repos.js): each one's row, with a dot for each branch on its
// way to main, the filters that the page's address keeps, what stands there while none is listed, and that it follows them.
// Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, app, change } from "./support/shell.js";

await import("../public/assets/lib/island.js"); // the shell loads before a page of it
const { h } = await import("../public/assets/lib/dom.js");
const state = await import("../public/assets/lib/state.js");
const { default: show, heading } = await import("../public/assets/pages/org/repos.js");

state.setConfig({ restURL: "" });
const acme = { id: "o1", slug: "acme", name: "Acme", viewerPermissions: ["org.read", "repos.create", "agents.assign"] };
const builder = { id: "a1", kind: "agent", username: "builder", displayName: "Builder" }, noa = { id: "u1", kind: "user", username: "noa", displayName: "Noa Levi" };

const repository = (slug, day, more) => ({ id: slug, slug, name: slug, description: "What " + slug + " is", visibility: "internal", createdAt: "2026-12-01T09:00:00Z", summary: { readyBranches: 0, mainStatus: "none", lastPushAt: day && `2026-12-${day}T09:00:00Z` }, ...more });
const standing = (branches = {}, moving = [], people = []) => ({ main: { state: "undelivered", commit: "e41b6a2", environments: [] }, branches: { openCount: 0, movingCount: 0, blockedCount: 0, ...branches }, moving, people, runningRunCount: 0 });
// atReview is branch number as a standing lists it, by author, that waits for a review.
const atReview = (number, author = noa) => ({ name: "feature/" + number, number, author, checks: [], stops: { at: "review", push: { state: "done", commitCount: 1 }, checks: { state: "done" }, preview: { state: "skipped" }, review: { state: "waiting", approvalCount: 0, requiredCount: 1 }, queue: { state: "not_started" }, live: { state: "not_started" } } });
const list = (...pairs) => Object.assign(answers, { "/orgs/acme/repos": { repositories: pairs.map(([r]) => r) }, "/orgs/acme/standings": { repositories: pairs.filter(([, s]) => s).map(([r, s]) => ({ repository: r.slug, standing: s })) } });

let main;
const draw = async (org = acme) => { await show({ org, main, can: (p) => org.viewerPermissions.includes(p) }); };
const textOf = (selector, el = main) => el.querySelector(selector)?.textContent;
const slugs = () => main.querySelectorAll(".rail-row-title").map((a) => a.textContent);
const segments = () => main.querySelectorAll(".segment").map((button) => button.textContent);

beforeEach(() => {
  state.setMe({ ...noa, emails: [] });
  location.href = "https://cobranch.test/acme/repos";
  main = h("main");
  app.replaceChildren(main);
  list([repository("docs", 20), standing({ openCount: 1 })], [repository("api", 18), standing({ openCount: 9, movingCount: 7, needsViewerCount: 2 })], [repository("web", 21), standing({ openCount: 2, movingCount: 1, needsViewerCount: 0 })], [repository("new", null), null]);
});

test("the list says how many move and how many wait, and has the last pushed to first", async () => {
  await draw();
  assert.equal(textOf(".hero-title"), "Four repositories. Two are moving, and one waits for you.");
  assert.equal(main.querySelector(".hero a").getAttribute("href"), "/acme/new");
  assert.deepEqual([slugs(), segments()], [["web", "docs", "api", "new"], ["All4", "Moving2", "Need you1", "Quiet2"]]);
  const [, , api, last] = main.querySelectorAll(".rail-row");
  assert.deepEqual([textOf(".rail-row-moving", api), textOf(".rail-row-waits", api), textOf(".rail-row-moving", last), textOf(".rail-main", last)], ["7 moving, 2 wait for you", "2 wait for you", "Nothing pushed yet", "No commits yet"]);
});

test("a row has a dot for each branch at its stop, square for an agent's, and a link to those it has no room for", async (t) => {
  // stage are the names of what the row has at its stop called name.
  const stage = (name) => main.querySelectorAll(".rail-stage").find((el) => el.getAttribute("aria-label") === name).querySelectorAll("a");
  await t.test("four of them", async () => {
    list([repository("api", 18), standing({ movingCount: 4 }, [atReview(1), atReview(2, builder), atReview(3), atReview(4)], [builder, noa])]);
    await draw();
    assert.deepEqual(stage("Review").map((a) => [a.getAttribute("aria-label"), a.getAttribute("href"), a.classList.contains("rail-branch-agent")]).slice(0, 2),
      [["#1 feature/1: Needs a review", "/acme/api/branches/feature/1", false], ["#2 feature/2: Needs a review", "/acme/api/branches/feature/2", true]]);
    assert.deepEqual([stage("Review").length, stage("Queue").length], [4, 0]);
    assert.deepEqual(main.querySelectorAll(".rail-row-faces .avatar").map((el) => el.classList.contains("avatar-agent")), [false, true]);
  });
  await t.test("more than fit, and more than the API lists", async () => {
    list([repository("api", 18), standing({ movingCount: 40 }, [1, 2, 3, 4, 5, 6].map((number) => atReview(number)))]);
    await draw();
    const more = stage("Review").at(-1);
    assert.deepEqual([stage("Review").length, more.textContent, more.getAttribute("aria-label"), more.getAttribute("href")], [4, "+3", "At least 3 more at Review", "/acme/api/branches"]);
  });
});

test("the filters", async (t) => {
  let replaced;
  t.mock.method(history, "replaceState", (kept, title, address) => { replaced = address; });
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await t.test("a segment shows its share alone", async () => {
    await draw();
    main.querySelectorAll(".segment")[2].click();
    assert.deepEqual([slugs(), replaced], [["api"], "/acme/repos?show=needs"]);
  });
  await t.test("a search looks in the name and in what it says of itself, and joins the address once its typing pauses", async () => {
    await draw();
    const input = main.querySelector("input");
    replaced = null;
    Object.assign(input, { value: "What WEB" }).dispatchEvent({ type: "input" });
    assert.deepEqual([slugs(), replaced], [["web"], null]);
    t.mock.timers.tick(250);
    assert.equal(replaced, "/acme/repos?q=What+WEB");
  });
  await t.test("the address brings them back, but for one it doesn't know", async () => {
    location.href = "https://cobranch.test/acme/repos?show=quiet&sort=name";
    await draw();
    assert.deepEqual([slugs(), textOf(".setting-name")], [["docs", "new"], "Sort Name"]);
    location.href = "https://cobranch.test/acme/repos?show=constructor&sort=size";
    await draw();
    assert.deepEqual(slugs(), ["web", "docs", "api", "new"]);
  });
  await t.test("where none is left it says why, and Show all brings them back", async () => {
    location.href = "https://cobranch.test/acme/repos?show=needs&q=docs";
    await draw();
    assert.deepEqual([slugs(), textOf(".empty-state-description")], [[], "None that waits for you has “docs” in its name or in what it says of itself."]);
    main.querySelector(".empty-state button").click();
    assert.deepEqual([slugs().length, main.querySelector("input").value], [4, ""]);
  });
});

test("while there is none", async (t) => {
  const waysOf = () => main.querySelectorAll(".empty-state-title").map((el) => el.textContent);
  const cases = [
    { name: "somebody who may make one, or assign an agent to it", permissions: acme.viewerPermissions, want: ["Start empty", "Let an agent start it"] },
    { name: "somebody who may make one alone", permissions: ["org.read", "repos.create"], want: ["Start empty"] },
    { name: "a member who may not", permissions: ["org.read"], want: ["None is shared with you"] },
    { name: "a visitor", permissions: [], want: ["Nothing public yet"] },
  ];
  for (const { name, permissions, want } of cases) {
    await t.test(name, async () => {
      list();
      await draw({ ...acme, viewerPermissions: permissions });
      assert.deepEqual([waysOf(), main.querySelector(".filters")], [want, null]);
    });
  }
});

test("a visitor's list is under the organization's name, and says what a visit is to whoever is signed in", async () => {
  const visited = { ...acme, viewerPermissions: [] };
  await draw(visited);
  assert.match(heading({ org: visited }).textContent, /Acme/);
  assert.equal(heading({ org: acme }), null);
  assert.deepEqual([main.querySelector(".hero"), textOf(".notice-title"), main.querySelectorAll(".rail-row-name .icon").length], [null, "You are visiting Acme", 0]);
  state.setMe(null);
  await draw(visited);
  assert.equal(main.querySelector(".notice"), null);
});

test("the list follows how its repositories stand, and keeps its filters", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(history, "replaceState", (kept, title, address) => { location.href = "https://cobranch.test" + address; });
  // done answers once what a page does within millis milliseconds is done.
  const done = async (millis = 0) => { t.mock.timers.tick(millis); for (let i = 0; i < 40; i++) await Promise.resolve(); };
  await draw();
  main.querySelectorAll(".segment")[1].click();
  await done();
  assert.deepEqual(slugs(), ["web", "api"]);
  list([repository("docs", 20), standing({ openCount: 1, movingCount: 1 })], [repository("api", 18), standing()]);
  assert.ok(change("/orgs/acme/standings"), "a read waits for the list to change");
  await done();
  await done(250);
  assert.deepEqual([slugs(), segments()], [["docs"], ["All2", "Moving1", "Quiet1"]]);
});
