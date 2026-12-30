// Tests of what stands in the place of a page that can't show (lib/pagefailure.js), as the viewer moves there: that
// Cobranch doesn't answer, until it does, that nothing is there, or what went wrong. Run with
// `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { abandoned, answers, app, asked, hold, statuses } from "./support/shell.js";

const { orgPages, repoPages } = await import("../public/assets/lib/assets.js");
const { api } = await import("../public/assets/lib/api.js");
const { h } = await import("../public/assets/lib/dom.js");
const { go } = await import("../public/assets/lib/router.js");
const state = await import("../public/assets/lib/state.js");

const drawsRead = async ({ main, org }) => main.replaceChildren(h("p", {}, (await api("GET", "/orgs/" + org.slug + "/things")).title));
orgPages.set("", { nav: { label: "Overview", order: 0, icon: "house" }, default: ({ main }) => main.replaceChildren(h("h1", {}, "Overview")) });
orgPages.set("repos", { nav: { label: "Repositories", order: 1, icon: "folder-git-2" }, crumbs: [{ label: "Repositories" }], default: ({ main }) => main.replaceChildren(h("h1", {}, "Repositories")) });
orgPages.set("things", { crumbs: [{ label: "Things" }], default: drawsRead });
orgPages.set("half", { crumbs: [{ label: "Half" }], default: (ctx) => { ctx.main.replaceChildren(h("p", {}, "Drawn")); return drawsRead({ ...ctx, main: h("div") }); } });
orgPages.set("broken", { crumbs: [{ label: "Broken" }], default: async () => { throw new TypeError("x is undefined"); } });
repoPages.set("", { nav: { label: "Overview", order: 0 }, default: () => [h("h1", {}, "Overview")] });

console.error = () => {}; // where the router logs what went wrong
// turns answers once what a move does without waiting for a timer is done.
const turns = async () => { for (let turn = 0; turn < 30; turn++) await new Promise((resolve) => setImmediate(resolve)); };
const main = () => app.querySelectorAll("main").find((el) => !el.closest(".app-pending"));
const crumbs = () => app.querySelectorAll(".app-crumbs").find((el) => !el.closest(".app-pending")).textContent;
const links = () => main().querySelectorAll("a").map((a) => a.textContent + " " + a.getAttribute("href"));
const says = () => main().querySelector("h1")?.textContent ?? main().textContent;
async function moveTo(path) {
  location.href = "https://cobranch.test" + path;
  go(path);
  await turns();
}

beforeEach(async () => {
  for (const path of Object.keys(statuses)) delete statuses[path];
  Object.assign(answers, { "/me": { username: "noa" }, "/orgs/acme": { slug: "acme", name: "Acme", viewerPermissions: ["org.read"] }, "/orgs/acme/roles": { roles: [] }, "/orgs/acme/agents": { agents: [] }, "/orgs/acme/things": { title: "A thing" } });
  state.setMe({ id: "u1", username: "noa", displayName: "Noa Levi", emails: [], permissions: [] });
  state.setOrgs([{ slug: "acme", name: "Acme" }]);
  await moveTo("/acme");
});

test("what a move to a page that can't show leaves", async (t) => {
  const outOfReach = "Cobranch doesn’t answer. It tries again by itself.", nothing = "Nothing is here. It was deleted or moved, or you may not see it. Cobranch doesn’t say which.";
  const cases = [
    { name: "the organization doesn't answer", path: "/acme/things", fails: { "/orgs/acme": 0 }, want: outOfReach, label: "acme/things" },
    { name: "the organization answers an error of the server", path: "/acme/things", fails: { "/orgs/acme": 503 }, want: outOfReach, label: "acme/things" },
    { name: "the page's own read doesn't answer", path: "/acme/things", fails: { "/orgs/acme/things": 0 }, want: outOfReach, label: "Things" },
    { name: "the page's own read isn't allowed", path: "/acme/things", fails: { "/orgs/acme/things": 403 }, want: "This page didn’t load. Refused", label: "Things" },
    { name: "the page fails by itself", path: "/acme/broken", fails: {}, want: "This page didn’t load. The Console couldn’t draw it.", label: "Broken" },
    { name: "what the page shows isn't there", path: "/acme/things", fails: { "/orgs/acme/things": 404 }, want: nothing, label: "Things" },
    { name: "home doesn't answer", path: "/", fails: { "/home": 0 }, want: outOfReach, label: "Home", trail: "Home" },
    { name: "no such organization", path: "/nowhere/web", fails: {}, want: nothing, label: "nowhere/web" },
    { name: "no such repository", path: "/acme/nothing", fails: {}, want: nothing, label: "nothing" },
    { name: "a page that drew part of what it shows keeps it", path: "/acme/half", fails: { "/orgs/acme/things": 503 }, want: "Drawn", label: "Half" },
  ];
  for (const { name, path, fails, want, label, trail = "Acme" + label } of cases) {
    await t.test(name, async () => {
      Object.assign(statuses, fails);
      await moveTo(path);
      assert.deepEqual([says(), crumbs()], [want, trail]);
      assert.equal(document.title, label + " · Cobranch");
    });
  }
});

