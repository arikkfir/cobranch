// Tests of what the island and a phone's header and bar hold (lib/island.js, and each place's rows, which its page's nav
// draws): the places of whoever looks, the one the address is in, what each menu says, and that a menu follows its list
// only while it is open. How the island draws them is in shell.test.js. Run with `node --test web/console/tests/`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { answers, asked, change, hold, settled } from "./support/shell.js";

globalThis.ResizeObserver = class { observe() {} };
const { orgPages, tabPages } = await import("../public/assets/lib/assets.js");
const { currentHref, shellOf } = await import("../public/assets/lib/island.js");
const { h } = await import("../public/assets/lib/dom.js");
const state = await import("../public/assets/lib/state.js");
for (const page of ["", "activity", "agents", "artifacts", "issues", "new", "repos", "settings"]) orgPages.set(page, await import("../public/assets/pages/org/" + (page || "index") + ".js"));
tabPages.set("org/activity", new Map([["month", await import("../public/assets/pages/org/activity/month.js")]]));
const { issuesView } = await import("../public/assets/lib/viewbar.js");
const { default: showSettings } = await import("../public/assets/pages/settings.js");
const { readOrganizations } = await import("../public/assets/lib/orgs.js");
const { repoItem, standsTail } = await import("../public/assets/pages/org/repos.js");

const everything = ["org.read", "issues.read", "repos.create"];
const noa = { id: "u1", username: "noa", displayName: "Noa Levi", emails: [{ email: "noa@acme.test" }] };
// organization is an organization of its own for a test, which the viewer sees with permissions, those of its issues too.
let orgCount = 0;
function organization(permissions = everything) {
  const slug = "org" + ++orgCount;
  return { id: slug, slug, name: "Acme", viewerPermissions: permissions, viewerIssuePermissions: permissions.includes("issues.read") ? ["issues.read", "issues.write"] : [] };
}
const canIn = (org) => (permission) => org.viewerPermissions.includes(permission);
const heldFor = (org) => shellOf(org, canIn(org ?? { viewerPermissions: [] }));
const names = (places) => places.map(({ name }) => name);

beforeEach(() => {
  state.setMe(noa);
  Object.assign(location, { href: "https://cobranch.test/acme" });
});

test("the places of whoever looks", async (t) => {
  const visitors = organization([]);
  const cases = [
    { name: "a member", org: organization(), island: ["Overview", "Issues", "Repositories", "Agents", "Artifacts"], phone: ["Overview", "Issues", "Repositories", "Agents"] },
    { name: "a member who reads no issue", org: organization(["org.read"]), island: ["Overview", "Repositories", "Agents", "Artifacts"], phone: ["Overview", "Repositories", "Agents"] },
    { name: "a visitor", org: visitors, island: ["Repositories"], phone: ["Repositories"] },
    { name: "someone in no organization", org: null, island: ["In the open"], phone: ["In the open"] },
  ];
  for (const { name, org, island, phone } of cases) {
    await t.test(name, () => {
      const held = heldFor(org);
      assert.deepEqual([names(held.island.places), names(held.phone.places)], [island, phone]);
    });
  }
  await t.test("someone in no organization, where the installation shows nothing to anyone", async () => {
    Object.assign(answers, { "/me/organizations": { organizations: [] }, "/installation": { publicAccess: "forbidden" } });
    await readOrganizations();
    assert.deepEqual(names(heldFor(null).island.places), ["Home"]);
    state.setPublicAccess(true);
  });
  await t.test("each leads to its page, a visitor's repositories to the organization's own address", () => {
    const org = organization();
    assert.deepEqual(heldFor(org).island.places.map(({ href }) => href), ["", "/issues", "/repos", "/agents", "/artifacts"].map((path) => "/" + org.slug + path));
    assert.deepEqual(heldFor(visitors).island.places.map(({ href }) => href), ["/" + visitors.slug]);
  });
});

test("the place that the address is in", async (t) => {
  const org = organization(), visited = organization([]);
  const cases = [
    { name: "its page", path: "/issues", want: "/issues" }, { name: "a page under it", path: "/issues/ACME-2", want: "/issues" }, { name: "the organization's own", path: "", want: "" },
    { name: "a repository's page", path: "/web/branches/main", want: "/repos" }, { name: "the form of a new repository, of no place", path: "/new", want: null },
    { name: "a page that the organization's menu leads to", path: "/settings/members", want: null }, { name: "one under another there", path: "/activity/month", want: null },
    { name: "a visitor's home", org: visited, path: "", want: "" }, { name: "a repository a visitor reads", org: visited, path: "/web", want: "" },
  ];
  for (const { name, org: at = org, path, want } of cases) {
    await t.test(name, () => {
      location.href = "https://cobranch.test/" + at.slug + path;
      assert.equal(currentHref(heldFor(at).island.places, at), want === null ? null : "/" + at.slug + want);
    });
  }
  await t.test("none on another organization's page, or on the Console's own", () => {
    for (const path of ["/globex/issues", "/settings"]) {
      location.href = "https://cobranch.test" + path;
      assert.equal(currentHref(heldFor(org).island.places, org), null);
    }
  });
  await t.test("the home, of whoever is in no organization", () => {
    for (const [path, want] of [["/", "/"], ["/help", null]]) {
      location.href = "https://cobranch.test" + path;
      assert.equal(currentHref(heldFor(null).island.places, null), want);
    }
  });
});

// opened opens the menu of who, a place, an organization or a viewer, as the island does: it answers what the menu says
// now, each row with what is at its end, and close, which closes it.
function opened(who) {
  const menu = h("div");
  const draw = () => menu.replaceChildren(h("div", {}, who.rows(draw)));
  draw();
  const rowWords = (row) => [row.querySelector(".menu-item-words")?.textContent ?? row.textContent, row.querySelector(".menu-item-tail")?.textContent].filter(Boolean).join(" | ");
  return { menu, says: () => menu.querySelectorAll(".menu-item, .menu-note").map(rowWords), close: () => who.onClose() };
}
const placeOf = (org, name) => heldFor(org).island.places.find((place) => place.name === name);