test("a viewer whose session ended signs in", async (t) => {
  const cases = [
    { name: "as the API says of the page's read", path: "/acme/things", fails: { "/orgs/acme/things": 401 } },
    { name: "as the API says of the page's read, once their identity providers are read", path: "/acme/things", fails: { "/orgs/acme/things": 401 }, authURL: "https://cobranch.test/auth" },
    { name: "as the API says of the viewer, once it finds no organization", path: "/acme/things", fails: { "/me": 401, "/orgs/acme": 404 } },
  ];
  answers["/auth/providers"] = { providers: [{ id: "github", name: "GitHub" }], seeded: [] };
  for (const { name, path, fails, authURL } of cases) {
    await t.test(name, async (t) => {
      state.setConfig({ ...state.config, authURL });
      t.after(() => state.setConfig({ ...state.config, authURL: undefined }));
      Object.assign(statuses, fails);
      await moveTo(path);
      assert.deepEqual([app.querySelector("h1").textContent, document.title], ["Sign in to Cobranch", "Sign in · Cobranch"]);
      assert.equal(document.body.querySelector(".app-page-progress"), null, "the line of the move ends with it");
    });
  }
});

test("a page that didn't load draws once its viewer tries again", async () => {
  statuses["/orgs/acme/things"] = 403;
  await moveTo("/acme/things");
  delete statuses["/orgs/acme/things"];
  const button = main().querySelector("button");
  assert.equal(button.textContent, "Try again");
  button.click();
  await turns();
  assert.equal(says(), "A thing");
});

test("where nothing is, the ways on are the viewer's own", async (t) => {
  await t.test("to their organization", async () => {
    await moveTo("/nowhere");
    assert.deepEqual(links(), ["Back to Overview /acme", "See your repositories /acme/repos"]);
  });
  await t.test("home, for whoever is in none", async () => {
    state.setOrgs([]);
    await moveTo("/nowhere");
    assert.deepEqual(links(), ["Back to the home /"]);
  });
});

test("a page out of reach is asked for again until it answers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const pass = async (seconds) => { for (let second = 0; second < seconds; second++) { t.mock.timers.tick(1000); await turns(); } };
  const note = () => main().querySelector("p").textContent;
  const readCount = () => asked.filter((path) => path === "/orgs/acme/things").length;
  statuses["/orgs/acme/things"] = 0;
  await moveTo("/acme/things");
  assert.equal(note(), "Next try in 1 second");
  const before = readCount();
  await pass(1);
  assert.deepEqual([note(), says(), readCount() - before], ["Next try in 2 seconds", "Cobranch doesn’t answer. It has tried for 1 second, and tries again by itself.", 1]);
  await pass(2);
  assert.deepEqual([note(), readCount() - before], ["Next try in 4 seconds", 2]);
  const button = main().querySelector("button");
  button.focus();
  button.click();
  await turns();
  assert.deepEqual([note(), readCount() - before, document.activeElement === button], ["Next try in 8 seconds", 3, true], "at once, as the viewer asks");
  await moveTo("/acme");
  await pass(20);
  assert.deepEqual([says(), readCount() - before], ["Overview", 3], "no more, once the viewer moved on");
  await moveTo("/acme/things");
  delete statuses["/orgs/acme/things"];
  await pass(1);
  assert.equal(says(), "A thing");
});

test("a page out of reach stops at once as its viewer moves on", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const pass = () => { t.mock.timers.tick(1000); return turns(); };
  const waitsForTab = () => document.listeners.filter(({ type }) => type === "visibilitychange").length;
  const before = waitsForTab();
  const cases = [
    { name: "in the middle of the countdown", async wait() {} },
    { name: "while its tab is out of sight", async wait() { document.hidden = true; await pass(); assert.equal(waitsForTab(), before + 1); } },
    { name: "while Cobranch is asked again", async wait() { t.after(hold("/orgs/acme/things", 1)); await pass(); }, want: ["/orgs/acme/things"] },
  ];
  for (const { name, wait, want = [] } of cases) {
    document.hidden = false;
    statuses["/orgs/acme/things"] = 0;
    await moveTo("/acme/things");
    await wait();
    abandoned.length = 0;
    const note = main().querySelector("p"), words = note.textContent;
    await moveTo("/acme");
    await pass();
    assert.deepEqual([note.textContent, waitsForTab(), abandoned], [words, before, want], name);
  }
  document.hidden = false;
});