test("what each menu says", async (t) => {
  const now = new Date().toISOString();
  const issue = (number, title, status) => ({ number, identifier: "ACME-" + number, title, status, updatedAt: now });
  const filled = { "/issue-views": { views: [{ id: "all", name: "All issues", builtIn: true }, { id: "epics", name: "Epics", builtIn: true }, { id: "board", name: "Board", builtIn: true }, { id: "mine", name: "Mine", builtIn: true },
      { id: "v2", name: "Triage", pinned: true }, { id: "v1", name: "Bugs", pinned: true }, { id: "v3", name: "Old", pinned: false }] },
    "/issues": { issues: [issue(2, "Show `main`", "todo"), issue(3, "Rotate the keys", "merged")] },
    "/repos": { repositories: [{ slug: "web", visibility: "public", summary: { mainStatus: "passing", icon: "book-open" } }, { slug: "api", visibility: "private" }] },
    "/agents": { agents: [{ id: "a1", name: "Builder" }, { id: "a2", name: "Critic" }] }, "/tasks": { tasks: [{ number: 9, state: "running", inputTokens: 1, title: "Fix", agent: { id: "a1" } }] },
    "/overview": { members: 3, totals: { spentUSD: "41.204" } }, "/artifacts": { artifacts: [{ id: "f1", title: "The plan", updatedAt: now, permissions: ["artifacts.read"] }] } };
  const empty = { "/issue-views": { views: [] }, "/issues": { issues: [] }, "/repos": { repositories: [] }, "/agents": { agents: [] }, "/tasks": { tasks: [] }, "/overview": { members: 1, totals: {} }, "/artifacts": { artifacts: [] } };
  const cases = [
    { name: "Issues", want: ["All issues", "Board", "My issues", "Epics", "Bugs", "Triage", "ACME-2 Show main", "ACME-3 Rotate the keys", "New issue"], wantEmpty: ["All issues", "No issue yet.", "New issue"] },
    { name: "Repositories", want: ["All repositories | 2", "api | quiet", "web | main passing", "New repository"], wantEmpty: ["All repositories", "No repository yet.", "New repository"] },
    { name: "Agents", want: ["All agents | 2", "Builder | on task #9", "Critic | free", "What the agents did today", "Spend this month | $41.20"], wantEmpty: ["All agents", "No agent yet."] },
    { name: "Artifacts", want: ["All artifacts | 1", "The plan | just now"], wantEmpty: ["All artifacts", "No artifact yet. Agents make them as they work."] },
  ];
  // says is what name's menu says as it opens, and once it read what answered holds, by its paths under the organization.
  const says = async (name, answered) => {
    const org = organization();
    for (const [path, body] of Object.entries(answered)) answers["/orgs/" + org.slug + path] = body;
    const { says, close } = opened(placeOf(org, name));
    const atOnce = says();
    await settled();
    await settled();
    const read = says();
    close();
    return { atOnce, read };
  };
  for (const { name, want, wantEmpty } of cases) {
    await t.test(name, async () => {
      const { atOnce, read } = await says(name, filled);
      assert.deepEqual([atOnce[0], atOnce.includes("Loading")], [want[0].split(" | ")[0], true], "its place first, whatever is still to be read");
      assert.deepEqual(read, want);
    });
    await t.test(name + ", where there is none", async () => assert.deepEqual((await says(name, empty)).read, wantEmpty));
    await t.test(name + ", that didn't load", async () => {
      const { read } = await says(name, {});
      assert.deepEqual(read.slice(read.length - (name === "Issues" || name === "Repositories" ? 3 : 2)).slice(0, 2), [`The ${name.toLowerCase()} didn’t load`, "Try again"]);
    });
  }
});

test("what a menu offers to make, to whoever may make it", async (t) => {
  const reader = organization(["org.read", "issues.read"]);
  reader.viewerIssuePermissions = ["issues.read"];
  const cases = [{ name: "a member who may make both", org: organization(), want: ["New issue", "New repository"] }, { name: "one who may only read", org: reader, want: [] }];
  for (const { name, org, want } of cases) {
    await t.test(name, async () => {
      Object.assign(answers, { ["/orgs/" + org.slug + "/issues"]: { issues: [] }, ["/orgs/" + org.slug + "/repos"]: { repositories: [] } });
      const offered = [];
      for (const place of ["Issues", "Repositories"]) {
        const { says, close } = opened(placeOf(org, place));
        await settled();
        offered.push(...says().filter((row) => row.startsWith("New ")));
        close();
      }
      assert.deepEqual(offered, want);
    });
  }
});

test("Repositories lists every one, however many", async () => {
  const org = organization(), slugs = ["a", "b", "c", "d", "e", "f", "g"];
  answers["/orgs/" + org.slug + "/repos"] = { repositories: slugs.map((slug) => ({ slug, visibility: "private", createdAt: new Date().toISOString() })) };
  const { says, close } = opened(placeOf(org, "Repositories"));
  await settled();
  assert.deepEqual(says(), ["All repositories | 7", ...slugs, "New repository"]);
  close();
});

test("a menu whose list didn't load reads it again, and says that it loads meanwhile", async (t) => {
  const cases = [
    { name: "by Try again", again: ({ menu }) => menu.querySelectorAll(".menu-item").find((row) => row.textContent === "Try again").click() },
    { name: "as it opens the next time", again: ({ close }, place) => { close(); return opened(place); } },
  ];
  for (const { name, again } of cases) {
    await t.test(name, async () => {
      const org = organization(), path = "/orgs/" + org.slug + "/artifacts", place = placeOf(org, "Artifacts");
      const first = opened(place);
      await settled();
      assert.deepEqual(first.says(), ["All artifacts", "The artifacts didn’t load", "Try again"]);
      answers[path] = { artifacts: [{ id: "f1", title: "The plan", updatedAt: new Date().toISOString(), permissions: ["artifacts.read"] }] };
      const release = hold(path);
      const { says, close } = again(first, place) ?? first;
      assert.deepEqual(says(), ["All artifacts", "Loading"]);
      release();
      await settled();
      assert.deepEqual(says(), ["All artifacts | 1", "The plan | just now"]);
      close();
    });
  }
});

test("Agents shows the agents at once, and what they spent once the month is read", async () => {
  const org = organization(), prefix = "/orgs/" + org.slug;
  Object.assign(answers, { [prefix + "/agents"]: { agents: [{ id: "a1", name: "Builder" }] }, [prefix + "/tasks"]: { tasks: [] }, [prefix + "/overview"]: { members: 1, totals: { spentUSD: "41.204" } } });
  const release = hold(prefix + "/overview");
  const { says, close } = opened(placeOf(org, "Agents"));
  await settled();
  assert.deepEqual(says(), ["All agents | 1", "Builder | free", "What the agents did today", "Spend this month"]);
  release();
  await settled();
  assert.equal(says().at(-1), "Spend this month | $41.20");
  close();
});

test("a menu follows its list while it is open, and nothing once it closed", async () => {
  const org = organization(), path = "/orgs/" + org.slug + "/artifacts";
  const artifact = (id) => ({ id, title: "Plan " + id, updatedAt: "2026-01-01T00:00:00Z", permissions: ["artifacts.read"] });
  answers[path] = { artifacts: [artifact("1")] };
  const { says, close } = opened(placeOf(org, "Artifacts"));
  await settled();
  answers[path] = { artifacts: [artifact("1"), artifact("2")] };
  assert.ok(change(path), "nothing follows the list");
  await settled();
  assert.deepEqual(says().map((row) => row.split(" | ")[0]), ["All artifacts", "Plan 1", "Plan 2"]);
  close();
  answers[path] = { artifacts: [] };
  change(path);
  await settled();
  assert.equal(says().length, 3, "read again after it closed");
});

test("one menu follows at a time, though the next opens before the one before it closes", async () => {
  const org = organization(), prefix = "/orgs/" + org.slug;
  Object.assign(answers, { [prefix + "/artifacts"]: { artifacts: [] }, [prefix + "/repos"]: { repositories: [] } });
  const first = opened(placeOf(org, "Artifacts"));
  await settled();
  const second = opened(placeOf(org, "Repositories"));
  const readCount = () => asked.filter((path) => path === prefix + "/artifacts").length, before = readCount();
  change(prefix + "/artifacts");
  await settled();
  assert.equal(readCount(), before, "the first still follows its list");
  first.close();
  await settled();
  answers[prefix + "/repos"] = { repositories: [{ slug: "web", visibility: "private" }] };
  assert.ok(change(prefix + "/repos"), "the second stopped with the first");
  await settled();
  assert.deepEqual(second.says(), ["All repositories | 1", "web | quiet", "New repository"]);
  second.close();
});

test("a view that its viewer pins, or no longer, is so in the menu of Issues as it opens next", async (t) => {
  globalThis.IntersectionObserver ??= class { observe() {} disconnect() {} };
  const org = organization(), prefix = "/orgs/" + org.slug, path = prefix + "/issue-views/v1";
  const definition = { layout: "table", filter: { match: "all", conditions: [] }, groupBy: [], sort: [], properties: ["status"], groupLayout: "grids", emptyGroupsShown: false };
  Object.assign(answers, { [prefix + "/issues"]: { issues: [] }, [prefix + "/issue-groups"]: { groups: [] }, [path + "/pin"]: {} });
  for (const [pinned, words, want] of [[false, "Pin to the Issues menu", ["All issues", "Bugs"]], [true, "Unpin from the Issues menu", ["All issues"]]]) {
    const view = { id: "v1", name: "Bugs", pinned, definition };
    answers[path] = view;
    const shown = h("div", {}, await issuesView({ org, can: canIn(org), choicesRead: Promise.resolve({ members: [], agents: [], labels: [], epics: [], repositories: [] }), viewID: "v1" }));
    document.body.append(shown);
    shown.querySelector(".title-menu").click();
    answers[prefix + "/issue-views"] = { views: [{ ...view, pinned: !pinned }] };
    document.body.querySelectorAll(".menu-item").find((row) => row.textContent === words).click();
    await settled();
    await settled();
    const { says, close } = opened(placeOf(org, "Issues"));
    assert.deepEqual(says().slice(0, want.length + 1), [...want, "No issue yet."]);
    close();
    shown.remove();
  }
});

test("the menu of the organization's name", async (t) => {
  state.orgs.splice(0, Infinity, { slug: "globex", name: "Globex" });
  const last = "Create or join an organization";
  const cases = [
    { name: "a member", org: organization(), island: ["Globex", "Activity", "The month in numbers", "Settings", "Members | 3", last], phone: ["Globex", "Activity", "The month in numbers", "Artifacts", "Settings", "Members | 3", last] },
    { name: "a visitor signed in", org: organization([]), island: ["Globex", last], phone: ["Globex", last] },
    { name: "someone in no organization", org: null, island: [last], phone: [last] },
  ];
  for (const { name, org, island, phone } of cases) {
    await t.test(name, async () => {
      if (org) answers["/orgs/" + org.slug + "/overview"] = { members: 3, totals: {} };
      for (const [part, want] of Object.entries({ island, phone })) {
        const { says } = opened(heldFor(org)[part].organization);
        await settled();
        assert.deepEqual(says(), want);
      }
    });
  }
  await t.test("its members are read once for a while, and not for a visitor, who isn't told", async () => {
    for (const [permissions, want] of [[everything, 1], [[], 0]]) {
      const org = organization(permissions), path = "/orgs/" + org.slug + "/overview";
      answers[path] = { members: 3, totals: {} };
      for (let i = 0; i < 2; i++) {
        const { close } = opened(heldFor(org).island.organization);
        await settled();
        close();
      }
      assert.equal(asked.filter((read) => read === path).length, want);
    }
  });
  await t.test("a page is current at its address and under it, but where a page there has a row of its own", () => {
    const org = organization();
    for (const [path, want] of [["/settings", ["Settings"]], ["/settings/roles", ["Settings"]], ["/settings/members", ["Members"]], ["/activity", ["Activity"]], ["/activity/month", ["The month in numbers"]],
      ["/activity/month?period=last-month", ["The month in numbers"]], ["/issues", []]]) {
      location.href = "https://cobranch.test/" + org.slug + path;
      const { menu, close } = opened(heldFor(org).island.organization);
      assert.deepEqual(menu.querySelectorAll('.menu-item[aria-current="page"] .menu-item-words').map((words) => words.textContent), want);
      close();
    }
  });
  await t.test("a visitor signed out: none", () => {
    state.setMe(null);
    assert.equal(heldFor(organization([])).island.organization.rows, undefined);
  });
});

test("the viewer's end", async (t) => {
  await t.test("the avatar's menu", () => {
    const { says, menu } = opened(heldFor(organization()).island.viewer);
    assert.deepEqual(says(), ["Account", "Connected apps", "SSH keys and tokens", "Preferences", "Your page | @noa", "Sign out", "Cobranch is a Kfirs project"]);
    assert.equal(menu.querySelector(".menu-heading").textContent, "Noa Levi · noa@acme.test");
    assert.deepEqual(menu.querySelectorAll("[aria-pressed]").map((segment) => segment.title), ["Light", "Dark", "System"]);
  });
  await t.test("each of its rows that leads to a part of Account names one", async () => {
    Object.assign(answers, { "/me/tokens": { tokens: [] }, "/me/connected-apps": { connectedApps: [] }, "/me/ssh-keys": { sshKeys: [] }, "/me/artifact-access": { grants: [] } });
    const main = h("main");
    await showSettings({ main, rest: [] });
    const { menu } = opened(heldFor(organization()).island.viewer);
    const parts = menu.querySelectorAll("a").map((a) => a.getAttribute("href").split("#")).filter(([, id]) => id);
    assert.deepEqual(parts.map(([path, id]) => [path, main.querySelector(`[id="${id}"] h2`)?.textContent]), [["/settings", "Connected apps"], ["/settings", "SSH keys"]]);
  });
  await t.test("Sign in, which returns to the address shown as it is pressed", () => {
    state.setMe(null);
    const { signInHref, onSignIn } = heldFor(organization([])).island.viewer;
    assert.equal(signInHref, "/sign-in?return=%2Facme");
    location.href = "https://cobranch.test/acme/web?tab=jobs";
    const button = {};
    onSignIn({ currentTarget: button });
    assert.equal(button.href, "/sign-in?return=%2Facme%2Fweb%3Ftab%3Djobs");
  });
});

test("a menu's row is current on its own address, and not on a page under it", async (t) => {
  const org = organization();
  answers["/orgs/" + org.slug + "/issues"] = { issues: [{ number: 2, identifier: "ACME-2", title: "Search", status: "todo", updatedAt: "2026-01-01T00:00:00Z" }] };
  const cases = [{ path: "/issues", want: ["All issues"] }, { path: "/issues/views/board", want: [] }, { path: "/issues/ACME-2", want: ["ACME-2 Search"] }, { path: "/issues/ACME-2/views/board", want: ["ACME-2 Search"] }];
  for (const { path, want } of cases) {
    await t.test(path, async () => {
      location.href = "https://cobranch.test/" + org.slug + path;
      const { menu, close } = opened(placeOf(org, "Issues"));
      await settled();
      await settled();
      assert.deepEqual(menu.querySelectorAll('[aria-current="page"]').map((row) => row.textContent), want);
      close();
    });
  }
});

test("how a repository stands, at the end of its row", async (t) => {
  const day = 24 * 3600 * 1000, pushed = (daysAgo) => new Date(Date.now() - daysAgo * day).toISOString();
  const cases = [
    { name: "its main fails, whatever runs", stands: { mainStatus: "failing", working: true }, want: "main failing" },
    { name: "a job or a delivery runs", stands: { mainStatus: "passing", working: true }, want: "running" },
    { name: "one runs, and its main has no status", stands: { mainStatus: "none", working: true }, want: "running" },
    { name: "its main runs", stands: { mainStatus: "running" }, want: "running" },
    { name: "its main passes", stands: { mainStatus: "passing", lastPushAt: pushed(30) }, want: "main passing" },
    { name: "nothing to say, a day after a push", stands: { mainStatus: "none", lastPushAt: pushed(1) }, want: null },
    { name: "nothing for a week", stands: { mainStatus: "none", lastPushAt: pushed(8) }, want: "quiet" },
    { name: "nobody pushed to it yet, a day after it was made", stands: { createdAt: pushed(1) }, want: null },
    { name: "nobody pushed to it in the week since it was made", stands: { createdAt: pushed(8) }, want: "quiet" },
  ];
  for (const { name, stands, want } of cases) {
    await t.test(name, () => { const tail = standsTail(stands); assert.equal(tail?.textContent ?? tail, want); });
  }
  await t.test("by what the API says of it", () => {
    const { createdAt, lastPushAt } = repoItem({ slug: "acme" }, { slug: "web", visibility: "private", createdAt: "2026-12-01T09:00:00Z", summary: { lastPushAt: "2026-12-02T09:00:00Z" } });
    assert.deepEqual([createdAt, lastPushAt], ["2026-12-01T09:00:00Z", "2026-12-02T09:00:00Z"]);
  });
});
